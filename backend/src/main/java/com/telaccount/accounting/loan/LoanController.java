package com.telaccount.accounting.loan;

import com.telaccount.accounting.banking.BankAccounts;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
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
 * Money borrowed and money lent. Interest is recorded when it is paid. In a foreign currency the loan is carried at
 * the rate of the day it started, and the difference at each repayment is an exchange gain or loss.
 */
@RestController
@RequestMapping("/api/loans")
@Transactional
class LoanController {
    record Request(@NotBlank @Pattern(regexp = "BORROWED|LENT") String direction, @NotBlank @Size(max = 150) String counterparty,
                   @NotBlank String currencyCode, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal principal,
                   @NotNull @PositiveOrZero @Max(1000) BigDecimal annualRate, @NotBlank @Pattern(regexp = "FLAT|REDUCING") String method,
                   @NotNull @Min(1) @Max(600) Integer months, @NotNull LocalDate startDate, @NotNull LocalDate firstDueDate,
                   @Size(max = 500) String notes) {
    }

    /** accountId is the bank or cash account; opening means the loan already existed, so no money moves now. */
    record Start(Long accountId, Boolean opening, @Positive BigDecimal exchangeRate) {
    }

    record Pay(@NotNull Long accountId, @NotNull LocalDate date, @Positive BigDecimal exchangeRate,
               @PositiveOrZero BigDecimal interest) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    record Loan(long id, long branchId, String number, String direction, String counterparty, String currencyCode, BigDecimal principal,
                BigDecimal annualRate, String method, int months, String startDate, String firstDueDate, String notes, String status,
                BigDecimal exchangeRate, BigDecimal baseOutstanding, Long principalAccountId, Long journalId, BigDecimal outstanding,
                String nextDue, BigDecimal overdue) {
    }

    record Row(long id, int no, String due, BigDecimal principal, BigDecimal interest, String paidDate, BigDecimal paidInterest) {
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final BankAccounts banks;
    private final LogService logs;
    private final EntityManager entities;

