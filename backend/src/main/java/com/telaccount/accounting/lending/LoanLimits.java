package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.context.RequestContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * What a branch may lend on its own. Each branch has its own limits, falling back, one by one, to the company's default limits.
 * A loan beyond them has to be referred to head office, which can approve it for lending anyway.
 */
@Component
class LoanLimits {
    record Limit(BigDecimal maxLoan, BigDecimal maxPortfolio, BigDecimal maxClientExposure, Integer maxClientLoans, Integer maxReschedules,
                 Integer restructureFloorDays, Integer restructureProbationDays, Integer groupBlockDays) {
    }

    private final JdbcClient jdbc;

    LoanLimits(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    private Limit row(long branchId) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select max_loan, max_portfolio, max_client_exposure, max_client_loans, max_reschedules, restructure_floor_days, restructure_probation_days, group_block_days from loan_limit where company_id = ? and tenant_id = ? and branch_id = ?")
                .params(c.companyId(), c.tenantId(), branchId)
                .query((rs, i) -> new Limit(rs.getBigDecimal(1), rs.getBigDecimal(2), rs.getBigDecimal(3), (Integer) rs.getObject(4), (Integer) rs.getObject(5),
                        (Integer) rs.getObject(6), (Integer) rs.getObject(7), (Integer) rs.getObject(8)))
                .optional().orElse(new Limit(null, null, null, null, null, null, null, null));
    }

    Limit defaults() {
        return row(0);
    }

    /** The branch's own limits, with the company default where it sets none. */
    Limit of(long branchId) {
        Limit b = row(branchId), d = row(0);
        return new Limit(b.maxLoan() != null ? b.maxLoan() : d.maxLoan(), b.maxPortfolio() != null ? b.maxPortfolio() : d.maxPortfolio(),
                b.maxClientExposure() != null ? b.maxClientExposure() : d.maxClientExposure(),
                b.maxClientLoans() != null ? b.maxClientLoans() : d.maxClientLoans(), b.maxReschedules() != null ? b.maxReschedules() : d.maxReschedules(),
                d.restructureFloorDays(), d.restructureProbationDays(), d.groupBlockDays());
    }

    /** Days late a rescheduled loan is graded at, for how many days after the reschedule. Zero floor switches it off. */
    int[] restructure() {
        Limit d = row(0);
        return new int[]{d.restructureFloorDays() == null ? 31 : d.restructureFloorDays(), d.restructureProbationDays() == null ? 90 : d.restructureProbationDays()};
    }

    int maxReschedules(long branchId) {
        Integer m = of(branchId).maxReschedules();
        return m == null ? 2 : m;
    }

    BigDecimal branchOutstanding(long branchId) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select coalesce(sum(base_outstanding), 0) from loan_application where company_id = ? and tenant_id = ? and branch_id = ? and status = 'DISBURSED'")
                .params(c.companyId(), c.tenantId(), branchId).query(BigDecimal.class).single();
    }

    /** Why a loan of this size to this client is beyond what the branch may lend, or null when it is within the limits. */
    String breach(long branchId, long clientId, BigDecimal baseAmount) {
        RequestContext c = RequestContext.get();
        Limit l = of(branchId);
        if (l.maxLoan() != null && baseAmount.compareTo(l.maxLoan()) > 0) {
            return "The loan of " + money(baseAmount) + " is above the " + money(l.maxLoan()) + " this branch may lend to one client";
        }
        if (l.maxPortfolio() != null && branchOutstanding(branchId).add(baseAmount).compareTo(l.maxPortfolio()) > 0) {
            return "This loan would take the branch's loans above its limit of " + money(l.maxPortfolio());
        }
        if (l.maxClientExposure() != null || l.maxClientLoans() != null) {
            record Owed(BigDecimal amount, long loans) {
            }
            Owed owed = jdbc.sql("select coalesce(sum(base_outstanding), 0), count(*) from loan_application where company_id = ? and tenant_id = ? and client_id = ? and status = 'DISBURSED'")
                    .params(c.companyId(), c.tenantId(), clientId).query((rs, i) -> new Owed(rs.getBigDecimal(1), rs.getLong(2))).single();
            if (l.maxClientExposure() != null && owed.amount().add(baseAmount).compareTo(l.maxClientExposure()) > 0) {
                return "The client would owe " + money(owed.amount().add(baseAmount)) + " in all, above the " + money(l.maxClientExposure()) + " allowed for one client";
            }
            if (l.maxClientLoans() != null && owed.loans() >= l.maxClientLoans()) {
                return "The client already has " + owed.loans() + " running loans, the most allowed";
            }
        }
        Integer block = row(0).groupBlockDays();
        if (block != null) {
            String group = jdbc.sql("""
                            select g.name from loan_group_member m join loan_group g on g.id = m.group_id and g.status = 'ACTIVE'
                            join loan_application a on a.group_id = g.id and a.client_id <> ? join loan_snapshot s on s.application_id = a.id
                            where m.client_id = ? and g.company_id = ? and g.tenant_id = ? and s.days_in_arrears > ? order by s.days_in_arrears desc limit 1""")
                    .params(clientId, clientId, c.companyId(), c.tenantId(), block).query(String.class).optional().orElse(null);
            if (group != null) {
                return "The group " + group + " has a loan more than " + block + " days behind, so its members cannot borrow until it is up to date";
            }
        }
        return null;
    }

    private static String money(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }
}
