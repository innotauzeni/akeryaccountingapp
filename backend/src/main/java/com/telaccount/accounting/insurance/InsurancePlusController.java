package com.telaccount.accounting.insurance;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.setup.SystemAccounts;
import com.telaccount.accounting.sms.SmsService;
import com.telaccount.accounting.storage.StorageService;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

/**
 * The life of a policy after it is written: accepting a quotation, changing cover part way, cancelling with a refund,
 * lapsing and reinstating, renewing with reminders, its documents and history; claims and the money that goes through the
 * broker for them; agents and their share; and the reports.
 */
@RestController
@RequestMapping("/api/insurance")
@Transactional
class InsurancePlusController {
    record Endorse(@NotNull LocalDate effective, @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal premium,
                   @PositiveOrZero BigDecimal sumInsured, @NotBlank @Size(max = 300) String change) {
    }

    record Cancel(@NotNull LocalDate effective, @NotBlank @Size(max = 300) String reason, boolean refund) {
    }

    record Renew(@NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal premium) {
    }

    record Remind(@NotEmpty @Size(max = 200) List<@NotNull Long> policyIds, boolean send) {
    }

    record SettingRequest(@NotNull @PositiveOrZero @Max(100) BigDecimal stampDutyPct, @NotNull @PositiveOrZero @Max(100) BigDecimal levyPct,
                          @NotNull @Min(1) @Max(365) Integer lapseDays, @Size(max = 2000) String note) {
    }

    record AgentRequest(@NotBlank @Size(max = 150) String name, @Size(max = 40) String phone, @NotNull @PositiveOrZero @Max(100) BigDecimal sharePct, Boolean active) {
    }

    record PayAgent(@NotNull Long accountId, @NotNull LocalDate date) {
    }

    record ClaimStatus(@NotBlank @Pattern(regexp = "OPEN|SUBMITTED|APPROVED|PAID|REJECTED") String status, @PositiveOrZero BigDecimal approved,
                       @Size(max = 60) String insurerRef, @NotBlank @Size(max = 500) String note) {
    }

    record ClaimMoney(@NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @NotNull Long accountId) {
    }

    private final JdbcClient jdbc;
    private final InsBilling billing;
    private final PostingService posting;
    private final JournalService journals;
    private final SystemAccounts accounts;
    private final StorageService storage;
    private final SmsService sms;
    private final EntityManager entities;
    private final LogService logs;

    InsurancePlusController(JdbcClient jdbc, InsBilling billing, PostingService posting, JournalService journals, SystemAccounts accounts,
                            StorageService storage, SmsService sms, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.billing = billing;
        this.posting = posting;
        this.journals = journals;
        this.accounts = accounts;
        this.storage = storage;
        this.sms = sms;
        this.entities = entities;
        this.logs = logs;
    }

    // ---- one policy

