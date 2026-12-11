package com.telaccount.accounting.lending;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.lending.LoanAccountController.Application;
import com.telaccount.accounting.lending.LoanAccountController.Row;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.settings.SettingService;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Interest on client loans as it is earned. At the end of a month the interest each loan has earned so far, and has not yet
 * booked, is added to income and to "interest receivable"; when the client pays, the receivable is cleared instead of income
 * being booked again. Without a run, interest is booked when it is received, as before.
 */
@RestController
@RequestMapping("/api/lending")
@Transactional
class LoanInterestController {
    private static final BigDecimal ZERO = BigDecimal.ZERO;

    record OnDate(@NotNull LocalDate date) {
    }

    private record Plan(long loanId, long branchId, String number, String currency, BigDecimal amount, BigDecimal base) {
    }

    private final JdbcClient jdbc;
    private final LoanAccountController accounts;
    private final Lending lending;
    private final JournalService journals;
    private final PostingService posting;
    private final SettingService settings;
    private final EntityManager entities;
    private final LogService logs;

    LoanInterestController(JdbcClient jdbc, LoanAccountController accounts, Lending lending, JournalService journals, PostingService posting,
                           SettingService settings, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.lending = lending;
        this.journals = journals;
        this.posting = posting;
        this.settings = settings;
        this.entities = entities;
        this.logs = logs;
    }

    /** What each branch would add to income if the run were posted for this date. */
    @GetMapping("/interest-accrual")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Map<String, Object> preview(@RequestParam LocalDate date) {
        List<Plan> plans = plan(date);
        return summary(plans, date);
    }

