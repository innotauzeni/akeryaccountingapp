package com.telaccount.accounting.crm;

import com.telaccount.accounting.mail.CompanyMail;
import com.telaccount.accounting.platform.cluster.JobLock;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.LocalDate;
import java.util.*;

/**
 * A short email each morning to each salesperson: the follow-ups that are overdue or due today, and their deals that are going cold. Nobody
 * gets an email when there is nothing to say, and nobody gets two on one day. It is off until a company turns it on, and it is sent from the
 * company's own mail server (Settings, Email Configuration).
 */
@Component
class CrmDigest {
    private static final Logger log = LoggerFactory.getLogger(CrmDigest.class);

    record Outcome(int sent, int nothingToSay, int failed) {
    }

    private final JdbcClient jdbc;
    private final CompanyMail mail;
    private final CrmOverview overview;
    private final JobLock jobs;
    private final String publicUrl;

    CrmDigest(JdbcClient jdbc, CompanyMail mail, CrmOverview overview, JobLock jobs, @Value("${app.public-url:}") String publicUrl) {
        this.jdbc = jdbc;
        this.mail = mail;
        this.overview = overview;
        this.jobs = jobs;
        this.publicUrl = publicUrl.replaceAll("/+$", "");
    }

    /** Every morning, for each company that has turned it on. One server does it. */
    @Scheduled(cron = "${app.crm.digest-cron:0 0 6 * * *}")
    void daily() {
        jobs.run("crm-digest", Duration.ofMinutes(30), false, () -> {
            record Who(long tenant, long company) {
            }
            for (Who w : jdbc.sql("select tenant_id, company_id from crm_setting where digest_enabled").query((rs, i) -> new Who(rs.getLong(1), rs.getLong(2))).list()) {
                try {
                    sendAll(w.tenant(), w.company(), false);
                } catch (RuntimeException e) {
                    log.warn("CRM digest for company {} failed: {}", w.company(), e.getMessage());
                }
            }
        });
    }

    /** Sends to everyone in the company who has something due. With again, people who already had one today get another. */
    Outcome sendAll(long tenant, long company, boolean again) {
        int sent = 0, none = 0, failed = 0;
        LocalDate today = LocalDate.now();
        RequestContext previous = RequestContext.get();
        try {
            RequestContext.set(new RequestContext(tenant, null, "system", null, company, null, true, Set.of("CRM.PIPELINE.VIEW_ALL"), RequestContext.Client.NONE, false, false, null));
            String companyName = jdbc.sql("select name from company where id = ?").param(company).query(String.class).optional().orElse("your company");
            for (Map<String, Object> u : jdbc.sql("select email, full_name from app_user where tenant_id = ? and active and not is_deleted and system_owner = 0").param(tenant).query().listOfRows()) {
                String email = (String) u.get("email");
                String text = compose(tenant, company, email, (String) u.get("full_name"), companyName, today);
                if (text == null) {
                    none++;
                    continue;
                }
                boolean claimed = jdbc.sql("insert ignore into crm_digest_sent (company_id, owner, sent_on) values (?, ?, ?)").params(company, email.toLowerCase(Locale.ROOT), today).update() == 1;
                if (!claimed && !again) {
                    continue;
                }
                try {
                    mail.send(email, "Your sales for today: " + companyName, text);
                    sent++;
                } catch (ApiException e) {
                    failed++;
                    jdbc.sql("delete from crm_digest_sent where company_id = ? and owner = ? and sent_on = ?").params(company, email.toLowerCase(Locale.ROOT), today).update();
                    if (failed == 1) {
                        throw e;   // the company's mail is not set up or is refusing: no point trying everyone
                    }
                }
            }
        } finally {
            if (previous.tenantId() == 0 && previous.userId() == null) {
                RequestContext.clear();
            } else {
                RequestContext.set(previous);
            }
        }
        return new Outcome(sent, none, failed);
    }

    /** What one person's email would say today, or null when there is nothing to say. */
    String compose(long tenant, long company, String email, String fullName, String companyName, LocalDate today) {
        String me = email.toLowerCase(Locale.ROOT);
        List<Map<String, Object>> overdue = due(tenant, company, me, "a.due_date < curdate()");
        List<Map<String, Object>> now = due(tenant, company, me, "a.due_date = curdate()");
        List<Map<String, Object>> cold = overview.atRisk(company, tenant, 200).stream().filter(d -> d.get("owner") != null && me.equals(((String) d.get("owner")).toLowerCase(Locale.ROOT))).limit(5).toList();
        if (overdue.isEmpty() && now.isEmpty() && cold.isEmpty()) {
            return null;
        }
        StringBuilder out = new StringBuilder("Good morning").append(fullName == null || fullName.isBlank() ? "" : " " + fullName.trim().split("\\s+")[0]).append(",\n\nHere is what needs you at ")
                .append(companyName).append(" today.\n");
        section(out, "OVERDUE FOLLOW-UPS", overdue);
        section(out, "DUE TODAY", now);
        if (!cold.isEmpty()) {
            out.append("\nDEALS THAT NEED A PUSH (").append(cold.size()).append(")\n");
            for (Map<String, Object> d : cold) {
                out.append("- ").append(d.get("title")).append(" (").append(d.get("who")).append(", ").append(d.get("amount")).append("): ").append(d.get("reason"));
                if (d.get("nextStep") != null) {
                    out.append(". Next: ").append(d.get("nextStep"));
                }
                out.append('\n');
            }
        }
        if (!publicUrl.isEmpty()) {
            out.append("\nOpen your follow-ups: ").append(publicUrl).append("/crm/activities\n");
        }
        return out.append("\nYou get this email because the company has turned on daily sales emails. Ask your administrator to turn it off.\n").toString();
    }

    private List<Map<String, Object>> due(long tenant, long company, String owner, String when) {
        return jdbc.sql("select a.kind, a.subject, cast(a.due_date as char) due, coalesce(o.title, p.name, l.name, '') about from crm_activity a "
                        + "left join crm_lead l on l.id = a.lead_id left join crm_opportunity o on o.id = a.opportunity_id left join party p on p.id = a.party_id "
                        + "where a.company_id = ? and a.tenant_id = ? and a.done_at is null and lower(a.owner) = ? and " + when + " order by a.due_date, a.id limit 15")
                .params(company, tenant, owner).query().listOfRows();
    }

    private static void section(StringBuilder out, String title, List<Map<String, Object>> items) {
        if (items.isEmpty()) {
            return;
        }
        out.append('\n').append(title).append(" (").append(items.size()).append(")\n");
        for (Map<String, Object> a : items) {
            out.append("- ").append(a.get("due")).append("  ").append(a.get("kind")).append(": ").append(a.get("subject"));
            if (!String.valueOf(a.get("about")).isEmpty()) {
                out.append(" (").append(a.get("about")).append(')');
            }
            out.append('\n');
        }
    }
}
