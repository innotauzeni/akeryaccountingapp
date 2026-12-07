package com.telaccount.accounting.bureau;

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
 * Currency dealing against the company's base currency. Each branch has a till per currency, and foreign money is held
 * at weighted average cost, so the profit on a sale is what was received less what that money cost.
 */
@RestController
@RequestMapping("/api/bureau")
@Transactional
class BureauController {
    private static final BigDecimal ZERO = BigDecimal.ZERO;

    record Rate(String currencyCode, BigDecimal buyRate, BigDecimal sellRate, boolean inverted, String rateDate, boolean today) {
    }

    record RateRequest(@NotBlank String currencyCode, @NotNull @Positive BigDecimal buyRate, @NotNull @Positive BigDecimal sellRate,
                       boolean inverted) {
    }

    record Till(String currencyCode, long accountId, String account, BigDecimal quantity, BigDecimal cost) {
    }

    record TillRequest(@NotBlank String currencyCode, @NotNull Long accountId) {
    }

    /** direction is from the bureau's side: BUY takes foreign money in, SELL hands it out. */
    record DealRequest(@NotBlank @Pattern(regexp = "BUY|SELL") String direction, @NotBlank String currencyCode,
                       @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity, @PositiveOrZero BigDecimal commission,
                       @Size(max = 150) String customerName, @Size(max = 40) String customerIdNumber, @Size(max = 150) String purpose) {
    }

    record Deal(long id, String number, String date, String direction, String currencyCode, BigDecimal quantity, BigDecimal rate,
                boolean inverted, BigDecimal value, BigDecimal commission, BigDecimal cost, BigDecimal profit, String customerName,
                String customerIdNumber, String purpose, String status, String dealer, String branch) {
    }

    /** IN brings money into a till from a bank or safe account of the same currency; OUT sends it back. */
    record FloatRequest(@NotBlank @Pattern(regexp = "IN|OUT") String kind, @NotBlank String currencyCode,
                        @NotNull @Positive BigDecimal quantity, @NotNull Long otherAccountId, @Positive BigDecimal rate,
                        @Size(max = 250) String note) {
    }

    record CountRequest(@NotBlank String currencyCode, @NotNull @PositiveOrZero BigDecimal counted, @Size(max = 250) String note) {
    }

    record Settings(@NotNull @PositiveOrZero BigDecimal idRequiredFrom) {
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final BankAccounts banks;
    private final LogService logs;
    private final EntityManager entities;

