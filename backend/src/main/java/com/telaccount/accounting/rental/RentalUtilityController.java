package com.telaccount.accounting.rental;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.persistence.EntityManager;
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
 * Water, electricity and gas, charged to tenants by what the meter says. A meter belongs to a unit and has a price per unit of measure. Each reading works out
 * what was used since the last one and what it comes to, and notes who held the lease that day. Billing turns the readings nobody has been charged for into
 * draft invoices, one for each tenant.
 */
@RestController
@RequestMapping("/api/rentals")
@Transactional
class RentalUtilityController {

    record MeterRow(long id, long unitId, String unit, String kind, String kindName, String name, String measure, BigDecimal rate, String currencyCode, BigDecimal lastReading, boolean active) {
    }

    record MeterRequest(@NotNull Long unitId, @NotBlank @Size(max = 40) String kind, @NotBlank @Size(max = 60) String name,
                        @Size(max = 12) String measure, @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 4) BigDecimal rate, String currencyCode,
                        @PositiveOrZero @Digits(integer = 11, fraction = 3) BigDecimal openingReading, Boolean active) {
    }

    record ReadingRow(long id, long meterId, String meter, String unit, String readOn, BigDecimal previous, BigDecimal reading, BigDecimal quantity, BigDecimal amount,
                      String currencyCode, String tenantName, String invoice) {
    }

    record ReadingRequest(@NotNull Long meterId, @NotNull LocalDate readOn, @NotNull @PositiveOrZero @Digits(integer = 11, fraction = 3) BigDecimal reading) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TradeService trade;
    private final PostingService posting;
    private final EntityManager entities;
    private final TransportLists lists;

    RentalUtilityController(JdbcClient jdbc, LogService logs, TradeService trade, PostingService posting, EntityManager entities, TransportLists lists) {
        this.lists = lists;
        this.jdbc = jdbc;
        this.logs = logs;
        this.trade = trade;
        this.posting = posting;
        this.entities = entities;
    }

    // ---- meters

    @GetMapping("/meters/options")
    @PreAuthorize("hasAnyAuthority('REN.METER.VIEW','REN.READING.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "kinds", lists.options("METER_KIND"),
                "units", jdbc.sql("select u.id, concat(p.code, ' ', u.code) name from rental_unit u join rental_property p on p.id = u.property_id where p.company_id = ? and p.tenant_id = ? order by p.code, u.code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "meters", jdbc.sql("select m.id, concat(p.code, ' ', u.code, ': ', m.name, ' (last ', m.last_reading, ')') name from rental_meter m join rental_unit u on u.id = m.unit_id join rental_property p on p.id = u.property_id "
                        + "where m.company_id = ? and m.tenant_id = ? and m.active order by p.code, u.code, m.name").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows());
    }

    @GetMapping("/meters")
    @PreAuthorize("hasAuthority('REN.METER.VIEW')")
    PageResult<MeterRow> meters(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<MeterRow> rows = jdbc.sql("""
                select m.id, m.unit_id unitId, concat(p.code, ' ', u.code) unit, m.kind, coalesce(kl.name, m.kind) kindName, m.name, m.measure, m.rate, m.currency_code currencyCode, m.last_reading lastReading, m.active
                from rental_meter m join rental_unit u on u.id = m.unit_id join rental_property p on p.id = u.property_id
                left join transport_list kl on kl.company_id = m.company_id and kl.list_key = 'METER_KIND' and kl.code = m.kind
                where m.company_id = ? and m.tenant_id = ? order by p.code, u.code, m.name""").params(c.companyId(), c.tenantId()).query(MeterRow.class).list();
        return Listing.inMemory(rows, params, r -> r.unit() + " " + r.name() + " " + r.kindName());
    }

    @PostMapping("/meters")
    @PreAuthorize("hasAuthority('REN.METER.CREATE')")
    void addMeter(@Valid @RequestBody MeterRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("METER_KIND", r.kind());
        unit(r.unitId());
        try {
            jdbc.sql("insert into rental_meter (tenant_id, company_id, unit_id, kind, name, measure, rate, currency_code, last_reading, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.unitId(), r.kind(), r.name().trim(), r.measure() == null || r.measure().isBlank() ? "units" : r.measure().trim(), r.rate(), currency(r.currencyCode()),
                            r.openingReading() == null ? BigDecimal.ZERO : r.openingReading(), !Boolean.FALSE.equals(r.active()))).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That unit already has a meter with that name");
        }
        logs.audit("CREATE", "RentalMeter", r.name(), null, r);
    }

    @PutMapping("/meters/{id}")
    @PreAuthorize("hasAuthority('REN.METER.EDIT')")
    void editMeter(@PathVariable long id, @Valid @RequestBody MeterRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("METER_KIND", r.kind());
        unit(r.unitId());
        try {
            if (jdbc.sql("update rental_meter set unit_id = ?, kind = ?, name = ?, measure = ?, rate = ?, currency_code = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(Arrays.asList(r.unitId(), r.kind(), r.name().trim(), r.measure() == null || r.measure().isBlank() ? "units" : r.measure().trim(), r.rate(), currency(r.currencyCode()), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That unit already has a meter with that name");
        }
        logs.audit("UPDATE", "RentalMeter", id, null, r);
    }

    // ---- readings

    @GetMapping("/readings")
    @PreAuthorize("hasAuthority('REN.READING.VIEW')")
    PageResult<ReadingRow> readings(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<ReadingRow> rows = jdbc.sql("""
                select r.id, r.meter_id meterId, m.name meter, concat(p.code, ' ', u.code) unit, cast(r.read_on as char) readOn, r.previous, r.reading, r.quantity, r.amount, m.currency_code currencyCode,
                  k.name tenantName, d.document_number invoice
                from rental_reading r join rental_meter m on m.id = r.meter_id join rental_unit u on u.id = m.unit_id join rental_property p on p.id = u.property_id
                left join rental_lease l on l.id = r.lease_id left join party k on k.id = l.customer_id left join trade_document d on d.id = r.document_id
                where r.company_id = ? and r.tenant_id = ? order by r.read_on desc, r.id desc limit 1000""").params(c.companyId(), c.tenantId()).query(ReadingRow.class).list();
        return Listing.inMemory(rows, params, r -> r.unit() + " " + r.meter() + " " + Objects.toString(r.tenantName(), "") + " " + Objects.toString(r.invoice(), ""));
    }

    /** What was used since the last reading, what it comes to, and whose lease it falls under. Readings go in date order. */
    @PostMapping("/readings")
    @PreAuthorize("hasAuthority('REN.READING.CREATE')")
    void addReading(@Valid @RequestBody ReadingRequest r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> m = jdbc.sql("select id, unit_id, rate, currency_code, last_reading, active from rental_meter where id = ? and company_id = ? and tenant_id = ? for update")
                .params(r.meterId(), c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (!Boolean.TRUE.equals(flag(m.get("active")))) {
            throw ApiException.bad("That meter is switched off");
        }
        BigDecimal previous = (BigDecimal) m.get("last_reading");
        if (r.reading().compareTo(previous) < 0) {
            throw ApiException.bad("The reading is lower than the last one (" + previous.stripTrailingZeros().toPlainString() + "). Check the meter, or change the meter's last reading");
        }
        LocalDate last = jdbc.sql("select max(read_on) from rental_reading where meter_id = ?").param(r.meterId()).query((rs, i) -> rs.getObject(1, LocalDate.class)).list().getFirst();
        if (last != null && r.readOn().isBefore(last)) {
            throw ApiException.bad("Readings go in date order: the last was on " + last);
        }
        if (r.readOn().isAfter(LocalDate.now())) {
            throw ApiException.bad("A reading cannot be dated in the future");
        }
        BigDecimal quantity = r.reading().subtract(previous);
        String currency = (String) m.get("currency_code");
        BigDecimal amount = quantity.multiply((BigDecimal) m.get("rate")).setScale(posting.decimals(currency), RoundingMode.HALF_UP);
        Long lease = jdbc.sql("select id from rental_lease where unit_id = ? and tenant_id = ? and start_date <= ? and (end_date is null or end_date >= ?) and status in ('ACTIVE', 'ENDED') order by start_date desc limit 1")
                .params(m.get("unit_id"), c.tenantId(), r.readOn(), r.readOn()).query(Long.class).optional().orElse(null);
        jdbc.sql("insert into rental_reading (tenant_id, company_id, meter_id, lease_id, read_on, previous, reading, quantity, amount, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.meterId(), lease, r.readOn(), previous, r.reading(), quantity, amount, c.actor())).update();
        jdbc.sql("update rental_meter set last_reading = ? where id = ?").params(r.reading(), r.meterId()).update();
        logs.audit("CREATE", "RentalReading", r.meterId(), null, r);
    }

    /** Only the latest reading of a meter, and only before it has been billed, can be taken back. */
    @DeleteMapping("/readings/{id}")
    @PreAuthorize("hasAuthority('REN.READING.DELETE')")
    void removeReading(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> r = jdbc.sql("select id, meter_id, previous, document_id from rental_reading where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (r.get("document_id") != null) {
            throw ApiException.bad("That reading has been billed. Cancel the invoice first");
        }
        if (jdbc.sql("select count(*) from rental_reading where meter_id = ? and id > ?").params(r.get("meter_id"), id).query(Long.class).single() > 0) {
            throw ApiException.bad("Only the latest reading of a meter can be taken back");
        }
        jdbc.sql("delete from rental_reading where id = ?").param(id).update();
        jdbc.sql("update rental_meter set last_reading = ? where id = ?").params(r.get("previous"), r.get("meter_id")).update();
        logs.audit("DELETE", "RentalReading", id, null, null);
    }

    /** Draft invoices for every reading not yet billed that has a tenant: one invoice for each tenant and currency, a line for each reading. */
    @PostMapping("/readings/bill")
    @PreAuthorize("hasAuthority('REN.READING.CREATE') and hasAuthority('AR.INVOICE.CREATE')")
    Map<String, Object> bill() {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        List<Map<String, Object>> open = jdbc.sql("""
                select r.id, r.lease_id, r.read_on, r.quantity, r.amount, m.name, m.measure, m.rate, m.currency_code, l.customer_id, concat(p.code, ' ', u.code) unit, l.tax_code_id
                from rental_reading r join rental_meter m on m.id = r.meter_id join rental_unit u on u.id = m.unit_id join rental_property p on p.id = u.property_id
                join rental_lease l on l.id = r.lease_id
                where r.company_id = ? and r.tenant_id = ? and r.document_id is null and r.amount > 0 and l.branch_id = ? order by r.lease_id, m.currency_code, r.read_on""")
                .params(c.companyId(), c.tenantId(), c.branchId()).query().listOfRows();
        long skipped = jdbc.sql("select count(*) from rental_reading where company_id = ? and tenant_id = ? and document_id is null and amount > 0 and lease_id is null").params(c.companyId(), c.tenantId()).query(Long.class).single();
        Map<String, List<Map<String, Object>>> groups = new LinkedHashMap<>();
        for (Map<String, Object> r : open) {
            groups.computeIfAbsent(r.get("lease_id") + "|" + r.get("currency_code"), k -> new ArrayList<>()).add(r);
        }
        long income = posting.account("RENT_UTILITIES");
        int invoices = 0, readings = 0;
        for (List<Map<String, Object>> g : groups.values()) {
            Map<String, Object> first = g.getFirst();
            List<TradeService.Line> lines = new ArrayList<>();
            for (Map<String, Object> r : g) {
                String text = r.get("unit") + " " + r.get("name") + " to " + r.get("read_on") + ": " + ((BigDecimal) r.get("quantity")).stripTrailingZeros().toPlainString() + " " + r.get("measure") + " at " + ((BigDecimal) r.get("rate")).stripTrailingZeros().toPlainString();
                lines.add(new TradeService.Line(null, income, text, BigDecimal.ONE, (BigDecimal) r.get("amount"), null, first.get("tax_code_id") == null ? null : ((Number) first.get("tax_code_id")).longValue()));
            }
            var invoice = trade.create(Kind.INVOICE, new TradeService.Draft(((Number) first.get("customer_id")).longValue(), LocalDate.now(), null, (String) first.get("currency_code"), null, false, "Utilities", null, null, lines));
            entities.flush();
            for (Map<String, Object> r : g) {
                jdbc.sql("update rental_reading set document_id = ? where id = ?").params(invoice.getId(), r.get("id")).update();
                readings++;
            }
            invoices++;
        }
        logs.audit("CREATE", "RentalUtilityRun", invoices, null, Map.of("invoices", invoices, "readings", readings));
        return Map.of("invoices", invoices, "readings", readings, "withoutTenant", skipped);
    }

    // ---- helpers

    private void unit(long unitId) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from rental_unit u join rental_property p on p.id = u.property_id where u.id = ? and p.company_id = ? and p.tenant_id = ?").params(unitId, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your own units");
        }
    }

    private String currency(String code) {
        return code == null || code.isBlank() ? jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single() : code;
    }

    private static Boolean flag(Object v) {
        return v instanceof Boolean b ? b : v instanceof Number n ? n.intValue() != 0 : null;
    }
}
