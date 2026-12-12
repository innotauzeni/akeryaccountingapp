package com.telaccount.accounting.lending;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.lending.LoanAccountController.Application;
import com.telaccount.accounting.lending.LoanAccountController.Position;
import com.telaccount.accounting.lending.LoanAccountController.Row;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * What a branch may and may not do on its own, and what can happen to a loan during its life: referral to head office, rescheduling,
 * waiving penalties and moving the loan to another branch.
 */
@RestController
@RequestMapping("/api/lending")
@Transactional
class LoanAuthorityController {
    private static final BigDecimal ZERO = BigDecimal.ZERO;
    private static final String TYPE = "LOAN_APPLICATION";

    record LimitRequest(@NotNull @PositiveOrZero Long branchId, @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal maxLoan,
                        @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal maxPortfolio,
                        @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal maxClientExposure,
                        @PositiveOrZero @Max(1000) Integer maxClientLoans, @PositiveOrZero @Max(20) Integer maxReschedules,
                        @PositiveOrZero @Max(365) Integer restructureFloorDays, @PositiveOrZero @Max(1000) Integer restructureProbationDays,
                        @PositiveOrZero @Max(365) Integer groupBlockDays) {
    }

    record Note(@Size(max = 250) String note) {
    }

    record Reschedule(@NotNull @Min(1) @Max(600) Integer instalments, @NotNull LocalDate firstDueDate,
                      @PositiveOrZero @Max(1000) BigDecimal interestRate,
                      @Pattern(regexp = "DAILY|WEEKLY|FORTNIGHTLY|MONTHLY") String repaymentFrequency, Boolean waivePenalties,
                      @NotBlank @Size(max = 250) String reason) {
    }

    record Transfer(@NotNull Long branchId, @NotNull LocalDate date, @Size(max = 250) String note) {
    }

    private final JdbcClient jdbc;
    private final LoanAccountController accounts;
    private final LoanLimits limits;
    private final Lending lending;
    private final JournalService journals;
    private final PostingService posting;
    private final LogService logs;
    private final EntityManager entities;
    private final ObjectMapper json;