    @GetMapping("/policies/{id}/detail")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    Map<String, Object> detail(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        billing.policy(id);
        Map<String, Object> out = new LinkedHashMap<>();
        String select = """
                select p.id, p.number, p.status, p.client_id clientId, cu.name client, cu.phone clientPhone, cu.address clientAddress, i.name insurer, p.insurer_id insurerId,
                  p.class_code classCode, coalesce(l.name, p.class_code) className, p.insured, p.details, p.insurer_ref insurerRef, p.sum_insured sumInsured, p.premium, p.frequency, p.excess,
                  cast(p.start_on as char) startOn, cast(p.end_on as char) endOn, cast(p.next_premium_on as char) nextPremiumOn, p.quote_group quoteGroup, cast(p.quote_until as char) quoteUntil,
                  cast(p.cancelled_on as char) cancelledOn, p.cancel_reason cancelReason, g.name agent
                from ins_policy p join party cu on cu.id = p.client_id join ins_insurer i on i.id = p.insurer_id left join ins_agent g on g.id = p.agent_id
                  left join transport_list l on l.company_id = p.company_id and l.list_key = 'POLICY_CLASS' and l.code = p.class_code""";
        Map<String, Object> policy = jdbc.sql(select + " where p.id = ?").param(id).query().singleRow();
        out.put("policy", policy);
        out.put("levies", billing.levies((BigDecimal) policy.get("premium")));
        out.put("note", billing.settings().note());
        out.put("company", jdbc.sql("select name, coalesce(address, '') address, coalesce(phone, '') phone, coalesce(email, '') email from company where id = ?").param(c.companyId()).query().singleRow());
        out.put("quotes", policy.get("quoteGroup") == null ? List.of() : jdbc.sql(select + " where p.company_id = ? and p.quote_group = ? order by p.premium")
                .params(c.companyId(), policy.get("quoteGroup")).query().listOfRows());
        out.put("premiums", jdbc.sql("""
                        select m.id, cast(m.period_from as char) periodFrom, m.kind, m.premium, m.levies, m.commission, d.document_number number, d.status, d.total,
                          case when m.is_credit then 0 else d.total - d.settled end owing, m.remittance_id is not null remitted
                        from ins_premium m join trade_document d on d.id = m.invoice_id where m.policy_id = ? order by m.period_from desc, m.id desc""").param(id).query().listOfRows());
        out.put("claims", jdbc.sql("select id, number, status, claimed, approved, cast(incident_on as char) incidentOn, description from ins_claim where policy_id = ? order by id desc").param(id).query().listOfRows());
        out.put("files", jdbc.sql("select id, claim_id claimId, file_name fileName, note, uploaded_by uploadedBy from ins_file where policy_id = ? order by id").param(id).query().listOfRows());
        out.put("events", jdbc.sql("select kind, detail, actor, cast(at as char) at from ins_event where policy_id = ? order by id").param(id).query().listOfRows());
        return out;
    }

    /** The client picks one of the quotations: it becomes a policy and the others are set aside. */
    @PostMapping("/policies/{id}/accept")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    void accept(@PathVariable long id) {
        Map<String, Object> p = billing.policy(id);
        if (!"QUOTE".equals(p.get("status"))) {
            throw ApiException.bad("Only a quotation is accepted");
        }
        RequestContext c = RequestContext.get();
        jdbc.sql("update ins_policy set status = 'ACTIVE', next_premium_on = start_on, quote_until = null where id = ?").param(id).update();
        jdbc.sql("update ins_policy set status = 'DECLINED' where company_id = ? and quote_group = ? and id <> ? and status = 'QUOTE'").params(c.companyId(), p.get("quote_group"), id).update();
        billing.event(id, null, "ACCEPTED", null);
        logs.audit("ACCEPT", "Policy", id, null, null);
    }

    @PostMapping("/policies/{id}/endorse")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    Map<String, Object> endorse(@PathVariable long id, @Valid @RequestBody Endorse r) {
        Map<String, Object> p = billing.policy(id);
        requireActive(p);
        BigDecimal old = (BigDecimal) p.get("premium");
        BigDecimal adjustment = billing.unexpired(p, r.effective()).map(u -> r.premium().subtract(old).multiply(u.getKey()).setScale(2, RoundingMode.HALF_UP)).orElse(BigDecimal.ZERO);
        if (adjustment.signum() != 0) {
            billing.bill(p, r.effective(), adjustment.abs(), "ENDORSEMENT", adjustment.signum() < 0, "Endorsement from " + r.effective() + ", " + r.change() + ",");
        }
        jdbc.sql("update ins_policy set premium = ?, sum_insured = coalesce(?, sum_insured) where id = ?").params(Arrays.asList(r.premium(), r.sumInsured(), id)).update();
        billing.event(id, null, "ENDORSED", r.change() + " (premium " + old.setScale(2, RoundingMode.HALF_UP) + " to " + r.premium().setScale(2, RoundingMode.HALF_UP) + " from " + r.effective() + ")");
        logs.audit("ENDORSE", "Policy", id, null, r);
        return Map.of("adjustment", adjustment);
    }

