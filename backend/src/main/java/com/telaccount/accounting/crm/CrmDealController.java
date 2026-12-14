package com.telaccount.accounting.crm;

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
import java.math.RoundingMode;
import java.util.*;

/**
 * What a deal is made of (products, quantities, prices and discounts), and the approval of a discount that is bigger than the company allows.
 * A deal with items takes its value from them. When the company has set a largest discount a salesperson may give, a deal above it waits for a
 * manager (someone with the Approve right on the pipeline, who is not the deal's owner) before it can be quoted or won.
 */
@RestController
@RequestMapping("/api/crm")
@Transactional
class CrmDealController {
    record Line(Long productId, @NotBlank @Size(max = 250) String description, @NotNull @Positive @Digits(integer = 10, fraction = 4) BigDecimal quantity,
                @NotNull @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal unitPrice, @PositiveOrZero @Max(100) @Digits(integer = 3, fraction = 2) BigDecimal discountPercent) {
    }

    record Lines(@NotNull @Size(max = 100) List<@Valid Line> lines) {
    }

    record Decision(@Size(max = 300) String note) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final CrmScope scope;
    private final LeadScoring scoring;

    CrmDealController(JdbcClient jdbc, LogService logs, CrmScope scope, LeadScoring scoring) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.scope = scope;
        this.scoring = scoring;
    }

    /** Products to put on a deal, found by name or code. */
    @GetMapping("/product-search")
    @PreAuthorize("hasAnyAuthority('CRM.PIPELINE.VIEW', 'CRM.PIPELINE.EDIT')")
    List<Map<String, Object>> products(@RequestParam(defaultValue = "") String q) {
        RequestContext c = RequestContext.get();
        String like = "%" + q.trim().toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return jdbc.sql("select id, code, name, sales_price price from product where company_id = ? and tenant_id = ? and active and not is_deleted "
                        + "and (lower(name) like ? or lower(code) like ?) order by name limit 20")
                .params(c.companyId(), c.tenantId(), like, like).query().listOfRows();
    }

    @GetMapping("/opportunities/{id}/lines")
    @PreAuthorize("hasAnyAuthority('CRM.PIPELINE.VIEW', 'CRM.ACTIVITY.VIEW')")
    Map<String, Object> lines(@PathVariable long id) {
        deal(id);
        Map<String, Object> d = jdbc.sql("select amount, discount_percent discountPercent, approval_status approvalStatus, approval_by approvalBy, approval_note approvalNote from crm_opportunity where id = ?")
                .param(id).query().singleRow();
        Map<String, Object> out = new LinkedHashMap<>(d);
        out.put("lines", jdbc.sql("select id, product_id productId, description, quantity, unit_price unitPrice, discount_percent discountPercent from crm_opportunity_line where opportunity_id = ? order by id").param(id).query().listOfRows());
        out.put("maxDiscount", maxDiscount());
        return out;
    }

    /** Replaces the items. The deal's value becomes their total, and a discount above the company's limit sends it for approval. */
    @PutMapping("/opportunities/{id}/lines")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.EDIT')")
    Map<String, Object> setLines(@PathVariable long id, @Valid @RequestBody Lines r) {
        deal(id);
        RequestContext c = RequestContext.get();
        String stage = jdbc.sql("select stage from crm_opportunity where id = ?").param(id).query(String.class).single();
        if (stage.equals("WON") || stage.equals("LOST")) {
            throw ApiException.bad("A deal that is won or lost can no longer be changed");
        }
        BigDecimal total = BigDecimal.ZERO, biggest = BigDecimal.ZERO;
        for (Line l : r.lines()) {
            if (l.productId() != null && jdbc.sql("select count(*) from product where id = ? and company_id = ? and tenant_id = ?").params(l.productId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
                throw ApiException.bad("Choose products from your own list");
            }
            BigDecimal d = l.discountPercent() == null ? BigDecimal.ZERO : l.discountPercent();
            total = total.add(l.quantity().multiply(l.unitPrice()).multiply(BigDecimal.valueOf(100).subtract(d)).divide(BigDecimal.valueOf(100), 4, RoundingMode.HALF_UP));
            biggest = biggest.max(d);
        }
        total = total.setScale(2, RoundingMode.HALF_UP);
        jdbc.sql("delete from crm_opportunity_line where opportunity_id = ?").param(id).update();
        for (Line l : r.lines()) {
            jdbc.sql("insert into crm_opportunity_line (tenant_id, company_id, opportunity_id, product_id, description, quantity, unit_price, discount_percent) values (?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), id, l.productId(), l.description().trim(), l.quantity(), l.unitPrice(), l.discountPercent() == null ? BigDecimal.ZERO : l.discountPercent())).update();
        }
        BigDecimal limit = maxDiscount();
        boolean needs = limit != null && biggest.compareTo(limit) > 0;
        if (r.lines().isEmpty()) {
            jdbc.sql("update crm_opportunity set discount_percent = 0, approval_status = null, approval_by = null, approval_at = null, approval_note = null where id = ?").param(id).update();
        } else {
            // any change to the items asks again if the discount is over the limit, because the approval was for what was there before
            jdbc.sql("update crm_opportunity set amount = ?, discount_percent = ?, approval_status = ?, approval_by = null, approval_at = null, approval_note = null where id = ?")
                    .params(Arrays.asList(total, biggest, needs ? "PENDING" : null, id)).update();
        }
        scoring.changedByDeal(id);
        logs.audit("UPDATE", "OpportunityItems", id, null, Map.of("items", r.lines().size(), "total", total, "discount", biggest));
        return lines(id);
    }

    // ---- approval

    /** Deals waiting for a decision, for people who may decide. Not limited to the person's own team: a manager sees what has been sent to them. */
    @GetMapping("/approvals")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.APPROVE')")
    List<Map<String, Object>> waiting() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select o.id, o.title, coalesce(p.name, l.name) who, o.amount, o.discount_percent discountPercent, o.owner, o.stage,
                  (select count(*) from crm_opportunity_line x where x.opportunity_id = o.id) items
                from crm_opportunity o left join party p on p.id = o.party_id left join crm_lead l on l.id = o.lead_id
                where o.company_id = ? and o.tenant_id = ? and o.approval_status = 'PENDING' order by o.amount desc limit 200""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    @PostMapping("/opportunities/{id}/approve")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.APPROVE')")
    void approve(@PathVariable long id, @Valid @RequestBody Decision r) {
        decide(id, "APPROVED", r.note());
    }

    @PostMapping("/opportunities/{id}/reject")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.APPROVE')")
    void reject(@PathVariable long id, @Valid @RequestBody Decision r) {
        if (r.note() == null || r.note().isBlank()) {
            throw ApiException.bad("Say why the discount is refused, so the salesperson can fix it");
        }
        decide(id, "REJECTED", r.note());
    }

    private void decide(long id, String result, String note) {
        RequestContext c = RequestContext.get();
        Map<String, Object> d = jdbc.sql("select owner, approval_status from crm_opportunity where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (!"PENDING".equals(d.get("approval_status"))) {
            throw ApiException.bad("This deal is not waiting for approval");
        }
        if (d.get("owner") != null && c.email() != null && c.email().equalsIgnoreCase((String) d.get("owner"))) {
            throw ApiException.bad("Someone else has to approve your own deal");
        }
        jdbc.sql("update crm_opportunity set approval_status = ?, approval_by = ?, approval_at = utc_timestamp(6), approval_note = ? where id = ?")
                .params(Arrays.asList(result, c.actor(), note == null || note.isBlank() ? null : note.trim(), id)).update();
        jdbc.sql("insert into crm_note (tenant_id, company_id, opportunity_id, body, created_by, created_at) values (?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), id, ("APPROVED".equals(result) ? "Discount approved" : "Discount refused") + (note == null || note.isBlank() ? "" : ": " + note.trim()), c.actor())).update();
        logs.audit(result.equals("APPROVED") ? "APPROVE" : "REJECT", "OpportunityDiscount", id, null, Map.of("note", Objects.toString(note, "")));
    }

    private BigDecimal maxDiscount() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select max_discount from crm_setting where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(BigDecimal.class).optional().orElse(null);
    }

    private void deal(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from crm_opportunity where id = ? and company_id = ? and tenant_id = ?" + scope.extra("crm_opportunity")).params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }
}
