package com.telaccount.accounting.rental;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * The people who own the properties an agency manages, the management fee each is charged, and the statement that says what was collected for them in a
 * period, what the agency keeps, what repairs were charged to them, and what is to be paid over. A statement is a report worked out from the rent invoices
 * and receipts; it does not post to the books. Recording that an owner was paid keeps a note of it and stops the same period being paid twice.
 */
@RestController
@RequestMapping("/api/rentals")
@Transactional
class RentalOwnerController {
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    record Row(long id, String name, String phone, String email, String bankDetails, BigDecimal feePercent, String notes, boolean active, long properties) {
    }

    record OwnerRequest(@NotBlank @Size(max = 150) String name, @Size(max = 40) String phone, @Email @Size(max = 190) String email, @Size(max = 250) String bankDetails,
                        @NotNull @PositiveOrZero @Max(100) @Digits(integer = 3, fraction = 2) BigDecimal feePercent, @Size(max = 500) String notes, Boolean active) {
    }

    record Assign(Long ownerId) {
    }

    record Payout(@NotNull Long ownerId, @NotNull LocalDate from, @NotNull LocalDate to, @NotBlank String currencyCode, @NotNull LocalDate paidOn,
                  @Size(max = 80) String reference, @Size(max = 250) String note) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    RentalOwnerController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    // ---- owners

    @GetMapping("/owners")
    @PreAuthorize("hasAnyAuthority('REN.OWNER.VIEW','REN.PROPERTY.VIEW')")
    PageResult<Row> owners(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Row> rows = jdbc.sql("""
                select o.id, o.name, o.phone, o.email, o.bank_details bankDetails, o.fee_percent feePercent, o.notes, o.active,
                  (select count(*) from rental_property p where p.owner_id = o.id) properties
                from rental_owner o where o.company_id = ? and o.tenant_id = ? order by o.name""").params(c.companyId(), c.tenantId()).query(Row.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + (r.phone() == null ? "" : r.phone()) + " " + (r.email() == null ? "" : r.email()));
    }

