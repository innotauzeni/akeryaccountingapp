package com.telaccount.accounting.crm;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.domain.Party;
import com.telaccount.accounting.trade.infrastructure.PartyRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Leads, the opportunities in the pipeline, and the follow-ups on them. Nothing here touches the books. */
@RestController
@RequestMapping("/api/crm")
@Transactional
class CrmController {
    static final List<String> LEAD_STATUSES = List.of("NEW", "CONTACTED", "QUALIFIED", "LOST", "CONVERTED");
    static final List<String> STAGES = List.of("PROSPECT", "PROPOSAL", "NEGOTIATION", "WON", "LOST");

    record Lead(@NotBlank @Size(max = 150) String name, @Size(max = 150) String contact, @Size(max = 60) String phone,
                @Email @Size(max = 190) String email, @Size(max = 60) String source, String status, @Size(max = 1000) String notes) {
    }

    record Opportunity(@NotBlank @Size(max = 150) String title, Long leadId, Long partyId, @NotBlank String stage,
                       @NotNull @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal amount, @Min(0) @Max(100) int probability,
                       LocalDate expectedClose, @Size(max = 200) String lostReason, @Size(max = 200) String nextStep) {
    }

    record Activity(@NotBlank @Pattern(regexp = "CALL|MEETING|EMAIL|VISIT|TASK") String kind, @NotBlank @Size(max = 200) String subject,
                    @NotNull LocalDate dueDate, Long leadId, Long opportunityId, Long partyId) {
    }

    record Done(@Size(max = 500) String outcome) {
    }

    private final JdbcClient jdbc;
    private final PartyRepository parties;
    private final LogService logs;
    private final LeadScoring scoring;
    private final CrmScope scope;

    CrmController(JdbcClient jdbc, PartyRepository parties, LogService logs, LeadScoring scoring, CrmScope scope) {
        this.scope = scope;
        this.scoring = scoring;
        this.jdbc = jdbc;
        this.parties = parties;
        this.logs = logs;
    }

    @GetMapping("/leads")
    @PreAuthorize("hasAnyAuthority('CRM.LEAD.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.ACTIVITY.VIEW')")
    List<Map<String, Object>> leads() {
        return scoring.scored();
    }

    /** One page of leads, searched, filtered and ordered in the database, so a company with tens of thousands of leads is as quick as one with a hundred. */
    @GetMapping("/leads/page")
    @PreAuthorize("hasAnyAuthority('CRM.LEAD.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.ACTIVITY.VIEW')")
    LeadScoring.Page leadPage(@RequestParam(required = false) String q, @RequestParam(required = false) String status, @RequestParam(required = false) String grade,
                              @RequestParam(required = false) String owner, @RequestParam(defaultValue = "score") String sort,
                              @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return scoring.page(q, status, grade, owner, sort, page, size);
    }

