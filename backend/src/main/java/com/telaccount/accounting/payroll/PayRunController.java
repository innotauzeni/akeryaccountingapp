package com.telaccount.accounting.payroll;

import com.telaccount.accounting.banking.BankAccounts;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.approval.ApprovalDecided;
import com.telaccount.accounting.platform.approval.ApprovalRule;
import com.telaccount.accounting.platform.approval.ApprovalService;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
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

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/** A month's payroll: worked out as a draft, adjusted, approved, posted to the ledger and then paid. */
@RestController
@RequestMapping("/api/payroll/runs")
@Transactional
public class PayRunController {
    private static final String TYPE = "PAYROLL";
    private static final BigDecimal ZERO = BigDecimal.ZERO;

    record RunRequest(@NotBlank @Pattern(regexp = "\\d{4}-(0[1-9]|1[0-2])") String month, @NotNull LocalDate payDate,
                      @NotBlank String currencyCode) {
    }

    /** A one-off earning or deduction on one payslip of a draft run. */
    record Extra(@NotNull Long itemId, @NotNull @PositiveOrZero BigDecimal amount) {
    }

    record Pay(@NotNull Long accountId, @NotNull LocalDate date) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    record Run(long id, long branchId, String number, String month, String payDate, String currencyCode, BigDecimal gross, BigDecimal net,
               BigDecimal paye, BigDecimal employerCost, String status, Long journalId, Long paymentJournalId) {
    }

