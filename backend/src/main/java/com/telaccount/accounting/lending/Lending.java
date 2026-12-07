package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.HashSet;

/** Small things every lending controller needs. */
@Component
class Lending {
    private final JdbcClient jdbc;

    Lending(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    LoanMath.Calendar calendar() {
        RequestContext c = RequestContext.get();
        boolean[] weekend = jdbc.sql("select saturday_working, sunday_working from loan_calendar where company_id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId())
                .query((rs, i) -> new boolean[]{rs.getBoolean(1), rs.getBoolean(2)}).optional().orElse(new boolean[]{false, false});
        return new LoanMath.Calendar(weekend[0], weekend[1], new HashSet<>(
                jdbc.sql("select holiday from loan_holiday where company_id = ? and tenant_id = ?")
                        .params(c.companyId(), c.tenantId()).query(LocalDate.class).list()));
    }

    String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single();
    }

    static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
