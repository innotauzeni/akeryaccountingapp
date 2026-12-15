package com.telaccount.accounting.rental;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Looking after leases and seeing how the properties are doing: extra charges billed with the rent, extending a lease, the leases ending soon, a tenant's statement,
 * and three reports (who is in and what is empty, who owes rent and how long for, and what each property earned and cost).
 */
@RestController
@RequestMapping("/api/rentals")
@Transactional
class RentalInsightController {
    record Extra(@NotBlank @Size(max = 120) String description, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal amount) {
    }

    record Extras(@NotNull @Size(max = 20) List<@Valid Extra> charges) {
    }

    record Extend(@NotNull LocalDate endDate, @Positive @Digits(integer = 12, fraction = 4) BigDecimal rent) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    RentalInsightController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    // ---- charges billed with the rent, and extending a lease

    /** Replaces the lease's extra charges (service charge, security, refuse). They are added to every rent invoice from now on. */
    @PutMapping("/leases/{id}/extras")
    @PreAuthorize("hasAuthority('REN.LEASE.CREATE')")
    void extras(@PathVariable long id, @Valid @RequestBody Extras r) {
        Map<String, Object> l = lease(id);
        RequestContext c = RequestContext.get();
        jdbc.sql("delete from rental_lease_charge where lease_id = ?").param(id).update();
        for (Extra e : r.charges()) {
            jdbc.sql("insert into rental_lease_charge (tenant_id, company_id, lease_id, description, amount) values (?, ?, ?, ?, ?)").params(c.tenantId(), c.companyId(), id, e.description().trim(), e.amount()).update();
        }
        logs.audit("UPDATE", "LeaseCharges", l.get("number"), null, r);
    }

    /** Lengthens a running lease, and, if given, changes the rent for the periods not yet billed. */
    @PostMapping("/leases/{id}/extend")
    @PreAuthorize("hasAuthority('REN.LEASE.CREATE')")
    void extend(@PathVariable long id, @Valid @RequestBody Extend r) {
        Map<String, Object> l = lease(id);
        if (!"ACTIVE".equals(l.get("status"))) {
            throw ApiException.bad("Only a running lease can be extended");
        }
        LocalDate end = (LocalDate) l.get("end_date");
        if (end != null && !r.endDate().isAfter(end)) {
            throw ApiException.bad("The new end date has to be after " + end);
        }
        if (!r.endDate().isAfter((LocalDate) l.get("start_date"))) {
            throw ApiException.bad("The lease cannot end before it starts");
        }
        jdbc.sql("update rental_lease set end_date = ?, rent = coalesce(?, rent) where id = ?").params(r.endDate(), r.rent(), id).update();
        logs.audit("EXTEND", "Lease", l.get("number"), Map.of("endDate", Objects.toString(end, "none"), "rent", l.get("rent")), r);
    }

