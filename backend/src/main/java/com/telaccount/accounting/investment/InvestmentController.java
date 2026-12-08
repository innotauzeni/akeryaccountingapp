package com.telaccount.accounting.investment;

import com.telaccount.accounting.banking.BankAccounts;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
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
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Money placed elsewhere: deposits, bills, shares. Income is recorded when received (or added to the investment), a
 * withdrawal books the gain or loss against what it is carried at, and a revaluation moves that carrying amount.
 */
@RestController
@RequestMapping("/api/investments")
@Transactional
class InvestmentController {
    private static final BigDecimal ZERO = BigDecimal.ZERO;

    record Request(@NotBlank @Pattern(regexp = "FIXED_DEPOSIT|TREASURY_BILL|MONEY_MARKET|SHARES|OTHER") String type,
                   @NotBlank @Size(max = 150) String institution, @Size(max = 250) String description, @NotBlank String currencyCode,
                   @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal amount,
                   @NotNull @PositiveOrZero @Max(1000) BigDecimal annualRate, @NotNull LocalDate startDate, LocalDate maturityDate,
                   Long accountId, Boolean opening) {
    }

    /** INCOME is paid out, REINVEST adds it to the investment, WITHDRAW takes money back, REVALUE sets today's worth. */
    record Movement(@NotBlank @Pattern(regexp = "INCOME|REINVEST|WITHDRAW|REVALUE") String kind, @NotNull LocalDate date,
                    @NotNull @PositiveOrZero BigDecimal amount, Long accountId, BigDecimal carried, @Size(max = 250) String note) {
    }

    record Investment(long id, long branchId, String number, String type, String institution, String description, String currencyCode,
                      BigDecimal cost, BigDecimal carrying, BigDecimal baseCarrying, BigDecimal income, BigDecimal annualRate,
                      String startDate, String maturityDate, String status, long accountId) {
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final BankAccounts banks;
    private final LogService logs;
    private final EntityManager entities;

    InvestmentController(JdbcClient jdbc, JournalService journals, PostingService posting, NumberingService numbering,
                         BankAccounts banks, LogService logs, EntityManager entities) {
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.banks = banks;
        this.logs = logs;
        this.entities = entities;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('FIN.INVEST.VIEW')")
    public Map<String, Object> list() {
        return Map.of("baseCurrency", baseCurrency(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "accounts", banks.moneyAccounts(),
                "investments", investments(null).stream().map(i -> {
                    // Simple interest to maturity on what is carried now.
                    BigDecimal expected = i.maturityDate() == null || i.annualRate().signum() == 0 ? null
                            : i.carrying().multiply(i.annualRate()).multiply(BigDecimal.valueOf(ChronoUnit.DAYS.between(
                                    LocalDate.parse(i.startDate()), LocalDate.parse(i.maturityDate()))))
                            .divide(BigDecimal.valueOf(36500), 2, RoundingMode.HALF_UP);
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("investment", i);
                    row.put("expectedInterest", expected);
                    return row;
                }).toList());
    }

    @GetMapping("/{id}/movements")
    @PreAuthorize("hasAuthority('FIN.INVEST.VIEW')")
    public List<Map<String, Object>> movements(@PathVariable long id) {
        find(id);
        return jdbc.sql("""
                        select cast(movement_date as char) date, kind, amount, note, status, created_by createdBy
                        from investment_movement where investment_id = ? order by id desc""").param(id).query().listOfRows();
    }

    @PostMapping
    @PreAuthorize("hasAuthority('FIN.INVEST.CREATE') and hasAuthority('FIN.INVEST.POST')")
    public Map<String, Long> create(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        if (r.maturityDate() != null && r.maturityDate().isBefore(r.startDate())) {
            throw ApiException.bad("It cannot mature before it starts");
        }
        boolean opening = Boolean.TRUE.equals(r.opening());
        long other = opening ? posting.account("OPENING_BALANCE") : money(r.accountId());
        long asset = posting.account("INVESTMENTS");
        BigDecimal rate = rate(r.currencyCode(), r.startDate()), base = base(r.amount(), rate);
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "INVESTMENT"), branch, r.startDate());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into investment (tenant_id, company_id, branch_id, number, investment_type, institution, description,
                          currency_code, cost, carrying, base_carrying, annual_rate, start_date, maturity_date, status, account_id,
                          created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, r.type(), r.institution(), r.description(),
                        r.currencyCode(), r.amount(), r.amount(), base, r.annualRate(), r.startDate(), r.maturityDate(), asset, c.actor()))
                .update(key);
        long id = key.getKey().longValue();
        String text = number + " " + r.institution();
        post(branch, r.startDate(), r.currencyCode(), rate, text, number, List.of(
                line(asset, text, true, r.amount(), base), line(other, text, false, r.amount(), base)));
        logs.audit("CREATE", "Investment", id, null, r);
        return Map.of("id", id);
    }