    BureauController(JdbcClient jdbc, JournalService journals, PostingService posting, NumberingService numbering, BankAccounts banks,
                     LogService logs, EntityManager entities) {
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.banks = banks;
        this.logs = logs;
        this.entities = entities;
    }

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('BDC.DEAL.VIEW','BDC.RATE.VIEW','BDC.TILL.VIEW','BDC.REPORT.VIEW')")
    public Map<String, Object> options() {
        return Map.of("baseCurrency", baseCurrency(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "accounts", banks.moneyAccounts(),
                "idRequiredFrom", idRequiredFrom(),
                "rates", rates(),
                "tills", RequestContext.get().branchId() == null ? List.of() : tills(RequestContext.get().branchId()));
    }

    // ---- rate board

    @PostMapping("/rates")
    @PreAuthorize("hasAuthority('BDC.RATE.EDIT')")
    public void setRate(@Valid @RequestBody RateRequest r) {
        RequestContext c = RequestContext.get();
        requireForeign(r.currencyCode());
        // The bureau must never sell for less than it pays.
        int spread = r.sellRate().compareTo(r.buyRate());
        if (r.inverted() ? spread > 0 : spread < 0) {
            throw ApiException.bad("These rates would lose money: check which is the buying and which the selling rate");
        }
        jdbc.sql("""
                        insert into bdc_rate (tenant_id, company_id, currency_code, buy_rate, sell_rate, inverted, rate_date, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(c.tenantId(), c.companyId(), r.currencyCode(), r.buyRate(), r.sellRate(), r.inverted(), LocalDate.now(), c.actor())
                .update();
        logs.audit("CREATE", "BureauRate", r.currencyCode(), null, r);
    }

    @PutMapping("/settings")
    @PreAuthorize("hasAuthority('BDC.RATE.EDIT')")
    public void settings(@Valid @RequestBody Settings s) {
        RequestContext c = RequestContext.get();
        jdbc.sql("replace into bdc_setting (company_id, tenant_id, id_required_from) values (?, ?, ?)")
                .params(c.companyId(), c.tenantId(), s.idRequiredFrom()).update();
        logs.audit("UPDATE", "BureauSettings", c.companyId(), null, s);
    }

    // ---- tills

    @PostMapping("/tills")
    @PreAuthorize("hasAuthority('BDC.TILL.EDIT')")
    public void addTill(@Valid @RequestBody TillRequest r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        money(r.accountId());
        BigDecimal held = jdbc.sql("select coalesce(sum(debit - credit), 0) from account_daily_balance where account_id = ? and tenant_id = ?")
                .params(r.accountId(), c.tenantId()).query(BigDecimal.class).single();
        if (!r.currencyCode().equals(baseCurrency()) && held.signum() != 0) {
            throw ApiException.bad("Use an empty account for a foreign currency till, then bring money in with a float");
        }
        try {
            jdbc.sql("insert into bdc_till (branch_id, currency_code, tenant_id, company_id, account_id) values (?, ?, ?, ?, ?)")
                    .params(branch, r.currencyCode(), c.tenantId(), c.companyId(), r.accountId()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("This branch already has that till, or the account is used by another till");
        }
        logs.audit("CREATE", "BureauTill", r.currencyCode(), null, r);
    }

    @PostMapping("/float")
    @PreAuthorize("hasAuthority('BDC.TILL.CREATE')")
    public void moveFloat(@Valid @RequestBody FloatRequest r) {
        long branch = branch();
        Till till = lock(branch, r.currencyCode());
        money(r.otherAccountId());
        if (r.otherAccountId() == till.accountId()) {
            throw ApiException.bad("Choose a different account from the till");
        }
        boolean in = r.kind().equals("IN"), foreign = !r.currencyCode().equals(baseCurrency());
        BigDecimal value;
        if (!foreign) {
            value = money2(r.quantity());
        } else if (in) {
            if (r.rate() == null) {
                throw ApiException.bad("Enter what each unit cost in " + baseCurrency());
            }
            value = money2(r.quantity().multiply(r.rate()));
        } else {
            value = costOf(till, r.quantity());
        }
        String text = (in ? "Float in " : "Float out ") + r.currencyCode();
        BigDecimal unit = value.divide(r.quantity(), 10, RoundingMode.HALF_UP);
        Long journal = post(branch, r.currencyCode(), unit, text, text,
                line(in ? till.accountId() : r.otherAccountId(), text, true, r.quantity(), value),
                line(in ? r.otherAccountId() : till.accountId(), text, false, r.quantity(), value));
        if (foreign) {
            adjust(branch, r.currencyCode(), in ? r.quantity() : r.quantity().negate(), in ? value : value.negate());
        }
        movement(branch, r.kind(), r.currencyCode(), r.quantity(), null, r.note(), journal);
    }

    /** End of day: what was counted against what should be there. Any difference is posted. */
    @PostMapping("/cash-up")
    @PreAuthorize("hasAuthority('BDC.TILL.CREATE')")
    public Map<String, BigDecimal> cashUp(@Valid @RequestBody CountRequest r) {
        long branch = branch();
        Till till = lock(branch, r.currencyCode());
        boolean foreign = !r.currencyCode().equals(baseCurrency());
        BigDecimal expected = foreign ? till.quantity() : ledger(till.accountId(), branch);
        BigDecimal difference = r.counted().subtract(expected);
        Long journal = null;
        if (difference.signum() != 0) {
            boolean over = difference.signum() > 0;
            BigDecimal quantity = difference.abs();
            BigDecimal value = !foreign ? money2(quantity)
                    : over ? money2(unitCost(till).multiply(quantity)) : costOf(till, quantity);
            String text = "Till " + (over ? "over " : "short ") + r.currencyCode();
            long other = posting.account("BDC_DIFFERENCE");
            BigDecimal unit = value.signum() == 0 ? BigDecimal.ONE : value.divide(quantity, 10, RoundingMode.HALF_UP);
            journal = value.signum() == 0 ? null : post(branch, r.currencyCode(), unit, text, text,
                    line(over ? till.accountId() : other, text, true, quantity, value),
                    line(over ? other : till.accountId(), text, false, quantity, value));
            if (foreign) {
                adjust(branch, r.currencyCode(), difference, over ? value : value.negate());
            }
        }
        movement(branch, "COUNT", r.currencyCode(), r.counted(), expected, r.note(), journal);
        return Map.of("expected", expected, "difference", difference);
    }

    @GetMapping("/movements")
    @PreAuthorize("hasAuthority('BDC.TILL.VIEW')")
    public List<Map<String, Object>> movements() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select cast(m.movement_date as char) date, b.name branch, m.kind, m.currency_code currencyCode, m.quantity, m.expected,
                               m.note, m.created_by createdBy
                        from bdc_movement m join branch b on b.id = m.branch_id
                        where m.company_id = :company and m.tenant_id = :tenant and (:branch is null or m.branch_id = :branch)
                        order by m.id desc limit 100""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows();
    }

    // ---- dealing

    @PostMapping("/deals")
    @PreAuthorize("hasAuthority('BDC.DEAL.CREATE')")
    public Map<String, Object> deal(@Valid @RequestBody DealRequest r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        requireForeign(r.currencyCode());
        Rate rate = rates().stream().filter(x -> x.currencyCode().equals(r.currencyCode())).findFirst()
                .orElseThrow(() -> ApiException.bad("No rate is set for " + r.currencyCode()));
        if (!rate.today()) {
            throw ApiException.bad("The " + r.currencyCode() + " rate is from " + rate.rateDate() + ". Set today's rate first");
        }
        boolean buying = r.direction().equals("BUY");
        BigDecimal used = buying ? rate.buyRate() : rate.sellRate();
        BigDecimal value = rate.inverted() ? r.quantity().divide(used, scale(), RoundingMode.HALF_UP) : money2(r.quantity().multiply(used));
        BigDecimal commission = money2(r.commission() == null ? ZERO : r.commission());
        if (value.signum() <= 0 || buying && commission.compareTo(value) >= 0) {
            throw ApiException.bad("The amount is too small for this commission");
        }
        BigDecimal threshold = idRequiredFrom();
        if (threshold.signum() > 0 && value.compareTo(threshold) >= 0
                && (blank(r.customerName()) || blank(r.customerIdNumber()))) {
            throw ApiException.bad("Record the customer's name and ID number for amounts of " + threshold.stripTrailingZeros().toPlainString()
                    + " " + baseCurrency() + " or more");
        }
        // Lock in a fixed order so two cashiers cannot deadlock.
        Till home = lock(branch, baseCurrency()), foreign = lock(branch, r.currencyCode());
        BigDecimal paidOut = value.subtract(commission);
        if (buying && ledger(home.accountId(), branch).compareTo(paidOut) < 0) {
            throw ApiException.bad("Not enough " + baseCurrency() + " in the till");
        }
        BigDecimal cost = buying ? value : costOf(foreign, r.quantity());
        BigDecimal profit = buying ? ZERO : value.subtract(cost);
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "BDC_DEAL"), branch, LocalDate.now());
        String text = number + " " + (buying ? "bought " : "sold ") + r.quantity().stripTrailingZeros().toPlainString() + " " + r.currencyCode();
        long clearing = posting.account("BDC_CLEARING");
        // The foreign side is posted in its own currency, the money side in the base currency; clearing joins them.
        Long foreignJournal = post(branch, r.currencyCode(), cost.divide(r.quantity(), 10, RoundingMode.HALF_UP), text, number,
                line(buying ? foreign.accountId() : clearing, text, true, r.quantity(), cost),
                line(buying ? clearing : foreign.accountId(), text, false, r.quantity(), cost));
        List<SystemLine> money = new ArrayList<>();
        if (buying) {
            money.add(line(clearing, text, true, value, value));
            money.add(line(home.accountId(), text, false, paidOut, paidOut));
        } else {
            BigDecimal received = value.add(commission);
            money.add(line(home.accountId(), text, true, received, received));
            money.add(line(clearing, text, false, cost, cost));
            if (profit.signum() != 0) {
                money.add(line(posting.account(profit.signum() > 0 ? "FX_GAIN" : "FX_LOSS"), text, profit.signum() < 0, profit.abs(), profit.abs()));
            }
        }
        if (commission.signum() > 0) {
            money.add(line(posting.account("BDC_COMMISSION"), text, false, commission, commission));
        }
        Long baseJournal = post(branch, baseCurrency(), BigDecimal.ONE, text, number, money.toArray(SystemLine[]::new));
        adjust(branch, r.currencyCode(), buying ? r.quantity() : r.quantity().negate(), buying ? cost : cost.negate());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into bdc_deal (tenant_id, company_id, branch_id, number, deal_date, direction, currency_code, quantity, rate,
                          inverted, value, commission, cost, profit, customer_name, customer_id_number, purpose, status,
                          foreign_journal_id, base_journal_id, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, LocalDate.now(), r.direction(), r.currencyCode(),
                        r.quantity(), used, rate.inverted(), value, commission, cost, profit, r.customerName(), r.customerIdNumber(),
                        r.purpose(), foreignJournal, baseJournal, c.actor()))
                .update(key);
        long id = key.getKey().longValue();
        logs.audit("CREATE", "BureauDeal", id, null, r);
        return Map.of("id", id, "number", number, "value", value, "rate", used);
    }

    /** A mistake can be undone on the day it was made. */
    @PostMapping("/deals/{id}/reverse")
    @PreAuthorize("hasAuthority('BDC.DEAL.REVERSE')")
    public void reverse(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        record Done(String direction, String currencyCode, BigDecimal quantity, BigDecimal cost, long foreignJournalId, long baseJournalId) {
        }
        if (jdbc.sql("""
                        update bdc_deal set status = 'CANCELLED' where id = ? and company_id = ? and tenant_id = ? and branch_id = ?
                        and status = 'POSTED' and deal_date = ?""")
                .params(id, c.companyId(), c.tenantId(), branch, LocalDate.now()).update() == 0) {
            throw ApiException.bad("Only today's deals of this branch can be reversed, and only once");
        }
        Done d = jdbc.sql("select direction, currency_code, quantity, cost, foreign_journal_id, base_journal_id from bdc_deal where id = ?")
                .param(id).query(Done.class).single();
        Till till = lock(branch, d.currencyCode());
        boolean bought = d.direction().equals("BUY");
        if (bought && (till.quantity().compareTo(d.quantity()) < 0 || till.cost().compareTo(d.cost()) < 0)) {
            throw ApiException.bad("That money has already been sold on, so the purchase cannot be reversed");
        }
        adjust(branch, d.currencyCode(), bought ? d.quantity().negate() : d.quantity(), bought ? d.cost().negate() : d.cost());
        journals.reverseSystem(d.foreignJournalId(), LocalDate.now());
        journals.reverseSystem(d.baseJournalId(), LocalDate.now());
        logs.audit("REVERSE", "BureauDeal", id, null, null);
    }

    @GetMapping("/deals")
    @PreAuthorize("hasAnyAuthority('BDC.DEAL.VIEW','BDC.REPORT.VIEW')")
    public List<Deal> deals(@RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select d.id, d.number, cast(d.deal_date as char) date, d.direction, d.currency_code, d.quantity, d.rate, d.inverted,
                               d.value, d.commission, d.cost, d.profit, d.customer_name, d.customer_id_number, d.purpose, d.status,
                               d.created_by dealer, b.name branch
                        from bdc_deal d join branch b on b.id = d.branch_id
                        where d.company_id = :company and d.tenant_id = :tenant and (:branch is null or d.branch_id = :branch)
                          and d.deal_date between :from and :to
                        order by d.id desc limit 5000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .param("from", from != null ? from : LocalDate.now()).param("to", to != null ? to : LocalDate.now())
                .query(Deal.class).list();
    }

    /** Foreign money on hand, what it cost, and what today's buying rate would value it at. */
    @GetMapping("/position")
    @PreAuthorize("hasAuthority('BDC.REPORT.VIEW')")
    public List<Map<String, Object>> position() {
        RequestContext c = RequestContext.get();
        Map<String, Rate> rates = new HashMap<>();
        rates().forEach(r -> rates.put(r.currencyCode(), r));
        return jdbc.sql("""
                        select currency_code, sum(quantity), sum(cost) from bdc_till
                        where company_id = :company and tenant_id = :tenant and currency_code <> :base
                          and (:branch is null or branch_id = :branch)
                        group by currency_code order by currency_code""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("base", baseCurrency())
                .query((rs, i) -> {
                    String currency = rs.getString(1);
                    BigDecimal quantity = rs.getBigDecimal(2), cost = rs.getBigDecimal(3);
                    Rate r = rates.get(currency);
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("currencyCode", currency);
                    row.put("quantity", quantity);
                    row.put("cost", cost);
                    row.put("market", r == null ? null : r.inverted() ? quantity.divide(r.buyRate(), 2, RoundingMode.HALF_UP)
                            : quantity.multiply(r.buyRate()).setScale(2, RoundingMode.HALF_UP));
                    return row;
                }).list();
    }

    // ---- helpers

    private List<Rate> rates() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select r.currency_code, r.buy_rate, r.sell_rate, r.inverted, r.rate_date from bdc_rate r
                        join (select max(id) id from bdc_rate where company_id = ? and tenant_id = ? group by currency_code) latest
                          on latest.id = r.id order by r.currency_code""")
                .params(c.companyId(), c.tenantId())
                .query((rs, i) -> {
                    LocalDate date = rs.getObject(5, LocalDate.class);
                    return new Rate(rs.getString(1), rs.getBigDecimal(2), rs.getBigDecimal(3), rs.getBoolean(4), date.toString(),
                            date.equals(LocalDate.now()));
                }).list();
    }

    private List<Till> tills(long branch) {
        RequestContext c = RequestContext.get();
        String base = baseCurrency();
        return jdbc.sql("""
                        select t.currency_code, t.account_id, concat(a.code, ' ', a.name) account, t.quantity, t.cost
                        from bdc_till t join account a on a.id = t.account_id
                        where t.branch_id = ? and t.company_id = ? and t.tenant_id = ? order by t.currency_code""")
                .params(branch, c.companyId(), c.tenantId()).query(Till.class).list().stream()
                // The base currency till is whatever its ledger account holds.
                .map(t -> t.currencyCode().equals(base) ? new Till(base, t.accountId(), t.account(), ledger(t.accountId(), branch), ZERO) : t)
                .toList();
    }

    private Till lock(long branch, String currency) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select currency_code, account_id, '' account, quantity, cost from bdc_till
                        where branch_id = ? and currency_code = ? and tenant_id = ? for update""")
                .params(branch, currency, c.tenantId()).query(Till.class).optional()
                .orElseThrow(() -> ApiException.bad("This branch has no " + currency + " till. Add it under Tills & Cash-up"));
    }

