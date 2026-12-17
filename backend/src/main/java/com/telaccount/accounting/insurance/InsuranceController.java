package com.telaccount.accounting.insurance;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.setup.SystemAccounts;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.TradeDocument;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * An insurance broker or agent's work: insurers' policies sold to clients, premiums billed as they fall due, the commission
 * kept as income and the rest owed to the insurer until paid over, renewals and claims. Money is in the company's base
 * currency. It is not for an underwriter: there is no reserving or reinsurance.
 */
@RestController
@RequestMapping("/api/insurance")
@Transactional
class InsuranceController {
    record InsurerRequest(@NotBlank @Size(max = 150) String name, @NotNull @PositiveOrZero @Max(100) BigDecimal commissionPct, @Size(max = 200) String contact, Boolean active) {
    }

    record PolicyRequest(@NotNull Long clientId, @NotNull Long insurerId, @NotBlank @Size(max = 40) String classCode, @NotBlank @Size(max = 300) String insured,
                         @Size(max = 60) String insurerRef, @PositiveOrZero BigDecimal sumInsured, @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal premium,
                         @NotBlank @Pattern(regexp = "MONTHLY|QUARTERLY|ANNUAL|ONCE") String frequency, @PositiveOrZero @Max(100) BigDecimal commissionPct,
                         @NotNull LocalDate startOn, @NotNull LocalDate endOn) {
    }

    record Renew(@NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal premium) {
    }

    record Remit(@NotNull Long insurerId, @NotNull Long accountId, @NotNull LocalDate date, @Size(max = 60) String reference) {
    }

    record ClaimRequest(@NotNull Long policyId, @NotNull LocalDate incidentOn, @NotNull LocalDate reportedOn, @NotBlank @Size(max = 500) String description,
                        @PositiveOrZero BigDecimal claimed, @PositiveOrZero BigDecimal paid,
                        @Pattern(regexp = "OPEN|SUBMITTED|APPROVED|PAID|REJECTED") String status, @Size(max = 500) String notes) {
    }

    private final JdbcClient jdbc;
    private final TradeService trade;
    private final PostingService posting;
    private final JournalService journals;
    private final SystemAccounts accounts;
    private final TransportLists lists;
    private final EntityManager entities;
    private final LogService logs;

    InsuranceController(JdbcClient jdbc, TradeService trade, PostingService posting, JournalService journals, SystemAccounts accounts,
                        TransportLists lists, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.trade = trade;
        this.posting = posting;
        this.journals = journals;
        this.accounts = accounts;
        this.lists = lists;
        this.entities = entities;
        this.logs = logs;
    }

    // ---- insurers

    @GetMapping("/insurers")
    @PreAuthorize("hasAuthority('INS.INSURER.VIEW')")
    PageResult<Map<String, Object>> insurers(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        return Listing.inMemory(jdbc.sql("select id, name, commission_pct commissionPct, contact, active from ins_insurer where company_id = ? and tenant_id = ? order by name")
                .params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> r.get("name") + " " + r.get("contact"));
    }

    @PostMapping("/insurers")
    @PreAuthorize("hasAuthority('INS.INSURER.CREATE')")
    void addInsurer(@Valid @RequestBody InsurerRequest r) {
        saveInsurer(null, r);
    }

    @PutMapping("/insurers/{id}")
    @PreAuthorize("hasAuthority('INS.INSURER.EDIT')")
    void editInsurer(@PathVariable long id, @Valid @RequestBody InsurerRequest r) {
        saveInsurer(id, r);
    }

