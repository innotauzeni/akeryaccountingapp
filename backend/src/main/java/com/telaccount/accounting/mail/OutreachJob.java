package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.cluster.JobLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;

/**
 * Sends the marketing e-mail a few at a time: within working hours, up to the daily limit the owner set, so the sending address is not treated as a spammer.
 * A campaign pauses itself if the provider refuses three in a row. One server does it.
 */
@Component
class OutreachJob {
    private static final Logger log = LoggerFactory.getLogger(OutreachJob.class);

    private final JdbcClient jdbc;
    private final OutreachService outreach;
    private final JobLock jobs;
    private final boolean anyTime;

    OutreachJob(JdbcClient jdbc, OutreachService outreach, JobLock jobs, @org.springframework.beans.factory.annotation.Value("${app.outreach.any-time:false}") boolean anyTime) {
        this.anyTime = anyTime;
        this.jdbc = jdbc;
        this.outreach = outreach;
        this.jobs = jobs;
    }

    @Scheduled(initialDelay = 45_000, fixedDelayString = "${app.outreach.interval-ms:60000}")
    void run() {
        jobs.run("outreach-send", Duration.ofMinutes(2), true, this::sendSome);
    }

    void sendSome() {
        if (jdbc.sql("select count(*) from outreach_campaign where status = 'SENDING'").query(Long.class).single() == 0) {
            return;
        }
        ZonedDateTime now = ZonedDateTime.now(OutreachService.HARARE);
        int day = now.getDayOfWeek().getValue(), hour = now.getHour();
        if (!anyTime && (day == 7 || hour < 8 || hour >= 17)) {
            return;
        }
        EmailProvider provider = outreach.provider0();
        if (provider == null) {
            jdbc.sql("update outreach_campaign set status = 'PAUSED', last_error = 'No default email provider' where status = 'SENDING'").update();
            return;
        }
        int daily = Integer.parseInt(outreach.option("outreach.daily", "100")), perRun = Integer.parseInt(outreach.option("outreach.perRun", "3"));
        long sentToday = jdbc.sql("select count(*) from outreach_message where status = 'SENT' and sent_at >= ?").param(OutreachService.startOfToday()).query(Long.class).single();
        long room = Math.min(perRun, daily - sentToday);
        for (Map<String, Object> campaign : jdbc.sql("select id, subject, body, from_name, reply_to from outreach_campaign where status = 'SENDING' order by id").query().listOfRows()) {
            if (room <= 0) {
                return;
            }
            long id = ((Number) campaign.get("id")).longValue();
            List<Map<String, Object>> batch = jdbc.sql("""
                            select m.id, m.email, p.id prospectId, p.name, p.category, p.city, p.token, p.status from outreach_message m join prospect p on p.id = m.prospect_id
                            where m.campaign_id = ? and m.status = 'QUEUED' order by m.id limit ?""").params(id, room).query().listOfRows();
            int failures = 0;
            for (Map<String, Object> m : batch) {
                long messageId = ((Number) m.get("id")).longValue();
                String email = String.valueOf(m.get("email"));
                if (!List.of("NEW", "CONTACTED").contains(m.get("status")) || outreach.suppressed(email)) {
                    jdbc.sql("update outreach_message set status = 'FAILED', error = 'Skipped: not to be written to' where id = ?").param(messageId).update();
                    continue;
                }
                String error;
                try {
                    error = outreach.send(provider, (String) campaign.get("from_name"), (String) campaign.get("reply_to"), email, outreach.render(String.valueOf(campaign.get("subject")), String.valueOf(campaign.get("body")), m));
                } catch (RuntimeException e) {
                    error = e.getMessage() == null ? "Could not be made" : e.getMessage();
                }
                room--;
                if (error == null) {
                    failures = 0;
                    jdbc.sql("update outreach_message set status = 'SENT', sent_at = utc_timestamp(6), error = null where id = ?").param(messageId).update();
                    jdbc.sql("update prospect set last_emailed_at = utc_timestamp(6), status = if(status = 'NEW', 'CONTACTED', status) where id = ?").param(m.get("prospectId")).update();
                } else {
                    failures++;
                    jdbc.sql("update outreach_message set status = 'FAILED', error = ? where id = ?").params(error, messageId).update();
                    if (error.matches("(?is).*(550|5\\.1\\.1|no such user|mailbox unavailable|user unknown|does not exist|invalid recipient).*")) {
                        jdbc.sql("update prospect set status = 'BOUNCED' where id = ? and status in ('NEW', 'CONTACTED')").param(m.get("prospectId")).update();
                    }
                    if (failures >= 3) {
                        jdbc.sql("update outreach_campaign set status = 'PAUSED', last_error = ? where id = ?").params("Paused after three failures in a row: " + error, id).update();
                        break;
                    }
                }
            }
            jdbc.sql("""
                            update outreach_campaign set sent = (select count(*) from outreach_message where campaign_id = ? and status = 'SENT'), failed = (select count(*) from outreach_message where campaign_id = ? and status = 'FAILED')
                            where id = ?""").params(id, id, id).update();
            if (jdbc.sql("select count(*) from outreach_message where campaign_id = ? and status = 'QUEUED'").param(id).query(Long.class).single() == 0) {
                jdbc.sql("update outreach_campaign set status = 'DONE' where id = ? and status = 'SENDING'").param(id).update();
                log.info("Outreach campaign {} finished", id);
            }
        }
    }
}
