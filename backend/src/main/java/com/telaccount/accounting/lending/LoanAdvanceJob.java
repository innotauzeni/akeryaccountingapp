package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.cluster.JobLock;
import com.telaccount.accounting.platform.context.RequestContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.LocalDate;
import java.util.Set;

/**
 * Money a client paid before it was due is kept in a holding account. This moves it onto the loan on the day each instalment falls due, for every
 * company, once an hour and shortly after the server starts, so a day is never missed. One server does it.
 */
@Component
class LoanAdvanceJob {
    private static final Logger log = LoggerFactory.getLogger(LoanAdvanceJob.class);

    private final JdbcClient jdbc;
    private final LoanAccountController accounts;
    private final JobLock jobs;

    LoanAdvanceJob(JdbcClient jdbc, LoanAccountController accounts, JobLock jobs) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.jobs = jobs;
    }

    @Scheduled(initialDelay = 90_000, fixedDelay = 3_600_000)
    void run() {
        jobs.run("loan-advances", Duration.ofMinutes(30), true, () -> {
            record Who(long tenant, long company) {
            }
            for (Who w : jdbc.sql("select distinct a.tenant_id, a.company_id from loan_advance v join loan_application a on a.id = v.application_id where v.status = 'HELD'")
                    .query((rs, i) -> new Who(rs.getLong(1), rs.getLong(2))).list()) {
                RequestContext previous = RequestContext.get();
                try {
                    RequestContext.set(new RequestContext(w.tenant(), null, "system", null, w.company(), null, true, Set.of("LON.REPAYMENT.CREATE"), RequestContext.Client.NONE, false, false, null));
                    var moved = accounts.releaseCompany(w.company(), w.tenant(), LocalDate.now());
                    if (((Number) moved.get("loans")).intValue() > 0) {
                        log.info("Moved money held in advance onto {} loan(s) of company {}", moved.get("loans"), w.company());
                    }
                } catch (RuntimeException e) {
                    log.warn("Moving advances for company {} failed: {}", w.company(), e.getMessage());
                } finally {
                    if (previous.tenantId() == 0 && previous.userId() == null) {
                        RequestContext.clear();
                    } else {
                        RequestContext.set(previous);
                    }
                }
            }
        });
    }
}
