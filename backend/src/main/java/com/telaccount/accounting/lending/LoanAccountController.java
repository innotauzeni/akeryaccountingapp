package com.telaccount.accounting.lending;

import com.telaccount.accounting.banking.BankAccounts;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.approval.ApprovalDecided;
import com.telaccount.accounting.platform.approval.ApprovalRule;
import com.telaccount.accounting.platform.approval.ApprovalService;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Applications, disbursements and repayments. A repayment settles the oldest instalment first: penalty, then interest,
 * then principal. Interest and penalties are recorded as income when received.
 */
@RestController
@RequestMapping("/api/lending")
@Transactional
public class LoanAccountController {
    private static final String TYPE = "LOAN_APPLICATION";
    private static final BigDecimal ZERO = BigDecimal.ZERO;

    record ApplicationRequest(@NotNull Long clientId, @NotNull Long productId,
                              @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal amount,
                              @NotBlank String currencyCode, @Size(max = 250) String purpose, @Size(max = 500) String notes,
                              @NotNull LocalDate firstDueDate, @NotNull @Valid Terms terms) {
    }

    record Application(long id, long branchId, String number, long clientId, String client, long productId, String product,
                       String currencyCode, BigDecimal amount, String purpose, String notes, String feeType, BigDecimal feeValue,
                       BigDecimal feeAmount, BigDecimal interestRate, String rateFrequency, String method, String repaymentFrequency,
                       int instalments, String firstDueDate, String penaltyType, BigDecimal penaltyRate, String penaltyBase,
                       String penaltyFrequency, int graceDays, String status, String decisionNote, String disbursedDate,
                       Long portfolioAccountId, BigDecimal exchangeRate, BigDecimal baseOutstanding, Long journalId) {
        Terms terms() {
            return new Terms(feeType, feeValue, interestRate, rateFrequency, method, repaymentFrequency, instalments, penaltyType,
                    penaltyRate, penaltyBase, penaltyFrequency, graceDays);
        }
    }

    public record Row(long id, int no, LocalDate due, BigDecimal principal, BigDecimal interest, BigDecimal principalPaid,
               BigDecimal interestPaid, BigDecimal interestWaived, BigDecimal penaltyCharged, BigDecimal penaltyPaid, int penaltyPeriods) {
        BigDecimal principalDue() {
            return principal.subtract(principalPaid);
        }

        BigDecimal interestDue() {
            return interest.subtract(interestPaid).subtract(interestWaived);
        }

        BigDecimal penaltyDue() {
            return penaltyCharged.subtract(penaltyPaid);
        }
    }

    /** What is owed on a date, including penalties that have built up since the last repayment. */
    record Position(BigDecimal principal, BigDecimal interest, BigDecimal penalty, BigDecimal arrears, int daysInArrears,
                    BigDecimal settlement, String nextDue) {
    }

    /** The money goes out through a payment method (cash, EcoCash, transfer...), which brings its usual account unless one is chosen. */
    record Disburse(Long accountId, Long paymentMethodId, @NotNull LocalDate date, @Positive BigDecimal exchangeRate, @Size(max = 60) String reference, @Size(max = 100) String paidTo) {
        Disburse(Long accountId, LocalDate date, BigDecimal exchangeRate) {
            this(accountId, null, date, exchangeRate, null, null);
        }
    }

    record Repay(Long accountId, Long paymentMethodId, @NotNull LocalDate date, @NotNull @Positive BigDecimal amount,
                 @Positive BigDecimal exchangeRate, @Size(max = 60) String reference, Boolean settle) {
        Repay(Long accountId, LocalDate date, BigDecimal amount, BigDecimal exchangeRate, String reference, Boolean settle) {
            this(accountId, null, date, amount, exchangeRate, reference, settle);
        }
    }

    private static String blank(String v) {
        return v == null || v.isBlank() ? null : v.trim();
    }

    private record Method(String name, Long accountId) {
    }

    /** The payment method chosen, if any, and the account the money goes through: the one chosen, or the method's usual one. */
    private Method method(Long methodId, Long accountId) {
        RequestContext c = RequestContext.get();
        Method m = methodId == null ? null : jdbc.sql("select name, account_id from payment_method where id = ? and company_id = ? and tenant_id = ? and active")
                .params(methodId, c.companyId(), c.tenantId()).query((rs, i) -> new Method(rs.getString(1), rs.getObject(2, Long.class))).optional()
                .orElseThrow(() -> ApiException.bad("Choose one of your payment methods"));
        Long account = accountId != null ? accountId : m == null ? null : m.accountId();
        if (account == null) {
            throw ApiException.bad(m == null ? "Choose the bank or cash account the money goes through"
                    : "The payment method " + m.name() + " has no usual account. Choose the account, or set one under Settings, Payment Methods");
        }
        return new Method(m == null ? null : m.name(), account);
    }

    record Note(@Size(max = 250) String note) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    record Receipt(long id, long applicationId, String receipt, String date, String number, String client, String currencyCode,
                   BigDecimal amount, BigDecimal principal, BigDecimal interest, BigDecimal penalty, String reference, String status, String paymentMethod) {
    }