    private void saveInsurer(Long id, InsurerRequest r) {
        RequestContext c = RequestContext.get();
        try {
            if (id == null) {
                jdbc.sql("insert into ins_insurer (tenant_id, company_id, name, commission_pct, contact, active) values (?, ?, ?, ?, ?, ?)")
                        .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.commissionPct(), r.contact(), !Boolean.FALSE.equals(r.active()))).update();
            } else if (jdbc.sql("update ins_insurer set name = ?, commission_pct = ?, contact = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(Arrays.asList(r.name().trim(), r.commissionPct(), r.contact(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That insurer is already there");
        }
        logs.audit("SAVE", "Insurer", r.name(), null, r);
    }

    // ---- policies

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> classes = lists.options("POLICY_CLASS");
        return Map.of("classes", classes,
                "insurers", jdbc.sql("select id, name, commission_pct commissionPct from ins_insurer where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "clients", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active and code like '1%' order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @GetMapping("/policies")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    List<Map<String, Object>> policies(@RequestParam(defaultValue = "") String q) {
        RequestContext c = RequestContext.get();
        String like = "%" + q.trim() + "%";
        return jdbc.sql("""
                        select p.id, p.number, c.name client, i.name insurer, p.class_code classCode, p.insured, p.insurer_ref insurerRef, p.sum_insured sumInsured, p.premium, p.frequency,
                          p.commission_pct commissionPct, cast(p.start_on as char) startOn, cast(p.end_on as char) endOn, cast(p.next_premium_on as char) nextPremiumOn, p.status,
                          p.status = 'ACTIVE' and p.end_on <= curdate() + interval 30 day renewalDue,
                          coalesce((select sum(d.total - d.settled) from ins_premium m join trade_document d on d.id = m.invoice_id and d.status = 'POSTED' where m.policy_id = p.id), 0) owing
                        from ins_policy p join party c on c.id = p.client_id join ins_insurer i on i.id = p.insurer_id
                        where p.company_id = ? and p.tenant_id = ? and (? = '' or p.number like ? or c.name like ? or p.insured like ? or p.insurer_ref like ?)
                        order by p.status, p.end_on limit 300""")
                .params(c.companyId(), c.tenantId(), q.trim(), like, like, like, like).query().listOfRows();
    }

    @PostMapping("/policies")
    @PreAuthorize("hasAuthority('INS.POLICY.CREATE')")
    Map<String, Object> addPolicy(@Valid @RequestBody PolicyRequest r) {
        RequestContext c = RequestContext.get();
        if (!r.endOn().isAfter(r.startOn())) {
            throw ApiException.bad("The policy must end after it starts");
        }
        lists.require("POLICY_CLASS", r.classCode());
        BigDecimal insurerRate = jdbc.sql("select commission_pct from ins_insurer where id = ? and company_id = ? and tenant_id = ? and active").params(r.insurerId(), c.companyId(), c.tenantId())
                .query(BigDecimal.class).optional().orElseThrow(() -> ApiException.bad("Choose the insurer"));
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'").params(r.clientId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the client");
        }
        String number = "POL-%05d".formatted(jdbc.sql("select count(*) + 1 from ins_policy where company_id = ?").param(c.companyId()).query(Long.class).single());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into ins_policy (tenant_id, company_id, number, client_id, insurer_id, class_code, insured, insurer_ref, sum_insured, premium, frequency, commission_pct,
                          start_on, end_on, next_premium_on, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), number, r.clientId(), r.insurerId(), r.classCode(), r.insured().trim(), r.insurerRef(), r.sumInsured(), r.premium(),
                        r.frequency(), r.commissionPct() == null ? insurerRate : r.commissionPct(), r.startOn(), r.endOn(), r.startOn())).update(key);
        logs.audit("CREATE", "Policy", number, null, r);
        return Map.of("id", key.getKey().longValue(), "number", number);
    }

    /** Invoices every premium that has fallen due: the client owes it, the commission is earned, the rest is the insurer's. */
    @PostMapping("/premiums")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    Map<String, Object> raise() {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first");
        }
        accounts.ensureFor("INS_PREMIUMS_OWED");
        accounts.ensureFor("INS_COMMISSION");
        long owed = posting.account("INS_PREMIUMS_OWED"), earned = posting.account("INS_COMMISSION");
        String base = baseCurrency();
        LocalDate today = LocalDate.now();
        int made = 0;
        for (Map<String, Object> p : jdbc.sql("select id, number, client_id, premium, commission_pct, frequency, insured, cast(next_premium_on as char) due, cast(end_on as char) ends from ins_policy "
                + "where company_id = ? and tenant_id = ? and status = 'ACTIVE' and next_premium_on <= curdate() for update").params(c.companyId(), c.tenantId()).query().listOfRows()) {
            LocalDate due = LocalDate.parse((String) p.get("due")), ends = LocalDate.parse((String) p.get("ends"));
            BigDecimal premium = (BigDecimal) p.get("premium");
            BigDecimal commission = premium.multiply((BigDecimal) p.get("commission_pct")).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
            // several may be due if nobody raised them for a while
            for (int i = 0; i < 24 && due != null && !due.isAfter(today) && due.isBefore(ends); i++) {
                String text = "Premium " + p.get("number") + " from " + due + ": " + p.get("insured");
                if (text.length() > 250) {
                    text = text.substring(0, 250);
                }
                List<TradeService.Line> lines = new ArrayList<>();
                if (premium.subtract(commission).signum() > 0) {
                    lines.add(new TradeService.Line(null, owed, text, BigDecimal.ONE, premium.subtract(commission), null, null));
                }
                if (commission.signum() > 0) {
                    lines.add(new TradeService.Line(null, earned, "Brokerage on " + p.get("number"), BigDecimal.ONE, commission, null, null));
                }
                TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(((Number) p.get("client_id")).longValue(), today, today, base, null, false,
                        (String) p.get("number"), "Insurance premium", null, lines));
                trade.post(Kind.INVOICE, invoice.getId());
                entities.flush();
                jdbc.sql("insert into ins_premium (policy_id, period_from, premium, commission, invoice_id) values (?, ?, ?, ?, ?)").params(p.get("id"), due, premium, commission, invoice.getId()).update();
                made++;
                due = switch ((String) p.get("frequency")) {
                    case "MONTHLY" -> due.plusMonths(1);
                    case "QUARTERLY" -> due.plusMonths(3);
                    case "ANNUAL" -> due.plusYears(1);
                    default -> null;
                };
            }
            jdbc.sql("update ins_policy set next_premium_on = ? where id = ?").params(Arrays.asList(due != null && due.isBefore(ends) ? due : null, p.get("id"))).update();
        }
        logs.audit("RAISE", "Premiums", c.companyId(), null, made);
        return Map.of("invoices", made);
    }

    /** Another year on the same terms, at the new premium. */
    @PostMapping("/policies/{id}/renew")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    void renew(@PathVariable long id, @Valid @RequestBody Renew r) {
        Map<String, Object> p = policy(id);
        if ("CANCELLED".equals(p.get("status"))) {
            throw ApiException.bad("A cancelled policy is not renewed: add a new one");
        }
        LocalDate start = LocalDate.parse((String) p.get("ends"));
        jdbc.sql("update ins_policy set start_on = ?, end_on = ?, premium = ?, next_premium_on = coalesce(next_premium_on, ?), status = 'ACTIVE' where id = ?")
                .params(start, start.plusYears(1), r.premium(), start, id).update();
        logs.audit("RENEW", "Policy", id, null, r);
    }

    @PostMapping("/policies/{id}/cancel")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    void cancelPolicy(@PathVariable long id) {
        policy(id);
        jdbc.sql("update ins_policy set status = 'CANCELLED', next_premium_on = null where id = ?").param(id).update();
        logs.audit("CANCEL", "Policy", id, null, null);
    }

    // ---- paying the insurers

    /** What each insurer is owed out of premiums the clients have fully paid. */
    @GetMapping("/owed")
    @PreAuthorize("hasAuthority('INS.POLICY.VIEW')")
    Map<String, Object> owed() {
        RequestContext c = RequestContext.get();
        return Map.of("due", jdbc.sql("""
                        select i.id insurerId, i.name insurer, count(*) premiums, sum(m.premium - m.commission) amount
                        from ins_premium m join ins_policy p on p.id = m.policy_id join ins_insurer i on i.id = p.insurer_id join trade_document d on d.id = m.invoice_id
                        where p.company_id = ? and p.tenant_id = ? and m.remittance_id is null and d.status = 'POSTED' and d.settled >= d.total
                        group by i.id, i.name order by i.name""").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "paid", jdbc.sql("""
                        select r.id, i.name insurer, cast(r.paid_on as char) paidOn, r.amount, r.reference from ins_remittance r join ins_insurer i on i.id = r.insurer_id
                        where r.company_id = ? and r.tenant_id = ? order by r.id desc limit 100""").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PostMapping("/remittances")
    @PreAuthorize("hasAuthority('INS.POLICY.EDIT')")
    Map<String, Object> remit(@Valid @RequestBody Remit r) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first");
        }
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active")
                .params(r.accountId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the bank or cash account it was paid from");
        }
        List<Map<String, Object>> rows = jdbc.sql("""
                        select m.id, m.premium - m.commission net from ins_premium m join ins_policy p on p.id = m.policy_id join trade_document d on d.id = m.invoice_id
                        where p.company_id = ? and p.tenant_id = ? and p.insurer_id = ? and m.remittance_id is null and d.status = 'POSTED' and d.settled >= d.total for update""")
                .params(c.companyId(), c.tenantId(), r.insurerId()).query().listOfRows();
        BigDecimal total = rows.stream().map(x -> (BigDecimal) x.get("net")).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.signum() <= 0) {
            throw ApiException.bad("Nothing is due to that insurer: only premiums the clients have paid are passed on");
        }
        accounts.ensureFor("INS_PREMIUMS_OWED");
        String name = jdbc.sql("select name from ins_insurer where id = ? and company_id = ?").params(r.insurerId(), c.companyId()).query(String.class).single();
        String text = "Premiums paid to " + name;
        BigDecimal none = BigDecimal.ZERO;
        long journal = journals.postSystem("CASH", c.branchId(), r.date(), baseCurrency(), BigDecimal.ONE, text, r.reference() == null ? "Remittance" : r.reference(), List.of(
                new SystemLine(posting.account("INS_PREMIUMS_OWED"), text, total, none, total, none),
                new SystemLine(r.accountId(), text, none, total, none, total))).getId();
        entities.flush();
        var key = new GeneratedKeyHolder();
        jdbc.sql("insert into ins_remittance (tenant_id, company_id, insurer_id, paid_on, amount, account_id, reference, journal_id) values (?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.insurerId(), r.date(), total, r.accountId(), r.reference(), journal)).update(key);
        for (Map<String, Object> x : rows) {
            jdbc.sql("update ins_premium set remittance_id = ? where id = ?").params(key.getKey().longValue(), x.get("id")).update();
        }
        logs.audit("REMIT", "Insurer", r.insurerId(), null, total);
        return Map.of("amount", total, "premiums", rows.size());
    }

    // ---- claims

    @GetMapping("/claims")
    @PreAuthorize("hasAuthority('INS.CLAIM.VIEW')")
    PageResult<Map<String, Object>> claims(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select k.id, k.number, k.policy_id policyId, p.number policy, cu.name client, i.name insurer, cast(k.incident_on as char) incidentOn, cast(k.reported_on as char) reportedOn,
                          k.description, k.claimed, k.paid, k.status, k.notes
                        from ins_claim k join ins_policy p on p.id = k.policy_id join party cu on cu.id = p.client_id join ins_insurer i on i.id = p.insurer_id
                        where k.company_id = ? and k.tenant_id = ? order by k.id desc limit 1000""").params(c.companyId(), c.tenantId()).query().listOfRows();
        return Listing.inMemory(rows, params, r -> r.get("number") + " " + r.get("client") + " " + r.get("policy") + " " + r.get("description"));
    }

    @GetMapping("/claims/options")
    @PreAuthorize("hasAuthority('INS.CLAIM.VIEW')")
    Map<String, Object> claimOptions() {
        RequestContext c = RequestContext.get();
        return Map.of("policies", jdbc.sql("select p.id, concat(p.number, ' ', cu.name, ': ', left(p.insured, 60)) name from ins_policy p join party cu on cu.id = p.client_id "
                + "where p.company_id = ? and p.tenant_id = ? order by p.number desc limit 2000").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PostMapping("/claims")
    @PreAuthorize("hasAuthority('INS.CLAIM.CREATE')")
    void addClaim(@Valid @RequestBody ClaimRequest r) {
        saveClaim(null, r);
    }

    @PutMapping("/claims/{id}")
    @PreAuthorize("hasAuthority('INS.CLAIM.EDIT')")
    void editClaim(@PathVariable long id, @Valid @RequestBody ClaimRequest r) {
        saveClaim(id, r);
    }

    private void saveClaim(Long id, ClaimRequest r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> p = policy(r.policyId());
        if (r.incidentOn().isAfter(r.reportedOn())) {
            throw ApiException.bad("It cannot be reported before it happened");
        }
        if (r.incidentOn().isBefore(LocalDate.parse((String) p.get("starts")).minusYears(5))) {
            throw ApiException.bad("That incident is long before the policy");
        }
        String status = r.status() == null || r.status().isBlank() ? "OPEN" : r.status();
        if (id == null) {
            String number = "CLM-%05d".formatted(jdbc.sql("select count(*) + 1 from ins_claim where company_id = ?").param(c.companyId()).query(Long.class).single());
            jdbc.sql("insert into ins_claim (tenant_id, company_id, number, policy_id, incident_on, reported_on, description, claimed, paid, status, notes, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), number, r.policyId(), r.incidentOn(), r.reportedOn(), r.description(), r.claimed(), r.paid(), status, r.notes())).update();
        } else if (jdbc.sql("update ins_claim set policy_id = ?, incident_on = ?, reported_on = ?, description = ?, claimed = ?, paid = ?, status = ?, notes = ?, updated_at = utc_timestamp(6) where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.policyId(), r.incidentOn(), r.reportedOn(), r.description(), r.claimed(), r.paid(), status, r.notes(), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("SAVE", "Claim", id == null ? r.policyId() : id, null, r);
    }

    // ---- helpers

    private Map<String, Object> policy(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, status, cast(start_on as char) starts, cast(end_on as char) ends from ins_policy where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }
}