    @PostMapping("/leads")
    @PreAuthorize("hasAuthority('CRM.LEAD.CREATE')")
    void addLead(@Valid @RequestBody Lead r) {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into crm_lead (tenant_id, company_id, name, contact, phone, email, source, owner, status, notes, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.contact(), r.phone(), r.email(), r.source(), c.actor(), r.notes())).update();
        logs.audit("CREATE", "Lead", r.name(), null, r);
    }

    @PutMapping("/leads/{id}")
    @PreAuthorize("hasAuthority('CRM.LEAD.EDIT')")
    void editLead(@PathVariable long id, @Valid @RequestBody Lead r) {
        own("crm_lead", id);
        String status = r.status() != null && LEAD_STATUSES.contains(r.status()) && !r.status().equals("CONVERTED") ? r.status() : null;
        jdbc.sql("update crm_lead set name = ?, contact = ?, phone = ?, email = ?, source = ?, notes = ?, "
                        + "status = if(status = 'CONVERTED', status, coalesce(?, status)) where id = ?")
                .params(Arrays.asList(r.name().trim(), r.contact(), r.phone(), r.email(), r.source(), r.notes(), status, id)).update();
        scoring.changed(id);
    }

    /** The lead becomes a customer, and its opportunities and follow-ups go with it. */
    @PostMapping("/leads/{id}/convert")
    @PreAuthorize("hasAuthority('CRM.LEAD.EDIT') and hasAuthority('AR.CUSTOMER.CREATE')")
    Map<String, Long> convert(@PathVariable long id) {
        own("crm_lead", id);
        record Found(String name, String phone, String email, Long partyId) {
        }
        Found lead = jdbc.sql("select name, phone, email, party_id from crm_lead where id = ? for update").param(id).query(Found.class).single();
        if (lead.partyId() != null) {
            throw ApiException.bad("This lead is already a customer");
        }
        Party party = new Party();
        party.setCompanyId(RequestContext.get().companyId());
        party.setKind("CUSTOMER");
        party.setCode("L" + id);
        party.setName(lead.name());
        party.setPhone(lead.phone());
        party.setEmail(lead.email());
        parties.saveAndFlush(party);
        jdbc.sql("update crm_lead set party_id = ?, status = 'CONVERTED' where id = ?").params(party.getId(), id).update();
        scoring.changed(id);
        jdbc.sql("update crm_opportunity set party_id = ? where lead_id = ?").params(party.getId(), id).update();
        jdbc.sql("update crm_activity set party_id = ? where lead_id = ?").params(party.getId(), id).update();
        logs.audit("CONVERT", "Lead", id, null, Map.of("customer", party.getId()));
        return Map.of("customerId", party.getId());
    }

    @GetMapping("/opportunities")
    @PreAuthorize("hasAnyAuthority('CRM.PIPELINE.VIEW', 'CRM.ACTIVITY.VIEW')")
    Map<String, Object> opportunities() {
        return Map.of("opportunities", rows("""
                        select o.id, o.title, o.lead_id leadId, o.party_id partyId, coalesce(p.name, l.name) who, o.stage, o.amount, o.probability,
                          cast(o.expected_close as char) expectedClose, o.owner, o.lost_reason lostReason, o.next_step nextStep, o.quotation_id quotationId,
                          o.discount_percent discountPercent, o.approval_status approvalStatus, (select count(*) from crm_opportunity_line z where z.opportunity_id = o.id) lineCount,
                          (select q.order_number from sales_order q where q.id = o.quotation_id) quotationNumber,
                          datediff(utc_date(), cast(o.created_at as date)) ageDays,
                          datediff(utc_date(), cast(greatest(o.created_at,
                            coalesce((select max(h.changed_at) from crm_stage_history h where h.opportunity_id = o.id), o.created_at),
                            coalesce((select max(a.done_at) from crm_activity a where a.opportunity_id = o.id), o.created_at),
                            coalesce((select max(n.created_at) from crm_note n where n.opportunity_id = o.id), o.created_at)) as date)) idleDays
                        from crm_opportunity o left join party p on p.id = o.party_id left join crm_lead l on l.id = o.lead_id
                        where o.company_id = ? and o.tenant_id = ? and (o.closed_at is null or o.closed_at >= utc_timestamp(6) - interval 90 day) /*scope*/ order by o.expected_close is null, o.expected_close, o.id desc limit 3000""".replace("/*scope*/", scope.and("o.owner"))),
                "customers", rows("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name"),
                "stages", STAGES);
    }

    @PostMapping("/opportunities")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.CREATE')")
    void addOpportunity(@Valid @RequestBody Opportunity r) {
        check(r);
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into crm_opportunity (tenant_id, company_id, title, lead_id, party_id, stage, amount, probability, expected_close, owner, next_step, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.title().trim(), r.leadId(), r.partyId(), r.stage(), r.amount(), r.probability(), r.expectedClose(), c.actor(), blank(r.nextStep()))).update();
        long id = jdbc.sql("select last_insert_id()").query(Long.class).single();
        history(id, null, r.stage());
        if (r.leadId() != null) {
            scoring.changed(r.leadId());
        }
        logs.audit("CREATE", "Opportunity", r.title(), null, r);
    }

    @PutMapping("/opportunities/{id}")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.EDIT')")
    void editOpportunity(@PathVariable long id, @Valid @RequestBody Opportunity r) {
        own("crm_opportunity", id);
        check(r);
        int probability = r.stage().equals("WON") ? 100 : r.stage().equals("LOST") ? 0 : r.probability();
        String before = jdbc.sql("select stage from crm_opportunity where id = ?").param(id).query(String.class).single();
        String approval = jdbc.sql("select approval_status from crm_opportunity where id = ?").param(id).query(String.class).optional().orElse(null);
        if (r.stage().equals("WON") && approval != null && !approval.equals("APPROVED")) {
            throw ApiException.bad(approval.equals("PENDING") ? "The discount on this deal is waiting for a manager's approval" : "The discount on this deal was refused. Change the items or ask again");
        }
        jdbc.sql("update crm_opportunity set title = ?, lead_id = ?, party_id = ?, stage = ?, amount = if((select count(*) from crm_opportunity_line z where z.opportunity_id = ?) > 0, amount, ?), probability = ?, expected_close = ?, "
                        + "lost_reason = if(? = 'LOST', ?, null), next_step = ?, closed_at = if(? in ('WON', 'LOST'), coalesce(closed_at, utc_timestamp(6)), null) where id = ?")
                .params(Arrays.asList(r.title().trim(), r.leadId(), r.partyId(), r.stage(), id, r.amount(), probability, r.expectedClose(),
                        r.stage(), blank(r.lostReason()), blank(r.nextStep()), r.stage(), id)).update();
        scoring.changedByDeal(id);
        if (!before.equals(r.stage())) {
            history(id, before, r.stage());
        }
    }

    private void check(Opportunity r) {
        if (!STAGES.contains(r.stage()) || r.leadId() == null && r.partyId() == null) {
            throw ApiException.bad("Choose a stage, and the lead or customer it is for");
        }
        if (r.leadId() != null) {
            own("crm_lead", r.leadId());
        }
        if (r.partyId() != null) {
            own("party", r.partyId());
        }
    }

    @GetMapping("/activities")
    @PreAuthorize("hasAuthority('CRM.ACTIVITY.VIEW')")
    List<Map<String, Object>> activities() {
        return rows("""
                select a.id, a.kind, a.subject, cast(a.due_date as char) dueDate, a.done_at is not null done, a.outcome, a.owner,
                  coalesce(o.title, p.name, l.name) about
                from crm_activity a left join crm_lead l on l.id = a.lead_id left join crm_opportunity o on o.id = a.opportunity_id
                  left join party p on p.id = a.party_id
                where a.company_id = ? and a.tenant_id = ? /*scope*/ order by a.done_at is not null, a.due_date, a.id limit 1000""".replace("/*scope*/", scope.activities("a")));
    }

    @PostMapping("/activities")
    @PreAuthorize("hasAuthority('CRM.ACTIVITY.CREATE')")
    void addActivity(@Valid @RequestBody Activity r) {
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
        jdbc.sql("insert into crm_activity (tenant_id, company_id, kind, subject, due_date, owner, lead_id, opportunity_id, party_id, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.kind(), r.subject().trim(), r.dueDate(), c.actor(), r.leadId(), r.opportunityId(), r.partyId())).update();
        if (r.leadId() != null) {
            scoring.changed(r.leadId());
        }
        if (r.opportunityId() != null) {
            scoring.changedByDeal(r.opportunityId());
        }
    }

    @PostMapping("/activities/{id}/done")
    @PreAuthorize("hasAuthority('CRM.ACTIVITY.EDIT')")
    void done(@PathVariable long id, @Valid @RequestBody Done r) {
        own("crm_activity", id);
        jdbc.sql("update crm_activity set done_at = utc_timestamp(6), outcome = ? where id = ?").params(Arrays.asList(r.outcome(), id)).update();
        scoring.changedByActivity(id);
    }

    private void history(long opportunityId, String from, String to) {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into crm_stage_history (tenant_id, company_id, opportunity_id, from_stage, to_stage, changed_by, changed_at) values (?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), opportunityId, from, to, c.actor())).update();
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private List<Map<String, Object>> rows(String sql) {
        RequestContext c = RequestContext.get();
        return jdbc.sql(sql).params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    private void own(String table, long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from " + table + " where id = ? and company_id = ? and tenant_id = ?" + scope.extra(table))
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }
}
