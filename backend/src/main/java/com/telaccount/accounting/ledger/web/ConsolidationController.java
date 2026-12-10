package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * The trial balance of every company of the group in one currency. Each company is translated at its own closing rate
 * (the last rate on or before the end date), so a company whose own currency differs from the group's needs a rate for it.
 * Accounts are matched across companies by account code. Amounts are debit positive, credit negative.
 * Dealings between the companies are not removed: they show as accounts that should net to nothing.
 */
@RestController
@RequestMapping("/api/reports")
class ConsolidationController {
    record Company(long id, String name, String baseCurrency, BigDecimal rate) {
    }

    record Row(String code, String name, String accountType, Map<Long, BigDecimal> byCompany, BigDecimal total) {
    }

    record Group(LocalDate from, LocalDate to, String currency, List<Company> companies, List<Row> rows, BigDecimal translationDifference,
                 BigDecimal profit) {
    }

    private final JdbcClient jdbc;

    ConsolidationController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/group")
    @PreAuthorize("hasAuthority('RPT.GROUP.VIEW')")
    Group group(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam String currency) {
        RequestContext c = RequestContext.get();
        if (to.isBefore(from)) {
            throw ApiException.bad("The end date is before the start date");
        }
        String group = currency.trim().toUpperCase();
        record Co(long id, String name, String base) {
        }
        List<Co> companies = c.owner()
                ? jdbc.sql("select id, name, base_currency from company where tenant_id = ? and active = 1 and is_deleted = 0 order by name").param(c.tenantId())
                        .query((rs, n) -> new Co(rs.getLong(1), rs.getString(2), rs.getString(3))).list()
                : jdbc.sql("""
                                select distinct co.id, co.name, co.base_currency from company co
                                join user_branch_access a on a.company_id = co.id and a.is_deleted = 0 and a.branch_id is null and a.user_id = ?
                                where co.tenant_id = ? and co.active = 1 and co.is_deleted = 0 order by co.name""")
                        .params(c.userId(), c.tenantId()).query((rs, n) -> new Co(rs.getLong(1), rs.getString(2), rs.getString(3))).list();
        if (companies.size() < 1) {
            throw ApiException.forbidden("You need access to all branches of the companies to see the group");
        }
        List<Company> used = new ArrayList<>();
        Map<String, Row> rows = new TreeMap<>();
        Map<String, Map<Long, BigDecimal>> amounts = new HashMap<>();
        Map<String, String[]> labels = new HashMap<>();
        BigDecimal difference = BigDecimal.ZERO;
        for (Co co : companies) {
            BigDecimal rate = BigDecimal.ONE; // units of the company's own currency for one unit of the group currency
            if (!co.base().equals(group)) {
                rate = jdbc.sql("""
                                select rate from exchange_rate where tenant_id = ? and company_id = ? and currency_code = ? and rate_date <= ? and is_deleted = 0
                                order by rate_date desc limit 1""")
                        .params(c.tenantId(), co.id(), group, to).query(BigDecimal.class).optional()
                        .orElseThrow(() -> ApiException.bad(co.name() + " keeps its books in " + co.base() + " and has no " + group + " rate on or before " + to));
            }
            used.add(new Company(co.id(), co.name(), co.base(), rate));
            record Sum(String code, String name, String type, BigDecimal net) {
            }
            List<Sum> sums = jdbc.sql("""
                            select a.code, a.name, a.account_type,
                              sum(case when a.account_type in ('ASSET','LIABILITY','EQUITY') or b.balance_date >= ? then b.debit - b.credit else 0 end)
                            from account_daily_balance b join account a on a.id = b.account_id
                            where b.tenant_id = ? and b.company_id = ? and b.balance_date <= ? group by a.code, a.name, a.account_type""")
                    .params(from, c.tenantId(), co.id(), to).query((rs, n) -> new Sum(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBigDecimal(4))).list();
            BigDecimal prior = jdbc.sql("""
                            select coalesce(sum(b.debit - b.credit), 0) from account_daily_balance b join account a on a.id = b.account_id
                            where b.tenant_id = ? and b.company_id = ? and b.balance_date < ? and a.account_type in ('INCOME','EXPENSE')""")
                    .params(c.tenantId(), co.id(), from).query(BigDecimal.class).single();
            BigDecimal sum = BigDecimal.ZERO;
            for (Sum s : sums) {
                BigDecimal v = s.net().divide(rate, 4, RoundingMode.HALF_UP);
                amounts.computeIfAbsent(s.code(), k -> new HashMap<>()).merge(co.id(), v, BigDecimal::add);
                labels.putIfAbsent(s.code(), new String[]{s.name(), s.type()});
                sum = sum.add(v);
            }
            if (prior.signum() != 0) {
                BigDecimal v = prior.divide(rate, 4, RoundingMode.HALF_UP);
                amounts.computeIfAbsent("", k -> new HashMap<>()).merge(co.id(), v, BigDecimal::add);
                labels.putIfAbsent("", new String[]{"Result of prior years", "EQUITY"});
                sum = sum.add(v);
            }
            // Translating each line separately can leave a cent or two, and a different rate from the one used when posting can leave more
            difference = difference.add(sum);
        }
        BigDecimal profit = BigDecimal.ZERO;
        for (Map.Entry<String, Map<Long, BigDecimal>> e : amounts.entrySet()) {
            String[] l = labels.get(e.getKey());
            BigDecimal total = e.getValue().values().stream().reduce(BigDecimal.ZERO, BigDecimal::add);
            rows.put(e.getKey(), new Row(e.getKey(), l[0], l[1], e.getValue(), total));
            if (l[1].equals("INCOME") || l[1].equals("EXPENSE")) {
                profit = profit.subtract(total);
            }
        }
        return new Group(from, to, group, used, new ArrayList<>(rows.values()), difference, profit);
    }
}