    @PostMapping("/{id}/movements")
    @PreAuthorize("hasAuthority('FIN.INVEST.POST')")
    public void move(@PathVariable long id, @Valid @RequestBody Movement r) {
        Investment i = lock(id);
        if (!i.status().equals("ACTIVE")) {
            throw ApiException.bad("This investment is closed");
        }
        if (r.date().isBefore(LocalDate.parse(i.startDate()))) {
            throw ApiException.bad("The date is before the investment started");
        }
        BigDecimal rate = rate(i.currencyCode(), r.date()), amountBase = base(r.amount(), rate);
        String text = i.number() + " " + i.institution() + " " + r.kind().toLowerCase(Locale.ROOT);
        BigDecimal carryingChange = ZERO, baseChange = ZERO, incomeChange = ZERO;
        List<SystemLine> lines = new ArrayList<>();
        switch (r.kind()) {
            case "INCOME", "REINVEST" -> {
                positive(r.amount());
                boolean kept = r.kind().equals("REINVEST");
                lines.add(line(kept ? i.accountId() : money(r.accountId()), text, true, r.amount(), amountBase));
                lines.add(line(posting.account("INVESTMENT_INCOME"), text, false, r.amount(), amountBase));
                incomeChange = r.amount();
                if (kept) {
                    carryingChange = r.amount();
                    baseChange = amountBase;
                }
            }
            case "WITHDRAW" -> {
                positive(r.amount());
                // How much of the investment this money takes out; all of it unless told otherwise.
                BigDecimal part = r.carried() != null ? r.carried() : i.carrying().min(r.amount());
                if (part.signum() <= 0 || part.compareTo(i.carrying()) > 0) {
                    throw ApiException.bad("Only " + i.carrying().setScale(2, RoundingMode.HALF_UP) + " is invested");
                }
                BigDecimal released = part.compareTo(i.carrying()) == 0 ? i.baseCarrying()
                        : base(i.baseCarrying().multiply(part).divide(i.carrying(), 10, RoundingMode.HALF_UP), BigDecimal.ONE);
                lines.add(line(money(r.accountId()), text, true, r.amount(), amountBase));
                lines.add(line(i.accountId(), text, false, part, released));
                BigDecimal gain = amountBase.subtract(released);
                if (gain.signum() != 0) {
                    boolean won = gain.signum() > 0;
                    lines.add(new SystemLine(posting.account(won ? "INVESTMENT_INCOME" : "INVESTMENT_LOSS"), text, ZERO, ZERO,
                            won ? ZERO : gain.abs(), won ? gain.abs() : ZERO));
                }
                carryingChange = part.negate();
                baseChange = released.negate();
            }
            default -> {
                // REVALUE: the amount is what it is worth now.
                carryingChange = r.amount().subtract(i.carrying());
                baseChange = amountBase.subtract(i.baseCarrying());
                if (baseChange.signum() == 0) {
                    throw ApiException.bad("The value has not changed");
                }
                boolean up = baseChange.signum() > 0;
                BigDecimal moved = carryingChange.abs(), movedBase = baseChange.abs();
                lines.add(line(i.accountId(), text, up, moved, movedBase));
                lines.add(line(posting.account(up ? "INVESTMENT_INCOME" : "INVESTMENT_LOSS"), text, !up, moved, movedBase));
            }
        }
        Long journal = post(i.branchId(), r.date(), i.currencyCode(), rate, text, i.number(), lines);
        BigDecimal remaining = i.carrying().add(carryingChange);
        jdbc.sql("update investment set carrying = ?, base_carrying = base_carrying + ?, income = income + ?, status = ? where id = ?")
                .params(remaining, baseChange, incomeChange, remaining.signum() == 0 ? "CLOSED" : "ACTIVE", id).update();
        jdbc.sql("""
                        insert into investment_movement (investment_id, movement_date, kind, amount, carrying_change, base_change,
                          income_change, note, status, journal_id, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(id, r.date(), r.kind(), r.amount(), carryingChange, baseChange, incomeChange, r.note(), journal,
                        RequestContext.get().actor()))
                .update();
        logs.audit(r.kind(), "Investment", id, null, r);
    }

    @PostMapping("/{id}/reverse-last")
    @PreAuthorize("hasAuthority('FIN.INVEST.REVERSE')")
    public void reverseLast(@PathVariable long id) {
        lock(id);
        record Last(long id, BigDecimal carryingChange, BigDecimal baseChange, BigDecimal incomeChange, long journalId) {
        }
        Last last = jdbc.sql("""
                        select id, carrying_change, base_change, income_change, journal_id from investment_movement
                        where investment_id = ? and status = 'POSTED' order by id desc limit 1""")
                .param(id).query(Last.class).optional().orElseThrow(() -> ApiException.bad("There is nothing to reverse"));
        journals.reverseSystem(last.journalId(), LocalDate.now());
        jdbc.sql("update investment set carrying = carrying - ?, base_carrying = base_carrying - ?, income = income - ?, status = 'ACTIVE' where id = ?")
                .params(last.carryingChange(), last.baseChange(), last.incomeChange(), id).update();
        jdbc.sql("update investment_movement set status = 'CANCELLED' where id = ?").param(last.id()).update();
        logs.audit("REVERSE", "Investment", id, null, null);
    }

    private List<Investment> investments(Long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, branch_id, number, investment_type type, institution, description, currency_code, cost, carrying,
                               base_carrying, income, annual_rate, cast(start_date as char) start_date,
                               cast(maturity_date as char) maturity_date, status, account_id
                        from investment where company_id = :company and tenant_id = :tenant
                          and (:branch is null or branch_id = :branch) and (:id is null or id = :id)
                        order by status, maturity_date is null, maturity_date""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("id", id)
                .query(Investment.class).list();
    }

    private Investment find(long id) {
        return investments(id).stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private Investment lock(long id) {
        jdbc.sql("select id from investment where id = ? and tenant_id = ? for update").params(id, RequestContext.get().tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        Investment i = find(id);
        if (branch() != i.branchId()) {
            throw ApiException.bad("Switch to the branch that holds this investment");
        }
        return i;
    }

    private Long post(long branch, LocalDate date, String currency, BigDecimal rate, String text, String reference, List<SystemLine> lines) {
        Long journal = journals.postSystem("INVEST", branch, date, currency, rate, text, reference, lines).getId();
        entities.flush();
        return journal;
    }

    private long money(Long account) {
        if (banks.moneyAccounts().stream().noneMatch(a -> a.id().equals(account))) {
            throw ApiException.bad("Choose a bank or cash account");
        }
        return account;
    }

    private BigDecimal rate(String currency, LocalDate date) {
        if (currency.equals(baseCurrency())) {
            return BigDecimal.ONE;
        }
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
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

    private static void positive(BigDecimal amount) {
        if (amount.signum() <= 0) {
            throw ApiException.bad("Enter an amount above zero");
        }
    }

    private static SystemLine line(long account, String text, boolean debit, BigDecimal amount, BigDecimal base) {
        return debit ? new SystemLine(account, text, amount, ZERO, base, ZERO) : new SystemLine(account, text, ZERO, amount, ZERO, base);
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