    record PortfolioRow(long id, String number, String client, String product, String currencyCode, BigDecimal amount,
                        String disbursed, BigDecimal principal, BigDecimal interest, BigDecimal penalty, BigDecimal arrears,
                        int daysInArrears, String nextDue) {
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final ApprovalService approvals;
    private final BankAccounts banks;
    private final Lending lending;
    private final LoanLimits limits;
    private final LogService logs;
    private final EntityManager entities;
    private final ObjectMapper json;
    private final com.telaccount.accounting.sms.SmsService sms;
    private final com.telaccount.accounting.setup.SystemAccounts systemAccounts;
    private final LoanBureauController bureaus;

    LoanAccountController(JdbcClient jdbc, JournalService journals, PostingService posting, NumberingService numbering,
                          ApprovalService approvals, BankAccounts banks, Lending lending, LoanLimits limits, LogService logs, EntityManager entities,
                          ObjectMapper json, com.telaccount.accounting.sms.SmsService sms, com.telaccount.accounting.setup.SystemAccounts systemAccounts, LoanBureauController bureaus) {
        this.bureaus = bureaus;
        this.sms = sms;
        this.systemAccounts = systemAccounts;
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.approvals = approvals;
        this.banks = banks;
        this.lending = lending;
        this.limits = limits;
        this.logs = logs;
        this.entities = entities;
        this.json = json;
    }

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW','LON.REPAYMENT.VIEW','LON.CLIENT.VIEW')")
    public Map<String, Object> options() {
        return Map.of("baseCurrency", lending.baseCurrency(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "accounts", banks.moneyAccounts(),
                "paymentMethods", jdbc.sql("select id, name, account_id accountId from payment_method where company_id = ? and tenant_id = ? and active order by name")
                        .params(RequestContext.get().companyId(), RequestContext.get().tenantId()).query().listOfRows());
    }

    // ---- applications

    @PostMapping("/applications/preview")
    @PreAuthorize("hasAuthority('LON.APPLICATION.VIEW')")
    public Map<String, Object> preview(@Valid @RequestBody ApplicationRequest r) {
        return Map.of("fee", fee(r), "schedule", schedule(r));
    }

    @GetMapping("/applications")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW','LON.REPAYMENT.VIEW')")
    public PageResult<Application> list(@RequestParam Map<String, String> params) {
        List<String> statuses = List.of(params.getOrDefault("f_status", "").split(","));
        List<Application> rows = applications(null).stream()
                .filter(a -> statuses.getFirst().isBlank() || statuses.contains(a.status())).toList();
        return Listing.inMemory(rows, params, a -> a.number() + " " + a.client() + " " + a.product());
    }

    @GetMapping("/applications/{id}")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW','LON.REPAYMENT.VIEW')")
    public Map<String, Object> one(@PathVariable long id) {
        Application a = find(id);
        List<Row> rows = rows(id);
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("application", a);
        view.put("schedule", rows);
        view.put("position", a.status().equals("DISBURSED") ? position(a, rows, LocalDate.now(), lending.calendar()) : null);
        view.put("repayments", receipts(id));
        view.put("payout", jdbc.sql("select payment_method paymentMethod, disbursement_reference reference, disbursed_to paidTo from loan_application where id = ?").param(id).query().singleRow());
        view.put("needsApproval", a.status().equals("PENDING") && rule(a).isPresent());
        view.put("advanceHeld", heldFor(id));
        view.put("policy", jdbc.sql("select advance_policy advancePolicy, early_fee_pct earlyFeePct, require_agreement requireAgreement from loan_product where id = ?").param(a.productId()).query().singleRow());
        view.put("agreementStatus", jdbc.sql("select status from loan_agreement where application_id = ?").param(id).query(String.class).optional().orElse(null));
        view.put("officers", jdbc.sql("select officer_id officerId, field_officer_id fieldOfficerId, payout_method_id payoutMethodId, payout_details payoutDetails from loan_application where id = ?").param(id).query().singleRow());
        view.put("reschedules", jdbc.sql("select count(*) from loan_reschedule where application_id = ? and not undone").param(id).query(Long.class).single());
        view.put("groupId", jdbc.sql("select group_id from loan_application where id = ?").param(id).query((rs, i) -> rs.getObject(1, Long.class)).list().getFirst());
        view.put("referral", a.status().equals("REFERRED") ? a.decisionNote() : null);
        return view;
    }

    @PostMapping("/applications")
    @PreAuthorize("hasAuthority('LON.APPLICATION.CREATE')")
    public Map<String, Long> create(@Valid @RequestBody ApplicationRequest r) {
        RequestContext c = RequestContext.get();
        long branch = Lending.branch();
        check(r);
        String number = numbering.next(numbering.sequence(c.companyId(), branch, TYPE), branch, LocalDate.now());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into loan_application (tenant_id, company_id, branch_id, number, client_id, product_id, currency_code, amount,
                          fee_type, fee_value, fee_amount, interest_rate, rate_frequency, method, repayment_frequency, instalments,
                          first_due_date, penalty_type, penalty_rate, penalty_base, penalty_frequency, grace_days, status, created_by, created_at, officer_id)
                        values (?, ?, ?, ?, ?, ?, ?, 0, 'FIXED', 0, 0, 0, 'PER_ANNUM', 'FLAT', 'MONTHLY', 1, ?, 'PERCENT', 0,
                          'OVERDUE_PRINCIPAL', 'ONCE', 0, 'PENDING', ?, utc_timestamp(6), ?)""")
                .params(c.tenantId(), c.companyId(), branch, number, r.clientId(), r.productId(), r.currencyCode(), r.firstDueDate(), c.actor(), c.userId())
                .update(key);
        long id = key.getKey().longValue();
        fill(id, r);
        logs.audit("CREATE", TYPE, id, null, r);
        return Map.of("id", id);
    }

    @PutMapping("/applications/{id}")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody ApplicationRequest r) {
        require(lock(id), "PENDING", "REJECTED");
        check(r);
        fill(id, r);
        jdbc.sql("update loan_application set ho_approved = 0, ho_by = null, ho_note = null, submitted_on = null, credit_status = null where id = ?").param(id).update();
        status(id, "PENDING", null);
        logs.audit("UPDATE", TYPE, id, null, r);
    }

    @DeleteMapping("/applications/{id}")
    @PreAuthorize("hasAuthority('LON.APPLICATION.DELETE')")
    public void delete(@PathVariable long id) {
        require(lock(id), "PENDING", "REJECTED");
        // A cancelled disbursement leaves history that must stay.
        if (jdbc.sql("select journal_id is not null from loan_application where id = ?").param(id).query(Boolean.class).single()) {
            throw ApiException.bad("This application has ledger history: reject it instead");
        }
        jdbc.sql("delete from loan_schedule where application_id = ?").param(id).update();
        jdbc.sql("delete from loan_application where id = ?").param(id).update();
        logs.audit("DELETE", TYPE, id, null, null);
    }

    @PostMapping("/applications/{id}/submit")
    @PreAuthorize("hasAuthority('LON.APPLICATION.SUBMIT')")
    public void submit(@PathVariable long id) {
        Application a = lock(id);
        require(a, "PENDING", "REJECTED");
        ApprovalRule rule = rule(a).orElseThrow(() -> ApiException.bad("No approval rule applies, so approve it directly"));
        requireCreditReview(a);
        approvals.submit(rule, id, a.branchId(), a.number() + " - " + a.client(), base(a.amount(), rate(a.currencyCode(), null, LocalDate.now())));
        status(id, "SUBMITTED", null);
        logs.audit("SUBMIT", TYPE, id, null, null);
    }

    /** Approve or reject directly, where no approval rule asks for more. */
    @PostMapping("/applications/{id}/{decision:approve|reject}")
    @PreAuthorize("hasAuthority('LON.APPLICATION.APPROVE')")
    public void decide(@PathVariable long id, @PathVariable String decision, @Valid @RequestBody Note body) {
        Application a = lock(id);
        require(a, "PENDING");
        if (rule(a).isPresent()) {
            throw ApiException.bad("This amount goes through the approval matrix: submit it");
        }
        if (decision.equals("approve")) {
            requireCreditReview(a);
            String breach = limits.breach(a.branchId(), a.clientId(), baseOf(a));
            if (breach != null) {
                throw ApiException.bad(breach + ". Refer it to head office");
            }
        }
        status(id, decision.equals("approve") ? "APPROVED" : "REJECTED", body.note());
        logs.audit(decision.toUpperCase(Locale.ROOT), TYPE, id, null, body);
    }

    @EventListener
    public void decided(ApprovalDecided event) {
        if (event.documentType().equals(TYPE)) {
            jdbc.sql("update loan_application set status = ? where id = ? and tenant_id = ?")
                    .params(event.approved() ? "APPROVED" : "REJECTED", event.documentId(), RequestContext.get().tenantId()).update();
        }
    }

    // ---- disbursement

    @PostMapping("/applications/{id}/disburse")
    @PreAuthorize("hasAuthority('LON.DISBURSE.POST')")
    public void disburse(@PathVariable long id, @Valid @RequestBody Disburse request) {
        Application a = lock(id);
        require(a, "APPROVED");
        requireApprovedClient(a.clientId());
        Map<String, Object> gate = jdbc.sql("""
                        select p.require_agreement ra, x.payout_method_id pm, x.payout_details pd, (select g.status from loan_agreement g where g.application_id = x.id) ag
                        from loan_application x join loan_product p on p.id = x.product_id where x.id = ?""").param(id).query().singleRow();
        if (Boolean.TRUE.equals(gate.get("ra")) && !"SIGNED".equals(gate.get("ag"))) {
            throw ApiException.bad("The loan agreement must be signed before the money is paid out. Send it to the client and record the signing first");
        }
        // with no channel given, the one the client asked for is used
        Disburse d = request.paymentMethodId() == null && request.accountId() == null && gate.get("pm") != null
                ? new Disburse(null, ((Number) gate.get("pm")).longValue(), request.date(), request.exchangeRate(), request.reference(), request.paidTo() == null ? (String) gate.get("pd") : request.paidTo()) : request;
        if (!jdbc.sql("select ho_approved from loan_application where id = ?").param(id).query(Boolean.class).single()) {
            String breach = limits.breach(a.branchId(), a.clientId(), baseOf(a));
            if (breach != null) {
                throw ApiException.bad(breach + ". Refer it to head office to lend it");
            }
        }
        Method way = method(d.paymentMethodId(), d.accountId());
        long bank = money(way.accountId());
        if (d.date().isAfter(LocalDate.parse(a.firstDueDate()))) {
            throw ApiException.bad("The money cannot be paid out after the first repayment date. Move that date first");
        }
        long portfolio = posting.account("LENDING_PORTFOLIO");
        BigDecimal rate = rate(a.currencyCode(), d.exchangeRate(), d.date());
        BigDecimal principal = base(a.amount(), rate), fee = base(a.feeAmount(), rate);
        BigDecimal insurance = jdbc.sql("select insurance_amount from loan_application where id = ?").param(id).query(BigDecimal.class).single();
        BigDecimal insuranceBase = base(insurance, rate);
        String text = a.number() + " " + a.client();
        List<SystemLine> lines = new ArrayList<>();
        lines.add(line(portfolio, text, true, a.amount(), principal));
        lines.add(line(bank, text, false, a.amount().subtract(a.feeAmount()).subtract(insurance), principal.subtract(fee).subtract(insuranceBase)));
        if (insurance.signum() > 0) {
            lines.add(line(posting.account("LENDING_INSURANCE"), text, false, insurance, insuranceBase));
        }
        if (a.feeAmount().signum() > 0) {
            lines.add(line(posting.account("LENDING_FEES"), text, false, a.feeAmount(), fee));
        }
        Long journal = journals.postSystem("LOAN", a.branchId(), d.date(), a.currencyCode(), rate, text, a.number(), lines).getId();
        entities.flush();
        jdbc.sql("""
                        update loan_application set status = 'DISBURSED', disbursed_date = ?, account_id = ?, portfolio_account_id = ?,
                          exchange_rate = ?, base_outstanding = ?, journal_id = ?, payment_method = ?, disbursement_reference = ?, disbursed_to = ? where id = ?""")
                .params(Arrays.asList(d.date(), bank, portfolio, rate, principal, journal, way.name(), blank(d.reference()), blank(d.paidTo()), id)).update();
        logs.audit("DISBURSE", TYPE, id, null, d);
        sms.afterDisbursement(id, a.amount(), LocalDate.parse(a.firstDueDate()));
    }

    @PostMapping("/applications/{id}/cancel-disbursement")
    @PreAuthorize("hasAuthority('LON.DISBURSE.REVERSE')")
    public void cancelDisbursement(@PathVariable long id, @Valid @RequestBody OnDate body) {
        Application a = lock(id);
        require(a, "DISBURSED");
        if (jdbc.sql("select count(*) from loan_repayment where application_id = ? and status = 'POSTED'").param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("Reverse its repayments first");
        }
        if (jdbc.sql("select (select count(*) from loan_reschedule where application_id = ? and not undone) + (select count(*) from loan_transfer where application_id = ?)")
                .params(id, id).query(Long.class).single() > 0) {
            throw ApiException.bad("The loan was rescheduled or moved to another branch, so its payout cannot be cancelled");
        }
        journals.reverseSystem(a.journalId(), body.date());
        jdbc.sql("update loan_application set status = 'APPROVED', disbursed_date = null, base_outstanding = 0, payment_method = null, disbursement_reference = null, disbursed_to = null where id = ?").param(id).update();
        logs.audit("REVERSE", TYPE, id, null, null);
    }

    // ---- repayments

    @PostMapping("/applications/{id}/repayments")
    @PreAuthorize("hasAuthority('LON.REPAYMENT.CREATE')")
    public Map<String, String> repay(@PathVariable long id, @Valid @RequestBody Repay req) {
        Application a = lock(id);
        require(a, "DISBURSED");
        Method way = method(req.paymentMethodId(), req.accountId());
        long bank = money(way.accountId());
        LocalDate last = jdbc.sql("select max(paid_date) from loan_repayment where application_id = ? and status = 'POSTED'")
                .param(id).query((rs, i) -> rs.getObject(1, LocalDate.class)).list().stream().filter(Objects::nonNull).findFirst().orElse(null);
        // Penalties are worked out in date order, so repayments must be too.
        if (req.date().isBefore(last != null ? last : LocalDate.parse(a.disbursedDate())) || req.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future or before " + (last != null ? "the last repayment" : "the money was paid out"));
        }
        Repay r = req;
        Map<String, Object> policy = jdbc.sql("select advance_policy, early_fee_pct from loan_product where id = ?").param(a.productId()).query().singleRow();
        Map<String, String> advance = null;
        if ("HOLD".equals(policy.get("advance_policy")) && !Boolean.TRUE.equals(req.settle())) {
            // money for instalments that have not fallen due is kept aside until they do; only what is due now goes onto the loan
            List<Row> accrued = accrue(a, rows(id), req.date(), lending.calendar());
            BigDecimal dueNow = accrued.stream().filter(x -> !x.due().isAfter(req.date())).map(x -> x.principalDue().add(x.interestDue()).add(x.penaltyDue())).reduce(ZERO, BigDecimal::add);
            BigDecimal totalOwed = accrued.stream().map(x -> x.principalDue().add(x.interestDue()).add(x.penaltyDue())).reduce(ZERO, BigDecimal::add);
            BigDecimal room = totalOwed.subtract(heldFor(id)).max(ZERO);
            if (req.amount().compareTo(room) > 0) {
                throw ApiException.bad("Only " + room.setScale(2, RoundingMode.HALF_UP) + " can still be taken: " + totalOwed.setScale(2, RoundingMode.HALF_UP) + " is owed and "
                        + heldFor(id).setScale(2, RoundingMode.HALF_UP) + " is already held for it");
            }
            BigDecimal applyNow = req.amount().min(dueNow), ahead = req.amount().subtract(applyNow);
            if (ahead.signum() > 0) {
                BigDecimal nextInstalment = accrued.stream().filter(x -> x.due().isAfter(req.date()) && x.principalDue().add(x.interestDue()).signum() > 0).findFirst()
                        .map(x -> x.principalDue().add(x.interestDue())).orElse(ZERO);
                // paying one instalment early costs nothing; a lump sum beyond that breaks the repayment plan and carries the charge
                BigDecimal fee = ahead.subtract(nextInstalment).max(ZERO).multiply((BigDecimal) policy.get("early_fee_pct")).movePointLeft(2).setScale(posting.decimals(a.currencyCode()), RoundingMode.HALF_UP);
                advance = holdAdvance(a, req.date(), ahead, fee, way, bank, req.reference(), req.exchangeRate());
            }
            if (applyNow.signum() == 0) {
                return advance;
            }
            r = new Repay(req.accountId(), req.paymentMethodId(), req.date(), applyNow, req.exchangeRate(), req.reference(), false);
        }
        Map<String, String> done = applyPayment(a, r, bank, way.name());
        if (advance != null) {
            Map<String, String> both = new LinkedHashMap<>(done);
            both.put("held", advance.get("held"));
            both.put("fee", advance.get("fee"));
            both.put("advanceReceipt", advance.get("receipt"));
            return both;
        }
        return done;
    }

    /** Money received before it is due: it goes into a holding account, not onto the loan, and a charge may be taken from it. */
    private Map<String, String> holdAdvance(Application a, LocalDate date, BigDecimal received, BigDecimal fee, Method way, long bank, String reference, BigDecimal exchangeRate) {
        systemAccounts.ensureFor("LENDING_ADVANCES");
        systemAccounts.ensureFor("LENDING_EARLY_FEES");
        BigDecimal rate = rate(a.currencyCode(), exchangeRate, date);
        BigDecimal held = received.subtract(fee), cash = base(received, rate), feeBase = base(fee, rate);
        String number = numbering.next(numbering.sequence(RequestContext.get().companyId(), a.branchId(), "LOAN_RECEIPT"), a.branchId(), date);
        String text = number + " " + a.number() + " " + a.client() + " (paid ahead of time)";
        List<SystemLine> lines = new ArrayList<>();
        lines.add(line(bank, text, true, received, cash));
        lines.add(line(posting.account("LENDING_ADVANCES"), text, false, held, cash.subtract(feeBase)));
        if (fee.signum() > 0) {
            lines.add(line(posting.account("LENDING_EARLY_FEES"), text, false, fee, feeBase));
        }
        Long journal = journals.postSystem("LOAN", a.branchId(), date, a.currencyCode(), rate, text, number, lines).getId();
        entities.flush();
        RequestContext c = RequestContext.get();
        jdbc.sql("""
                        insert into loan_advance (tenant_id, application_id, received_on, received, fee, held, released, status, receipt_number, reference, source_account_id, payment_method, journal_id, rate, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, 0, 'HELD', ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), a.id(), date, received, fee, held, number, reference, bank, way.name(), journal, rate, c.actor())).update();
        logs.audit("ADVANCE", TYPE, a.id(), null, Map.of("received", received, "fee", fee));
        sms.afterRepayment(a.id(), number, received, date);
        Map<String, String> out = new LinkedHashMap<>();
        out.put("receipt", number);
        int scale = posting.decimals(a.currencyCode());
        out.put("held", held.setScale(scale, RoundingMode.HALF_UP).toPlainString());
        out.put("fee", fee.setScale(scale, RoundingMode.HALF_UP).toPlainString());
        return out;
    }

