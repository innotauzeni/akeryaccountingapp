package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Income and expenses side by side for each fiscal year, to see how the business is growing. */
@RestController
@RequestMapping("/api/reports/years")
class YearReportController {
    record Year(String name, LocalDate startDate, LocalDate endDate) {
    }

    record Figure(String code, String name, String accountType, int year, BigDecimal amount) {
    }

    private final JdbcClient jdbc;

    YearReportController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('RPT.YEARS.VIEW')")
    Map<String, Object> compare() {
        RequestContext c = RequestContext.get();
        if (c.companyId() == null || c.branchId() == null && !c.companyWide()) {
            throw ApiException.forbidden("Select a company or branch");
        }
        List<Year> years = new ArrayList<>(jdbc.sql("""
                        select name, start_date, end_date from fiscal_year where company_id = ? and tenant_id = ? and not is_deleted
                        and start_date <= ? order by start_date desc limit 6""")
                .params(c.companyId(), c.tenantId(), LocalDate.now()).query(Year.class).list());
        Collections.reverse(years);
        List<Figure> figures = new ArrayList<>();
        for (int i = 0; i < years.size(); i++) {
            int index = i;
            var spec = jdbc.sql("""
                            select a.code, a.name, a.account_type, sum(if(a.account_type = 'INCOME', b.credit - b.debit, b.debit - b.credit)) amount
                            from account_daily_balance b join account a on a.id = b.account_id
                            where b.tenant_id = :tenant and b.company_id = :company and b.balance_date between :from and :to
                              and a.account_type in ('INCOME', 'EXPENSE') and (:branch is null or b.branch_id = :branch)
                            group by a.code, a.name, a.account_type having amount <> 0 order by a.code""")
                    .param("tenant", c.tenantId()).param("company", c.companyId()).param("branch", c.branchId())
                    .param("from", years.get(i).startDate()).param("to", years.get(i).endDate());
            figures.addAll(spec.query((rs, n) -> new Figure(rs.getString(1), rs.getString(2), rs.getString(3), index, rs.getBigDecimal(4))).list());
        }
        return Map.of("years", years, "figures", figures);
    }
}