    @PostMapping("/owners")
    @PreAuthorize("hasAuthority('REN.OWNER.CREATE')")
    void addOwner(@Valid @RequestBody OwnerRequest r) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into rental_owner (tenant_id, company_id, name, phone, email, bank_details, fee_percent, notes, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), blank(r.phone()), blank(r.email()), blank(r.bankDetails()), r.feePercent(), blank(r.notes()), !Boolean.FALSE.equals(r.active()))).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("An owner with that name already exists");
        }
        logs.audit("CREATE", "RentalOwner", r.name(), null, r);
    }

    @PutMapping("/owners/{id}")
    @PreAuthorize("hasAuthority('REN.OWNER.EDIT')")
    void editOwner(@PathVariable long id, @Valid @RequestBody OwnerRequest r) {
        RequestContext c = RequestContext.get();
        try {
            if (jdbc.sql("update rental_owner set name = ?, phone = ?, email = ?, bank_details = ?, fee_percent = ?, notes = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(Arrays.asList(r.name().trim(), blank(r.phone()), blank(r.email()), blank(r.bankDetails()), r.feePercent(), blank(r.notes()), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("An owner with that name already exists");
        }
        logs.audit("UPDATE", "RentalOwner", id, null, r);
    }

    /** Whose property it is. An empty owner takes the property out of every statement. */
    @PutMapping("/properties/{id}/owner")
    @PreAuthorize("hasAuthority('REN.PROPERTY.EDIT')")
    void assign(@PathVariable long id, @RequestBody Assign r) {
        RequestContext c = RequestContext.get();
        if (r.ownerId() != null && jdbc.sql("select count(*) from rental_owner where id = ? and company_id = ? and tenant_id = ?").params(r.ownerId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your own owners");
        }
        if (jdbc.sql("update rental_property set owner_id = ? where id = ? and company_id = ? and tenant_id = ?").params(r.ownerId(), id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "RentalProperty", id, null, r);
    }

    // ---- statements

    /** What was collected for the owner's properties between two dates, what is kept, what is charged to the owner, and what is left to pay over. One block per currency. */
    @GetMapping("/statements")
    @PreAuthorize("hasAuthority('REN.STATEMENT.VIEW')")
    Map<String, Object> statement(@RequestParam long ownerId, @RequestParam LocalDate from, @RequestParam LocalDate to) {
        if (to.isBefore(from) || from.plusYears(2).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to two years, with the end after the start");
        }
        Map<String, Object> owner = owner(ownerId);
        BigDecimal fee = (BigDecimal) owner.get("feePercent");
        RequestContext c = RequestContext.get();
        Map<String, Map<String, Object>> groups = new TreeMap<>();

        // collected: each receipt's share that went against rent invoices of the owner's properties, without the VAT in it
        jdbc.sql("""
                select pr.id propertyId, concat(pr.code, ' ', pr.name) property, d.currency_code currency,
                  coalesce(sum(pa.amount), 0) gross, coalesce(sum(pa.amount * d.net_total / nullif(d.total, 0)), 0) net
                from payment_allocation pa join payment p on p.id = pa.payment_id and p.kind = 'RECEIPT' and p.status = 'POSTED' and not p.is_deleted
                join rental_charge rc on rc.document_id = pa.document_id join trade_document d on d.id = pa.document_id
                join rental_lease l on l.id = rc.lease_id join rental_unit u on u.id = l.unit_id join rental_property pr on pr.id = u.property_id
                where pr.owner_id = ? and pr.company_id = ? and pr.tenant_id = ? and p.payment_date between ? and ?
                group by pr.id, pr.code, pr.name, d.currency_code order by pr.code""").params(ownerId, c.companyId(), c.tenantId(), from, to).query().listOfRows()
                .forEach(r -> line(groups, (String) r.get("currency")).collect(r));

        // what is owed on those rent invoices now, by property
        jdbc.sql("""
                select pr.id propertyId, concat(pr.code, ' ', pr.name) property, d.currency_code currency, coalesce(sum(d.total - d.settled), 0) owing,
                  coalesce(sum(if(d.document_date between ? and ?, d.net_total, 0)), 0) invoiced
                from rental_charge rc join trade_document d on d.id = rc.document_id and d.status = 'POSTED' and not d.is_deleted
                join rental_lease l on l.id = rc.lease_id join rental_unit u on u.id = l.unit_id join rental_property pr on pr.id = u.property_id
                where pr.owner_id = ? and pr.company_id = ? and pr.tenant_id = ? group by pr.id, pr.code, pr.name, d.currency_code""")
                .params(from, to, ownerId, c.companyId(), c.tenantId()).query().listOfRows().forEach(r -> line(groups, (String) r.get("currency")).owing(r));

        // repairs charged to the owner
        List<Map<String, Object>> repairs = jdbc.sql("""
                select m.id, m.title, concat(pr.code, ' ', pr.name) property, coalesce(u.code, '') unit, cast(m.completed_on as char) completedOn, m.cost, m.currency_code currency
                from rental_maintenance m join rental_property pr on pr.id = m.property_id left join rental_unit u on u.id = m.unit_id
                where pr.owner_id = ? and pr.company_id = ? and pr.tenant_id = ? and m.status = 'DONE' and m.charge_to = 'OWNER' and m.cost > 0
                  and m.completed_on between ? and ? order by m.completed_on""").params(ownerId, c.companyId(), c.tenantId(), from, to).query().listOfRows();
        repairs.forEach(r -> line(groups, (String) r.get("currency")).repair(r));

        List<Map<String, Object>> out = new ArrayList<>();
        for (Map.Entry<String, Map<String, Object>> g : groups.entrySet()) {
            out.add(finish(g.getKey(), g.getValue(), fee));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("owner", owner);
        result.put("from", from.toString());
        result.put("to", to.toString());
        result.put("groups", out);
        result.put("payouts", payouts(ownerId));
        return result;
    }

    /** Records that the owner was paid for a period. The figures are worked out again here; they are not taken from the screen. */
    @PostMapping("/statements/payouts")
    @PreAuthorize("hasAuthority('REN.STATEMENT.CREATE')")
    void pay(@Valid @RequestBody Payout r) {
        Map<String, Object> s = statement(r.ownerId(), r.from(), r.to());
        @SuppressWarnings("unchecked") List<Map<String, Object>> groups = (List<Map<String, Object>>) s.get("groups");
        Map<String, Object> g = groups.stream().filter(x -> r.currencyCode().equals(x.get("currency"))).findFirst().orElseThrow(() -> ApiException.bad("Nothing was collected in " + r.currencyCode() + " in that period"));
        BigDecimal net = (BigDecimal) g.get("net");
        if (net.signum() <= 0) {
            throw ApiException.bad("There is nothing to pay over for that period");
        }
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from rental_owner_payout where owner_id = ? and currency_code = ? and period_from <= ? and period_to >= ?")
                .params(r.ownerId(), r.currencyCode(), r.to(), r.from()).query(Long.class).single() > 0) {
            throw ApiException.bad("A payment to this owner already covers part of that period");
        }
        jdbc.sql("insert into rental_owner_payout (tenant_id, company_id, owner_id, period_from, period_to, currency_code, collected, fee, maintenance, net, paid_on, reference, note, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.ownerId(), r.from(), r.to(), r.currencyCode(), g.get("collected"), g.get("fee"), g.get("maintenance"), net, r.paidOn(), blank(r.reference()), blank(r.note()), c.actor())).update();
        logs.audit("PAYOUT", "RentalOwner", r.ownerId(), null, Map.of("currency", r.currencyCode(), "net", net, "from", r.from(), "to", r.to()));
    }

    // ---- helpers

    private Map<String, Object> owner(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, name, phone, email, bank_details bankDetails, fee_percent feePercent from rental_owner where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private List<Map<String, Object>> payouts(long ownerId) {
        return jdbc.sql("select id, cast(period_from as char) periodFrom, cast(period_to as char) periodTo, currency_code currency, collected, fee, maintenance, net, cast(paid_on as char) paidOn, reference, note "
                + "from rental_owner_payout where owner_id = ? order by period_to desc, id desc limit 50").param(ownerId).query().listOfRows();
    }

    private static Block line(Map<String, Map<String, Object>> groups, String currency) {
        return new Block(groups.computeIfAbsent(currency, k -> new HashMap<>()));
    }

    /** One currency's working figures. */
    private static final class Block {
        private final Map<String, Object> g;

        Block(Map<String, Object> g) {
            this.g = g;
        }

        @SuppressWarnings("unchecked")
        private Map<Long, Map<String, Object>> properties() {
            return (Map<Long, Map<String, Object>>) g.computeIfAbsent("properties", k -> new TreeMap<Long, Map<String, Object>>());
        }

        @SuppressWarnings("unchecked")
        private List<Map<String, Object>> repairs() {
            return (List<Map<String, Object>>) g.computeIfAbsent("repairs", k -> new ArrayList<Map<String, Object>>());
        }

        private Map<String, Object> property(Map<String, Object> r) {
            return properties().computeIfAbsent(((Number) r.get("propertyId")).longValue(), k -> {
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("property", r.get("property"));
                p.put("collected", BigDecimal.ZERO);
                p.put("invoiced", BigDecimal.ZERO);
                p.put("owing", BigDecimal.ZERO);
                return p;
            });
        }

        void collect(Map<String, Object> r) {
            property(r).put("collected", ((BigDecimal) r.get("net")).setScale(2, RoundingMode.HALF_UP));
            g.merge("gross", r.get("gross"), (a, b) -> ((BigDecimal) a).add((BigDecimal) b));
        }

        void owing(Map<String, Object> r) {
            property(r).put("owing", r.get("owing"));
            property(r).put("invoiced", r.get("invoiced"));
        }

        void repair(Map<String, Object> r) {
            repairs().add(r);
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> finish(String currency, Map<String, Object> g, BigDecimal feePercent) {
        BigDecimal collected = BigDecimal.ZERO;
        List<Map<String, Object>> properties = new ArrayList<>();
        for (Map<String, Object> p : ((Map<Long, Map<String, Object>>) g.getOrDefault("properties", Map.of())).values()) {
            collected = collected.add((BigDecimal) p.get("collected"));
            properties.add(p);
        }
        List<Map<String, Object>> repairs = (List<Map<String, Object>>) g.getOrDefault("repairs", List.of());
        BigDecimal repairCost = repairs.stream().map(r -> (BigDecimal) r.get("cost")).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal gross = (BigDecimal) g.getOrDefault("gross", BigDecimal.ZERO);
        BigDecimal fee = collected.multiply(feePercent).divide(HUNDRED, 2, RoundingMode.HALF_UP);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("currency", currency);
        out.put("collected", collected.setScale(2, RoundingMode.HALF_UP));
        out.put("vat", gross.subtract(collected).setScale(2, RoundingMode.HALF_UP));
        out.put("fee", fee);
        out.put("maintenance", repairCost.setScale(2, RoundingMode.HALF_UP));
        out.put("net", collected.subtract(fee).subtract(repairCost).setScale(2, RoundingMode.HALF_UP));
        out.put("properties", properties);
        out.put("repairs", repairs);
        return out;
    }

    private static String blank(String v) {
        return v == null || v.isBlank() ? null : v.trim();
    }
}