    /** What is held for a loan, waiting for instalments to fall due. */
    BigDecimal heldFor(long application) {
        return jdbc.sql("select coalesce(sum(held - released), 0) from loan_advance where application_id = ? and status = 'HELD'").param(application).query(BigDecimal.class).single();
    }

    /**
     * Moves held money onto the loan for instalments that have fallen due, oldest money first. Safe to run again and again: it moves only what is due and held.
     * Returns what was moved.
     */
    public BigDecimal releaseDue(long id, LocalDate asOf) {
        Application a = lock(id);
        if (!a.status().equals("DISBURSED")) {
            return ZERO;
        }
        BigDecimal held = heldFor(id);
        if (held.signum() <= 0) {
            return ZERO;
        }
        List<Row> accrued = accrue(a, rows(id), asOf, lending.calendar());
        BigDecimal dueNow = accrued.stream().filter(x -> !x.due().isAfter(asOf)).map(x -> x.principalDue().add(x.interestDue()).add(x.penaltyDue())).reduce(ZERO, BigDecimal::add);
        BigDecimal move = held.min(dueNow);
        if (move.signum() <= 0) {
            return ZERO;
        }
        LocalDate last = jdbc.sql("select max(paid_date) from loan_repayment where application_id = ? and status = 'POSTED'").param(id).query((rs, i) -> rs.getObject(1, LocalDate.class)).list().stream().filter(Objects::nonNull).findFirst().orElse(null);
        LocalDate on = last != null && last.isAfter(asOf) ? last : asOf;
        applyPayment(a, new Repay(null, null, on, move, null, "From money held in advance", false), posting.account("LENDING_ADVANCES"), "ADVANCE");
        BigDecimal left = move;
        for (Map<String, Object> adv : jdbc.sql("select id, held - released remaining from loan_advance where application_id = ? and status = 'HELD' order by id for update").param(id).query().listOfRows()) {
            BigDecimal take = left.min((BigDecimal) adv.get("remaining"));
            if (take.signum() <= 0) {
                break;
            }
            jdbc.sql("update loan_advance set released = released + ?, status = if(released + ? >= held, 'RELEASED', status) where id = ?").params(take, take, adv.get("id")).update();
            left = left.subtract(take);
        }
        return move;
    }

