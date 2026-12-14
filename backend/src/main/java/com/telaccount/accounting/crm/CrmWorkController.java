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

import java.util.*;

/**
 * The day-to-day working of the CRM: notes, one timeline for any lead, deal or customer, the customer's account at a glance, who owns what,
 * checking for duplicates before adding someone twice, loading many leads at once, and linking a deal to its quotation.
 * Nothing here touches the books.
 */
@RestController
@RequestMapping("/api/crm")
@Transactional
class CrmWorkController {
    record Note(Long leadId, Long opportunityId, Long partyId, @NotBlank @Size(max = 2000) String body) {
    }

    record Owner(@NotBlank @Size(max = 190) String email) {
    }

    record Row(@Size(max = 150) String name, @Size(max = 150) String contact, @Size(max = 60) String phone, @Size(max = 190) String email,
               @Size(max = 60) String source, @Size(max = 1000) String notes) {
    }

    record Import(@NotEmpty @Size(max = 1000) List<@Valid Row> rows) {
    }

    record Quotation(@NotNull Long quotationId) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final CrmFacts facts;
    private final CrmScope scope;

    CrmWorkController(JdbcClient jdbc, LogService logs, CrmFacts facts, CrmScope scope) {
        this.scope = scope;
        this.facts = facts;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    // ---- notes and the timeline

    @PostMapping("/notes")
    @PreAuthorize("hasAnyAuthority('CRM.LEAD.EDIT', 'CRM.PIPELINE.EDIT', 'CRM.ACTIVITY.CREATE')")
    void addNote(@Valid @RequestBody Note r) {
        int subjects = (r.leadId() != null ? 1 : 0) + (r.opportunityId() != null ? 1 : 0) + (r.partyId() != null ? 1 : 0);
        if (subjects != 1) {
            throw ApiException.bad("A note is about one lead, one deal or one customer");
        }
        if (r.leadId() != null) {
            own("crm_lead", r.leadId());
        }
        if (r.opportunityId() != null) {
            own("crm_opportunity", r.opportunityId());
        }
        if (r.partyId() != null) {
            own("party", r.partyId());
        }
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into crm_note (tenant_id, company_id, lead_id, opportunity_id, party_id, body, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.leadId(), r.opportunityId(), r.partyId(), r.body().trim(), c.actor())).update();
    }

    /** Everything that has happened to a lead, a deal or a customer, newest first. kind is lead, deal or customer. */
    @GetMapping("/timeline/{kind:lead|deal|customer}/{id}")
    @PreAuthorize("hasAnyAuthority('CRM.LEAD.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.ACTIVITY.VIEW')")
    List<Map<String, Object>> timeline(@PathVariable String kind, @PathVariable long id) {
        if (kind.equals("customer")) {
            own("party", id);
            scope.requireCustomer(id);
        } else {
            own(table(kind), id);
        }
        return facts.timeline(kind, id);
    }

    /** A customer at a glance: what they have been invoiced, what they owe, and where the sales effort stands. */
    @GetMapping("/customers/{id}/overview")
    @PreAuthorize("hasAnyAuthority('CRM.LEAD.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.ACTIVITY.VIEW')")
    Map<String, Object> customer(@PathVariable long id) {
        own("party", id);
        scope.requireCustomer(id);
        RequestContext c = RequestContext.get();
        Map<String, Object> party = jdbc.sql("select id, code, name, phone, email, contact_name contactName, city, industry from party where id = ?").param(id).query().singleRow();
        Map<String, Object> money = jdbc.sql("""
                select count(*) invoices, coalesce(sum(base_total), 0) invoiced, coalesce(sum(base_total - base_settled), 0) owed,
                  cast(max(document_date) as char) lastInvoice
                from trade_document where party_id = ? and company_id = ? and tenant_id = ? and document_type = 'SALES_INVOICE' and status = 'POSTED' and not is_deleted""")
                .params(id, c.companyId(), c.tenantId()).query().singleRow();
        Map<String, Object> deals = jdbc.sql("""
                select count(*) openDeals, coalesce(sum(amount), 0) openValue from crm_opportunity
                where party_id = ? and company_id = ? and tenant_id = ? and stage not in ('WON', 'LOST')""")
                .params(id, c.companyId(), c.tenantId()).query().singleRow();
        return Map.of("customer", party, "account", money, "deals", deals);
    }

    // ---- who owns what

    /** The people who can be given a lead or a deal. */
    @GetMapping("/owners")
    @PreAuthorize("hasAnyAuthority('CRM.LEAD.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.ACTIVITY.VIEW')")
    List<Map<String, Object>> owners() {
        return jdbc.sql("select email, full_name name from app_user where tenant_id = ? and active and not is_deleted and system_owner = 0 order by full_name")
                .param(RequestContext.get().tenantId()).query().listOfRows();
    }

    @PutMapping("/leads/{id}/owner")
    @PreAuthorize("hasAuthority('CRM.LEAD.EDIT')")
    void giveLead(@PathVariable long id, @Valid @RequestBody Owner r) {
        own("crm_lead", id);
        jdbc.sql("update crm_lead set owner = ? where id = ?").params(person(r.email()), id).update();
        logs.audit("REASSIGN", "Lead", id, null, r);
    }

    @PutMapping("/opportunities/{id}/owner")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.EDIT')")
    void giveDeal(@PathVariable long id, @Valid @RequestBody Owner r) {
        own("crm_opportunity", id);
        jdbc.sql("update crm_opportunity set owner = ? where id = ?").params(person(r.email()), id).update();
        logs.audit("REASSIGN", "Opportunity", id, null, r);
    }