    record Payslip(long id, long employeeId, String code, String employee, String jobTitle, String nationalId, String nssaNumber,
                   String bankName, String bankAccount, Long costCentreId, BigDecimal gross, BigDecimal taxable, BigDecimal nssaEmployee,
                   BigDecimal paye, BigDecimal aidsLevy, BigDecimal otherDeductions, BigDecimal net, BigDecimal nssaEmployer,
                   BigDecimal trainingLevy) {
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final ApprovalService approvals;
    private final BankAccounts banks;
    private final LogService logs;
    private final EntityManager entities;

    PayRunController(JdbcClient jdbc, JournalService journals, PostingService posting, NumberingService numbering,
                     ApprovalService approvals, BankAccounts banks, LogService logs, EntityManager entities) {
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.approvals = approvals;
        this.banks = banks;
        this.logs = logs;
        this.entities = entities;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('PAY.RUN.VIEW')")
    public Map<String, Object> list() {
        return Map.of("runs", runs(null), "accounts", banks.moneyAccounts());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('PAY.RUN.VIEW')")
    public Map<String, Object> one(@PathVariable long id) {
        Run run = find(id);
        List<Map<String, Object>> lines = jdbc.sql("""
                        select l.payslip_id payslipId, l.name, l.kind, l.amount from payslip_line l join payslip p on p.id = l.payslip_id
                        where p.run_id = ? order by l.id""").param(id).query().listOfRows();
        return Map.of("run", run, "payslips", payslips(id), "lines", lines,
                "needsApproval", run.status().equals("DRAFT") && rule(run).isPresent());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('PAY.RUN.CREATE')")
    public Map<String, Long> create(@Valid @RequestBody RunRequest r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        PayMath.Table table = table(r.currencyCode());
        YearMonth month = YearMonth.parse(r.month());
        // One live run per branch, month and currency, so nobody is paid twice.
        jdbc.sql("select id from branch where id = ? for update").param(branch).query(Long.class).single();
        if (jdbc.sql("""
                        select count(*) from pay_run where company_id = ? and tenant_id = ? and branch_id = ? and period_month = ?
                        and currency_code = ? and status <> 'CANCELLED'""")
                .params(c.companyId(), c.tenantId(), branch, r.month(), r.currencyCode()).query(Long.class).single() > 0) {
            throw ApiException.bad("This month already has a " + r.currencyCode() + " pay run for this branch");
        }
        record Staff(long id, Long costCentreId, BigDecimal basicSalary, BigDecimal taxCredit, java.time.LocalDate startDate, java.time.LocalDate endDate) {
        }
        List<Staff> staff = jdbc.sql("""
                        select id, cost_centre_id, basic_salary, tax_credit, start_date, end_date from employee
                        where company_id = ? and tenant_id = ? and branch_id = ? and currency_code = ? and start_date <= ?
                          and (end_date is null or end_date >= ?) order by full_name""")
                .params(c.companyId(), c.tenantId(), branch, r.currencyCode(), month.atEndOfMonth(), month.atDay(1))
                .query(Staff.class).list();
        if (staff.isEmpty()) {
            throw ApiException.bad("No employees are paid in " + r.currencyCode() + " at this branch for that month");
        }
        String number = numbering.next(numbering.sequence(c.companyId(), branch, TYPE), branch, r.payDate());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into pay_run (tenant_id, company_id, branch_id, number, period_month, pay_date, currency_code, status,
                          created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, utc_timestamp(6))""")
                .params(c.tenantId(), c.companyId(), branch, number, r.month(), r.payDate(), r.currencyCode(), c.actor()).update(key);
        long run = key.getKey().longValue();
        for (Staff e : staff) {
            var slipKey = new GeneratedKeyHolder();
            jdbc.sql("""
                            insert into payslip (run_id, employee_id, cost_centre_id, gross, taxable, nssa_employee, paye, aids_levy,
                              other_deductions, net, nssa_employer, training_levy) values (?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 0, 0)""")
                    .params(Arrays.asList(run, e.id(), e.costCentreId())).update(slipKey);
            long slip = slipKey.getKey().longValue();
            // someone who joined or left part-way through the month is paid for the calendar days they were employed
            java.time.LocalDate from = e.startDate().isAfter(month.atDay(1)) ? e.startDate() : month.atDay(1);
            java.time.LocalDate to = e.endDate() != null && e.endDate().isBefore(month.atEndOfMonth()) ? e.endDate() : month.atEndOfMonth();
            long days = java.time.temporal.ChronoUnit.DAYS.between(from, to) + 1;
            if (days < month.lengthOfMonth()) {
                BigDecimal part = e.basicSalary().multiply(BigDecimal.valueOf(days)).divide(BigDecimal.valueOf(month.lengthOfMonth()), 2, java.math.RoundingMode.HALF_UP);
                addLine(slip, "Basic salary (" + days + " of " + month.lengthOfMonth() + " days)", "EARNING", true, true, part);
            } else {
                addLine(slip, "Basic salary", "EARNING", true, true, e.basicSalary());
            }
            jdbc.sql("""
                            insert into payslip_line (payslip_id, name, kind, taxable, pensionable, amount)
                            select ?, i.name, i.kind, i.taxable, i.pensionable, x.amount from employee_item x
                            join pay_item i on i.id = x.item_id where x.employee_id = ?""").params(slip, e.id()).update();
            calculate(slip, e.taxCredit(), table, r.currencyCode());
        }
        total(run);
        logs.audit("CREATE", TYPE, run, null, r);
        return Map.of("id", run);
    }

    @PostMapping("/{id}/payslips/{payslipId}/items")
    @PreAuthorize("hasAuthority('PAY.RUN.CREATE')")
    public void extra(@PathVariable long id, @PathVariable long payslipId, @Valid @RequestBody Extra r) {
        RequestContext c = RequestContext.get();
        Run run = lock(id);
        require(run, "DRAFT");
        BigDecimal credit = jdbc.sql("""
                        select e.tax_credit from payslip p join employee e on e.id = p.employee_id where p.id = ? and p.run_id = ?""")
                .params(payslipId, id).query(BigDecimal.class).optional().orElseThrow(ApiException::notFound);
        record Item(String name, String kind, boolean taxable, boolean pensionable) {
        }
        Item item = jdbc.sql("select name, kind, taxable, pensionable from pay_item where id = ? and company_id = ? and tenant_id = ?")
                .params(r.itemId(), c.companyId(), c.tenantId()).query(Item.class).optional()
                .orElseThrow(() -> ApiException.bad("Unknown pay item"));
        // Zero removes the item from this payslip.
        jdbc.sql("delete from payslip_line where payslip_id = ? and name = ?").params(payslipId, item.name()).update();
        if (r.amount().signum() > 0) {
            addLine(payslipId, item.name(), item.kind(), item.taxable(), item.pensionable(), r.amount());
        }
        calculate(payslipId, credit, table(run.currencyCode()), run.currencyCode());
        total(id);
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('PAY.RUN.DELETE')")
    public void delete(@PathVariable long id) {
        require(lock(id), "DRAFT", "REJECTED");
        jdbc.sql("delete l from payslip_line l join payslip p on p.id = l.payslip_id where p.run_id = ?").param(id).update();
        jdbc.sql("delete from payslip where run_id = ?").param(id).update();
        jdbc.sql("delete from pay_run where id = ?").param(id).update();
        logs.audit("DELETE", TYPE, id, null, null);
    }

    @PostMapping("/{id}/submit")
    @PreAuthorize("hasAuthority('PAY.RUN.SUBMIT')")
    public void submit(@PathVariable long id) {
        Run run = lock(id);
        require(run, "DRAFT", "REJECTED");
        ApprovalRule rule = rule(run).orElseThrow(() -> ApiException.bad("No approval rule applies, so post it directly"));
        approvals.submit(rule, id, run.branchId(), run.number() + " payroll " + run.month(), baseAmount(run));
        status(id, "SUBMITTED");
    }

    @EventListener
    public void decided(ApprovalDecided event) {
        if (event.documentType().equals(TYPE)) {
            jdbc.sql("update pay_run set status = ? where id = ? and tenant_id = ?")
                    .params(event.approved() ? "APPROVED" : "REJECTED", event.documentId(), RequestContext.get().tenantId()).update();
        }
    }

    @PostMapping("/{id}/post")
    @PreAuthorize("hasAuthority('PAY.RUN.POST')")
    public void post(@PathVariable long id) {
        Run run = lock(id);
        require(run, "DRAFT", "APPROVED");
        if (run.status().equals("DRAFT") && rule(run).isPresent()) {
            throw ApiException.bad("This payroll needs approval before it can be posted");
        }
        List<Payslip> slips = payslips(id);
        if (slips.stream().anyMatch(s -> s.net().signum() < 0)) {
            throw ApiException.bad("A payslip has negative net pay. Reduce its deductions first");
        }
        BigDecimal rate = rate(run.currencyCode(), LocalDate.parse(run.payDate()));
        String text = run.number() + " payroll " + run.month();
        // Salaries and employer costs are kept by cost centre; what is owed is totalled.
        Map<Long, BigDecimal> salaries = new HashMap<>(), employer = new HashMap<>();
        BigDecimal net = ZERO, tax = ZERO, nssa = ZERO, training = ZERO, other = ZERO;
        for (Payslip s : slips) {
            salaries.merge(s.costCentreId(), s.gross(), BigDecimal::add);
            employer.merge(s.costCentreId(), s.nssaEmployer().add(s.trainingLevy()), BigDecimal::add);
            net = net.add(s.net());
            tax = tax.add(s.paye()).add(s.aidsLevy());
            nssa = nssa.add(s.nssaEmployee()).add(s.nssaEmployer());
            training = training.add(s.trainingLevy());
            other = other.add(s.otherDeductions());
        }
        List<SystemLine> lines = new ArrayList<>();
        BigDecimal[] sides = {ZERO, ZERO};
        salaries.forEach((centre, amount) -> debit(lines, sides, "SALARIES", centre, text, amount, rate));
        employer.forEach((centre, amount) -> debit(lines, sides, "PAYROLL_EMPLOYER", centre, text, amount, rate));
        credit(lines, sides, "PAYE_PAYABLE", text, tax, rate);
        credit(lines, sides, "NSSA_PAYABLE", text, nssa, rate);
        credit(lines, sides, "TRAINING_PAYABLE", text, training, rate);
        credit(lines, sides, "PAY_DEDUCTIONS", text, other, rate);
        // Net pay takes any cent left by conversion, so the journal balances in base currency.
        BigDecimal rest = sides[0].subtract(sides[1]);
        if (net.signum() > 0 || rest.signum() > 0) {
            lines.add(new SystemLine(posting.account("NET_PAY"), text, ZERO, net, ZERO, rest));
        }
        Long journal = journals.postSystem("PAY", run.branchId(), LocalDate.parse(run.payDate()), run.currencyCode(), rate, text,
                run.number(), lines).getId();
        entities.flush();
        jdbc.sql("update pay_run set status = 'POSTED', journal_id = ? where id = ?").params(journal, id).update();
        logs.audit("POST", TYPE, id, null, null);
    }

    @PostMapping("/{id}/pay")
    @PreAuthorize("hasAuthority('PAY.RUN.POST')")
    public void pay(@PathVariable long id, @Valid @RequestBody Pay r) {
        Run run = lock(id);
        require(run, "POSTED");
        if (banks.moneyAccounts().stream().noneMatch(a -> a.id().equals(r.accountId()))) {
            throw ApiException.bad("Choose a bank or cash account");
        }
        long netAccount = posting.account("NET_PAY");
        // Clear exactly what the posting put there; a changed rate is an exchange difference.
        BigDecimal carried = jdbc.sql("select coalesce(sum(base_credit - base_debit), 0) from journal_line where journal_id = ? and account_id = ?")
                .params(run.journalId(), netAccount).query(BigDecimal.class).single();
        BigDecimal rate = rate(run.currencyCode(), r.date()), paid = base(run.net(), rate);
        String text = run.number() + " net salaries";
        List<SystemLine> lines = new ArrayList<>(List.of(
                new SystemLine(netAccount, text, run.net(), ZERO, carried, ZERO),
                new SystemLine(r.accountId(), text, ZERO, run.net(), ZERO, paid)));
        BigDecimal difference = paid.subtract(carried);
        if (difference.signum() != 0) {
            boolean loss = difference.signum() > 0;
            lines.add(new SystemLine(posting.account(loss ? "FX_LOSS" : "FX_GAIN"), text, ZERO, ZERO,
                    loss ? difference.abs() : ZERO, loss ? ZERO : difference.abs()));
        }
        Long journal = journals.postSystem("PAY", run.branchId(), r.date(), run.currencyCode(), rate, text, run.number(), lines).getId();
        entities.flush();
        jdbc.sql("update pay_run set status = 'PAID', payment_journal_id = ? where id = ?").params(journal, id).update();
        logs.audit("PAY", TYPE, id, null, r);
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAuthority('PAY.RUN.REVERSE')")
    public void cancel(@PathVariable long id, @Valid @RequestBody OnDate body) {
        Run run = lock(id);
        require(run, "POSTED", "PAID");
        if (run.paymentJournalId() != null) {
            journals.reverseSystem(run.paymentJournalId(), body.date());
        }
        journals.reverseSystem(run.journalId(), body.date());
        status(id, "CANCELLED");
        logs.audit("REVERSE", TYPE, id, null, null);
    }

    // ---- helpers

    private void addLine(long slip, String name, String kind, boolean taxable, boolean pensionable, BigDecimal amount) {
        jdbc.sql("insert into payslip_line (payslip_id, name, kind, taxable, pensionable, amount) values (?, ?, ?, ?, ?, ?)")
                .params(slip, name, kind, taxable, pensionable, amount).update();
    }

    private void calculate(long slip, BigDecimal credit, PayMath.Table table, String currency) {
        List<PayMath.Item> items = jdbc.sql("select name, kind, taxable, pensionable, amount from payslip_line where payslip_id = ?")
                .param(slip).query(PayMath.Item.class).list();
        PayMath.Slip s = PayMath.slip(items, credit, table, posting.decimals(currency));
        jdbc.sql("""
                        update payslip set gross = ?, taxable = ?, nssa_employee = ?, paye = ?, aids_levy = ?, other_deductions = ?,
                          net = ?, nssa_employer = ?, training_levy = ? where id = ?""")
                .params(s.gross(), s.taxable(), s.nssaEmployee(), s.paye(), s.aidsLevy(), s.otherDeductions(), s.net(), s.nssaEmployer(),
                        s.trainingLevy(), slip)
                .update();
    }

    private void total(long run) {
        jdbc.sql("""
                        update pay_run r join (select run_id, sum(gross) g, sum(net) n, sum(paye + aids_levy) t,
                          sum(gross + nssa_employer + training_levy) c from payslip where run_id = ? group by run_id) s on s.run_id = r.id
                        set r.gross = s.g, r.net = s.n, r.paye = s.t, r.employer_cost = s.c""").param(run).update();
    }

    private PayMath.Table table(String currency) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select aids_levy, nssa_employee, nssa_employer, nssa_ceiling, training_levy, bands from payroll_table
                        where company_id = ? and tenant_id = ? and currency_code = ? and confirmed_at is not null""")
                .params(c.companyId(), c.tenantId(), currency).query(PayMath.Table.class).optional()
                .orElseThrow(() -> ApiException.bad("Check and confirm the " + currency + " tax table under Payroll > Tax Tables first"));
    }

    private void debit(List<SystemLine> lines, BigDecimal[] sides, String key, Long centre, String text, BigDecimal amount, BigDecimal rate) {
        if (amount.signum() > 0) {
            BigDecimal base = base(amount, rate);
            lines.add(new SystemLine(posting.account(key), text, amount, ZERO, base, ZERO, centre));
            sides[0] = sides[0].add(base);
        }
    }

    private void credit(List<SystemLine> lines, BigDecimal[] sides, String key, String text, BigDecimal amount, BigDecimal rate) {
        if (amount.signum() > 0) {
            BigDecimal base = base(amount, rate);
            lines.add(new SystemLine(posting.account(key), text, ZERO, amount, ZERO, base));
            sides[1] = sides[1].add(base);
        }
    }

    private BigDecimal rate(String currency, LocalDate date) {
        RequestContext c = RequestContext.get();
        if (currency.equals(baseCurrency())) {
            return BigDecimal.ONE;
        }
        return jdbc.sql("""
                        select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ?
                        and rate_date <= ? and not is_deleted order by rate_date desc limit 1""")
                .params(c.companyId(), c.tenantId(), currency, date).query(BigDecimal.class).optional()
                .orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + date));
    }

    private BigDecimal base(BigDecimal amount, BigDecimal rate) {
        return amount.multiply(rate).setScale(posting.decimals(baseCurrency()), RoundingMode.HALF_UP);
    }

    private BigDecimal baseAmount(Run run) {
        return base(run.gross(), rate(run.currencyCode(), LocalDate.parse(run.payDate())));
    }

    private Optional<ApprovalRule> rule(Run run) {
        return approvals.ruleFor(TYPE, RequestContext.get().companyId(), run.branchId(), baseAmount(run));
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single();
    }

    private List<Run> runs(Long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, branch_id, number, period_month month, cast(pay_date as char) pay_date, currency_code, gross, net, paye,
                               employer_cost, status, journal_id, payment_journal_id
                        from pay_run where company_id = :company and tenant_id = :tenant and (:branch is null or branch_id = :branch)
                          and (:id is null or id = :id) order by period_month desc, id desc""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("id", id)
                .query(Run.class).list();
    }

    private List<Payslip> payslips(long run) {
        return jdbc.sql("""
                        select p.id, p.employee_id, e.code, e.full_name employee, e.job_title, e.national_id, e.nssa_number, e.bank_name,
                               e.bank_account, p.cost_centre_id, p.gross, p.taxable, p.nssa_employee, p.paye, p.aids_levy,
                               p.other_deductions, p.net, p.nssa_employer, p.training_levy
                        from payslip p join employee e on e.id = p.employee_id where p.run_id = ? order by e.full_name""")
                .param(run).query(Payslip.class).list();
    }

    private Run find(long id) {
        return runs(id).stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private Run lock(long id) {
        jdbc.sql("select id from pay_run where id = ? and tenant_id = ? for update").params(id, RequestContext.get().tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        Run run = find(id);
        if (branch() != run.branchId()) {
            throw ApiException.bad("Switch to the branch of this pay run");
        }
        return run;
    }

    private void status(long id, String status) {
        jdbc.sql("update pay_run set status = ? where id = ?").params(status, id).update();
    }

    private static void require(Run run, String... statuses) {
        if (!List.of(statuses).contains(run.status())) {
            throw ApiException.bad("Not possible while the pay run is " + run.status().toLowerCase(Locale.ROOT));
        }
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