    /** Puts the money on the loan: the schedule, the books and the receipt. The money comes from the account given (a bank or cash account, or the holding account for advances). */
    private Map<String, String> applyPayment(Application a, Repay r, long bank, String methodName) {
        long id = a.id();
        List<Row> before = rows(id);
        boolean settle = Boolean.TRUE.equals(r.settle());
        List<Row> rows = accrue(a, before, r.date(), lending.calendar());
        Position position = position(a, before, r.date(), lending.calendar());
        BigDecimal owed = settle ? position.settlement() : position.principal().add(position.interest()).add(position.penalty());
        if (r.amount().compareTo(owed) > 0) {
            throw ApiException.bad("Only " + owed.setScale(2, RoundingMode.HALF_UP) + " is owed");
        }
        if (settle && r.amount().compareTo(owed) != 0) {
            throw ApiException.bad("To settle early, pay exactly " + owed.setScale(2, RoundingMode.HALF_UP));
        }
        BigDecimal left = r.amount(), principal = ZERO, interest = ZERO, penalty = ZERO;
        for (Row row : rows) {
            // Settling early forgives interest on instalments that have not yet fallen due.
            BigDecimal waived = settle && row.due().isAfter(r.date()) ? row.interestDue() : ZERO;
            BigDecimal pen = left.min(row.penaltyDue());
            left = left.subtract(pen);
            BigDecimal inter = left.min(row.interestDue().subtract(waived));
            left = left.subtract(inter);
            BigDecimal princ = left.min(row.principalDue());
            left = left.subtract(princ);
            jdbc.sql("""
                            update loan_schedule set penalty_charged = ?, penalty_periods = ?, penalty_paid = penalty_paid + ?,
                              interest_paid = interest_paid + ?, interest_waived = interest_waived + ?, principal_paid = principal_paid + ?
                            where id = ?""")
                    .params(row.penaltyCharged(), row.penaltyPeriods(), pen, inter, waived, princ, row.id()).update();
            penalty = penalty.add(pen);
            interest = interest.add(inter);
            principal = principal.add(princ);
        }
        boolean cleared = rows(id).stream().allMatch(x -> x.principalDue().add(x.interestDue()).add(x.penaltyDue()).signum() == 0);
        BigDecimal rate = rate(a.currencyCode(), r.exchangeRate(), r.date());
        boolean allPrincipal = principal.compareTo(position.principal()) == 0;
        BigDecimal carried = allPrincipal ? a.baseOutstanding() : base(principal, a.exchangeRate()).min(a.baseOutstanding());
        BigDecimal cash = base(r.amount(), rate), penaltyBase = base(penalty, rate);
        // Interest earned earlier and now received clears what was accrued; only the rest is income now. A loan that is
        // cleared gives back whatever accrued interest was forgiven (early settlement).
        BigDecimal[] acc = accrued(id);
        int baseScale = posting.decimals(lending.baseCurrency());
        BigDecimal clearing = interest.min(acc[0]);
        BigDecimal clearingBase = clearing.signum() == 0 ? ZERO : clearing.compareTo(acc[0]) == 0 ? acc[1]
                : acc[1].multiply(clearing).divide(acc[0], baseScale, RoundingMode.HALF_UP);
        BigDecimal writeBack = cleared ? acc[0].subtract(clearing) : ZERO, writeBackBase = cleared ? acc[1].subtract(clearingBase) : ZERO;
        BigDecimal incomePart = interest.subtract(clearing), interestBase = base(incomePart, rate);
        String number = numbering.next(numbering.sequence(RequestContext.get().companyId(), a.branchId(), "LOAN_RECEIPT"), a.branchId(), r.date());
        String text = number + " " + a.number() + " " + a.client();
        List<SystemLine> lines = new ArrayList<>();
        lines.add(line(bank, text, true, r.amount(), cash));
        if (principal.signum() > 0 || carried.signum() > 0) {
            lines.add(line(a.portfolioAccountId(), text, false, principal, carried));
        }
        if (incomePart.signum() > 0) {
            lines.add(line(posting.account("LENDING_INTEREST"), text, false, incomePart, interestBase));
        }
        if (clearing.signum() > 0) {
            lines.add(line(posting.account("LENDING_INT_RECEIVABLE"), text, false, clearing, clearingBase));
        }
        if (writeBack.signum() > 0 || writeBackBase.signum() > 0) {
            lines.add(line(posting.account("LENDING_INTEREST"), text, true, writeBack, writeBackBase));
            lines.add(line(posting.account("LENDING_INT_RECEIVABLE"), text, false, writeBack, writeBackBase));
        }
        if (penalty.signum() > 0) {
            lines.add(line(posting.account("LENDING_PENALTIES"), text, false, penalty, penaltyBase));
        }
        BigDecimal difference = cash.subtract(carried).subtract(interestBase).subtract(clearingBase).subtract(penaltyBase);
        if (difference.signum() != 0) {
            boolean gain = difference.signum() > 0;
            lines.add(new SystemLine(posting.account(gain ? "FX_GAIN" : "FX_LOSS"), text, ZERO, ZERO,
                    gain ? ZERO : difference.abs(), gain ? difference.abs() : ZERO));
        }
        Long journal = journals.postSystem("LOAN", a.branchId(), r.date(), a.currencyCode(), rate, text, number, lines).getId();
        entities.flush();
        RequestContext c = RequestContext.get();
        jdbc.sql("""
                        insert into loan_repayment (tenant_id, application_id, receipt_number, paid_date, amount, principal, interest, penalty,
                          base_principal, account_id, reference, status, journal_id, before_state, created_by, created_at,
                          accrual_cleared, accrual_cleared_base, accrual_written_back, accrual_written_back_base, payment_method)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, ?, utc_timestamp(6), ?, ?, ?, ?, ?)""")
                .params(Arrays.asList(c.tenantId(), id, number, r.date(), r.amount(), principal, interest, penalty, carried, bank,
                        r.reference(), journal, json.writeValueAsString(before), c.actor(), clearing, clearingBase, writeBack, writeBackBase, methodName))
                .update();
        jdbc.sql("""
                        update loan_application set base_outstanding = base_outstanding - ?, status = ?, interest_receivable = interest_receivable - ?,
                          interest_receivable_base = interest_receivable_base - ?, interest_income = interest_income + ? - ? where id = ?""")
                .params(carried, cleared ? "CLOSED" : "DISBURSED", clearing.add(writeBack), clearingBase.add(writeBackBase), incomePart, writeBack, id).update();
        logs.audit("REPAY", TYPE, id, null, r);
        sms.afterRepayment(id, number, r.amount(), r.date());
        return Map.of("receipt", number);
    }


