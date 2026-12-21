package com.telaccount.accounting.setup;

import com.telaccount.accounting.ledger.domain.Account;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/**
 * The accounts each module posts to. A company either loads the system's accounts for a module (only what is missing is created,
 * under the usual heading) or points each purpose at an account of its own.
 */
@RestController
@RequestMapping("/api/setup/accounts")
@Transactional
class ModuleAccountsController {
    /** Module code, its name, and the purposes (posting keys) it posts to. */
    static final Map<String, List<String>> MODULES = new LinkedHashMap<>();
    static final Map<String, String> NAMES = new LinkedHashMap<>();

    static {
        add("SALES", "Sales, purchases and stock", "AR_CONTROL", "AP_CONTROL", "SALES", "PURCHASES", "TAX_OUTPUT", "TAX_INPUT", "INVENTORY", "COGS");
        add("POS", "Point of sale", "POS_DIFFERENCE", "POS_VOUCHERS", "POS_LOYALTY", "POS_LOYALTY_COST");
        add("FLEET", "Fleet", "FLEET_FUEL", "FLEET_REPAIRS");
        add("LOGISTICS", "Logistics", "FREIGHT_INCOME", "LOGISTICS_COSTS", "LOGISTICS_SUBCONTRACT");
        add("SCHOOL", "School fees", "SCHOOL_FEES", "SCHOOL_BOARDING", "SCHOOL_TRIP_FEES", "SCHOOL_EXAM_FEES");
        add("RENTAL", "Rentals", "RENT_INCOME", "RENT_DEPOSIT", "RENT_UTILITIES");
        add("CARHIRE", "Car rental", "CAR_HIRE_INCOME", "CAR_DEPOSITS");
        add("INSURANCE", "Insurance", "INS_COMMISSION", "INS_PREMIUMS_OWED", "INS_CLAIMS_HELD", "INS_AGENT_COMMISSION");
        add("BILLS", "Bill payments", "BIL_FLOAT", "BIL_INCOME");
        add("FARMING", "Farming", "AGR_HARVEST", "AGR_LIVESTOCK_INCOME", "AGR_INPUTS", "AGR_LABOUR", "AGR_OTHER", "AGR_LIVESTOCK_COST");
        add("CONSTRUCTION", "Construction", "CON_INCOME", "CON_LABOUR", "CON_MATERIALS", "CON_PLANT", "CON_PLANT_RECOVERY", "CON_SUBCONTRACT", "CON_WAGES", "CON_RETENTION_OWED", "CON_RETENTION_HELD");
        add("PAYROLL", "Payroll", "SALARIES", "NET_PAY", "PAYE_PAYABLE", "NSSA_PAYABLE", "PAYROLL_EMPLOYER");
    }

    private static void add(String code, String name, String... keys) {
        NAMES.put(code, name);
        MODULES.put(code, List.of(keys));
    }

    record Choose(@NotNull Long accountId) {
    }