    private void adjust(long branch, String currency, BigDecimal quantity, BigDecimal cost) {
        jdbc.sql("update bdc_till set quantity = quantity + ?, cost = cost + ? where branch_id = ? and currency_code = ? and tenant_id = ?")
                .params(quantity, cost, branch, currency, RequestContext.get().tenantId()).update();
    }

    private BigDecimal unitCost(Till till) {
        if (till.quantity().signum() > 0) {
            return till.cost().divide(till.quantity(), 10, RoundingMode.HALF_UP);
        }
        Rate r = rates().stream().filter(x -> x.currencyCode().equals(till.currencyCode())).findFirst()
                .orElseThrow(() -> ApiException.bad("Set a rate for " + till.currencyCode() + " first"));
        return r.inverted() ? BigDecimal.ONE.divide(r.buyRate(), 10, RoundingMode.HALF_UP) : r.buyRate();
    }

    private BigDecimal costOf(Till till, BigDecimal quantity) {
        if (till.quantity().compareTo(quantity) < 0) {
            throw ApiException.bad("Only " + till.quantity().stripTrailingZeros().toPlainString() + " " + till.currencyCode() + " in the till");
        }
        // The last of a currency takes all remaining cost, so nothing is stranded.
        return till.quantity().compareTo(quantity) == 0 ? till.cost()
                : money2(till.cost().multiply(quantity).divide(till.quantity(), 10, RoundingMode.HALF_UP));
    }

