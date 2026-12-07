package com.telaccount.accounting.banking;

import com.telaccount.accounting.platform.context.RequestContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.util.List;

/** What other screens need from the register. */
@Service
public class BankAccounts {
    /** id is the ledger account, which is what money documents post to. */
    public record Choice(Long id, String name) {
    }

    public record OnInvoice(String currencyCode, String bankName, String bankBranch, String accountName, String accountNumber,
                            String swiftCode) {
    }

    private final JdbcClient jdbc;

    BankAccounts(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * The accounts money can move through, for the selected branch. A company that has not set up its register yet
     * gets every asset account, as before.
     */
    public List<Choice> moneyAccounts() {
        RequestContext c = RequestContext.get();
        boolean registered = jdbc.sql("select exists(select 1 from bank_account where company_id = ? and tenant_id = ?)")
                .params(c.companyId(), c.tenantId()).query(Boolean.class).single();
        if (!registered) {
            return jdbc.sql("""
                            select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ?
                            and account_type = 'ASSET' and postable and active and not is_deleted order by code""")
                    .params(c.companyId(), c.tenantId()).query(Choice.class).list();
        }
        return jdbc.sql("""
                        select b.account_id id, concat_ws(' · ', b.bank_name, nullif(b.account_number, ''), b.currency_code) name
                        from bank_account b join account a on a.id = b.account_id
                        where b.company_id = :company and b.tenant_id = :tenant and b.active and a.active
                          and (b.branch_id is null or :branch is null or b.branch_id = :branch)
                        order by b.bank_name, b.account_number""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(Choice.class).list();
    }

    public List<OnInvoice> onInvoices() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select currency_code, bank_name, bank_branch, account_name, account_number, swift_code from bank_account
                        where company_id = :company and tenant_id = :tenant and active and show_on_invoices
                          and (branch_id is null or :branch is null or branch_id = :branch)
                        order by currency_code, bank_name""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(OnInvoice.class).list();
    }
}