    /** Interest earned and not yet received on a loan, in the loan's currency and in the company's. */
    BigDecimal[] accrued(long application) {
        return jdbc.sql("select interest_receivable, interest_receivable_base from loan_application where id = ?").param(application)
                .query((rs, i) -> new BigDecimal[]{rs.getBigDecimal(1), rs.getBigDecimal(2)}).single();
    }

    /** Undoes the latest repayment of a loan, putting the schedule back exactly as it was. */
    @PostMapping("/applications/{id}/reverse-repayment")
    @PreAuthorize("hasAuthority('LON.REPAYMENT.REVERSE')")
    public void reverse(@PathVariable long id, @Valid @RequestBody OnDate body) {
        Application a = lock(id);
        require(a, "DISBURSED", "CLOSED");
        String lastMethod = jdbc.sql("select payment_method from loan_repayment where application_id = ? and status = 'POSTED' order by id desc limit 1").param(id).query(String.class).list().stream().filter(Objects::nonNull).findFirst().orElse("");
        if (lastMethod.equals("ADVANCE")) {
            throw ApiException.bad("The latest payment was taken from money held in advance. Refund the advance instead of reversing this payment");
        }
        record Last(long id, long journalId, BigDecimal basePrincipal, String beforeState, BigDecimal interest, BigDecimal accrualCleared,
                    BigDecimal accrualClearedBase, BigDecimal accrualWrittenBack, BigDecimal accrualWrittenBackBase) {
        }
        Last last = jdbc.sql("""
                        select id, journal_id, base_principal, before_state, interest, accrual_cleared, accrual_cleared_base, accrual_written_back,
                               accrual_written_back_base from loan_repayment
                        where application_id = ? and status = 'POSTED' order by id desc limit 1""")
                .param(id).query(Last.class).optional().orElseThrow(() -> ApiException.bad("Nothing has been repaid"));
        if (jdbc.sql("""
                        select (select count(*) from loan_reschedule r where r.application_id = rp.application_id and not r.undone and r.created_at > rp.created_at)
                             + (select count(*) from loan_transfer t where t.application_id = rp.application_id and t.created_at > rp.created_at)
                        from loan_repayment rp where rp.id = ?""").param(last.id()).query(Long.class).single() > 0) {
            throw ApiException.bad("The loan was rescheduled or moved to another branch after that repayment, so it cannot be reversed. Undo the reschedule first");
        }
        journals.reverseSystem(last.journalId(), body.date());
        for (var row : json.readTree(last.beforeState())) {
            jdbc.sql("""
                            update loan_schedule set principal_paid = ?, interest_paid = ?, interest_waived = ?, penalty_charged = ?,
                              penalty_paid = ?, penalty_periods = ? where id = ? and application_id = ?""")
                    .params(row.get("principalPaid").decimalValue(), row.get("interestPaid").decimalValue(),
                            row.get("interestWaived").decimalValue(), row.get("penaltyCharged").decimalValue(),
                            row.get("penaltyPaid").decimalValue(), row.get("penaltyPeriods").asInt(), row.get("id").asLong(), id)
                    .update();
        }
        jdbc.sql("update loan_repayment set status = 'CANCELLED' where id = ?").param(last.id()).update();
        jdbc.sql("""
                        update loan_application set base_outstanding = base_outstanding + ?, status = 'DISBURSED', interest_receivable = interest_receivable + ?,
                          interest_receivable_base = interest_receivable_base + ?, interest_income = interest_income - ? + ? where id = ?""")
                .params(last.basePrincipal(), last.accrualCleared().add(last.accrualWrittenBack()), last.accrualClearedBase().add(last.accrualWrittenBackBase()),
                        last.interest().subtract(last.accrualCleared()), last.accrualWrittenBack(), id).update();
        logs.audit("REVERSE", "LOAN_REPAYMENT", last.id(), null, null);
    }