    private String person(String email) {
        return jdbc.sql("select email from app_user where tenant_id = ? and lower(email) = lower(?) and active and not is_deleted and system_owner = 0")
                .params(RequestContext.get().tenantId(), email.trim()).query(String.class).optional().orElseThrow(() -> ApiException.bad("Choose one of your own users"));
    }

    // ---- duplicates and bulk loading

    /** Leads and customers that look like the same person: the same phone (last 9 digits), the same email, or the same name. */
    @GetMapping("/duplicates")
    @PreAuthorize("hasAnyAuthority('CRM.LEAD.CREATE', 'CRM.LEAD.VIEW')")
    List<Map<String, Object>> duplicates(@RequestParam(required = false) String name, @RequestParam(required = false) String phone,
                                         @RequestParam(required = false) String email) {
        return similar(name, phone, email);
    }

    private List<Map<String, Object>> similar(String name, String phone, String email) {
        String digits = tail(phone), mail = email == null ? "" : email.trim().toLowerCase(Locale.ROOT), nm = name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
        if (digits.isEmpty() && mail.isEmpty() && nm.isEmpty()) {
            return List.of();
        }
        RequestContext c = RequestContext.get();
        String phoneOf = "right(regexp_replace(%s, '[^0-9]', ''), 9)";
        return jdbc.sql("select * from (select 'LEAD' kind, l.id, l.name, l.phone, l.email, l.status, l.owner from crm_lead l where l.company_id = :company and l.tenant_id = :tenant "
                        + "and ((:digits <> '' and l.phone is not null and " + phoneOf.formatted("l.phone") + " = :digits) or (:mail <> '' and lower(l.email) = :mail) or (:nm <> '' and lower(l.name) = :nm)) "
                        + "union all select 'CUSTOMER', p.id, p.name, p.phone, p.email, if(p.active, 'ACTIVE', 'INACTIVE'), null from party p where p.company_id = :company and p.tenant_id = :tenant "
                        + "and p.kind = 'CUSTOMER' and not p.is_deleted and ((:digits <> '' and p.phone is not null and " + phoneOf.formatted("p.phone") + " = :digits) "
                        + "or (:mail <> '' and lower(p.email) = :mail) or (:nm <> '' and lower(p.name) = :nm))) t limit 10")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("digits", digits).param("mail", mail).param("nm", nm).query().listOfRows().stream().map(row -> {
                    Map<String, Object> m = new LinkedHashMap<>(row);
                    boolean mine = !"LEAD".equals(m.get("kind")) || scope.sees((String) m.get("owner"));
                    m.put("mine", mine);
                    if (!mine) {
                        m.put("id", null);
                        m.put("phone", null);
                        m.put("email", null);
                    }
                    return m;
                }).toList();
    }

    private static String tail(String phone) {
        String digits = phone == null ? "" : phone.replaceAll("[^0-9]", "");
        return digits.length() < 7 ? "" : digits.substring(Math.max(0, digits.length() - 9));
    }

    /** Adds many leads. A row with no name, a bad email, or someone already known is skipped and reported; the rest are added. */
    @PostMapping("/leads/import")
    @PreAuthorize("hasAuthority('CRM.LEAD.CREATE')")
    Map<String, Object> importLeads(@Valid @RequestBody Import r) {
        RequestContext c = RequestContext.get();
        int added = 0;
        List<Map<String, Object>> skipped = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int line = 0;
        for (Row row : r.rows()) {
            line++;
            String reason = null;
            String name = row.name() == null ? "" : row.name().trim();
            String email = row.email() == null || row.email().isBlank() ? null : row.email().trim();
            if (name.isEmpty()) {
                reason = "No name";
            } else if (email != null && !email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
                reason = "The email address is not valid";
            } else {
                String key = tail(row.phone()) + "|" + (email == null ? "" : email.toLowerCase(Locale.ROOT)) + "|" + name.toLowerCase(Locale.ROOT);
                if (!seen.add(key) || !similar(name, row.phone(), email).isEmpty()) {
                    reason = "Already a lead or customer";
                }
            }
            if (reason != null) {
                skipped.add(Map.of("row", line, "name", name, "reason", reason));
                continue;
            }
            jdbc.sql("insert into crm_lead (tenant_id, company_id, name, contact, phone, email, source, owner, status, notes, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), name, row.contact(), row.phone(), email, row.source(), c.actor(), row.notes())).update();
            added++;
        }
        logs.audit("IMPORT", "Lead", added + " leads", null, Map.of("added", added, "skipped", skipped.size()));
        return Map.of("added", added, "skipped", skipped);
    }

    // ---- quotations

    /** Remembers which quotation (made on the Quotations screen) belongs to a deal. */
    @PutMapping("/opportunities/{id}/quotation")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.EDIT')")
    void quotation(@PathVariable long id, @Valid @RequestBody Quotation r) {
        own("crm_opportunity", id);
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from sales_order where id = ? and company_id = ? and tenant_id = ? and kind = 'QUOTE'")
                .params(r.quotationId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("That quotation was not found");
        }
        String approval = jdbc.sql("select approval_status from crm_opportunity where id = ?").param(id).query(String.class).optional().orElse(null);
        if (approval != null && !approval.equals("APPROVED")) {
            throw ApiException.bad("The discount on this deal needs a manager's approval before it is quoted");
        }
        jdbc.sql("update crm_opportunity set quotation_id = ? where id = ?").params(r.quotationId(), id).update();
    }

    private static String table(String kind) {
        return switch (kind) {
            case "lead" -> "crm_lead";
            case "deal" -> "crm_opportunity";
            default -> "party";
        };
    }

    private void own(String table, long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from " + table + " where id = ? and company_id = ? and tenant_id = ?" + scope.extra(table))
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }
}
