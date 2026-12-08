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
                       LocalDate expectedClose) {
    }

    record Activity(@NotBlank @Pattern(regexp = "CALL|MEETING|EMAIL|VISIT|TASK") String kind, @NotBlank @Size(max = 200) String subject,
                    @NotNull LocalDate dueDate, Long leadId, Long opportunityId, Long partyId) {
    }

    record Done(@Size(max = 500) String outcome) {
    }

    private final JdbcClient jdbc;
    private final PartyRepository parties;
    private final LogService logs;

    CrmController(JdbcClient jdbc, PartyRepository parties, LogService logs) {
        this.jdbc = jdbc;
        this.parties = parties;
        this.logs = logs;
    }

    @GetMapping("/leads")
    @PreAuthorize("hasAnyAuthority('CRM.LEAD.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.ACTIVITY.VIEW')")
    List<Map<String, Object>> leads() {
        return rows("""
                select id, name, contact, phone, email, source, status, owner, notes, party_id partyId, cast(created_at as date) createdOn
                from crm_lead where company_id = ? and tenant_id = ? order by id desc limit 2000""");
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
                          cast(o.expected_close as char) expectedClose, o.owner
                        from crm_opportunity o left join party p on p.id = o.party_id left join crm_lead l on l.id = o.lead_id
                        where o.company_id = ? and o.tenant_id = ? order by o.expected_close is null, o.expected_close, o.id desc limit 2000"""),
                "customers", rows("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name"),
                "stages", STAGES);
    }

    @PostMapping("/opportunities")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.CREATE')")
    void addOpportunity(@Valid @RequestBody Opportunity r) {
        check(r);
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into crm_opportunity (tenant_id, company_id, title, lead_id, party_id, stage, amount, probability, expected_close, owner, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.title().trim(), r.leadId(), r.partyId(), r.stage(), r.amount(), r.probability(), r.expectedClose(), c.actor())).update();
        logs.audit("CREATE", "Opportunity", r.title(), null, r);
    }

    @PutMapping("/opportunities/{id}")
    @PreAuthorize("hasAuthority('CRM.PIPELINE.EDIT')")
    void editOpportunity(@PathVariable long id, @Valid @RequestBody Opportunity r) {
        own("crm_opportunity", id);
        check(r);
        int probability = r.stage().equals("WON") ? 100 : r.stage().equals("LOST") ? 0 : r.probability();
        jdbc.sql("update crm_opportunity set title = ?, lead_id = ?, party_id = ?, stage = ?, amount = ?, probability = ?, expected_close = ?, "
                        + "closed_at = if(? in ('WON', 'LOST'), coalesce(closed_at, utc_timestamp(6)), null) where id = ?")
                .params(Arrays.asList(r.title().trim(), r.leadId(), r.partyId(), r.stage(), r.amount(), probability, r.expectedClose(), r.stage(), id)).update();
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
                where a.company_id = ? and a.tenant_id = ? order by a.done_at is not null, a.due_date, a.id limit 1000""");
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
    }

    @PostMapping("/activities/{id}/done")
    @PreAuthorize("hasAuthority('CRM.ACTIVITY.EDIT')")
    void done(@PathVariable long id, @Valid @RequestBody Done r) {
        own("crm_activity", id);
        jdbc.sql("update crm_activity set done_at = utc_timestamp(6), outcome = ? where id = ?").params(Arrays.asList(r.outcome(), id)).update();
    }

    private List<Map<String, Object>> rows(String sql) {
        RequestContext c = RequestContext.get();
        return jdbc.sql(sql).params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    private void own(String table, long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from " + table + " where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }
}