    @PostMapping("/policies/{id}/cancel")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    Map<String, Object> cancel(@PathVariable long id, @Valid @RequestBody Cancel r) {
        Map<String, Object> p = billing.policy(id);
        if (List.of("CANCELLED", "DECLINED").contains((String) p.get("status"))) {
            throw ApiException.bad("Already cancelled");
        }
        BigDecimal refund = !r.refund() ? BigDecimal.ZERO : billing.unexpired(p, r.effective()).map(u -> u.getValue().multiply(u.getKey()).setScale(2, RoundingMode.HALF_UP)).orElse(BigDecimal.ZERO);
        if (refund.signum() > 0) {
            billing.bill(p, r.effective(), refund, "CANCELLATION", true, "Refund on cancellation from " + r.effective() + ",");
        }
        jdbc.sql("update ins_policy set status = 'CANCELLED', next_premium_on = null, cancelled_on = ?, cancel_reason = ? where id = ?").params(r.effective(), r.reason().trim(), id).update();
        billing.event(id, null, "CANCELLED", r.reason());
        logs.audit("CANCEL", "Policy", id, null, r);
        return Map.of("refund", refund);
    }

    /** Policies with a premium unpaid beyond the days of grace stop being billed and are marked lapsed. */
    @PostMapping("/lapse")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    Map<String, Object> lapse() {
        RequestContext c = RequestContext.get();
        List<Long> late = jdbc.sql("""
                        select p.id from ins_policy p where p.company_id = ? and p.tenant_id = ? and p.status = 'ACTIVE' and exists (
                          select 1 from ins_premium m join trade_document d on d.id = m.invoice_id
                          where m.policy_id = p.id and not m.is_credit and d.status = 'POSTED' and d.settled < d.total and d.due_date < curdate() - interval ? day)""")
                .params(c.companyId(), c.tenantId(), billing.settings().lapseDays()).query(Long.class).list();
        for (Long id : late) {
            jdbc.sql("update ins_policy set status = 'LAPSED' where id = ?").param(id).update();
            billing.event(id, null, "LAPSED", "Premium unpaid beyond the days of grace");
        }
        logs.audit("LAPSE", "Policies", c.companyId(), null, late.size());
        return Map.of("lapsed", late.size());
    }

    @PostMapping("/policies/{id}/reinstate")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    void reinstate(@PathVariable long id) {
        Map<String, Object> p = billing.policy(id);
        if (!"LAPSED".equals(p.get("status"))) {
            throw ApiException.bad("Only a lapsed policy is reinstated");
        }
        // billing starts again from today: nothing is charged for the time without cover
        LocalDate today = LocalDate.now(), ends = ((java.sql.Date) p.get("end_on")).toLocalDate();
        jdbc.sql("update ins_policy set status = 'ACTIVE', next_premium_on = ? where id = ?").params(Arrays.asList(today.isBefore(ends) ? today : null, id)).update();
        billing.event(id, null, "REINSTATED", null);
    }

    @PostMapping("/policies/{id}/renew")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    void renew(@PathVariable long id, @Valid @RequestBody Renew r) {
        Map<String, Object> p = billing.policy(id);
        if (List.of("CANCELLED", "DECLINED", "QUOTE").contains((String) p.get("status"))) {
            throw ApiException.bad("That policy cannot be renewed: write a new one");
        }
        LocalDate start = ((java.sql.Date) p.get("end_on")).toLocalDate();
        jdbc.sql("update ins_policy set start_on = ?, end_on = ?, premium = ?, next_premium_on = coalesce(next_premium_on, ?), status = 'ACTIVE' where id = ?")
                .params(start, start.plusYears(1), r.premium(), start, id).update();
        billing.event(id, null, "RENEWED", "To " + start.plusYears(1) + " at " + r.premium().setScale(2, RoundingMode.HALF_UP));
        logs.audit("RENEW", "Policy", id, null, r);
    }

    // ---- renewals

