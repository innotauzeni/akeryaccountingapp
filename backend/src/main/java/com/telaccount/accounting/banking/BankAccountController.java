package com.telaccount.accounting.banking;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.*;

@RestController
@RequestMapping("/api/bank-accounts")
@Transactional
class BankAccountController {
    record Request(@NotBlank @Pattern(regexp = "BANK|CASH|MOBILE") String accountType, @NotBlank @Size(max = 100) String bankName,
                   @Size(max = 100) String bankBranch, @NotBlank @Size(max = 150) String accountName,
                   @Size(max = 40) String accountNumber, @Size(max = 20) String swiftCode, @NotBlank String currencyCode,
                   Long accountId, Long branchId, Boolean showOnInvoices, Boolean active) {
    }

    /** balance is in the account's own currency; baseBalance is what the ledger carries it at. */
    record Row(long id, String accountType, String bankName, String bankBranch, String accountName, String accountNumber,
               String swiftCode, String currencyCode, long accountId, String ledgerAccount, Long branchId, String branch,
               boolean showOnInvoices, boolean active, BigDecimal balance, BigDecimal baseBalance) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    BankAccountController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('CSH.BANK.VIEW')")
    public PageResult<Row> list(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Row> rows = jdbc.sql("""
                        select b.id, b.account_type, b.bank_name, b.bank_branch, b.account_name, b.account_number, b.swift_code,
                               b.currency_code, b.account_id, concat(a.code, ' ', a.name) ledger_account, b.branch_id,
                               coalesce(r.name, 'All branches') branch, b.show_on_invoices, b.active,
                               coalesce((select sum(l.debit - l.credit) from journal_line l join journal j on j.id = l.journal_id
                                   where l.account_id = b.account_id and j.status in ('POSTED', 'REVERSED')
                                     and j.currency_code = b.currency_code and (:branch is null or j.branch_id = :branch)), 0) balance,
                               coalesce((select sum(d.debit - d.credit) from account_daily_balance d
                                   where d.account_id = b.account_id and d.tenant_id = b.tenant_id
                                     and (:branch is null or d.branch_id = :branch)), 0) base_balance
                        from bank_account b join account a on a.id = b.account_id left join branch r on r.id = b.branch_id
                        where b.company_id = :company and b.tenant_id = :tenant
                          and (b.branch_id is null or :branch is null or b.branch_id = :branch)
                        order by b.bank_name, b.account_number""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(Row.class).list();
        return Listing.inMemory(rows, params, r -> r.bankName() + " " + r.accountName() + " " + r.accountNumber() + " " + r.currencyCode());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('CSH.BANK.CREATE')")
    public void create(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        check(r);
        long ledger = r.accountId() != null ? usable(r.accountId()) : newLedgerAccount(r);
        jdbc.sql("""
                        insert into bank_account (tenant_id, company_id, branch_id, account_type, bank_name, bank_branch, account_name,
                          account_number, swift_code, currency_code, account_id, show_on_invoices, active)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.branchId(), r.accountType(), r.bankName(), r.bankBranch(),
                        r.accountName(), r.accountNumber(), r.swiftCode(), r.currencyCode(), ledger,
                        Boolean.TRUE.equals(r.showOnInvoices()), !Boolean.FALSE.equals(r.active())))
                .update();
        logs.audit("CREATE", "BankAccount", ledger, null, r);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('CSH.BANK.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        check(r);
        record Existing(long accountId, String currencyCode) {
        }
        Existing old = jdbc.sql("select account_id, currency_code from bank_account where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Existing.class).optional().orElseThrow(ApiException::notFound);
        // Moving history to another ledger account or currency would make the balance meaningless.
        if (r.accountId() != null && r.accountId() != old.accountId() || !r.currencyCode().equals(old.currencyCode())) {
            throw ApiException.bad("The ledger account and currency cannot change. Make this one inactive and add another");
        }
        jdbc.sql("""
                        update bank_account set branch_id = ?, account_type = ?, bank_name = ?, bank_branch = ?, account_name = ?,
                          account_number = ?, swift_code = ?, show_on_invoices = ?, active = ? where id = ?""")
                .params(Arrays.asList(r.branchId(), r.accountType(), r.bankName(), r.bankBranch(), r.accountName(), r.accountNumber(),
                        r.swiftCode(), Boolean.TRUE.equals(r.showOnInvoices()), !Boolean.FALSE.equals(r.active()), id))
                .update();
        logs.audit("UPDATE", "BankAccount", id, null, r);
    }

    private void check(Request r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from currency where code = ? and active").param(r.currencyCode()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown currency");
        }
        if (r.branchId() != null && jdbc.sql("select count(*) from branch where id = ? and company_id = ? and tenant_id = ?")
                .params(r.branchId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown branch");
        }
    }

    /** An existing ledger account must be a spare asset account, not one the system posts to for something else. */
    private long usable(long account) {
        RequestContext c = RequestContext.get();
        boolean ok = jdbc.sql("""
                        select count(*) from account a where a.id = ? and a.company_id = ? and a.tenant_id = ? and a.account_type = 'ASSET'
                        and a.postable and a.active and not a.is_deleted
                        and a.code not in (select default_account_code from posting_key)
                        and a.id not in (select account_id from posting_account where company_id = a.company_id)
                        and a.id not in (select account_id from bank_account)""")
                .params(account, c.companyId(), c.tenantId()).query(Long.class).single() == 1;
        if (!ok) {
            throw ApiException.bad("Choose an asset account used for this bank only, or leave it empty to create one");
        }
        return account;
    }

    /** Creates the next free account beside "Bank" in the chart. */
    private long newLedgerAccount(Request r) {
        RequestContext c = RequestContext.get();
        record Beside(Long parentId, Long categoryId) {
        }
        Beside bank = jdbc.sql("""
                        select parent_id, category_id from account where company_id = ? and tenant_id = ? and account_type = 'ASSET'
                        and code in ('1110', '1100') and not is_deleted order by code desc limit 1""")
                .params(c.companyId(), c.tenantId()).query(Beside.class).optional()
                .orElseThrow(() -> ApiException.bad("Load the chart of accounts first, or choose an existing ledger account"));
        Set<String> used = new HashSet<>(jdbc.sql("select code from account where company_id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query(String.class).list());
        int code = 1111;
        while (used.contains(String.valueOf(code))) {
            code++;
        }
        String name = (r.bankName() + " " + r.currencyCode()
                + (r.accountNumber() == null || r.accountNumber().isBlank() ? "" : " " + r.accountNumber())).trim();
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into account (tenant_id, company_id, code, name, account_type, parent_id, category_id, postable, active,
                          currency_code, uuid, created_at, created_by)
                        values (?, ?, ?, ?, 'ASSET', ?, ?, true, true, ?, uuid(), utc_timestamp(6), ?)""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), String.valueOf(code), name.length() > 150 ? name.substring(0, 150) : name,
                        bank.parentId(), bank.categoryId(), r.currencyCode(), c.actor()))
                .update(key);
        return key.getKey().longValue();
    }
}