    @GetMapping("/repayments")
    @PreAuthorize("hasAuthority('LON.REPAYMENT.VIEW')")
    public PageResult<Receipt> repayments(@RequestParam Map<String, String> params) {
        return Listing.inMemory(receipts(null), params, r -> r.receipt() + " " + r.number() + " " + r.client());
    }

    // ---- money received ahead of its due date

    @GetMapping("/advances")
    @PreAuthorize("hasAuthority('LON.ADVANCE.VIEW')")
    public List<Map<String, Object>> advances() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select v.id, v.application_id applicationId, a.number, cl.full_name client, a.currency_code currencyCode, cast(v.received_on as char) receivedOn, v.received, v.fee, v.held, v.released,
                          v.held - v.released remaining, v.status, v.receipt_number receipt, v.payment_method paymentMethod,
                          (select cast(min(s.due_date) as char) from loan_schedule s where s.application_id = a.id and s.principal + s.interest - s.principal_paid - s.interest_paid - s.interest_waived > 0 and s.due_date >= curdate()) nextDue
                        from loan_advance v join loan_application a on a.id = v.application_id join loan_client cl on cl.id = a.client_id
                        where a.company_id = ? and a.tenant_id = ? order by (v.status = 'HELD') desc, v.id desc limit 1000""").params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    /** Moves held money onto loans whose instalments have fallen due. This also runs by itself every hour. */
    @PostMapping("/advances/release")
    @PreAuthorize("hasAuthority('LON.ADVANCE.CREATE')")
    public Map<String, Object> releaseAll() {
        RequestContext c = RequestContext.get();
        return releaseCompany(c.companyId(), c.tenantId(), LocalDate.now());
    }

    public Map<String, Object> releaseCompany(long company, long tenant, LocalDate asOf) {
        BigDecimal moved = ZERO;
        int loans = 0;
        for (Long id : jdbc.sql("select distinct a.id from loan_advance v join loan_application a on a.id = v.application_id where v.status = 'HELD' and a.company_id = ? and a.tenant_id = ?").params(company, tenant).query(Long.class).list()) {
            BigDecimal m = releaseDue(id, asOf);
            if (m.signum() > 0) {
                moved = moved.add(m);
                loans++;
            }
        }
        return Map.of("loans", loans, "moved", moved);
    }

    /** Gives back what is still held, for a client who changed their mind. The charge taken is not returned. */
    @PostMapping("/applications/{id}/advances/{advanceId}/refund")
    @PreAuthorize("hasAuthority('LON.ADVANCE.CREATE')")
    public void refundAdvance(@PathVariable long id, @PathVariable long advanceId, @Valid @RequestBody Repay r) {
        Application a = lock(id);
        Map<String, Object> adv = jdbc.sql("select held - released remaining, status, rate from loan_advance where id = ? and application_id = ? for update").params(advanceId, id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        BigDecimal remaining = (BigDecimal) adv.get("remaining");
        if (!"HELD".equals(adv.get("status")) || remaining.signum() <= 0) {
            throw ApiException.bad("There is nothing left to refund");
        }
        Method way = method(r.paymentMethodId(), r.accountId());
        long bank = money(way.accountId());
        BigDecimal rate = (BigDecimal) adv.get("rate");
        BigDecimal base = base(remaining, rate);
        String text = "Refund of money held in advance, " + a.number() + " " + a.client();
        List<SystemLine> lines = List.of(line(posting.account("LENDING_ADVANCES"), text, true, remaining, base), line(bank, text, false, remaining, base));
        journals.postSystem("LOAN", a.branchId(), r.date(), a.currencyCode(), rate, text, a.number(), lines);
        entities.flush();
        jdbc.sql("update loan_advance set released = held, status = 'REFUNDED' where id = ?").param(advanceId).update();
        logs.audit("REFUND_ADVANCE", TYPE, id, null, Map.of("amount", remaining));
    }

    // ---- portfolio

    @GetMapping("/portfolio")
    @PreAuthorize("hasAuthority('LON.PORTFOLIO.VIEW')")
    public List<PortfolioRow> portfolio() {
        LoanMath.Calendar calendar = lending.calendar();
        return applications(null).stream().filter(a -> a.status().equals("DISBURSED")).map(a -> {
            Position p = position(a, rows(a.id()), LocalDate.now(), calendar);
            return new PortfolioRow(a.id(), a.number(), a.client(), a.product(), a.currencyCode(), a.amount(), a.disbursedDate(),
                    p.principal(), p.interest(), p.penalty(), p.arrears(), p.daysInArrears(), p.nextDue());
        }).toList();
    }

    // ---- the arithmetic

    /** Adds penalties that have fallen due on unpaid instalments up to a date. */
    public List<Row> accrue(Application a, List<Row> rows, LocalDate asOf, LoanMath.Calendar calendar) {
        Terms t = a.terms();
        int scale = posting.decimals(a.currencyCode());
        BigDecimal outstanding = rows.stream().map(Row::principalDue).reduce(ZERO, BigDecimal::add);
        return rows.stream().map(row -> {
            if (row.principalDue().add(row.interestDue()).signum() <= 0) {
                return row;
            }
            int periods = LoanMath.penaltyPeriods(row.due(), asOf, t, calendar);
            if (periods <= row.penaltyPeriods()) {
                return row;
            }
            BigDecimal each = t.penaltyType().equals("FIXED") ? t.penaltyRate() : (switch (t.penaltyBase()) {
                case "OVERDUE_INSTALMENT" -> row.principalDue().add(row.interestDue());
                case "OUTSTANDING_LOAN" -> outstanding;
                default -> row.principalDue();
            }).multiply(t.penaltyRate()).movePointLeft(2);
            BigDecimal added = each.multiply(BigDecimal.valueOf(periods - row.penaltyPeriods())).setScale(scale, RoundingMode.HALF_UP);
            return new Row(row.id(), row.no(), row.due(), row.principal(), row.interest(), row.principalPaid(), row.interestPaid(),
                    row.interestWaived(), row.penaltyCharged().add(added), row.penaltyPaid(), periods);
        }).toList();
    }

    public Position position(Application a, List<Row> stored, LocalDate asOf, LoanMath.Calendar calendar) {
        List<Row> rows = accrue(a, stored, asOf, calendar);
        BigDecimal principal = ZERO, interest = ZERO, penalty = ZERO, arrears = ZERO, notYetEarned = ZERO;
        LocalDate oldest = null;
        String next = null;
        for (Row row : rows) {
            principal = principal.add(row.principalDue());
            interest = interest.add(row.interestDue());
            penalty = penalty.add(row.penaltyDue());
            BigDecimal due = row.principalDue().add(row.interestDue());
            if (due.signum() > 0 && row.due().isBefore(asOf)) {
                arrears = arrears.add(due).add(row.penaltyDue());
                oldest = oldest == null ? row.due() : oldest;
            } else if (due.signum() > 0 && next == null) {
                next = row.due().toString();
            }
            if (row.due().isAfter(asOf)) {
                notYetEarned = notYetEarned.add(row.interestDue());
            }
        }
        return new Position(principal, interest, penalty, arrears, oldest == null ? 0 : (int) ChronoUnit.DAYS.between(oldest, asOf),
                principal.add(interest).add(penalty).subtract(notYetEarned), next);
    }

    private List<LoanMath.Instalment> schedule(ApplicationRequest r) {
        return LoanMath.schedule(r.amount(), r.terms(), r.firstDueDate(), lending.calendar(), posting.decimals(r.currencyCode()));
    }

    private BigDecimal fee(ApplicationRequest r) {
        BigDecimal fee = r.terms().feeType().equals("PERCENT") ? r.amount().multiply(r.terms().feeValue()).movePointLeft(2) : r.terms().feeValue();
        fee = fee.setScale(posting.decimals(r.currencyCode()), RoundingMode.HALF_UP);
        if (fee.compareTo(r.amount()) >= 0) {
            throw ApiException.bad("The processing fee must be less than the loan");
        }
        return fee;
    }

    private void check(ApplicationRequest r) {
        RequestContext c = RequestContext.get();
        requireApprovedClient(r.clientId());
        record Limits(String currencyCode, BigDecimal minAmount, BigDecimal maxAmount, boolean active) {
        }
        Limits p = jdbc.sql("select currency_code, min_amount, max_amount, active from loan_product where id = ? and company_id = ? and tenant_id = ?")
                .params(r.productId(), c.companyId(), c.tenantId()).query(Limits.class).optional()
                .orElseThrow(() -> ApiException.bad("Choose a loan product"));
        if (!p.active()) {
            throw ApiException.bad("That product is no longer offered");
        }
        if (!p.currencyCode().equals(r.currencyCode())) {
            throw ApiException.bad("This product is lent in " + p.currencyCode());
        }
        if (p.minAmount() != null && r.amount().compareTo(p.minAmount()) < 0 || p.maxAmount() != null && r.amount().compareTo(p.maxAmount()) > 0) {
            throw ApiException.bad("The amount is outside what this product allows");
        }
    }

    private void requireApprovedClient(long client) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from loan_client where id = ? and company_id = ? and tenant_id = ? and status = 'APPROVED'")
                .params(client, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Only an approved client can borrow");
        }
    }

    private void fill(long id, ApplicationRequest r) {
        Terms t = r.terms();
        jdbc.sql("""
                        update loan_application set client_id = ?, product_id = ?, currency_code = ?, amount = ?, purpose = ?, notes = ?,
                          fee_type = ?, fee_value = ?, fee_amount = ?, interest_rate = ?, rate_frequency = ?, method = ?,
                          repayment_frequency = ?, instalments = ?, first_due_date = ?, penalty_type = ?, penalty_rate = ?,
                          penalty_base = ?, penalty_frequency = ?, grace_days = ? where id = ?""")
                .params(Arrays.asList(r.clientId(), r.productId(), r.currencyCode(), r.amount(), r.purpose(), r.notes(), t.feeType(),
                        t.feeValue(), fee(r), t.interestRate(), t.rateFrequency(), t.method(), t.repaymentFrequency(), t.instalments(),
                        r.firstDueDate(), t.penaltyType(), t.penaltyRate(), t.penaltyBase(), t.penaltyFrequency(), t.graceDays(), id))
                .update();
        // the product's insurance, as a premium kept from the money paid out
        BigDecimal percent = jdbc.sql("select insurance_percent from loan_product where id = ?").param(r.productId()).query(BigDecimal.class).optional().orElse(ZERO);
        jdbc.sql("update loan_application set insurance_percent = ?, insurance_amount = ? where id = ?")
                .params(percent, r.amount().multiply(percent).movePointLeft(2).setScale(posting.decimals(r.currencyCode()), RoundingMode.HALF_UP), id).update();
        jdbc.sql("delete from loan_schedule where application_id = ?").param(id).update();
        for (var row : schedule(r)) {
            jdbc.sql("insert into loan_schedule (application_id, instalment_no, due_date, principal, interest) values (?, ?, ?, ?, ?)")
                    .params(id, row.no(), row.due(), row.principal(), row.interest()).update();
        }
    }

    // ---- reading

    public List<Application> applications(Long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql(SELECT + """
                        where a.company_id = :company and a.tenant_id = :tenant and (:branch is null or a.branch_id = :branch)
                          and (:id is null or a.id = :id)
                        order by a.id desc limit 5000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("id", id)
                .query(Application.class).list();
    }

    private static final String SELECT = """
                        select a.id, a.branch_id, a.number, a.client_id, k.full_name client, a.product_id, p.name product, a.currency_code,
                               a.amount, a.purpose, a.notes, a.fee_type, a.fee_value, a.fee_amount, a.interest_rate, a.rate_frequency,
                               a.method, a.repayment_frequency, a.instalments, cast(a.first_due_date as char) first_due_date,
                               a.penalty_type, a.penalty_rate, a.penalty_base, a.penalty_frequency, a.grace_days, a.status,
                               a.decision_note, cast(a.disbursed_date as char) disbursed_date, a.portfolio_account_id, a.exchange_rate,
                               a.base_outstanding, a.journal_id
                        from loan_application a join loan_client k on k.id = a.client_id join loan_product p on p.id = a.product_id
                        """;

    /** Every loan of the company in a status, whichever branch holds it. Used by the risk reports. */
    public List<Application> inStatus(String status) {
        RequestContext c = RequestContext.get();
        return jdbc.sql(SELECT + """
                        where a.company_id = :company and a.tenant_id = :tenant and a.status = :status order by a.id""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("status", status).query(Application.class).list();
    }

    /** Schedules of every disbursed loan of the company in one go. */
    public Map<Long, List<Row>> schedules() {
        RequestContext c = RequestContext.get();
        Map<Long, List<Row>> out = new HashMap<>();
        jdbc.sql("""
                        select s.application_id, s.id, s.instalment_no, s.due_date, s.principal, s.interest, s.principal_paid, s.interest_paid,
                               s.interest_waived, s.penalty_charged, s.penalty_paid, s.penalty_periods
                        from loan_schedule s join loan_application a on a.id = s.application_id
                        where a.company_id = ? and a.tenant_id = ? and a.status = 'DISBURSED' order by s.application_id, s.instalment_no""")
                .params(c.companyId(), c.tenantId())
                .query((rs, i) -> {
                    out.computeIfAbsent(rs.getLong(1), k -> new ArrayList<>()).add(new Row(rs.getLong(2), rs.getInt(3), rs.getObject(4, LocalDate.class),
                            rs.getBigDecimal(5), rs.getBigDecimal(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getBigDecimal(9), rs.getBigDecimal(10),
                            rs.getBigDecimal(11), rs.getInt(12)));
                    return 0;
                }).list();
        return out;
    }

    public Application find(long id) {
        return applications(id).stream().findFirst().orElseThrow(ApiException::notFound);
    }

    /** Holds the row so two people cannot act on the same loan at once. */
    public Application lock(long id) {
        jdbc.sql("select id from loan_application where id = ? and tenant_id = ? for update").params(id, RequestContext.get().tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        Application a = find(id);
        if (Lending.branch() != a.branchId()) {
            throw ApiException.bad("Switch to the branch that holds this loan");
        }
        return a;
    }

    public List<Row> rows(long application) {
        return jdbc.sql("""
                        select id, instalment_no, due_date, principal, interest, principal_paid, interest_paid, interest_waived,
                               penalty_charged, penalty_paid, penalty_periods
                        from loan_schedule where application_id = ? order by instalment_no""")
                .param(application)
                .query((rs, i) -> new Row(rs.getLong(1), rs.getInt(2), rs.getObject(3, LocalDate.class), rs.getBigDecimal(4),
                        rs.getBigDecimal(5), rs.getBigDecimal(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getBigDecimal(9),
                        rs.getBigDecimal(10), rs.getInt(11)))
                .list();
    }

    private List<Receipt> receipts(Long application) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select r.id, r.application_id, r.receipt_number receipt, cast(r.paid_date as char) date, a.number, k.full_name client,
                               a.currency_code, r.amount, r.principal, r.interest, r.penalty, r.reference, r.status, r.payment_method paymentMethod
                        from loan_repayment r join loan_application a on a.id = r.application_id join loan_client k on k.id = a.client_id
                        where a.company_id = :company and a.tenant_id = :tenant and (:branch is null or a.branch_id = :branch)
                          and (:id is null or r.application_id = :id)
                        order by r.id desc limit 5000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("id", application)
                .query(Receipt.class).list();
    }

    private Optional<ApprovalRule> rule(Application a) {
        return approvals.ruleFor(TYPE, RequestContext.get().companyId(), a.branchId(),
                base(a.amount(), rate(a.currencyCode(), null, LocalDate.now())));
    }

    private void status(long id, String status, String note) {
        jdbc.sql("update loan_application set status = ?, decision_note = ? where id = ?").params(Arrays.asList(status, note, id)).update();
    }

    public long money(Long account) {
        if (banks.moneyAccounts().stream().noneMatch(a -> a.id().equals(account))) {
            throw ApiException.bad("Choose a bank or cash account");
        }
        return account;
    }

    public BigDecimal rate(String currency, BigDecimal given, LocalDate date) {
        if (currency.equals(lending.baseCurrency())) {
            return BigDecimal.ONE;
        }
        RequestContext c = RequestContext.get();
        return given != null ? given : jdbc.sql("""
                        select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ?
                        and rate_date <= ? and not is_deleted order by rate_date desc limit 1""")
                .params(c.companyId(), c.tenantId(), currency, date).query(BigDecimal.class).optional()
                .orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + date));
    }

    /** What the loan is worth in the company's own currency today. */
    public BigDecimal baseOf(Application a) {
        return base(a.amount(), rate(a.currencyCode(), null, LocalDate.now()));
    }

    public BigDecimal base(BigDecimal amount, BigDecimal rate) {
        return amount.multiply(rate).setScale(posting.decimals(lending.baseCurrency()), RoundingMode.HALF_UP);
    }

    static SystemLine line(long account, String text, boolean debit, BigDecimal amount, BigDecimal base) {
        return debit ? new SystemLine(account, text, amount, ZERO, base, ZERO) : new SystemLine(account, text, ZERO, amount, ZERO, base);
    }

    /** Where the product asks for it, a loan cannot be approved until a credit officer has been through it. */
    void requireCreditReview(Application a) {
        List<String> bureau = bureaus.blocks(a.id());
        if (!bureau.isEmpty()) {
            throw ApiException.bad("Credit bureau check: " + String.join("; ", bureau));
        }
        if (!jdbc.sql("select require_credit_review from loan_product where id = ?").param(a.productId()).query(Boolean.class).optional().orElse(false)) {
            return;
        }
        Object credit = jdbc.sql("select credit_status from loan_application where id = ?").param(a.id()).query().singleRow().get("credit_status");
        if (!"RECOMMENDED".equals(credit)) {
            throw ApiException.bad("This loan has not been through credit review. The loan officer sends it to credit, and a credit officer recommends it, before it can be approved");
        }
    }

    static void require(Application a, String... statuses) {
        if (!List.of(statuses).contains(a.status())) {
            throw ApiException.bad("Not possible while the loan is " + a.status().toLowerCase(Locale.ROOT));
        }
    }
}
