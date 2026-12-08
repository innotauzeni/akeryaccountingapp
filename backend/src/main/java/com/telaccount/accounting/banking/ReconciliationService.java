package com.telaccount.accounting.banking;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.ledger.domain.Account;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Matches ledger entries of a bank account to its statement. Amounts are in the company's base currency. */
@Service
@Transactional
public class ReconciliationService {
    public record Line(Long id, LocalDate date, String number, String description, BigDecimal amount, boolean onStatement) {
    }

    public record Past(Long id, LocalDate statementDate, BigDecimal statementBalance, String status, String createdBy) {
    }

    public record Worksheet(BigDecimal reconciledBalance, List<Line> open, List<Past> history) {
    }

    private final BankReconciliationRepository reconciliations;
    private final AccountRepository accounts;
    private final AccessGuard guard;
    private final JdbcClient jdbc;
    private final LogService logs;

    ReconciliationService(BankReconciliationRepository reconciliations, AccountRepository accounts, AccessGuard guard,
                          JdbcClient jdbc, LogService logs) {
        this.reconciliations = reconciliations;
        this.accounts = accounts;
        this.guard = guard;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @Transactional(readOnly = true)
    public Worksheet worksheet(long accountId, LocalDate to) {
        account(accountId);
        RequestContext c = RequestContext.get();
        BigDecimal reconciled = jdbc.sql("""
                        select coalesce(sum(l.base_debit - l.base_credit), 0) from journal_line l
                        join journal j on j.id = l.journal_id
                        where j.tenant_id = ? and j.company_id = ? and l.account_id = ? and l.reconciliation_id is not null""")
                .params(c.tenantId(), c.companyId(), accountId).query(BigDecimal.class).single();
        List<Line> open = jdbc.sql("""
                        select l.id, j.journal_date date, j.journal_number number, coalesce(l.description, j.description) description,
                               l.base_debit - l.base_credit amount,
                               exists(select 1 from bank_statement_match m where m.journal_line_id = l.id) on_statement
                        from journal_line l join journal j on j.id = l.journal_id
                        where j.tenant_id = ? and j.company_id = ? and l.account_id = ? and l.reconciliation_id is null
                          and j.status in ('POSTED', 'REVERSED') and j.journal_date <= ?
                        order by j.journal_date, l.id limit 2000""")
                .params(c.tenantId(), c.companyId(), accountId, to).query(Line.class).list();
        List<Past> history = reconciliations.findByCompanyIdAndAccountIdOrderByIdDesc(c.companyId(), accountId).stream()
                .map(r -> new Past(r.getId(), r.getStatementDate(), r.getStatementBalance(), r.getStatus(), r.getCreatedBy()))
                .toList();
        return new Worksheet(reconciled, open, history);
    }

    public void complete(long accountId, LocalDate statementDate, BigDecimal statementBalance, Set<Long> lineIds) {
        guard.requireCompanyWide();
        account(accountId);
        Worksheet sheet = worksheet(accountId, statementDate);
        sheet.history().stream().filter(h -> h.status().equals("COMPLETED")).findFirst().ifPresent(last -> {
            if (statementDate.isBefore(last.statementDate())) {
                throw ApiException.bad("This account is already reconciled to " + last.statementDate());
            }
        });
        Map<Long, BigDecimal> open = new HashMap<>();
        sheet.open().forEach(l -> open.put(l.id(), l.amount()));
        if (!open.keySet().containsAll(lineIds)) {
            throw ApiException.bad("Some ticked entries are no longer open. Reload and try again");
        }
        BigDecimal cleared = lineIds.stream().map(open::get).reduce(sheet.reconciledBalance(), BigDecimal::add);
        if (cleared.compareTo(statementBalance) != 0) {
            throw ApiException.bad("The difference is " + statementBalance.subtract(cleared).stripTrailingZeros().toPlainString()
                    + ". It must be zero to complete");
        }
        BankReconciliation r = new BankReconciliation();
        r.setCompanyId(RequestContext.get().companyId());
        r.setAccountId(accountId);
        r.setStatementDate(statementDate);
        r.setStatementBalance(statementBalance);
        reconciliations.saveAndFlush(r);
        if (!lineIds.isEmpty()) {
            int marked = jdbc.sql("update journal_line set reconciliation_id = :id where id in (:lines) and reconciliation_id is null "
                            + "and tenant_id = :tenant")
                    .param("id", r.getId()).param("lines", lineIds).param("tenant", RequestContext.get().tenantId()).update();
            if (marked != lineIds.size()) {
                throw ApiException.bad("Someone else reconciled these entries just now");
            }
        }
        logs.audit("RECONCILE", "BankAccount", accountId, null,
                Map.of("date", statementDate.toString(), "balance", statementBalance, "entries", lineIds.size()));
    }

    /** Only the latest reconciliation of an account can be undone. */
    public void reopen(long id) {
        guard.requireCompanyWide();
        BankReconciliation r = reconciliations.findById(id)
                .filter(x -> x.getCompanyId().equals(RequestContext.get().companyId())).orElseThrow(ApiException::notFound);
        boolean latest = reconciliations.findByCompanyIdAndAccountIdOrderByIdDesc(r.getCompanyId(), r.getAccountId()).stream()
                .filter(x -> x.getStatus().equals("COMPLETED")).findFirst().map(x -> x.getId().equals(id)).orElse(false);
        if (!latest) {
            throw ApiException.bad("Reopen the most recent reconciliation first");
        }
        jdbc.sql("update journal_line set reconciliation_id = null where reconciliation_id = ? and tenant_id = ?")
                .params(id, RequestContext.get().tenantId()).update();
        r.setStatus("REOPENED");
        logs.audit("REOPEN", "BankAccount", r.getAccountId(), null, Map.of("date", r.getStatementDate().toString()));
    }

    private Account account(long id) {
        return accounts.findById(id)
                .filter(a -> a.getCompanyId().equals(RequestContext.get().companyId()) && a.isPostable() && a.getAccountType().equals("ASSET"))
                .orElseThrow(() -> ApiException.bad("Choose a bank or cash account of this company"));
    }
}