    LoanAuthorityController(JdbcClient jdbc, LoanAccountController accounts, LoanLimits limits, Lending lending, JournalService journals,
                            PostingService posting, LogService logs, EntityManager entities, ObjectMapper json) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.limits = limits;
        this.lending = lending;
        this.journals = journals;
        this.posting = posting;
        this.logs = logs;
        this.entities = entities;
        this.json = json;
    }

    // ---- limits

    @GetMapping("/limits")
    @PreAuthorize("hasAuthority('LON.LIMIT.VIEW')")
    Map<String, Object> limits() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> branches = jdbc.sql("""
                        select b.id branchId, b.name, l.max_loan maxLoan, l.max_portfolio maxPortfolio, l.max_client_exposure maxClientExposure,
                               l.max_client_loans maxClientLoans, l.max_reschedules maxReschedules,
                               (select coalesce(sum(a.base_outstanding), 0) from loan_application a where a.branch_id = b.id and a.status = 'DISBURSED') outstanding,
                               (select count(*) from loan_application a where a.branch_id = b.id and a.status = 'DISBURSED') loans
                        from branch b left join loan_limit l on l.company_id = b.company_id and l.branch_id = b.id
                        where b.company_id = ? and b.tenant_id = ? and not b.is_deleted and (? is null or b.id = ?) order by b.name""")
                .params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query().listOfRows();
        return Map.of("defaults", limits.defaults(), "branches", branches,
                "waiting", jdbc.sql("select count(*) from loan_application where company_id = ? and tenant_id = ? and status = 'REFERRED'")
                        .params(c.companyId(), c.tenantId()).query(Long.class).single());
    }

    /** A blank limit means no limit. A branch of 0 is the company default. */
    @PutMapping("/limits")
    @PreAuthorize("hasAuthority('LON.LIMIT.EDIT')")
    void setLimit(@Valid @RequestBody LimitRequest r) {
        RequestContext c = RequestContext.get();
        if (r.branchId() != 0 && jdbc.sql("select count(*) from branch where id = ? and company_id = ? and tenant_id = ?")
                .params(r.branchId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown branch");
        }
        jdbc.sql("""
                        insert into loan_limit (company_id, branch_id, tenant_id, max_loan, max_portfolio, max_client_exposure, max_client_loans, max_reschedules,
                          restructure_floor_days, restructure_probation_days, group_block_days)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        on duplicate key update max_loan = values(max_loan), max_portfolio = values(max_portfolio), max_client_exposure = values(max_client_exposure),
                          max_client_loans = values(max_client_loans), max_reschedules = values(max_reschedules),
                          restructure_floor_days = values(restructure_floor_days), restructure_probation_days = values(restructure_probation_days),
                          group_block_days = values(group_block_days)""")
                .params(Arrays.asList(c.companyId(), r.branchId(), c.tenantId(), r.maxLoan(), r.maxPortfolio(), r.maxClientExposure(), r.maxClientLoans(), r.maxReschedules(),
                        r.restructureFloorDays(), r.restructureProbationDays(), r.groupBlockDays()))
                .update();
        logs.audit("LIMITS", TYPE, null, null, r);
    }

    // ---- referral to head office

    /** Sends a loan the branch may not lend on its own to head office. */
    @PostMapping("/applications/{id}/refer")
    @PreAuthorize("hasAuthority('LON.APPLICATION.SUBMIT')")
    void refer(@PathVariable long id, @Valid @RequestBody Note body) {
        Application a = accounts.lock(id);
        LoanAccountController.require(a, "PENDING", "APPROVED");
        String breach = limits.breach(a.branchId(), a.clientId(), accounts.baseOf(a));
        if (breach == null) {
            throw ApiException.bad("This loan is within what the branch may lend, so there is nothing to refer");
        }
        jdbc.sql("update loan_application set status = 'REFERRED', ho_approved = 0, decision_note = ? where id = ?")
                .params(breach + (body.note() == null || body.note().isBlank() ? "" : ". " + body.note()), id).update();
        logs.audit("REFER", TYPE, id, null, body);
    }

    /** Head office decides a referred loan, from the all-branches view. Approval lets the branch lend it despite its limits. */
    @PostMapping("/applications/{id}/head-office/{decision:approve|reject}")
    @PreAuthorize("hasAuthority('LON.LIMIT.APPROVE')")
    void headOffice(@PathVariable long id, @PathVariable String decision, @Valid @RequestBody Note body) {
        lockAny(id);
        Application a = accounts.find(id);
        LoanAccountController.require(a, "REFERRED");
        RequestContext c = RequestContext.get();
        if (decision.equals("approve")) {
            jdbc.sql("update loan_application set status = 'APPROVED', ho_approved = 1, ho_by = ?, ho_note = ?, decision_note = ? where id = ?")
                    .params(c.actor(), body.note(), body.note(), id).update();
        } else {
            jdbc.sql("update loan_application set status = 'REJECTED', ho_approved = 0, decision_note = ? where id = ?").params(body.note(), id).update();
        }
        logs.audit("HEAD_OFFICE_" + decision.toUpperCase(Locale.ROOT), TYPE, id, null, body);
    }

    // ---- rescheduling

    /** Everything a reschedule works out before anything is written: what is owed, what moves to the first new instalment, and the new schedule. */
    record Plan(List<Row> stored, List<Row> rows, BigDecimal principal, BigDecimal carriedInterest, BigDecimal penalty, BigDecimal waived, BigDecimal carriedPenalty,
                BigDecimal rate, Terms terms, List<LoanMath.Instalment> schedule) {
    }

    Plan plan(Application a, int instalments, LocalDate firstDue, BigDecimal newRate, String newFrequency, boolean waive, LocalDate today, LoanMath.Calendar calendar) {
        List<Row> stored = accounts.rows(a.id());
        List<Row> rows = accounts.accrue(a, stored, today, calendar);
        BigDecimal principal = rows.stream().map(Row::principalDue).reduce(ZERO, BigDecimal::add);
        if (principal.signum() <= 0) {
            throw ApiException.bad("No principal is owed");
        }
        BigDecimal carriedInterest = rows.stream().filter(x -> !x.due().isAfter(today)).map(Row::interestDue).reduce(ZERO, BigDecimal::add);
        BigDecimal penalty = rows.stream().map(Row::penaltyDue).reduce(ZERO, BigDecimal::add);
        BigDecimal waived = waive ? penalty : ZERO;
        Terms t = a.terms();
        BigDecimal rate = newRate == null ? t.interestRate() : newRate;
        Terms nt = new Terms(t.feeType(), t.feeValue(), rate, t.rateFrequency(), t.method(), newFrequency == null ? t.repaymentFrequency() : newFrequency, instalments,
                t.penaltyType(), t.penaltyRate(), t.penaltyBase(), t.penaltyFrequency(), t.graceDays());
        return new Plan(stored, rows, principal, carriedInterest, penalty, waived, penalty.subtract(waived), rate, nt,
                LoanMath.schedule(principal, nt, firstDue, calendar, posting.decimals(a.currencyCode())));
    }

    record Look(@NotNull @Min(1) @Max(600) Integer instalments, @NotNull LocalDate firstDueDate, @PositiveOrZero @Max(1000) BigDecimal interestRate,
                @Pattern(regexp = "DAILY|WEEKLY|FORTNIGHTLY|MONTHLY") String repaymentFrequency, Boolean waivePenalties) {
    }

    /** Shows the new schedule and every formula behind it, for flat and for reducing balance, before anything is changed. */
    @PostMapping("/applications/{id}/reschedule/preview")
    @PreAuthorize("hasAuthority('LON.APPLICATION.POST')")
    Map<String, Object> previewReschedule(@PathVariable long id, @Valid @RequestBody Look r) {
        Application a = accounts.find(id);
        LoanAccountController.require(a, "DISBURSED");
        LocalDate today = LocalDate.now();
        LoanMath.Calendar calendar = lending.calendar();
        Plan p = plan(a, r.instalments(), r.firstDueDate(), r.interestRate(), r.repaymentFrequency(), Boolean.TRUE.equals(r.waivePenalties()), today, calendar);
        int scale = posting.decimals(a.currencyCode());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("currency", a.currencyCode());
        out.put("method", p.terms().method());
        out.put("principal", p.principal());
        out.put("carriedInterest", p.carriedInterest());
        out.put("penalty", p.penalty());
        out.put("waivedPenalty", p.waived());
        out.put("carriedPenalty", p.carriedPenalty());
        out.put("rate", p.rate());
        out.put("instalments", p.terms().instalments());
        BigDecimal interest = p.schedule().stream().map(LoanMath.Instalment::interest).reduce(ZERO, BigDecimal::add);
        out.put("newInterest", interest);
        out.put("firstInstalmentWithCarried", p.schedule().getFirst().principal().add(p.schedule().getFirst().interest()).add(p.carriedInterest()).add(p.carriedPenalty()));
        out.put("schedule", LoanWorkings.table(p.principal(), p.schedule()));
        out.put("workings", LoanWorkings.maps(LoanWorkings.steps(p.principal(), p.terms(), p.schedule(), ZERO, ZERO, scale)));
        out.put("rules", LoanWorkings.maps(LoanWorkings.rules(p.terms())));
        out.put("effective", LoanWorkings.effective(p.principal(), p.schedule(), ZERO, ZERO, LoanMath.rates(p.terms()).perYear()));
        out.put("comparison", LoanWorkings.compare(p.principal(), p.terms(), r.firstDueDate(), calendar, ZERO, ZERO, scale));
        return out;
    }

    /**
     * Replaces what is still owed with a new schedule. Principal still owed is spread over the new instalments; interest and penalties already due
     * are carried to the first of them (penalties may be waived). The old instalments are closed, and kept so it can be undone.
     */
    @PostMapping("/applications/{id}/reschedule")
    @PreAuthorize("hasAuthority('LON.APPLICATION.POST')")
    Map<String, Object> reschedule(@PathVariable long id, @Valid @RequestBody Reschedule r) {
        Application a = accounts.lock(id);
        LoanAccountController.require(a, "DISBURSED");
        LocalDate today = LocalDate.now();
        if (r.firstDueDate().isBefore(today)) {
            throw ApiException.bad("The first new due date cannot be in the past");
        }
        int max = limits.maxReschedules(a.branchId());
        long done = jdbc.sql("select count(*) from loan_reschedule where application_id = ? and not undone").param(id).query(Long.class).single();
        if (done >= max) {
            throw ApiException.bad("This loan has already been rescheduled " + done + (done == 1 ? " time" : " times") + ", the most allowed");
        }
        LoanMath.Calendar calendar = lending.calendar();
        Plan plan = plan(a, r.instalments(), r.firstDueDate(), r.interestRate(), r.repaymentFrequency(), Boolean.TRUE.equals(r.waivePenalties()), today, calendar);
        List<Row> stored = plan.stored(), rows = plan.rows();
        BigDecimal principal = plan.principal(), carriedInterest = plan.carriedInterest(), penalty = plan.penalty(), waived = plan.waived(), carriedPenalty = plan.carriedPenalty();
        // close what is open, remembering how it was
        List<Map<String, Object>> old = new ArrayList<>();
        for (int i = 0; i < rows.size(); i++) {
            Row now = rows.get(i), was = stored.get(i);
            if (now.principalDue().add(now.interestDue()).add(now.penaltyDue()).signum() <= 0) {
                continue;
            }
            old.add(Map.of("id", was.id(), "principal", was.principal(), "interest", was.interest(), "penaltyCharged", was.penaltyCharged(),
                    "penaltyPeriods", was.penaltyPeriods()));
            jdbc.sql("""
                            update loan_schedule set principal = principal_paid, interest = interest_paid + interest_waived, penalty_charged = penalty_paid,
                              penalty_periods = ? where id = ?""").params(now.penaltyPeriods(), was.id()).update();
        }
        // Interest earned and not yet received stays on the books only up to what is carried into the new schedule; the rest is given back.
        BigDecimal[] accrued = accounts.accrued(id);
        BigDecimal giveBack = accrued[0].subtract(carriedInterest).max(ZERO);
        if (giveBack.signum() > 0) {
            BigDecimal giveBackBase = giveBack.compareTo(accrued[0]) == 0 ? accrued[1]
                    : accrued[1].multiply(giveBack).divide(accrued[0], posting.decimals(lending.baseCurrency()), java.math.RoundingMode.HALF_UP);
            String text = "Accrued interest given back on rescheduling " + a.number() + " " + a.client();
            journals.postSystem("LOAN", a.branchId(), today, a.currencyCode(), a.exchangeRate() == null ? BigDecimal.ONE : a.exchangeRate(), text, a.number(), List.of(
                    LoanAccountController.line(posting.account("LENDING_INTEREST"), text, true, giveBack, giveBackBase),
                    LoanAccountController.line(posting.account("LENDING_INT_RECEIVABLE"), text, false, giveBack, giveBackBase)));
            entities.flush();
            jdbc.sql("update loan_application set interest_receivable = interest_receivable - ?, interest_receivable_base = interest_receivable_base - ?, interest_income = interest_income - ? where id = ?")
                    .params(giveBack, giveBackBase, giveBack, id).update();
        }
        BigDecimal rate = plan.rate();
        var schedule = plan.schedule();
        int first = jdbc.sql("select coalesce(max(instalment_no), 0) + 1 from loan_schedule where application_id = ?").param(id).query(Integer.class).single();
        for (int i = 0; i < schedule.size(); i++) {
            var row = schedule.get(i);
            jdbc.sql("insert into loan_schedule (application_id, instalment_no, due_date, principal, interest, penalty_charged, accrues_from, earned_upfront) values (?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(id, first + i, row.due(), row.principal(), i == 0 ? row.interest().add(carriedInterest) : row.interest(), i == 0 ? carriedPenalty : ZERO,
                            i == 0 ? today : null, i == 0 ? carriedInterest : ZERO).update();
        }
        RequestContext c = RequestContext.get();
        jdbc.sql("""
                        insert into loan_reschedule (tenant_id, application_id, rescheduled_on, reason, old_state, first_new_no, principal, instalments, interest_rate,
                          carried_interest, carried_penalty, waived_penalty, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), id, today, r.reason(), json.writeValueAsString(old), first, principal, r.instalments(), rate, carriedInterest,
                        carriedPenalty, waived, c.actor())).update();
        jdbc.sql("update loan_application set reschedule_count = reschedule_count + 1 where id = ?").param(id).update();
        jdbc.sql("delete from loan_snapshot where application_id = ?").param(id).update();
        logs.audit("RESCHEDULE", TYPE, id, null, r);
        return Map.of("instalments", schedule.size(), "principal", principal, "carriedInterest", carriedInterest, "carriedPenalty", carriedPenalty, "waivedPenalty", waived);
    }

    /** Puts the schedule back as it was, so long as nothing has been repaid since. */
    @PostMapping("/applications/{id}/undo-reschedule")
    @PreAuthorize("hasAuthority('LON.APPLICATION.POST')")
    void undoReschedule(@PathVariable long id) {
        accounts.lock(id);
        record Last(long id, String oldState, int firstNew) {
        }
        Last last = jdbc.sql("select id, old_state oldState, first_new_no firstNew from loan_reschedule where application_id = ? and not undone order by id desc limit 1")
                .param(id).query(Last.class).optional().orElseThrow(() -> ApiException.bad("The loan has not been rescheduled"));
        if (jdbc.sql("""
                        select count(*) from loan_repayment p where p.application_id = ? and p.status = 'POSTED'
                          and p.created_at > (select created_at from loan_reschedule where id = ?)""").params(id, last.id()).query(Long.class).single() > 0) {
            throw ApiException.bad("Repayments have been recorded since it was rescheduled: reverse them first");
        }
        jdbc.sql("delete from loan_schedule where application_id = ? and instalment_no >= ?").params(id, last.firstNew()).update();
        for (JsonNode row : json.readTree(last.oldState())) {
            jdbc.sql("update loan_schedule set principal = ?, interest = ?, penalty_charged = ?, penalty_periods = ? where id = ? and application_id = ?")
                    .params(row.get("principal").decimalValue(), row.get("interest").decimalValue(), row.get("penaltyCharged").decimalValue(),
                            row.get("penaltyPeriods").asInt(), row.get("id").asLong(), id).update();
        }
        jdbc.sql("update loan_reschedule set undone = 1 where id = ?").param(last.id()).update();
        jdbc.sql("update loan_application set reschedule_count = greatest(reschedule_count - 1, 0) where id = ?").param(id).update();
        jdbc.sql("delete from loan_snapshot where application_id = ?").param(id).update();
        logs.audit("UNDO_RESCHEDULE", TYPE, id, null, null);
    }

    // ---- waiving penalties

    @PostMapping("/applications/{id}/waive-penalties")
    @PreAuthorize("hasAuthority('LON.APPLICATION.POST')")
    Map<String, Object> waive(@PathVariable long id, @Valid @RequestBody Note body) {
        Application a = accounts.lock(id);
        LoanAccountController.require(a, "DISBURSED");
        List<Row> stored = accounts.rows(id);
        List<Row> rows = accounts.accrue(a, stored, LocalDate.now(), lending.calendar());
        BigDecimal total = rows.stream().map(Row::penaltyDue).reduce(ZERO, BigDecimal::add);
        if (total.signum() <= 0) {
            throw ApiException.bad("No penalties are owing");
        }
        for (int i = 0; i < rows.size(); i++) {
            if (rows.get(i).penaltyDue().signum() > 0) {
                jdbc.sql("update loan_schedule set penalty_charged = penalty_paid, penalty_periods = ? where id = ?")
                        .params(rows.get(i).penaltyPeriods(), stored.get(i).id()).update();
            }
        }
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into loan_waiver (tenant_id, application_id, waived_on, amount, note, created_by, created_at) values (?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), id, LocalDate.now(), total, body.note(), c.actor())).update();
        jdbc.sql("delete from loan_snapshot where application_id = ?").param(id).update();
        logs.audit("WAIVE_PENALTIES", TYPE, id, null, body);
        return Map.of("waived", total);
    }

    // ---- moving a loan to another branch

    /** The loan, and the money owed on it in the books, move to another branch. The branches settle through the inter-branch clearing account. */
    @PostMapping("/applications/{id}/transfer")
    @PreAuthorize("hasAuthority('LON.LIMIT.APPROVE')")
    void transfer(@PathVariable long id, @Valid @RequestBody Transfer body) {
        RequestContext c = RequestContext.get();
        lockAny(id);
        Application a = accounts.find(id);
        if (body.branchId() == a.branchId()) {
            throw ApiException.bad("The loan is already in that branch");
        }
        if (body.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        if (jdbc.sql("select count(*) from branch where id = ? and company_id = ? and tenant_id = ? and not is_deleted").params(body.branchId(), c.companyId(), c.tenantId())
                .query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown branch");
        }
        LoanAccountController.require(a, "PENDING", "SUBMITTED", "REFERRED", "APPROVED", "DISBURSED");
        Long out = null, in = null;
        BigDecimal base = ZERO;
        if (a.status().equals("DISBURSED")) {
            Position p = accounts.position(a, accounts.rows(id), LocalDate.now(), lending.calendar());
            base = a.baseOutstanding();
            if (base.signum() > 0) {
                BigDecimal rate = a.exchangeRate() == null ? BigDecimal.ONE : a.exchangeRate();
                long clearing = posting.account("CASH_TRANSFER");
                String text = "Loan " + a.number() + " " + a.client() + " moved from branch " + a.branchId() + " to " + body.branchId();
                // Interest earned and not yet received moves with the loan.
                BigDecimal[] owedInterest = accounts.accrued(id);
                long receivable = posting.account("LENDING_INT_RECEIVABLE");
                List<SystemLine> leaving = new ArrayList<>(List.of(LoanAccountController.line(clearing, text, true, p.principal(), base),
                        LoanAccountController.line(a.portfolioAccountId(), text, false, p.principal(), base)));
                List<SystemLine> arriving = new ArrayList<>(List.of(LoanAccountController.line(a.portfolioAccountId(), text, true, p.principal(), base),
                        LoanAccountController.line(clearing, text, false, p.principal(), base)));
                if (owedInterest[0].signum() > 0 || owedInterest[1].signum() > 0) {
                    leaving.add(LoanAccountController.line(clearing, text, true, owedInterest[0], owedInterest[1]));
                    leaving.add(LoanAccountController.line(receivable, text, false, owedInterest[0], owedInterest[1]));
                    arriving.add(LoanAccountController.line(receivable, text, true, owedInterest[0], owedInterest[1]));
                    arriving.add(LoanAccountController.line(clearing, text, false, owedInterest[0], owedInterest[1]));
                }
                out = journals.postSystem("LOAN", a.branchId(), body.date(), a.currencyCode(), rate, text, a.number(), leaving).getId();
                in = journals.postSystem("LOAN", body.branchId(), body.date(), a.currencyCode(), rate, text, a.number(), arriving).getId();
                entities.flush();
            }
        }
        jdbc.sql("insert into loan_transfer (tenant_id, application_id, from_branch, to_branch, transferred_on, base_amount, note, journal_out, journal_in, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), id, a.branchId(), body.branchId(), body.date(), base, body.note(), out, in, c.actor())).update();
        jdbc.sql("update loan_application set branch_id = ?, ho_approved = ho_approved where id = ?").params(body.branchId(), id).update();
        jdbc.sql("update loan_snapshot set branch_id = ? where application_id = ?").params(body.branchId(), id).update();
        logs.audit("TRANSFER", TYPE, id, null, body);
    }

    // ---- topping up: a new loan whose proceeds settle an earlier one

    record TopUp(@NotNull Long oldId, @NotNull Long accountId, @NotNull LocalDate date, @Positive BigDecimal exchangeRate) {
    }

    /** The running loans of the same client in the same branch and currency that a new loan could settle. */
    @GetMapping("/applications/{id}/refinanceable")
    @PreAuthorize("hasAuthority('LON.DISBURSE.POST')")
    List<Map<String, Object>> refinanceable(@PathVariable long id) {
        Application n = accounts.find(id);
        List<Map<String, Object>> out = new ArrayList<>();
        LoanMath.Calendar calendar = lending.calendar();
        for (Application o : accounts.applications(null)) {
            if (o.id() != id && o.clientId() == n.clientId() && o.status().equals("DISBURSED") && o.currencyCode().equals(n.currencyCode()) && o.branchId() == n.branchId()) {
                Position p = accounts.position(o, accounts.rows(o.id()), LocalDate.now(), calendar);
                out.add(Map.of("id", o.id(), "number", o.number(), "principal", p.principal(), "settlement", p.settlement()));
            }
        }
        return out;
    }

    /**
     * Settles the earlier loan early, then pays the new one out, so the client receives the new loan less the fee, the insurance and what was
     * still owed on the earlier one. The two are recorded one after the other: the old loan's payment first, so the client's total debt is not counted twice.
     */
    @PostMapping("/applications/{id}/top-up")
    @PreAuthorize("hasAuthority('LON.DISBURSE.POST') and hasAuthority('LON.REPAYMENT.CREATE')")
    Map<String, Object> topUp(@PathVariable long id, @Valid @RequestBody TopUp body) {
        Application n = accounts.lock(id);
        LoanAccountController.require(n, "APPROVED");
        Application o = accounts.lock(body.oldId());
        LoanAccountController.require(o, "DISBURSED");
        if (o.clientId() != n.clientId() || !o.currencyCode().equals(n.currencyCode()) || o.id() == n.id()) {
            throw ApiException.bad("The loan to settle must be a running loan of the same client in the same currency");
        }
        if (body.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        Position p = accounts.position(o, accounts.rows(o.id()), body.date(), lending.calendar());
        BigDecimal net = n.amount().subtract(n.feeAmount()).subtract(jdbc.sql("select insurance_amount from loan_application where id = ?").param(id).query(BigDecimal.class).single());
        if (p.settlement().compareTo(net) > 0) {
            throw ApiException.bad("The new loan, less its fee, does not cover the " + p.settlement().setScale(2, java.math.RoundingMode.HALF_UP) + " owed on the earlier one");
        }
        accounts.repay(o.id(), new LoanAccountController.Repay(body.accountId(), body.date(), p.settlement(), body.exchangeRate(), "Settled by " + n.number(), true));
        accounts.disburse(id, new LoanAccountController.Disburse(body.accountId(), body.date(), body.exchangeRate()));
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into loan_topup (tenant_id, new_application_id, old_application_id, settled, created_by, created_at) values (?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), id, o.id(), p.settlement(), c.actor()).update();
        jdbc.sql("update loan_application set refinanced_id = ? where id = ?").params(o.id(), id).update();
        logs.audit("TOP_UP", TYPE, id, null, body);
        return Map.of("settled", p.settlement(), "paidToClient", net.subtract(p.settlement()));
    }

    private void lockAny(long id) {
        jdbc.sql("select id from loan_application where id = ? and tenant_id = ? for update").params(id, RequestContext.get().tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
    }
}