    LoanController(JdbcClient jdbc, JournalService journals, PostingService posting, NumberingService numbering,
                   BankAccounts banks, LogService logs, EntityManager entities) {
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.banks = banks;
        this.logs = logs;
        this.entities = entities;
    }

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('FIN.LOAN.VIEW')")
    public Map<String, Object> options() {
        return Map.of("baseCurrency", baseCurrency(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "accounts", banks.moneyAccounts());
    }

    @GetMapping
    @PreAuthorize("hasAuthority('FIN.LOAN.VIEW')")
    public PageResult<Loan> list(@RequestParam Map<String, String> params) {
        String direction = params.getOrDefault("direction", "");
        List<Loan> rows = loans(null).stream().filter(l -> direction.isBlank() || l.direction().equals(direction)).toList();
        return Listing.inMemory(rows, params, l -> l.number() + " " + l.counterparty());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('FIN.LOAN.VIEW')")
    public Map<String, Object> one(@PathVariable long id) {
        return Map.of("loan", find(id), "schedule", schedule(id));
    }

    /** Shows the repayments before anything is saved. */
    @PostMapping("/preview")
    @PreAuthorize("hasAuthority('FIN.LOAN.CREATE')")
    public List<Schedule.Instalment> preview(@Valid @RequestBody Request r) {
        return build(r);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('FIN.LOAN.CREATE')")
    public Map<String, Long> create(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        List<Schedule.Instalment> schedule = build(r);
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "LOAN"), branch, r.startDate());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into loan (tenant_id, company_id, branch_id, loan_number, direction, counterparty, currency_code, principal,
                          annual_rate, method, months, start_date, first_due_date, notes, status, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, r.direction(), r.counterparty(), r.currencyCode(),
                        r.principal(), r.annualRate(), r.method(), r.months(), r.startDate(), r.firstDueDate(), r.notes(), c.actor()))
                .update(key);
        long id = key.getKey().longValue();
        for (var row : schedule) {
            jdbc.sql("insert into loan_instalment (loan_id, instalment_no, due_date, principal, interest) values (?, ?, ?, ?, ?)")
                    .params(id, row.no(), row.due(), row.principal(), row.interest()).update();
        }
        logs.audit("CREATE", "LOAN", id, null, r);
        return Map.of("id", id);
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('FIN.LOAN.DELETE')")
    public void delete(@PathVariable long id) {
        require(lock(id), "DRAFT");
        jdbc.sql("delete from loan_instalment where loan_id = ?").param(id).update();
        jdbc.sql("delete from loan where id = ?").param(id).update();
        logs.audit("DELETE", "LOAN", id, null, null);
    }

    /** The money changes hands (or, for a loan that already existed, its balance is brought into the books). */
    @PostMapping("/{id}/start")
    @PreAuthorize("hasAuthority('FIN.LOAN.POST')")
    public void start(@PathVariable long id, @Valid @RequestBody Start s) {
        Loan loan = lock(id);
        require(loan, "DRAFT");
        boolean opening = Boolean.TRUE.equals(s.opening()), borrowed = loan.direction().equals("BORROWED");
        LocalDate date = LocalDate.parse(loan.startDate());
        long other = opening ? posting.account("OPENING_BALANCE") : money(s.accountId());
        long principalAccount = posting.account(borrowed ? "LOAN_PAYABLE" : "LOAN_RECEIVABLE");
        BigDecimal rate = rate(loan.currencyCode(), s.exchangeRate(), date);
        BigDecimal base = base(loan.principal(), rate);
        String text = loan.number() + " " + loan.counterparty();
        Long journal = journals.postSystem("LOAN", loan.branchId(), date, loan.currencyCode(), rate, text, loan.number(), List.of(
                line(borrowed ? other : principalAccount, text, true, loan.principal(), base),
                line(borrowed ? principalAccount : other, text, false, loan.principal(), base))).getId();
        entities.flush();
        jdbc.sql("update loan set status = 'ACTIVE', exchange_rate = ?, base_outstanding = ?, principal_account_id = ?, journal_id = ? where id = ?")
                .params(rate, base, principalAccount, journal, id).update();
        logs.audit("POST", "LOAN", id, null, s);
    }

    /** Pays the next instalment. */
    @PostMapping("/{id}/repay")
    @PreAuthorize("hasAuthority('FIN.LOAN.POST')")
    public void repay(@PathVariable long id, @Valid @RequestBody Pay p) {
        Loan loan = lock(id);
        require(loan, "ACTIVE");
        Row next = unpaid(id).getFirst();
        settle(loan, p, List.of(next), p.interest() != null ? p.interest() : next.interest());
    }

    /** Pays off everything still owed at once; the interest charged is whatever was agreed. */
    @PostMapping("/{id}/payoff")
    @PreAuthorize("hasAuthority('FIN.LOAN.POST')")
    public void payoff(@PathVariable long id, @Valid @RequestBody Pay p) {
        Loan loan = lock(id);
        require(loan, "ACTIVE");
        settle(loan, p, unpaid(id), p.interest() != null ? p.interest() : BigDecimal.ZERO);
    }

    /** Undoes the latest repayment. */
    @PostMapping("/{id}/reverse-repayment")
    @PreAuthorize("hasAuthority('FIN.LOAN.REVERSE')")
    public void reverseRepayment(@PathVariable long id, @Valid @RequestBody OnDate body) {
        lock(id);
        Long journal = jdbc.sql("select journal_id from loan_instalment where loan_id = ? and paid_date is not null order by instalment_no desc limit 1")
                .param(id).query(Long.class).optional().orElseThrow(() -> ApiException.bad("Nothing has been repaid"));
        BigDecimal base = jdbc.sql("select sum(base_principal) from loan_instalment where loan_id = ? and journal_id = ?")
                .params(id, journal).query(BigDecimal.class).single();
        journals.reverseSystem(journal, body.date());
        jdbc.sql("""
                        update loan_instalment set paid_date = null, paid_interest = null, base_principal = null, journal_id = null
                        where loan_id = ? and journal_id = ?""").params(id, journal).update();
        jdbc.sql("update loan set status = 'ACTIVE', base_outstanding = base_outstanding + ? where id = ?").params(base, id).update();
        logs.audit("REVERSE", "LOAN", id, null, null);
    }

    /** Takes back a loan nothing has been repaid on. */
    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAuthority('FIN.LOAN.REVERSE')")
    public void cancel(@PathVariable long id, @Valid @RequestBody OnDate body) {
        Loan loan = lock(id);
        require(loan, "ACTIVE");
        if (unpaid(id).size() != loan.months()) {
            throw ApiException.bad("Reverse its repayments first");
        }
        journals.reverseSystem(loan.journalId(), body.date());
        jdbc.sql("update loan set status = 'CANCELLED', base_outstanding = 0 where id = ?").param(id).update();
        logs.audit("REVERSE", "LOAN", id, null, null);
    }

    private void settle(Loan loan, Pay p, List<Row> rows, BigDecimal interest) {
        if (p.date().isBefore(LocalDate.parse(loan.startDate()))) {
            throw ApiException.bad("A repayment cannot be before the loan started");
        }
        boolean borrowed = loan.direction().equals("BORROWED");
        long bank = money(p.accountId());
        BigDecimal principal = rows.stream().map(Row::principal).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal rate = rate(loan.currencyCode(), p.exchangeRate(), p.date());
        boolean last = principal.compareTo(loan.outstanding()) == 0;
        // The last repayment clears whatever the books still carry, so no cents are left behind.
        BigDecimal carried = last ? loan.baseOutstanding() : base(principal, loan.exchangeRate());
        BigDecimal cash = principal.add(interest), cashBase = base(cash, rate), interestBase = base(interest, rate);
        BigDecimal zero = BigDecimal.ZERO;
        String text = loan.number() + " " + loan.counterparty();
        List<SystemLine> lines = new ArrayList<>();
        if (principal.signum() > 0 || carried.signum() > 0) {
            lines.add(line(loan.principalAccountId(), text, borrowed, principal, carried));
        }
        if (interest.signum() > 0) {
            lines.add(line(posting.account(borrowed ? "INTEREST_EXPENSE" : "INTEREST_INCOME"), text, borrowed, interest, interestBase));
        }
        if (cash.signum() <= 0) {
            throw ApiException.bad("There is nothing to pay");
        }
        lines.add(line(bank, text, !borrowed, cash, cashBase));
        // Exchange difference between the rate the loan is carried at and today's.
        BigDecimal difference = cashBase.subtract(carried).subtract(interestBase);
        if (difference.signum() != 0) {
            boolean loss = borrowed == difference.signum() > 0;
            lines.add(new SystemLine(posting.account(loss ? "FX_LOSS" : "FX_GAIN"), text, zero, zero,
                    loss ? difference.abs() : zero, loss ? zero : difference.abs()));
        }
        Long journal = journals.postSystem("LOAN", loan.branchId(), p.date(), loan.currencyCode(), rate, text, loan.number(), lines).getId();
        entities.flush();
        BigDecimal remaining = carried;
        for (int i = 0; i < rows.size(); i++) {
            Row row = rows.get(i);
            BigDecimal part = i == rows.size() - 1 ? remaining : base(row.principal(), loan.exchangeRate()).min(remaining);
            remaining = remaining.subtract(part);
            jdbc.sql("update loan_instalment set paid_date = ?, paid_interest = ?, base_principal = ?, journal_id = ? where id = ?")
                    .params(p.date(), i == 0 ? interest : BigDecimal.ZERO, part, journal, row.id()).update();
        }
        jdbc.sql("update loan set base_outstanding = base_outstanding - ?, status = ? where id = ?")
                .params(carried, last ? "SETTLED" : "ACTIVE", loan.id()).update();
        logs.audit("REPAY", "LOAN", loan.id(), null, p);
    }

    private static SystemLine line(long account, String text, boolean debit, BigDecimal amount, BigDecimal base) {
        BigDecimal zero = BigDecimal.ZERO;
        return debit ? new SystemLine(account, text, amount, zero, base, zero) : new SystemLine(account, text, zero, amount, zero, base);
    }

    private List<Schedule.Instalment> build(Request r) {
        if (r.firstDueDate().isBefore(r.startDate())) {
            throw ApiException.bad("The first repayment cannot be before the loan starts");
        }
        return Schedule.build(r.principal(), r.annualRate(), r.method(), r.months(), r.firstDueDate(), posting.decimals(r.currencyCode()));
    }

    private List<Loan> loans(Long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select l.id, l.branch_id, l.loan_number number, l.direction, l.counterparty, l.currency_code, l.principal, l.annual_rate,
                               l.method, l.months, cast(l.start_date as char) start_date, cast(l.first_due_date as char) first_due_date,
                               l.notes, l.status, l.exchange_rate, l.base_outstanding, l.principal_account_id, l.journal_id,
                               if(l.status = 'CANCELLED', 0, coalesce(sum(if(i.paid_date is null, i.principal, 0)), 0)) outstanding,
                               if(l.status = 'ACTIVE', cast(min(if(i.paid_date is null, i.due_date, null)) as char), null) next_due,
                               if(l.status = 'ACTIVE', coalesce(sum(if(i.paid_date is null and i.due_date < curdate(), i.principal + i.interest, 0)), 0), 0) overdue
                        from loan l join loan_instalment i on i.loan_id = l.id
                        where l.company_id = :company and l.tenant_id = :tenant and (:branch is null or l.branch_id = :branch)
                          and (:id is null or l.id = :id)
                        group by l.id order by l.id desc""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("id", id)
                .query(Loan.class).list();
    }

    private Loan find(long id) {
        return loans(id).stream().findFirst().orElseThrow(ApiException::notFound);
    }

    /** Holds the loan row so two people cannot pay the same instalment. */
    private Loan lock(long id) {
        jdbc.sql("select id from loan where id = ? and tenant_id = ? for update").params(id, RequestContext.get().tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        Loan loan = find(id);
        if (branch() != loan.branchId()) {
            throw ApiException.bad("Switch to the branch that holds this loan");
        }
        return loan;
    }

    private List<Row> schedule(long id) {
        return jdbc.sql("""
                        select id, instalment_no no, cast(due_date as char) due, principal, interest, cast(paid_date as char) paid_date, paid_interest
                        from loan_instalment where loan_id = ? order by instalment_no""")
                .param(id).query(Row.class).list();
    }

    private List<Row> unpaid(long id) {
        return schedule(id).stream().filter(r -> r.paidDate() == null).toList();
    }

    private long money(Long account) {
        if (account == null || banks.moneyAccounts().stream().noneMatch(a -> a.id().equals(account))) {
            throw ApiException.bad("Choose a bank or cash account");
        }
        return account;
    }

    private BigDecimal rate(String currency, BigDecimal given, LocalDate date) {
        if (currency.equals(baseCurrency())) {
            return BigDecimal.ONE;
        }
        RequestContext c = RequestContext.get();
        return given != null ? given : jdbc.sql("""
                        select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ?
                        and rate_date <= ? and not is_deleted order by rate_date desc limit 1""")
                .params(c.companyId(), c.tenantId(), currency, date).query(BigDecimal.class).optional()
                .orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + date));
    }

    private BigDecimal base(BigDecimal amount, BigDecimal rate) {
        return amount.multiply(rate).setScale(posting.decimals(baseCurrency()), RoundingMode.HALF_UP);
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single();
    }

    private static void require(Loan loan, String status) {
        if (!loan.status().equals(status)) {
            throw ApiException.bad("Not possible while the loan is " + loan.status().toLowerCase(Locale.ROOT));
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