    /** Running leases that end within so many days, or that should have ended already, soonest first. */
    @GetMapping("/leases/expiring")
    @PreAuthorize("hasAuthority('REN.LEASE.VIEW')")
    List<Map<String, Object>> expiring(@RequestParam(defaultValue = "60") int days) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select l.id, l.number, concat(p.code, ' ', u.code) unit, k.name tenant, cast(l.end_date as char) endDate, datediff(l.end_date, utc_date()) daysLeft, l.rent, l.currency_code currencyCode
                from rental_lease l join rental_unit u on u.id = l.unit_id join rental_property p on p.id = u.property_id join party k on k.id = l.customer_id
                where l.company_id = :company and l.tenant_id = :tenant and (:branch is null or l.branch_id = :branch) and l.status = 'ACTIVE' and l.end_date is not null
                  and l.end_date <= utc_date() + interval :days day order by l.end_date""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("days", Math.clamp(days, 1, 730)).query().listOfRows();
    }

    // ---- a tenant's statement

    /** Everything charged on the lease (rent, extra charges, utilities) and everything paid against it, in date order with a running balance. */
    @GetMapping("/leases/{id}/statement")
    @PreAuthorize("hasAuthority('REN.LEASE.VIEW')")
    Map<String, Object> statement(@PathVariable long id) {
        Map<String, Object> l = lease(id);
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> events = new ArrayList<>();
        for (Map<String, Object> d : jdbc.sql("""
                select d.id, cast(d.document_date as char) date, coalesce(d.document_number, concat('Draft ', d.id)) reference, d.total, d.currency_code currency,
                  if(rc.lease_id is not null, 'Rent', 'Utilities') what
                from trade_document d left join rental_charge rc on rc.document_id = d.id and rc.lease_id = ?
                where d.tenant_id = ? and d.status = 'POSTED' and not d.is_deleted and (rc.lease_id is not null or d.id in (select document_id from rental_reading where lease_id = ? and document_id is not null))
                order by d.document_date, d.id""").params(id, c.tenantId(), id).query().listOfRows()) {
            events.add(Map.of("date", d.get("date"), "kind", "INVOICE", "reference", d.get("reference"), "text", d.get("what") + " invoice", "charged", d.get("total"), "paid", BigDecimal.ZERO, "sort", d.get("date") + "0" + d.get("id")));
        }
        for (Map<String, Object> p : jdbc.sql("""
                select pa.id, cast(p.payment_date as char) date, p.payment_number reference, pa.amount from payment_allocation pa join payment p on p.id = pa.payment_id and p.kind = 'RECEIPT' and p.status = 'POSTED' and not p.is_deleted
                where pa.tenant_id = ? and pa.document_id in (select document_id from rental_charge where lease_id = ? union select document_id from rental_reading where lease_id = ? and document_id is not null)
                order by p.payment_date, pa.id""").params(c.tenantId(), id, id).query().listOfRows()) {
            events.add(Map.of("date", p.get("date"), "kind", "RECEIPT", "reference", Objects.toString(p.get("reference"), ""), "text", "Payment received", "charged", BigDecimal.ZERO, "paid", p.get("amount"), "sort", p.get("date") + "1" + p.get("id")));
        }
        events.sort(Comparator.comparing(e -> (String) e.get("sort")));
        BigDecimal balance = BigDecimal.ZERO;
        List<Map<String, Object>> lines = new ArrayList<>();
        for (Map<String, Object> e : events) {
            balance = balance.add((BigDecimal) e.get("charged")).subtract((BigDecimal) e.get("paid"));
            Map<String, Object> line = new LinkedHashMap<>(e);
            line.remove("sort");
            line.put("balance", balance);
            lines.add(line);
        }
        return Map.of("lease", Map.of("number", l.get("number"), "unit", l.get("unit"), "tenant", l.get("tenant"), "currency", l.get("currency_code")), "lines", lines, "balance", balance);
    }

    // ---- reports

    /** Units let and vacant for each property, and what the vacant ones would earn at their asking rent. */
    @GetMapping("/reports/occupancy")
    @PreAuthorize("hasAuthority('REN.REPORT.VIEW')")
    List<Map<String, Object>> occupancy() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select p.id, concat(p.code, ' ', p.name) property, u.currency_code currency, count(u.id) units, count(l.id) occupied, count(u.id) - count(l.id) vacant,
                  round(100 * count(l.id) / count(u.id)) occupancy, coalesce(sum(l.rent), 0) rentContracted, coalesce(sum(if(l.id is null, u.asking_rent, 0)), 0) rentLostToVacancy
                from rental_property p join rental_unit u on u.property_id = p.id left join rental_lease l on l.unit_id = u.id and l.status = 'ACTIVE'
                where p.company_id = :company and p.tenant_id = :tenant and (:branch is null or p.branch_id = :branch)
                group by p.id, p.code, p.name, u.currency_code order by p.code""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows();
    }

    /** Tenants who owe rent: what, how old the oldest unpaid invoice is, and the ageing of it. */
    @GetMapping("/reports/arrears")
    @PreAuthorize("hasAuthority('REN.REPORT.VIEW')")
    List<Map<String, Object>> arrears() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select l.id leaseId, l.number, concat(p.code, ' ', u.code) unit, k.name tenant, d.currency_code currency, sum(d.total - d.settled) owing,
                  coalesce(max(datediff(utc_date(), d.due_date)), 0) daysLate,
                  coalesce(sum(if(d.due_date >= utc_date(), d.total - d.settled, 0)), 0) notDue,
                  coalesce(sum(if(datediff(utc_date(), d.due_date) between 1 and 30, d.total - d.settled, 0)), 0) late30,
                  coalesce(sum(if(datediff(utc_date(), d.due_date) between 31 and 60, d.total - d.settled, 0)), 0) late60,
                  coalesce(sum(if(datediff(utc_date(), d.due_date) > 60, d.total - d.settled, 0)), 0) over60
                from rental_charge rc join trade_document d on d.id = rc.document_id and d.status = 'POSTED' and not d.is_deleted and d.total > d.settled
                join rental_lease l on l.id = rc.lease_id join rental_unit u on u.id = l.unit_id join rental_property p on p.id = u.property_id join party k on k.id = l.customer_id
                where l.company_id = :company and l.tenant_id = :tenant and (:branch is null or l.branch_id = :branch)
                group by l.id, l.number, p.code, u.code, k.name, d.currency_code order by daysLate desc, owing desc""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows();
    }

    /** What each property billed and collected in the period, what is owing on it, and what repairs cost. */
    @GetMapping("/reports/performance")
    @PreAuthorize("hasAuthority('REN.REPORT.VIEW')")
    List<Map<String, Object>> performance(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        if (to.isBefore(from) || from.plusYears(5).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to five years, with the end after the start");
        }
        RequestContext c = RequestContext.get();
        Map<String, Map<String, Object>> rows = new TreeMap<>();
        jdbc.sql("""
                select p.id propertyId, concat(p.code, ' ', p.name) property, d.currency_code currency,
                  coalesce(sum(if(d.document_date between :from and :to, d.net_total, 0)), 0) billed, coalesce(sum(d.total - d.settled), 0) owing
                from rental_charge rc join trade_document d on d.id = rc.document_id and d.status = 'POSTED' and not d.is_deleted
                join rental_lease l on l.id = rc.lease_id join rental_unit u on u.id = l.unit_id join rental_property p on p.id = u.property_id
                where p.company_id = :company and p.tenant_id = :tenant and (:branch is null or p.branch_id = :branch) group by p.id, p.code, p.name, d.currency_code""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows()
                .forEach(r -> row(rows, r).putAll(Map.of("billed", r.get("billed"), "owing", r.get("owing"))));
        jdbc.sql("""
                select p.id propertyId, concat(p.code, ' ', p.name) property, d.currency_code currency,
                  coalesce(sum(pa.amount * d.net_total / nullif(d.total, 0)), 0) collected
                from payment_allocation pa join payment py on py.id = pa.payment_id and py.kind = 'RECEIPT' and py.status = 'POSTED' and not py.is_deleted
                join rental_charge rc on rc.document_id = pa.document_id join trade_document d on d.id = pa.document_id
                join rental_lease l on l.id = rc.lease_id join rental_unit u on u.id = l.unit_id join rental_property p on p.id = u.property_id
                where p.company_id = :company and p.tenant_id = :tenant and (:branch is null or p.branch_id = :branch) and py.payment_date between :from and :to group by p.id, p.code, p.name, d.currency_code""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows()
                .forEach(r -> row(rows, r).put("collected", r.get("collected")));
        jdbc.sql("""
                select p.id propertyId, concat(p.code, ' ', p.name) property, m.currency_code currency, coalesce(sum(m.cost), 0) repairs
                from rental_maintenance m join rental_property p on p.id = m.property_id
                where p.company_id = :company and p.tenant_id = :tenant and (:branch is null or p.branch_id = :branch) and m.status = 'DONE' and m.completed_on between :from and :to
                group by p.id, p.code, p.name, m.currency_code""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows()
                .forEach(r -> row(rows, r).put("repairs", r.get("repairs")));
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows.values()) {
            BigDecimal collected = (BigDecimal) r.getOrDefault("collected", BigDecimal.ZERO), repairs = (BigDecimal) r.getOrDefault("repairs", BigDecimal.ZERO);
            r.putIfAbsent("billed", BigDecimal.ZERO);
            r.putIfAbsent("owing", BigDecimal.ZERO);
            r.put("collected", collected);
            r.put("repairs", repairs);
            r.put("net", collected.subtract(repairs));
            out.add(r);
        }
        return out;
    }

    private static Map<String, Object> row(Map<String, Map<String, Object>> rows, Map<String, Object> r) {
        return rows.computeIfAbsent(r.get("property") + "|" + r.get("currency"), k -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("property", r.get("property"));
            m.put("currency", r.get("currency"));
            return m;
        });
    }

    private Map<String, Object> lease(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select l.id, l.number, l.status, l.start_date, l.end_date, l.rent, l.currency_code, concat(p.code, ' ', u.code) unit, k.name tenant
                from rental_lease l join rental_unit u on u.id = l.unit_id join rental_property p on p.id = u.property_id join party k on k.id = l.customer_id
                where l.id = ? and l.company_id = ? and l.tenant_id = ?""").params(id, c.companyId(), c.tenantId()).query((rs, i) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", rs.getLong("id"));
            m.put("number", rs.getString("number"));
            m.put("status", rs.getString("status"));
            m.put("start_date", rs.getObject("start_date", LocalDate.class));
            m.put("end_date", rs.getObject("end_date", LocalDate.class));
            m.put("rent", rs.getBigDecimal("rent"));
            m.put("currency_code", rs.getString("currency_code"));
            m.put("unit", rs.getString("unit"));
            m.put("tenant", rs.getString("tenant"));
            return m;
        }).optional().orElseThrow(ApiException::notFound);
    }
}
