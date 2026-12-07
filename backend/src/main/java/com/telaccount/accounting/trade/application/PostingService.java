package com.telaccount.accounting.trade.application;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Resolves which account a kind of automatic posting uses: the company's choice, else the standard chart code. */
@Service
public class PostingService {
    private final JdbcClient jdbc;

    PostingService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Long account(String key) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select coalesce(p.account_id, d.id) from posting_key k
                        left join posting_account p on p.posting_key = k.code and p.company_id = ? and p.tenant_id = ?
                        left join account d on d.code = k.default_account_code and d.company_id = ? and d.tenant_id = ?
                          and d.postable and d.active
                        where k.code = ?""")
                .params(c.companyId(), c.tenantId(), c.companyId(), c.tenantId(), key)
                .query((rs, i) -> rs.getObject(1, Long.class)).optional()
                .orElseThrow(() -> ApiException.bad("Set the posting account " + key + " under General Ledger > Posting Accounts"));
    }

    public int decimals(String currency) {
        return jdbc.sql("select decimal_places from currency where code = ?").param(currency).query(Integer.class)
                .optional().orElseThrow(() -> ApiException.bad("Unknown currency"));
    }
}