    @GetMapping("/renewals")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    List<Map<String, Object>> renewals(@RequestParam(defaultValue = "45") int days) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select p.id, p.number, cu.name client, cu.phone, i.name insurer, p.insured, p.premium, cast(p.end_on as char) endOn, datediff(p.end_on, curdate()) daysLeft,
                          (select cast(max(e.at) as char) from ins_event e where e.policy_id = p.id and e.kind = 'REMINDED') remindedAt
                        from ins_policy p join party cu on cu.id = p.client_id join ins_insurer i on i.id = p.insurer_id
                        where p.company_id = ? and p.tenant_id = ? and p.status = 'ACTIVE' and p.end_on <= curdate() + interval ? day order by p.end_on""")
                .params(c.companyId(), c.tenantId(), Math.min(365, Math.max(1, days))).query().listOfRows();
    }

    /** Shows the reminder for each policy, and sends it by SMS when asked. */
    @PostMapping("/renewals/remind")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    List<Map<String, Object>> remind(@Valid @RequestBody Remind r) {
        RequestContext c = RequestContext.get();
        String company = jdbc.sql("select name from company where id = ?").param(c.companyId()).query(String.class).single();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Long id : r.policyIds()) {
            Map<String, Object> p = billing.policy(id);
            Map<String, Object> client = jdbc.sql("select name, phone from party where id = ?").param(p.get("client_id")).query().singleRow();
            String end = String.valueOf(p.get("end_on"));
            String text = "Dear " + client.get("name") + ", your insurance " + p.get("number") + " (" + p.get("insured") + ") expires on " + end + ". Please renew to stay covered. " + company;
            String phone = SmsService.normalise((String) client.get("phone"), "263");
            String result = phone == null ? "no phone number" : "ready";
            if (r.send() && phone != null) {
                long sent = sms.queue(phone, text, "RENEWAL", "PARTY", ((Number) p.get("client_id")).longValue(), "RENEW:" + id + ":" + end + ":" + LocalDate.now());
                result = sent > 0 ? "sent" : "already sent today";
                billing.event(id, null, "REMINDED", "SMS to " + phone);
            }
            out.add(Map.of("policyId", id, "number", p.get("number"), "text", text, "result", result));
        }
        return out;
    }

    // ---- documents

    @PostMapping(value = "/policies/{id}/files", consumes = "multipart/form-data")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    void upload(@PathVariable long id, @RequestParam MultipartFile file, @RequestParam(required = false) Long claimId, @RequestParam(required = false) String note) throws IOException {
        RequestContext c = RequestContext.get();
        billing.policy(id);
        if (claimId != null && jdbc.sql("select count(*) from ins_claim where id = ? and policy_id = ?").params(claimId, id).query(Long.class).single() == 0) {
            throw ApiException.bad("That claim is not on this policy");
        }
        StorageService.Stored s = storage.save(file.getOriginalFilename(), file.getBytes(), "INSURE", "INS_POLICY", id);
        jdbc.sql("insert into ins_file (tenant_id, company_id, policy_id, claim_id, file_id, file_name, note, uploaded_by, uploaded_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), id, claimId, s.id(), s.fileName(), note == null || note.length() <= 200 ? note : note.substring(0, 200), c.actor())).update();
        billing.event(id, claimId, "FILE", s.fileName());
    }

    @GetMapping("/files/{fileId}/download")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    ResponseEntity<InputStreamResource> download(@PathVariable long fileId) {
        RequestContext c = RequestContext.get();
        long stored = jdbc.sql("select file_id from ins_file where id = ? and company_id = ? and tenant_id = ?").params(fileId, c.companyId(), c.tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        StorageService.Download d = storage.openAny(stored);
        logs.audit("EXPORT", "InsuranceFile", fileId, null, d.fileName());
        return ResponseEntity.ok().header("Content-Type", d.contentType()).header("Content-Length", String.valueOf(d.size()))
                .header("Content-Disposition", ContentDisposition.attachment().filename(d.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").body(new InputStreamResource(d.content()));
    }

    // ---- claims

    @GetMapping("/claims/board")
    @PreAuthorize("hasAuthority('INS.CLAIM.VIEW')")
    List<Map<String, Object>> board(@RequestParam(defaultValue = "") String status) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select k.id, k.number, k.status, k.policy_id policyId, p.number policy, cu.name client, i.name insurer, p.insured, k.description, k.claimed, k.approved, k.received,
                          k.paid_out paidOut, k.insurer_ref insurerRef, cast(k.incident_on as char) incidentOn, cast(k.reported_on as char) reportedOn, datediff(curdate(), k.reported_on) age
                        from ins_claim k join ins_policy p on p.id = k.policy_id join party cu on cu.id = p.client_id join ins_insurer i on i.id = p.insurer_id
                        where k.company_id = ? and k.tenant_id = ? and (? = '' or k.status = ?) order by field(k.status, 'OPEN', 'SUBMITTED', 'APPROVED', 'PAID', 'REJECTED'), k.id desc limit 500""")
                .params(c.companyId(), c.tenantId(), status, status).query().listOfRows();
    }

    @PostMapping("/claims/{id}/status")
    @PreAuthorize("hasAuthority('INS.CLAIM.EDIT')")
    void move(@PathVariable long id, @Valid @RequestBody ClaimStatus r) {
        Map<String, Object> k = claim(id);
        if (r.status().equals("APPROVED") && (r.approved() == null || r.approved().signum() <= 0)) {
            throw ApiException.bad("Say how much the insurer approved");
        }
        jdbc.sql("update ins_claim set status = ?, approved = coalesce(?, approved), insurer_ref = coalesce(?, insurer_ref), updated_at = utc_timestamp(6) where id = ?")
                .params(Arrays.asList(r.status(), r.approved(), r.insurerRef() == null || r.insurerRef().isBlank() ? null : r.insurerRef(), id)).update();
        billing.event(((Number) k.get("policy_id")).longValue(), id, r.status(), k.get("number") + ": " + r.note());
        logs.audit("CLAIM", "Claim", id, k.get("status"), r);
    }

    /** Money the insurer sends through the broker for a client is held, not earned. */
    @PostMapping("/claims/{id}/received")
    @PreAuthorize("hasAuthority('INS.CLAIM.EDIT')")
    void received(@PathVariable long id, @Valid @RequestBody ClaimMoney r) {
        Map<String, Object> k = claim(id);
        claimJournal(k, r, true);
        jdbc.sql("update ins_claim set received = received + ?, updated_at = utc_timestamp(6) where id = ?").params(r.amount(), id).update();
        billing.event(((Number) k.get("policy_id")).longValue(), id, "RECEIVED", k.get("number") + ": " + r.amount() + " from the insurer");
    }

    @PostMapping("/claims/{id}/paid")
    @PreAuthorize("hasAuthority('INS.CLAIM.EDIT')")
    void paid(@PathVariable long id, @Valid @RequestBody ClaimMoney r) {
        Map<String, Object> k = claim(id);
        BigDecimal held = ((BigDecimal) k.get("received")).subtract((BigDecimal) k.get("paid_out"));
        if (r.amount().compareTo(held) > 0) {
            throw ApiException.bad("Only " + held.setScale(2, RoundingMode.HALF_UP) + " is held for this claim");
        }
        claimJournal(k, r, false);
        jdbc.sql("update ins_claim set paid_out = paid_out + ?, paid = paid_out, status = 'PAID', updated_at = utc_timestamp(6) where id = ?").params(r.amount(), id).update();
        billing.event(((Number) k.get("policy_id")).longValue(), id, "PAID", k.get("number") + ": " + r.amount() + " paid to the client");
    }

    // ---- agents

    @GetMapping("/agents")
    @PreAuthorize("hasAuthority('INS.AGENT.VIEW')")
    PageResult<Map<String, Object>> agents(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        return Listing.inMemory(jdbc.sql("select id, name, phone, share_pct sharePct, active from ins_agent where company_id = ? and tenant_id = ? order by name")
                .params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> r.get("name") + " " + r.get("phone"));
    }

    @PostMapping("/agents")
    @PreAuthorize("hasAuthority('INS.AGENT.CREATE')")
    void addAgent(@Valid @RequestBody AgentRequest r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from ins_agent where company_id = ? and name = ?").params(c.companyId(), r.name().trim()).query(Long.class).single() > 0) {
            throw ApiException.bad("That agent is already there");
        }
        jdbc.sql("insert into ins_agent (tenant_id, company_id, name, phone, share_pct, active) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.phone(), r.sharePct(), !Boolean.FALSE.equals(r.active()))).update();
    }

    @PutMapping("/agents/{id}")
    @PreAuthorize("hasAuthority('INS.AGENT.EDIT')")
    void editAgent(@PathVariable long id, @Valid @RequestBody AgentRequest r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update ins_agent set name = ?, phone = ?, share_pct = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), r.phone(), r.sharePct(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
    }

    /** What agents have earned on premiums the clients have paid, and have not yet been given. */
    @GetMapping("/agents/due")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    List<Map<String, Object>> agentsDue() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select g.id agentId, g.name agent, count(*) entries, sum(m.agent_share) amount from ins_premium m
                        join ins_policy p on p.id = m.policy_id join ins_agent g on g.id = p.agent_id join trade_document d on d.id = m.invoice_id
                        where p.company_id = ? and p.tenant_id = ? and m.agent_payment_id is null and m.agent_share <> 0 and d.status = 'POSTED' and (m.is_credit or d.settled >= d.total)
                        group by g.id, g.name order by g.name""").params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    @PostMapping("/agents/{id}/pay")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    Map<String, Object> payAgent(@PathVariable long id, @Valid @RequestBody PayAgent r) {
        RequestContext c = RequestContext.get();
        moneyAccount(r.accountId());
        List<Map<String, Object>> rows = jdbc.sql("""
                        select m.id, m.agent_share share from ins_premium m join ins_policy p on p.id = m.policy_id join trade_document d on d.id = m.invoice_id
                        where p.company_id = ? and p.tenant_id = ? and p.agent_id = ? and m.agent_payment_id is null and m.agent_share <> 0 and d.status = 'POSTED' and (m.is_credit or d.settled >= d.total) for update""")
                .params(c.companyId(), c.tenantId(), id).query().listOfRows();
        BigDecimal total = rows.stream().map(x -> (BigDecimal) x.get("share")).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.signum() <= 0) {
            throw ApiException.bad("Nothing is due to that agent");
        }
        accounts.ensureFor("INS_AGENT_COMMISSION");
        String text = "Commission to agent " + jdbc.sql("select name from ins_agent where id = ? and company_id = ?").params(id, c.companyId()).query(String.class).single();
        BigDecimal none = BigDecimal.ZERO;
        long journal = journals.postSystem("CASH", c.branchId(), r.date(), baseCurrency(), BigDecimal.ONE, text, "Agent commission", List.of(
                new SystemLine(posting.account("INS_AGENT_COMMISSION"), text, total, none, total, none),
                new SystemLine(r.accountId(), text, none, total, none, total))).getId();
        entities.flush();
        jdbc.sql("insert into ins_agent_payment (tenant_id, company_id, agent_id, paid_on, amount, journal_id) values (?, ?, ?, ?, ?, ?)")
                .params(c.tenantId(), c.companyId(), id, r.date(), total, journal).update();
        long payment = jdbc.sql("select max(id) from ins_agent_payment where company_id = ? and agent_id = ?").params(c.companyId(), id).query(Long.class).single();
        for (Map<String, Object> x : rows) {
            jdbc.sql("update ins_premium set agent_payment_id = ? where id = ?").params(payment, x.get("id")).update();
        }
        logs.audit("PAY", "Agent", id, null, total);
        return Map.of("amount", total);
    }

    // ---- reports

    /** The premiums behind what is owed to an insurer: the schedule sent with the payment. */
    @GetMapping("/bordereau")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    List<Map<String, Object>> bordereau(@RequestParam long insurerId, @RequestParam(required = false) Long remittanceId) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select p.number policy, p.insurer_ref insurerRef, cu.name client, p.insured, cast(m.period_from as char) periodFrom, m.kind, m.premium, m.levies, m.commission,
                          m.premium + m.levies - m.commission net
                        from ins_premium m join ins_policy p on p.id = m.policy_id join party cu on cu.id = p.client_id join trade_document d on d.id = m.invoice_id
                        where p.company_id = ? and p.tenant_id = ? and p.insurer_id = ? and d.status = 'POSTED'
                          and (? is null and m.remittance_id is null and (m.is_credit or d.settled >= d.total) or m.remittance_id = ?)
                        order by p.number, m.period_from""").params(Arrays.asList(c.companyId(), c.tenantId(), insurerId, remittanceId, remittanceId)).query().listOfRows();
    }

    @GetMapping("/report")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    Map<String, Object> report(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        if (to.isBefore(from) || from.plusYears(2).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to two years");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("byInsurer", production("i.name", from, to));
        out.put("byClass", production("p.class_code", from, to));
        out.put("byAgent", production("coalesce(g.name, 'Direct')", from, to));
        out.put("ageing", jdbc.sql("""
                        select case when datediff(curdate(), d.due_date) <= 30 then '0 to 30 days' when datediff(curdate(), d.due_date) <= 60 then '31 to 60 days'
                          when datediff(curdate(), d.due_date) <= 90 then '61 to 90 days' else 'Over 90 days' end band, sum(d.total - d.settled) amount
                        from ins_premium m join ins_policy p on p.id = m.policy_id join trade_document d on d.id = m.invoice_id
                        where p.company_id = ? and p.tenant_id = ? and not m.is_credit and d.status = 'POSTED' and d.total > d.settled group by band order by min(datediff(curdate(), d.due_date))""")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("claims", jdbc.sql("""
                        select i.name insurer, count(*) claims, coalesce(sum(k.claimed), 0) claimed, coalesce(sum(k.approved), 0) approved, sum(k.status = 'REJECTED') rejected,
                          coalesce((select sum(m.premium) from ins_premium m join ins_policy p2 on p2.id = m.policy_id where p2.insurer_id = i.id and m.period_from between ? and ?), 0) premium
                        from ins_claim k join ins_policy p on p.id = k.policy_id join ins_insurer i on i.id = p.insurer_id
                        where k.company_id = ? and k.tenant_id = ? and k.reported_on between ? and ? group by i.id, i.name order by i.name""")
                .params(from, to, c.companyId(), c.tenantId(), from, to).query().listOfRows());
        return out;
    }

    private List<Map<String, Object>> production(String by, LocalDate from, LocalDate to) {
        RequestContext c = RequestContext.get();
        // "by" is one of three fixed expressions chosen above, never anything a user sends
        return jdbc.sql("select " + by + " name, count(distinct p.id) policies, sum(m.premium) premium, sum(m.commission) commission, sum(m.agent_share) agentShare "
                        + "from ins_premium m join ins_policy p on p.id = m.policy_id join ins_insurer i on i.id = p.insurer_id left join ins_agent g on g.id = p.agent_id "
                        + "where p.company_id = ? and p.tenant_id = ? and m.period_from between ? and ? group by " + by + " order by sum(m.premium) desc")
                .params(c.companyId(), c.tenantId(), from, to).query().listOfRows();
    }

    // ---- settings

    @GetMapping("/settings")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    InsBilling.Settings settings() {
        return billing.settings();
    }

    @PutMapping("/settings")
    @PreAuthorize("hasAuthority('INS.INSURER.EDIT')")
    void saveSettings(@Valid @RequestBody SettingRequest r) {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into ins_setting (company_id, tenant_id, stamp_duty_pct, levy_pct, lapse_days, note) values (?, ?, ?, ?, ?, ?) "
                        + "on duplicate key update stamp_duty_pct = values(stamp_duty_pct), levy_pct = values(levy_pct), lapse_days = values(lapse_days), note = values(note)")
                .params(Arrays.asList(c.companyId(), c.tenantId(), r.stampDutyPct(), r.levyPct(), r.lapseDays(), r.note())).update();
        logs.audit("SAVE", "InsuranceSettings", c.companyId(), null, r);
    }

    // ---- helpers

    private Map<String, Object> claim(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select * from ins_claim where id = ? and company_id = ? and tenant_id = ? for update").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private void claimJournal(Map<String, Object> k, ClaimMoney r, boolean in) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first");
        }
        moneyAccount(r.accountId());
        accounts.ensureFor("INS_CLAIMS_HELD");
        long held = posting.account("INS_CLAIMS_HELD");
        String text = (in ? "Claim money received, " : "Claim paid to client, ") + k.get("number");
        BigDecimal none = BigDecimal.ZERO;
        journals.postSystem("CASH", c.branchId(), LocalDate.now(), baseCurrency(), BigDecimal.ONE, text, (String) k.get("number"), List.of(
                new SystemLine(in ? r.accountId() : held, text, r.amount(), none, r.amount(), none),
                new SystemLine(in ? held : r.accountId(), text, none, r.amount(), none, r.amount())));
        entities.flush();
    }

    private void moneyAccount(long account) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active")
                .params(account, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the bank or cash account");
        }
    }

    private static void requireActive(Map<String, Object> p) {
        if (!"ACTIVE".equals(p.get("status"))) {
            throw ApiException.bad("Only an active policy can be changed");
        }
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }
}
