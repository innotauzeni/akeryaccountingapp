package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.ledger.domain.Account;
import com.telaccount.accounting.ledger.domain.FiscalYear;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.ledger.infrastructure.FiscalYearRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Reports in company base currency, for the selected branch or consolidated.
 * Plain SQL, so every query names the tenant itself.
 */
@RestController
@RequestMapping("/api/reports")
class ReportController {
    record TrialRow(Long accountId, String code, String name, String accountType,
                    BigDecimal opening, BigDecimal debit, BigDecimal credit, BigDecimal closing) {
    }

    record TrialBalance(LocalDate from, LocalDate to, List<TrialRow> rows) {
    }

    record Entry(Long journalId, LocalDate date, String number, String description, String currency,
                 BigDecimal amount, BigDecimal debit, BigDecimal credit, BigDecimal balance) {
    }

    /** One page of an account's entries: the balance on each runs on from the opening balance and from the earlier pages. */
    record Ledger(String account, BigDecimal opening, List<Entry> entries, BigDecimal closing, boolean truncated, long total, int page) {
    }

    private static final int LIMIT = 5000;

    private final JdbcClient jdbc;
    private final AccountRepository accounts;
    private final FiscalYearRepository years;

    private final int inlineLines;

    ReportController(JdbcClient jdbc, AccountRepository accounts, FiscalYearRepository years,
                     @org.springframework.beans.factory.annotation.Value("${app.reports.inline-lines:2000}") int inlineLines) {
        this.inlineLines = inlineLines;
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.years = years;
    }

    @GetMapping("/trial-balance")
    @PreAuthorize("hasAuthority('RPT.TRIAL.VIEW')")
    TrialBalance trialBalance(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        LocalDate yearStart = yearStart(from, to);
        record Sum(Long id, String code, String name, String accountType, BigDecimal opening, BigDecimal debit, BigDecimal credit) {
        }
        List<TrialRow> rows = new ArrayList<>(scoped("""
                select a.id, a.code, a.name, a.account_type,
                  sum(case when b.balance_date < :from
                             and (a.account_type in ('ASSET','LIABILITY','EQUITY') or b.balance_date >= :yearStart)
                           then b.debit - b.credit else 0 end) opening,
                  sum(case when b.balance_date >= :from then b.debit else 0 end) debit,
                  sum(case when b.balance_date >= :from then b.credit else 0 end) credit
                from account_daily_balance b join account a on a.id = b.account_id
                where b.tenant_id = :tenant and b.company_id = :company and b.balance_date <= :to %s
                group by a.id, a.code, a.name, a.account_type order by a.code""")
                .param("from", from).param("to", to).param("yearStart", yearStart)
                .query(Sum.class).list().stream()
                .map(s -> new TrialRow(s.id(), s.code(), s.name(), s.accountType(), s.opening(), s.debit(), s.credit(),
                        s.opening().add(s.debit()).subtract(s.credit())))
                .filter(r -> r.opening().signum() != 0 || r.debit().signum() != 0 || r.credit().signum() != 0)
                .toList());
        // Profit or loss of earlier years that has not been closed into retained earnings.
        BigDecimal prior = scoped("""
                select coalesce(sum(b.debit - b.credit), 0) from account_daily_balance b join account a on a.id = b.account_id
                where b.tenant_id = :tenant and b.company_id = :company and b.balance_date < :yearStart
                  and a.account_type in ('INCOME','EXPENSE') %s""")
                .param("yearStart", yearStart).query(BigDecimal.class).single();
        if (prior.signum() != 0) {
            rows.add(new TrialRow(null, "", "Result of prior years", "EQUITY", prior, BigDecimal.ZERO, BigDecimal.ZERO, prior));
        }
        return new TrialBalance(from, to, rows);
    }

    record EquityLine(String code, String name, BigDecimal amount) {
    }