    record NewAccount(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 150) String name) {
    }

    private record Key(String code, String name, String defaultCode) {
    }

    private final JdbcClient jdbc;
    private final AccountRepository accounts;
    private final LogService logs;
    private final SystemAccounts system;

    ModuleAccountsController(JdbcClient jdbc, AccountRepository accounts, LogService logs, SystemAccounts system) {
        this.system = system;
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('FIN.MODACC.VIEW')")
    List<Map<String, Object>> all() {
        List<Map<String, Object>> out = new ArrayList<>();
        MODULES.forEach((module, keys) -> {
            List<Map<String, Object>> rows = new ArrayList<>();
            for (String code : keys) {
                Key key = key(code);
                SystemAccounts.Template t = template(key.defaultCode());
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("key", code);
                row.put("purpose", key.name());
                row.put("type", t == null ? null : t.accountType());
                row.put("usualCode", key.defaultCode());
                row.put("usualName", t == null ? null : t.name());
                Map<String, Object> chosen = chosen(code);
                Map<String, Object> used = chosen != null ? chosen : byCode(key.defaultCode());
                row.put("accountId", used == null ? null : used.get("id"));
                row.put("account", used == null ? null : used.get("code") + " " + used.get("name"));
                row.put("own", chosen != null);
                rows.add(row);
            }
            out.add(Map.of("module", module, "name", NAMES.get(module), "rows", rows,
                    "missing", rows.stream().filter(r -> r.get("accountId") == null).count()));
        });
        return out;
    }

    /** Creates whatever the module's usual accounts are not in the chart yet. Accounts already there are left alone. */
    @PostMapping("/{module}/load")
    @PreAuthorize("hasAuthority('FIN.MODACC.EDIT')")
    Map<String, Object> load(@PathVariable String module) {
        List<String> keys = MODULES.get(module);
        if (keys == null) {
            throw ApiException.notFound();
        }
        List<String> made = new ArrayList<>();
        for (String code : keys) {
            if (chosen(code) == null) {
                system.ensure(key(code).defaultCode(), made);
            }
        }
        logs.audit("CREATE", "ModuleAccounts", RequestContext.get().companyId(), null, Map.of("module", module, "accounts", made));
        return Map.of("created", made.size(), "accounts", made);
    }

    /** Use an account of the company's own for a purpose. */
    @PutMapping("/keys/{key}")
    @PreAuthorize("hasAuthority('FIN.MODACC.EDIT')")
    void choose(@PathVariable String key, @Valid @RequestBody Choose r) {
        Key k = key(key);
        SystemAccounts.Template t = template(k.defaultCode());
        RequestContext c = RequestContext.get();
        Account a = accounts.findById(r.accountId())
                .filter(x -> x.getCompanyId().equals(c.companyId()) && x.isActive() && x.isPostable())
                .orElseThrow(() -> ApiException.bad("Choose an active account that can be posted to"));
        if (t != null && !t.accountType().equals(a.getAccountType())) {
            throw ApiException.bad(k.name() + " needs an account of type " + t.accountType().toLowerCase());
        }
        set(key, a.getId());
    }

    @PostMapping("/keys/{key}/account")
    @PreAuthorize("hasAuthority('FIN.MODACC.EDIT')")
    Map<String, Object> ownAccount(@PathVariable String key, @Valid @RequestBody NewAccount r) {
        Key k = key(key);
        SystemAccounts.Template t = template(k.defaultCode());
        String code = r.code().trim();
        if (t == null) {
            throw ApiException.bad("There is no usual account to base this on");
        }
        if (byCode(code) != null) {
            throw ApiException.bad("Account " + code + " already exists. Choose it from the list instead");
        }
        List<String> made = new ArrayList<>();
        Long parent = t.parentCode() == null ? null : system.heading(t.parentCode(), t.accountType(), made);
        Account a = system.create(code, r.name().trim(), t.accountType(), parent, true);
        set(key, a.getId());
        return Map.of("id", a.getId());
    }

    private void set(String key, long account) {
        RequestContext c = RequestContext.get();
        jdbc.sql("delete from posting_account where company_id = ? and tenant_id = ? and posting_key = ?").params(c.companyId(), c.tenantId(), key).update();
        jdbc.sql("insert into posting_account (tenant_id, company_id, posting_key, account_id) values (?, ?, ?, ?)")
                .params(c.tenantId(), c.companyId(), key, account).update();
        logs.audit("SAVE", "PostingAccount", account, null, Map.of("key", key));
    }

    private Key key(String code) {
        return jdbc.sql("select code, name, default_account_code from posting_key where code = ?").param(code)
                .query((rs, n) -> new Key(rs.getString(1), rs.getString(2), rs.getString(3))).optional().orElseThrow(ApiException::notFound);
    }

    private SystemAccounts.Template template(String code) {
        return system.template(code);
    }

    private Map<String, Object> byCode(String code) {
        return system.byCode(code);
    }

    private Map<String, Object> chosen(String key) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select a.id, a.code, a.name from posting_account p join account a on a.id = p.account_id "
                        + "where p.company_id = ? and p.tenant_id = ? and p.posting_key = ?")
                .params(c.companyId(), c.tenantId(), key).query().listOfRows().stream().findFirst().orElse(null);
    }
}
