package com.telaccount.accounting.payroll;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.List;

/**
 * PAYE, AIDS levy, NSSA and the training levy on wages paid outside the monthly payroll run (site wages), from the same
 * confirmed table the payroll uses. The amount given is everything paid to the person in the month so far, so that paying
 * weekly comes to the same tax as paying once: the caller takes off what was deducted earlier in the month.
 */
@Component
public class SiteWageTax {
    public record Deductions(BigDecimal nssaEmployee, BigDecimal paye, BigDecimal aidsLevy, BigDecimal nssaEmployer, BigDecimal trainingLevy) {
    }

    private final JdbcClient jdbc;

    SiteWageTax(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Deductions forMonth(String currency, BigDecimal monthGross, int scale) {
        RequestContext c = RequestContext.get();
        PayMath.Table table = jdbc.sql("""
                        select aids_levy, nssa_employee, nssa_employer, nssa_ceiling, training_levy, bands from payroll_table
                        where company_id = ? and tenant_id = ? and currency_code = ? and confirmed_at is not null""")
                .params(c.companyId(), c.tenantId(), currency).query(PayMath.Table.class).optional()
                .orElseThrow(() -> ApiException.bad("Check and confirm the " + currency + " tax table under Payroll > Tax Tables first, or untick PAYE and NSSA on the workers who are not employees"));
        PayMath.Slip s = PayMath.slip(List.of(new PayMath.Item("Site wages", "EARNING", true, true, monthGross)), BigDecimal.ZERO, table, scale);
        return new Deductions(s.nssaEmployee(), s.paye(), s.aidsLevy(), s.nssaEmployer(), s.trainingLevy());
    }
}
