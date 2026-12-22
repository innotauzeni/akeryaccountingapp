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
 * Tells clients their instalment is coming, due or late, and gives each loan officer a task for every instalment to collect. Every company, once an hour:
 * a reminder is sent once, and a task is made once, however often this runs. One server does it.
 */
@Component
class LoanReminderJob {
    private static final Logger log = LoggerFactory.getLogger(LoanReminderJob.class);

    private final JdbcClient jdbc;
    private final LoanWorkflowController workflow;
    private final JobLock jobs;

    LoanReminderJob(JdbcClient jdbc, LoanWorkflowController workflow, JobLock jobs) {
        this.jdbc = jdbc;
        this.workflow = workflow;
        this.jobs = jobs;
    }

    @Scheduled(initialDelay = 120_000, fixedDelay = 3_600_000)
    void run() {
        jobs.run("loan-reminders", Duration.ofMinutes(30), true, () -> {
            record Who(long tenant, long company) {
            }
            for (Who w : jdbc.sql("select distinct tenant_id, company_id from loan_application where status = 'DISBURSED'").query((rs, i) -> new Who(rs.getLong(1), rs.getLong(2))).list()) {
                RequestContext previous = RequestContext.get();
                try {
                    RequestContext.set(new RequestContext(w.tenant(), null, "system", null, w.company(), null, true, Set.of(), RequestContext.Client.NONE, false, false, null));
                    var done = workflow.reminders(w.company(), w.tenant(), LocalDate.now());
                    if (((Number) done.get("sms")).intValue() > 0 || ((Number) done.get("tasks")).intValue() > 0) {
                        log.info("Loan reminders for company {}: {} message(s), {} task(s)", w.company(), done.get("sms"), done.get("tasks"));
                    }
                } catch (RuntimeException e) {
                    log.warn("Loan reminders for company {} failed: {}", w.company(), e.getMessage());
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
