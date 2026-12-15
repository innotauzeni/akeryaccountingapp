package com.telaccount.accounting.rental;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import jakarta.persistence.EntityManager;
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
 * Repairs and complaints on properties and units: who reported it, how urgent it is, who is to fix it, what it cost, and who pays. A repair that was the tenant's
 * doing can be billed to the tenant as a draft invoice. A repair charged to the owner appears on the owner's statement.
 */
@RestController
@RequestMapping("/api/rentals")
@Transactional
class RentalMaintenanceController {
    static final List<String> PRIORITIES = List.of("LOW", "NORMAL", "HIGH", "URGENT");
    static final List<String> STATUSES = List.of("OPEN", "ASSIGNED", "IN_PROGRESS", "DONE", "CANCELLED");

    record Row(long id, long propertyId, String property, Long unitId, String unit, String title, String description, String priority, String status, String reportedBy,
               String reportedOn, String assignedTo, String scheduledFor, String completedOn, BigDecimal cost, String currencyCode, String chargeTo, String resolution,
               String invoice, long daysOpen) {
    }

    record Request(Long propertyId, Long unitId, @NotBlank @Size(max = 150) String title, @Size(max = 1000) String description,
                   @NotBlank @Pattern(regexp = "LOW|NORMAL|HIGH|URGENT") String priority, @NotBlank @Pattern(regexp = "OPEN|ASSIGNED|IN_PROGRESS|DONE|CANCELLED") String status,
                   @Size(max = 150) String reportedBy, LocalDate reportedOn, @Size(max = 150) String assignedTo, LocalDate scheduledFor, LocalDate completedOn,
                   @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal cost, String currencyCode,
                   @Pattern(regexp = "OWNER|TENANT|COMPANY") String chargeTo, @Size(max = 1000) String resolution, Boolean chargeTenant) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TradeService trade;
    private final PostingService posting;
    private final EntityManager entities;