    /** Equity at the start, what moved it during the period, the profit, and equity at the end. Shown as credit balances. */
    @GetMapping("/equity")
    @PreAuthorize("hasAuthority('RPT.EQUITY.VIEW')")
    Map<String, Object> equity(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        TrialBalance tb = trialBalance(from, to);
        List<EquityLine> opening = new ArrayList<>(), movements = new ArrayList<>();
        BigDecimal earlier = BigDecimal.ZERO, profit = BigDecimal.ZERO;
        for (TrialRow r : tb.rows()) {
            if (r.accountType().equals("EQUITY")) {
                if (r.opening().signum() != 0) {
                    opening.add(new EquityLine(r.code(), r.name(), r.opening().negate()));
                }
                BigDecimal moved = r.credit().subtract(r.debit());
                if (moved.signum() != 0) {
                    movements.add(new EquityLine(r.code(), r.name(), moved));
                }
            } else if (r.accountType().equals("INCOME") || r.accountType().equals("EXPENSE")) {
                earlier = earlier.subtract(r.opening());
                profit = profit.add(r.credit()).subtract(r.debit());
            }
        }
        if (earlier.signum() != 0) {
            opening.add(new EquityLine("", "Profit of earlier periods not yet closed to retained earnings", earlier));
        }
        BigDecimal start = opening.stream().map(EquityLine::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal end = start.add(movements.stream().map(EquityLine::amount).reduce(BigDecimal.ZERO, BigDecimal::add)).add(profit);
        return Map.of("from", from, "to", to, "opening", opening, "movements", movements, "profit", profit, "openingTotal", start, "closingTotal", end);
    }

    record Ageing(String party, BigDecimal current, BigDecimal days30, BigDecimal days60, BigDecimal days90,
                  BigDecimal older, BigDecimal total) {
    }

    /** Profit and loss and balance sheet are views of the trial balance, with their own permissions. */
    @GetMapping("/profit-and-loss")
    @PreAuthorize("hasAuthority('RPT.PL.VIEW')")
    TrialBalance profitAndLoss(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        return trialBalance(from, to);
    }

    @GetMapping("/balance-sheet")
    @PreAuthorize("hasAuthority('RPT.BS.VIEW')")
    TrialBalance balanceSheet(@RequestParam LocalDate to) {
        return trialBalance(to, to);
    }

    @GetMapping("/customer-ageing")
    @PreAuthorize("hasAuthority('AR.AGEING.VIEW')")
    List<Ageing> customerAgeing() {
        return ageing("CUSTOMER", "SALES_CREDIT");
    }

    @GetMapping("/supplier-ageing")
    @PreAuthorize("hasAuthority('AP.AGEING.VIEW')")
    List<Ageing> supplierAgeing() {
        return ageing("SUPPLIER", "PURCHASE_DEBIT");
    }

    /** What is open today, by days past the due date, in base currency. Credit and debit notes reduce it. */
    private List<Ageing> ageing(String kind, String reducing) {
        String open = "(d.base_total - d.base_settled) * if(d.document_type = '" + reducing + "', -1, 1)";
        String late = "datediff(:today, d.due_date)";
        return scoped("select p.name party,"
                + " sum(if(" + late + " <= 0, " + open + ", 0)) current,"
                + " sum(if(" + late + " between 1 and 30, " + open + ", 0)) days30,"
                + " sum(if(" + late + " between 31 and 60, " + open + ", 0)) days60,"
                + " sum(if(" + late + " between 61 and 90, " + open + ", 0)) days90,"
                + " sum(if(" + late + " > 90, " + open + ", 0)) older,"
                + " sum(" + open + ") total"
                + " from trade_document d join party p on p.id = d.party_id"
                + " where d.tenant_id = :tenant and d.company_id = :company and d.status = 'POSTED' and not d.is_deleted"
                + " and d.total <> d.settled and p.kind = :kind %s group by p.id, p.name order by p.name", "d")
                .param("kind", kind).param("today", LocalDate.now()).query(Ageing.class).list();
    }

    /** page and size choose which entries; the running balance is right on every page. A page holds at most 5,000. */
    @GetMapping("/ledger")
    @PreAuthorize("hasAuthority('RPT.LEDGER.VIEW')")
    Ledger ledger(@RequestParam long accountId, @RequestParam LocalDate from, @RequestParam LocalDate to,
                  @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "5000") int size) {
        Account account = accounts.findById(accountId)
                .filter(a -> a.getCompanyId().equals(RequestContext.get().companyId()))
                .orElseThrow(ApiException::notFound);
        int pageSize = Math.max(1, Math.min(size, LIMIT)), pageNumber = Math.max(0, page);
        boolean profitAndLoss = account.getAccountType().equals("INCOME") || account.getAccountType().equals("EXPENSE");
        LocalDate since = profitAndLoss ? yearStart(from, to) : LocalDate.of(1900, 1, 1);
        BigDecimal opening = scoped("""
                select coalesce(sum(b.debit - b.credit), 0) from account_daily_balance b
                where b.tenant_id = :tenant and b.company_id = :company and b.account_id = :account
                  and b.balance_date >= :since and b.balance_date < :from %s""")
                .param("account", accountId).param("since", since).param("from", from).query(BigDecimal.class).single();
        record Totals(long lineCount, BigDecimal debit, BigDecimal credit) {
        }
        Totals totals = scoped("""
                select count(*) line_count, coalesce(sum(l.base_debit), 0) debit, coalesce(sum(l.base_credit), 0) credit
                from journal_line l join journal j on j.id = l.journal_id
                where j.tenant_id = :tenant and j.company_id = :company and l.account_id = :account
                  and j.status in ('POSTED','REVERSED') and j.journal_date between :from and :to %s""", "j")
                .param("account", accountId).param("from", from).param("to", to).query(Totals.class).single();
        record Raw(Long journalId, LocalDate journalDate, String journalNumber, String description, String currencyCode,
                   BigDecimal amount, BigDecimal baseDebit, BigDecimal baseCredit, BigDecimal running) {
        }
        // The running total is worked out over every entry, then a page is cut from it
        List<Raw> raw = scoped("""
                select * from (
                  select j.id journal_id, j.journal_date, j.journal_number, coalesce(l.description, j.description) description,
                         j.currency_code, l.debit - l.credit amount, l.base_debit, l.base_credit, l.line_no,
                         sum(l.base_debit - l.base_credit) over (order by j.journal_date, j.id, l.line_no) running
                  from journal_line l join journal j on j.id = l.journal_id
                  where j.tenant_id = :tenant and j.company_id = :company and l.account_id = :account
                    and j.status in ('POSTED','REVERSED') and j.journal_date between :from and :to %s) t
                order by t.journal_date, t.journal_id, t.line_no limit :size offset :offset""", "j")
                .param("account", accountId).param("from", from).param("to", to).param("size", pageSize).param("offset", (long) pageNumber * pageSize)
                .query(Raw.class).list();
        List<Entry> entries = new ArrayList<>();
        for (Raw r : raw) {
            entries.add(new Entry(r.journalId(), r.journalDate(), r.journalNumber(), r.description(), r.currencyCode(),
                    r.amount(), r.baseDebit(), r.baseCredit(), opening.add(r.running())));
        }
        BigDecimal closing = opening.add(totals.debit()).subtract(totals.credit());
        boolean more = (long) (pageNumber + 1) * pageSize < totals.lineCount();
        return new Ledger(account.getCode() + " " + account.getName(), opening, entries, closing, more, totals.lineCount(), pageNumber);
    }

