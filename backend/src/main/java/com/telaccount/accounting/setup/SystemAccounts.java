package com.telaccount.accounting.setup;

import com.telaccount.accounting.ledger.domain.Account;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.util.*;

/** Creates the system's usual accounts in a company's chart when they are not there yet. */
@Service
public class SystemAccounts {
    record Template(String code, String name, String accountType, String parentCode, boolean postable) {
    }

    private final JdbcClient jdbc;
    private final AccountRepository accounts;

    SystemAccounts(JdbcClient jdbc, AccountRepository accounts) {
        this.jdbc = jdbc;
        this.accounts = accounts;
    }

    /** The account behind a posting purpose: the company's own choice, else the usual account, created if missing. */
    public void ensureFor(String postingKey) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from posting_account where company_id = ? and tenant_id = ? and posting_key = ?").params(c.companyId(), c.tenantId(), postingKey).query(Long.class).single() == 0) {
            jdbc.sql("select default_account_code from posting_key where code = ?").param(postingKey).query(String.class).optional()
                    .ifPresent(code -> ensure(code, new ArrayList<>()));
        }
    }

    Long ensure(String code, List<String> made) {
        Map<String, Object> existing = byCode(code);
        if (existing != null) {
            return ((Number) existing.get("id")).longValue();
        }
        Template t = template(code);
        if (t == null) {
            return null;
        }
        Long parent = t.parentCode() == null ? null : heading(t.parentCode(), t.accountType(), made);
        made.add(code + " " + t.name());
        return create(code, t.name(), t.accountType(), parent, t.postable()).getId();
    }

    /** The heading to put a new account under: the company's account with that code when it is a heading of the right type. */
    Long heading(String code, String type, List<String> made) {
        Long id = ensure(code, made);
        return id != null && accounts.findById(id).filter(a -> !a.isPostable() && a.getAccountType().equals(type)).isPresent() ? id : null;
    }

    Account create(String code, String name, String type, Long parent, boolean postable) {
        Account a = new Account();
        a.setCompanyId(RequestContext.get().companyId());
        a.setCode(code);
        a.setName(name);
        a.setAccountType(type);
        a.setParentId(parent);
        a.setPostable(postable);
        a.setActive(true);
        a.setCategoryId(jdbc.sql("select c.id from account_template t join account_category c on c.name = t.category where t.code = ? and c.account_type = ?")
                .params(code, type).query(Long.class).optional().orElse(null));
        return accounts.saveAndFlush(a);
    }

    Template template(String code) {
        return jdbc.sql("select code, name, account_type, parent_code, postable from account_template where code = ?").param(code)
                .query(Template.class).optional().orElse(null);
    }

    Map<String, Object> byCode(String code) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, code, name from account where company_id = ? and tenant_id = ? and code = ? and not is_deleted")
                .params(c.companyId(), c.tenantId(), code).query().listOfRows().stream().findFirst().orElse(null);
    }
}