    private BigDecimal ledger(long account, long branch) {
        return jdbc.sql("select coalesce(sum(debit - credit), 0) from account_daily_balance where account_id = ? and branch_id = ? and tenant_id = ?")
                .params(account, branch, RequestContext.get().tenantId()).query(BigDecimal.class).single();
    }

    private Long post(long branch, String currency, BigDecimal rate, String text, String reference, SystemLine... lines) {
        Long journal = journals.postSystem("BUREAU", branch, LocalDate.now(), currency, rate, text, reference, List.of(lines)).getId();
        entities.flush();
        return journal;
    }

    private void movement(long branch, String kind, String currency, BigDecimal quantity, BigDecimal expected, String note, Long journal) {
        RequestContext c = RequestContext.get();
        jdbc.sql("""
                        insert into bdc_movement (tenant_id, company_id, branch_id, movement_date, kind, currency_code, quantity, expected,
                          note, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, LocalDate.now(), kind, currency, quantity, expected, note,
                        journal, c.actor()))
                .update();
        logs.audit(kind, "BureauTill", currency, expected, quantity);
    }

    private static SystemLine line(long account, String text, boolean debit, BigDecimal amount, BigDecimal base) {
        return debit ? new SystemLine(account, text, amount, ZERO, base, ZERO) : new SystemLine(account, text, ZERO, amount, ZERO, base);
    }

    private BigDecimal idRequiredFrom() {
        return jdbc.sql("select id_required_from from bdc_setting where company_id = ? and tenant_id = ?")
                .params(RequestContext.get().companyId(), RequestContext.get().tenantId()).query(BigDecimal.class).optional().orElse(ZERO);
    }

    private void money(long account) {
        if (banks.moneyAccounts().stream().noneMatch(a -> a.id() == account)) {
            throw ApiException.bad("Choose a bank or cash account");
        }
    }

    private void requireForeign(String currency) {
        if (currency.equals(baseCurrency())
                || jdbc.sql("select count(*) from currency where code = ? and active").param(currency).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a foreign currency");
        }
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single();
    }

    private int scale() {
        return posting.decimals(baseCurrency());
    }

    private BigDecimal money2(BigDecimal n) {
        return n.setScale(scale(), RoundingMode.HALF_UP);
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