    record Flow(String activity, String code, String name, BigDecimal amount) {
    }

    record CashFlow(LocalDate from, LocalDate to, BigDecimal opening, List<Flow> rows, BigDecimal closing) {
    }

    /**
     * Where cash came from and went (direct method). Money accounts are the bank register, the tills and accounts
     * 1100 to 1199; the other side of each journal that touches them says what the money was for.
     */
    @GetMapping("/cash-flow")
    @PreAuthorize("hasAuthority('RPT.CASHFLOW.VIEW')")
    CashFlow cashFlow(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        if (to.isBefore(from)) {
            throw ApiException.bad("The end date is before the start date");
        }
        String money = "(select a.id from account a where a.company_id = :company and a.tenant_id = :tenant and a.account_type = 'ASSET' "
                + "and (a.code like '11%%' or a.id in (select account_id from bank_account) or a.id in (select cash_account_id from pos_till) "
                + "or a.id in (select account_id from pos_till_cash)))";
        BigDecimal opening = scoped("select coalesce(sum(b.debit - b.credit), 0) from account_daily_balance b where b.tenant_id = :tenant "
                + "and b.company_id = :company and b.balance_date < :from and b.account_id in " + money + " %s")
                .param("from", from).query(BigDecimal.class).single();
        List<Flow> rows = scoped("select case when a.account_type = 'EQUITY' or a.code like '27%%' or g.name = 'Non-current liabilities' then 'Financing' "
                + "when a.account_type = 'ASSET' and g.name = 'Non-current assets' then 'Investing' else 'Operating' end activity, a.code, a.name, "
                + "sum(l.base_credit - l.base_debit) amount from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id "
                + "left join account_category g on g.id = a.category_id where j.tenant_id = :tenant and j.company_id = :company "
                + "and j.status in ('POSTED','REVERSED') and j.journal_date between :from and :to and l.account_id not in " + money
                + " and exists (select 1 from journal_line m where m.journal_id = j.id and m.account_id in " + money + ") %s "
                + "group by activity, a.code, a.name having amount <> 0 order by field(activity, 'Operating', 'Investing', 'Financing'), a.code", "j")
                .param("from", from).param("to", to).query(Flow.class).list();
        BigDecimal closing = rows.stream().map(Flow::amount).reduce(opening, BigDecimal::add);
        return new CashFlow(from, to, opening, rows, closing);
    }