    RentalMaintenanceController(JdbcClient jdbc, LogService logs, TradeService trade, PostingService posting, EntityManager entities) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.trade = trade;
        this.posting = posting;
        this.entities = entities;
    }

    @GetMapping("/maintenance/options")
    @PreAuthorize("hasAuthority('REN.MAINT.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "properties", jdbc.sql("select id, concat(code, ' ', name) name from rental_property where company_id = ? and tenant_id = ? order by code").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "units", jdbc.sql("select u.id, concat(p.code, ' ', u.code) name from rental_unit u join rental_property p on p.id = u.property_id where p.company_id = ? and p.tenant_id = ? order by p.code, u.code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows());
    }

    @GetMapping("/maintenance")
    @PreAuthorize("hasAuthority('REN.MAINT.VIEW')")
    PageResult<Row> list(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Row> rows = jdbc.sql("""
                select m.id, m.property_id propertyId, concat(p.code, ' ', p.name) property, m.unit_id unitId, coalesce(u.code, '') unit, m.title, m.description, m.priority, m.status,
                  m.reported_by reportedBy, cast(m.reported_on as char) reportedOn, m.assigned_to assignedTo, cast(m.scheduled_for as char) scheduledFor, cast(m.completed_on as char) completedOn,
                  m.cost, m.currency_code currencyCode, m.charge_to chargeTo, m.resolution, d.document_number invoice,
                  datediff(coalesce(m.completed_on, utc_date()), m.reported_on) daysOpen
                from rental_maintenance m join rental_property p on p.id = m.property_id left join rental_unit u on u.id = m.unit_id left join trade_document d on d.id = m.document_id
                where m.company_id = :company and m.tenant_id = :tenant and (:branch is null or p.branch_id = :branch)
                  and (:status = '' or m.status = :status) and (:priority = '' or m.priority = :priority)
                order by field(m.status, 'OPEN', 'ASSIGNED', 'IN_PROGRESS', 'DONE', 'CANCELLED'), field(m.priority, 'URGENT', 'HIGH', 'NORMAL', 'LOW'), m.reported_on desc limit 1000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .param("status", params.getOrDefault("f_status", "")).param("priority", params.getOrDefault("f_priority", "")).query(Row.class).list();
        return Listing.inMemory(rows, params, r -> r.title() + " " + r.property() + " " + r.unit() + " " + Objects.toString(r.assignedTo(), "") + " " + Objects.toString(r.reportedBy(), ""));
    }

    @PostMapping("/maintenance")
    @PreAuthorize("hasAuthority('REN.MAINT.CREATE')")
    void add(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        long[] where = where(r);
        String status = r.status();
        LocalDate done = completed(r);
        jdbc.sql("""
                insert into rental_maintenance (tenant_id, company_id, branch_id, property_id, unit_id, title, description, priority, status, reported_by, reported_on, assigned_to, scheduled_for,
                  completed_on, cost, currency_code, charge_to, resolution, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branchOf(where[0]), where[0], where[1] == 0 ? null : where[1], r.title().trim(), blank(r.description()), r.priority(), status,
                        blank(r.reportedBy()), r.reportedOn() == null ? LocalDate.now() : r.reportedOn(), blank(r.assignedTo()), r.scheduledFor(), done, cost(r), currency(r),
                        r.chargeTo() == null ? "OWNER" : r.chargeTo(), blank(r.resolution()), c.actor())).update();
        long id = jdbc.sql("select last_insert_id()").query(Long.class).single();
        logs.audit("CREATE", "RentalMaintenance", id, null, r);
        if (Boolean.TRUE.equals(r.chargeTenant())) {
            chargeTenant(id);
        }
    }

    @PutMapping("/maintenance/{id}")
    @PreAuthorize("hasAuthority('REN.MAINT.EDIT')")
    void edit(@PathVariable long id, @Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        own(id);
        long[] where = where(r);
        jdbc.sql("""
                update rental_maintenance set property_id = ?, unit_id = ?, branch_id = ?, title = ?, description = ?, priority = ?, status = ?, reported_by = ?, reported_on = coalesce(?, reported_on),
                  assigned_to = ?, scheduled_for = ?, completed_on = ?, cost = ?, currency_code = ?, charge_to = coalesce(?, charge_to), resolution = ? where id = ? and company_id = ? and tenant_id = ?""")
                .params(Arrays.asList(where[0], where[1] == 0 ? null : where[1], branchOf(where[0]), r.title().trim(), blank(r.description()), r.priority(), r.status(), blank(r.reportedBy()), r.reportedOn(),
                        blank(r.assignedTo()), r.scheduledFor(), completed(r), cost(r), currency(r), r.chargeTo(), blank(r.resolution()), id, c.companyId(), c.tenantId())).update();
        logs.audit("UPDATE", "RentalMaintenance", id, null, r);
        if (Boolean.TRUE.equals(r.chargeTenant())) {
            chargeTenant(id);
        }
    }

    /** Bills the cost to whoever holds the lease on the unit, as a draft invoice to check and post. */
    private void chargeTenant(long id) {
        RequestContext c = RequestContext.get();
        if (!c.permissions().contains("AR.INVOICE.CREATE")) {
            throw ApiException.forbidden("Billing a tenant needs permission to create invoices");
        }
        Map<String, Object> m = jdbc.sql("select unit_id, title, cost, currency_code, document_id, status from rental_maintenance where id = ?").param(id).query().singleRow();
        if (m.get("document_id") != null) {
            throw ApiException.bad("This repair has already been billed to the tenant");
        }
        if (m.get("unit_id") == null) {
            throw ApiException.bad("Choose the unit, so the tenant can be found");
        }
        BigDecimal cost = (BigDecimal) m.get("cost");
        if (cost.signum() <= 0) {
            throw ApiException.bad("Enter what the repair cost first");
        }
        Map<String, Object> lease = jdbc.sql("""
                select l.id, l.customer_id, l.tax_code_id, concat(p.code, ' ', u.code) unit from rental_lease l join rental_unit u on u.id = l.unit_id join rental_property p on p.id = u.property_id
                where l.unit_id = ? and l.status = 'ACTIVE' and l.tenant_id = ? limit 1""").params(m.get("unit_id"), c.tenantId()).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> ApiException.bad("Nobody holds a lease on that unit at the moment"));
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        String text = "Repair: " + m.get("title") + " (" + lease.get("unit") + ")";
        var invoice = trade.create(Kind.INVOICE, new TradeService.Draft(((Number) lease.get("customer_id")).longValue(), LocalDate.now(), null, (String) m.get("currency_code"), null, false,
                "Maintenance " + id, null, null, List.of(new TradeService.Line(null, posting.account("RENT_INCOME"), text, BigDecimal.ONE, cost, null, null))));
        entities.flush();
        jdbc.sql("update rental_maintenance set document_id = ?, charge_to = 'TENANT' where id = ?").params(invoice.getId(), id).update();
        logs.audit("CHARGE", "RentalMaintenance", id, null, Map.of("invoice", invoice.getId()));
    }

    // ---- helpers

    /** The property (and the unit, or 0): given the unit, the property is the unit's own. */
    private long[] where(Request r) {
        RequestContext c = RequestContext.get();
        if (r.unitId() != null) {
            Long property = jdbc.sql("select p.id from rental_unit u join rental_property p on p.id = u.property_id where u.id = ? and p.company_id = ? and p.tenant_id = ?")
                    .params(r.unitId(), c.companyId(), c.tenantId()).query(Long.class).optional().orElseThrow(() -> ApiException.bad("Choose one of your own units"));
            if (r.propertyId() != null && !r.propertyId().equals(property)) {
                throw ApiException.bad("That unit is not in that property");
            }
            return new long[]{property, r.unitId()};
        }
        if (r.propertyId() == null || jdbc.sql("select count(*) from rental_property where id = ? and company_id = ? and tenant_id = ?").params(r.propertyId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the property or the unit");
        }
        return new long[]{r.propertyId(), 0};
    }

    private Long branchOf(long property) {
        return jdbc.sql("select branch_id from rental_property where id = ?").param(property).query((rs, i) -> rs.getObject(1, Long.class)).list().getFirst();
    }

    private static LocalDate completed(Request r) {
        return r.status().equals("DONE") ? (r.completedOn() == null ? LocalDate.now() : r.completedOn()) : r.completedOn();
    }

    private static BigDecimal cost(Request r) {
        return r.cost() == null ? BigDecimal.ZERO : r.cost();
    }

    private String currency(Request r) {
        return r.currencyCode() == null || r.currencyCode().isBlank() ? jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single() : r.currencyCode();
    }

    private void own(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from rental_maintenance where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }

    private static String blank(String v) {
        return v == null || v.isBlank() ? null : v.trim();
    }
}