    @PostMapping("/interest-accrual")
    @PreAuthorize("hasAuthority('LON.RISK.POST')")
    Map<String, Object> post(@Valid @RequestBody OnDate body) {
        RequestContext c = RequestContext.get();
        if (body.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        List<Plan> plans = plan(body.date());
        String currency = lending.baseCurrency();
        long income = posting.account("LENDING_INTEREST"), receivable = posting.account("LENDING_INT_RECEIVABLE");
        Map<Long, List<Plan>> byBranch = new LinkedHashMap<>();
        plans.forEach(p -> byBranch.computeIfAbsent(p.branchId(), k -> new ArrayList<>()).add(p));
        int journalsMade = 0;
        BigDecimal total = ZERO;
        for (var entry : byBranch.entrySet()) {
            BigDecimal base = entry.getValue().stream().map(Plan::base).reduce(ZERO, BigDecimal::add);
            if (base.signum() <= 0) {
                continue;
            }
            String text = "Interest accrued to " + body.date();
            Long journal = journals.postSystem("LOAN", entry.getKey(), body.date(), currency, BigDecimal.ONE, text, "ACCR " + body.date(), List.of(
                    LoanAccountController.line(receivable, text, true, base, base), LoanAccountController.line(income, text, false, base, base))).getId();
            entities.flush();
            for (Plan p : entry.getValue()) {
                jdbc.sql("update loan_application set interest_receivable = interest_receivable + ?, interest_receivable_base = interest_receivable_base + ?, interest_income = interest_income + ? where id = ?")
                        .params(p.amount(), p.base(), p.amount(), p.loanId()).update();
            }
            jdbc.sql("insert into loan_accrual_run (tenant_id, company_id, branch_id, run_date, loans, amount, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), entry.getKey(), body.date(), entry.getValue().size(), base, journal, c.actor()).update();
            journalsMade++;
            total = total.add(base);
        }
        logs.audit("ACCRUE_INTEREST", "LoanAccrual", null, null, body);
        return Map.of("journals", journalsMade, "loans", plans.size(), "amount", total);
    }

    /** Interest earned and not yet received, by branch, and the runs made so far. */
    @GetMapping("/interest-receivable")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Map<String, Object> receivable() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "byBranch", jdbc.sql("""
                                select b.id branchId, b.name branch, count(*) loans, sum(a.interest_receivable_base) receivable
                                from loan_application a join branch b on b.id = a.branch_id
                                where a.company_id = ? and a.tenant_id = ? and a.status = 'DISBURSED' and a.interest_receivable_base <> 0
                                group by b.id, b.name order by b.name""").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "runs", jdbc.sql("""
                                select r.run_date runDate, b.name branch, r.loans, r.amount, r.created_by createdBy from loan_accrual_run r join branch b on b.id = r.branch_id
                                where r.company_id = ? and r.tenant_id = ? order by r.id desc limit 30""").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    // ---- working it out

    private Map<String, Object> summary(List<Plan> plans, LocalDate date) {
        Map<Long, BigDecimal> by = new LinkedHashMap<>();
        Map<Long, Integer> counts = new HashMap<>();
        plans.forEach(p -> {
            by.merge(p.branchId(), p.base(), BigDecimal::add);
            counts.merge(p.branchId(), 1, Integer::sum);
        });
        Map<Long, String> names = new HashMap<>();
        jdbc.sql("select id, name from branch where company_id = ? and tenant_id = ?").params(RequestContext.get().companyId(), RequestContext.get().tenantId())
                .query((rs, i) -> names.put(rs.getLong(1), rs.getString(2))).list();
        List<Map<String, Object>> rows = new ArrayList<>();
        by.forEach((b, amt) -> rows.add(Map.of("branchId", b, "branch", names.getOrDefault(b, "?"), "loans", counts.get(b), "amount", amt)));
        return Map.of("date", date.toString(), "branches", rows, "total", by.values().stream().reduce(ZERO, BigDecimal::add));
    }

    /**
     * For every running loan: the interest earned by the date, less what has been recognised already, if anything. An instalment
     * earns evenly from the previous due date (or the day the money was paid out) to its own due date. Loans too far behind earn no more.
     */
    private List<Plan> plan(LocalDate date) {
        RequestContext c = RequestContext.get();
        String configured = settings.effective(c.companyId(), c.branchId()).get("lending.stopAccrualDays");
        int stopDays = configured == null || configured.isBlank() ? 90 : (int) Double.parseDouble(configured);
        LoanMath.Calendar calendar = lending.calendar();
        List<Application> loans = accounts.inStatus("DISBURSED");
        Map<Long, List<Row>> schedules = accounts.schedules();
        Map<Long, LocalDate> from = new HashMap<>();
        Map<Long, BigDecimal> upfront = new HashMap<>();
        jdbc.sql("""
                        select s.id, s.accrues_from, s.earned_upfront from loan_schedule s join loan_application a on a.id = s.application_id
                        where a.company_id = ? and a.tenant_id = ? and a.status = 'DISBURSED'""").params(c.companyId(), c.tenantId())
                .query((rs, i) -> {
                    from.put(rs.getLong(1), rs.getObject(2, LocalDate.class));
                    upfront.put(rs.getLong(1), rs.getBigDecimal(3));
                    return 0;
                }).list();
        Map<Long, BigDecimal> recognised = new HashMap<>();
        jdbc.sql("select id, interest_income from loan_application where company_id = ? and tenant_id = ? and status = 'DISBURSED'").params(c.companyId(), c.tenantId())
                .query((rs, i) -> recognised.put(rs.getLong(1), rs.getBigDecimal(2))).list();
        List<Plan> out = new ArrayList<>();
        for (Application a : loans) {
            List<Row> rows = schedules.getOrDefault(a.id(), List.of());
            if (rows.isEmpty() || LocalDate.parse(a.disbursedDate()).isAfter(date)) {
                continue;
            }
            if (stopDays > 0 && accounts.position(a, rows, date, calendar).daysInArrears() > stopDays) {
                continue;
            }
            int scale = posting.decimals(a.currencyCode());
            BigDecimal earned = ZERO;
            LocalDate previous = LocalDate.parse(a.disbursedDate());
            for (Row row : rows) {
                LocalDate start = from.get(row.id()) != null ? from.get(row.id()) : previous;
                BigDecimal head = upfront.getOrDefault(row.id(), ZERO), rest = row.interest().subtract(head).max(ZERO);
                BigDecimal share;
                if (!row.due().isAfter(date)) {
                    share = BigDecimal.ONE;
                } else if (!date.isAfter(start)) {
                    share = ZERO;
                } else {
                    share = BigDecimal.valueOf(ChronoUnit.DAYS.between(start, date)).divide(BigDecimal.valueOf(Math.max(1, ChronoUnit.DAYS.between(start, row.due()))), 10, RoundingMode.HALF_UP);
                }
                earned = earned.add(head.min(row.interest())).add(rest.multiply(share));
                previous = row.due();
            }
            BigDecimal delta = earned.subtract(recognised.getOrDefault(a.id(), ZERO)).setScale(scale, RoundingMode.HALF_UP);
            if (delta.signum() <= 0) {
                continue;
            }
            out.add(new Plan(a.id(), a.branchId(), a.number(), a.currencyCode(), delta, accounts.base(delta, accounts.rate(a.currencyCode(), null, date))));
        }
        return out;
    }
}