    /** Every account with a balance or movement, each with its entries, for a full general ledger. */
    @GetMapping("/general-ledger")
    @PreAuthorize("hasAuthority('RPT.LEDGER.VIEW')")
    Book generalLedger(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        LocalDate yearStart = yearStart(from, to);
        record Line(Long accountId, Long journalId, LocalDate journalDate, String journalNumber, String description,
                    String reference, String branch, BigDecimal baseDebit, BigDecimal baseCredit) {
        }
        long totalLines = scoped("""
                select count(*) from journal_line l join journal j on j.id = l.journal_id
                where j.tenant_id = :tenant and j.company_id = :company and j.status in ('POSTED','REVERSED')
                  and j.journal_date between :from and :to %s""", "j")
                .param("from", from).param("to", to).query(Long.class).single();
        // A small ledger comes whole. A large one comes as the totals of every account, and each account's entries are fetched a page at a time.
        boolean paged = totalLines > inlineLines;
        List<Line> lines = paged ? List.of() : scoped("""
                select l.account_id, j.id journal_id, j.journal_date, j.journal_number, coalesce(l.description, j.description) description,
                       j.reference, b.name branch, l.base_debit, l.base_credit
                from journal_line l join journal j on j.id = l.journal_id join branch b on b.id = j.branch_id
                where j.tenant_id = :tenant and j.company_id = :company and j.status in ('POSTED','REVERSED')
                  and j.journal_date between :from and :to %s
                order by l.account_id, j.journal_date, j.id, l.line_no""", "j")
                .param("from", from).param("to", to).query(Line.class).list();
        Map<Long, List<Line>> byAccount = new HashMap<>();
        lines.forEach(l -> byAccount.computeIfAbsent(l.accountId(), k -> new ArrayList<>()).add(l));
        List<BookAccount> book = new ArrayList<>();
        for (TrialRow row : trialBalance(from, to).rows()) {
            if (row.accountId() == null) {
                continue;
            }
            BigDecimal balance = row.opening();
            List<BookEntry> entries = new ArrayList<>();
            for (Line l : byAccount.getOrDefault(row.accountId(), List.of())) {
                balance = balance.add(l.baseDebit()).subtract(l.baseCredit());
                entries.add(new BookEntry(l.journalId(), l.journalDate(), l.journalNumber(), l.description(), l.reference(), l.branch(),
                        l.baseDebit(), l.baseCredit(), balance));
            }
            book.add(new BookAccount(row.accountId(), row.code(), row.name(), row.opening(), row.debit(), row.credit(), row.closing(), entries));
        }
        return new Book(book, false, paged, totalLines);
    }

    record BookEntry(Long journalId, LocalDate date, String number, String description, String reference, String branch,
                     BigDecimal debit, BigDecimal credit, BigDecimal balance) {
    }

    record BookAccount(Long accountId, String code, String name, BigDecimal opening, BigDecimal debit, BigDecimal credit,
                       BigDecimal closing, List<BookEntry> entries) {
    }

    record Book(List<BookAccount> accounts, boolean truncated, boolean paged, long totalLines) {
    }

    private JdbcClient.StatementSpec scoped(String sql) {
        return scoped(sql, "b");
    }

    /** Adds the tenant, company and (when one is selected) branch of the caller. */
    private JdbcClient.StatementSpec scoped(String sql, String alias) {
        RequestContext c = RequestContext.get();
        if (c.companyId() == null || c.branchId() == null && !c.companyWide()) {
            throw ApiException.forbidden("Select a company or branch");
        }
        var spec = jdbc.sql(sql.formatted(c.branchId() == null ? "" : "and " + alias + ".branch_id = :branch"))
                .param("tenant", c.tenantId()).param("company", c.companyId());
        return c.branchId() == null ? spec : spec.param("branch", c.branchId());
    }

    private LocalDate yearStart(LocalDate from, LocalDate to) {
        if (to.isBefore(from)) {
            throw ApiException.bad("The end date is before the start date");
        }
        Optional<FiscalYear> year = years.findByCompanyId(RequestContext.get().companyId()).stream()
                .filter(y -> !from.isBefore(y.getStartDate()) && !from.isAfter(y.getEndDate())).findFirst();
        if (year.isPresent() && to.isAfter(year.get().getEndDate())) {
            throw ApiException.bad("Choose dates within one fiscal year");
        }
        return year.map(FiscalYear::getStartDate).orElse(from.withDayOfYear(1));
    }
}
