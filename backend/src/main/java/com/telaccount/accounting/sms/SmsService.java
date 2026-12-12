package com.telaccount.accounting.sms;

import com.telaccount.accounting.platform.cluster.JobLock;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.settings.SettingService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;

/**
 * Sending SMS for the organisations that have bought credits. One credit is taken for each part (segment) of a message when it is
 * queued, and given back if the gateway refuses it. Receipts, payout notices and reminders are sent by the same path.
 */
@Service
public class SmsService {
    private static final Logger log = LoggerFactory.getLogger(SmsService.class);
    // The basic GSM alphabet (one unit each) and its extension (two units). Anything else makes the message Unicode.
    private static final String GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?"
            + "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
    private static final String GSM_EXT = "^{}\\[~]|€\f";

    public record Account(boolean enabled, Long providerId, long balance, BigDecimal price, String sender) {
    }

    private final JdbcClient jdbc;
    private final SmsGateway gateway;
    private final SettingService settings;
    private final TransactionTemplate transaction;
    private final TaskExecutor executor;
    private final JobLock jobs;

    SmsService(JdbcClient jdbc, SmsGateway gateway, SettingService settings, TransactionTemplate transaction,
               @Qualifier("applicationTaskExecutor") TaskExecutor executor, JobLock jobs) {
        this.jdbc = jdbc;
        this.gateway = gateway;
        this.settings = settings;
        this.transaction = transaction;
        this.executor = executor;
        this.jobs = jobs;
    }

    // ---- numbers and message length

    /** A number in international form without a plus (263771234567), or null if it is not a usable mobile number. */
    public static String normalise(String raw, String country) {
        String d = raw == null ? "" : raw.replaceAll("\\D+", "");
        if (d.isEmpty()) {
            return null;
        }
        if (d.startsWith("00")) {
            d = d.substring(2);
        } else if (d.startsWith("0")) {
            d = country + d.substring(1);
        } else if (country.equals("263") && d.matches("7\\d{8}")) {
            d = "263" + d;
        }
        if (d.startsWith("263")) {
            return d.matches("2637\\d{8}") ? d : null;
        }
        return d.length() >= 9 && d.length() <= 15 ? d : null;
    }

    /** How many parts the network will split a message into: 160 characters (153 when joined) in the GSM alphabet, 70 (67) otherwise. */
    public static int segments(String text) {
        int units = 0;
        boolean gsm = true;
        for (char ch : text.toCharArray()) {
            if (GSM.indexOf(ch) >= 0) {
                units++;
            } else if (GSM_EXT.indexOf(ch) >= 0) {
                units += 2;
            } else {
                gsm = false;
                break;
            }
        }
        if (gsm) {
            return units <= 160 ? 1 : (int) Math.ceil(units / 153.0);
        }
        return text.length() <= 70 ? 1 : (int) Math.ceil(text.length() / 67.0);
    }

    static String fill(String template, Map<String, String> values) {
        String out = template;
        for (var e : values.entrySet()) {
            out = out.replace("{" + e.getKey() + "}", Objects.toString(e.getValue(), ""));
        }
        return out.replaceAll("\\{[a-zA-Z]+}", "").replaceAll(" {2,}", " ").trim();
    }

    // ---- the organisation's account

    public Account account(long tenantId) {
        return jdbc.sql("select enabled, provider_id, balance, price_per_sms, sender_id from tenant_sms where tenant_id = ?").param(tenantId)
                .query((rs, i) -> new Account(rs.getBoolean(1), rs.getObject(2) == null ? null : rs.getLong(2), rs.getLong(3), rs.getBigDecimal(4), rs.getString(5)))
                .optional().orElse(new Account(false, null, 0, null, null));
    }

    private Long providerFor(Account a) {
        Long id = a.providerId() != null ? a.providerId() : jdbc.sql("select id from sms_provider where default_provider and active limit 1").query(Long.class).optional().orElse(null);
        if (id == null || jdbc.sql("select count(*) from sms_provider where id = ? and active").param(id).query(Long.class).single() == 0) {
            return null;
        }
        return id;
    }

    // ---- sending

    /**
     * Takes the credits and records the message as queued. Returns its id, or 0 when the same message has been sent before (the key
     * says so), so a reminder is never sent twice.
     */
    public long queue(String to, String text, String purpose, String entityType, Long entityId, String dedupeKey) {
        RequestContext c = RequestContext.get();
        Account account = account(c.tenantId());
        if (!account.enabled()) {
            throw ApiException.forbidden("SMS is not switched on for your organisation. Contact your provider");
        }
        Long provider = providerFor(account);
        if (provider == null) {
            throw ApiException.bad("No SMS gateway is available. Contact your provider");
        }
        String country = settings.effective(c.companyId(), c.branchId()).getOrDefault("sms.country", "263");
        String number = normalise(to, country);
        if (number == null) {
            throw ApiException.bad("Not a usable mobile number: " + to);
        }
        String body = text == null ? "" : text.trim();
        if (body.isEmpty() || body.length() > 1600) {
            throw ApiException.bad("A message must be between 1 and 1600 characters");
        }
        int parts = segments(body);
        try {
            return transaction.execute(tx -> {
                var key = new GeneratedKeyHolder();
                jdbc.sql("""
                                insert into sms_message (tenant_id, company_id, branch_id, to_number, body, segments, status, provider_id, purpose, entity_type, entity_id,
                                  dedupe_key, created_by, created_at) values (?, ?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                        .params(Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), number, body, parts, provider, purpose, entityType, entityId, dedupeKey, c.actor()))
                        .update(key);
                long id = key.getKey().longValue();
                // The condition stops two sends spending the same credits.
                if (jdbc.sql("update tenant_sms set balance = balance - ? where tenant_id = ? and balance >= ?").params(parts, c.tenantId(), parts).update() == 0) {
                    throw ApiException.bad("This needs " + parts + " SMS credit" + (parts == 1 ? "" : "s") + " and you have " + account(c.tenantId()).balance());
                }
                ledger(c.tenantId(), -parts, null, null, "SMS " + id, c.actor());
                return id;
            });
        } catch (DuplicateKeyException e) {
            return 0;
        }
    }

    /** Sends a queued message through its gateway and records what happened. Credits are returned when the gateway refuses it. */
    public void deliver(long id) {
        var m = jdbc.sql("select tenant_id, to_number, body, segments, provider_id, purpose from sms_message where id = ?").param(id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        long tenant = ((Number) m.get("tenant_id")).longValue();
        String sender = account(tenant).sender();
        try {
            SmsGateway.Sent sent = gateway.send(gateway.provider(((Number) m.get("provider_id")).longValue()), (String) m.get("to_number"), (String) m.get("body"), sender);
            jdbc.sql("update sms_message set status = ?, provider_ref = ?, updated_at = utc_timestamp(6) where id = ?").params(sent.status(), sent.reference(), id).update();
        } catch (SmsGateway.Refused | ApiException e) {
            String why = e.getMessage() == null ? "refused" : e.getMessage();
            transaction.executeWithoutResult(tx -> {
                jdbc.sql("update sms_message set status = 'FAILED', error = ?, updated_at = utc_timestamp(6) where id = ?").params(why.length() > 300 ? why.substring(0, 300) : why, id).update();
                int parts = ((Number) m.get("segments")).intValue();
                jdbc.sql("update tenant_sms set balance = balance + ? where tenant_id = ?").params(parts, tenant).update();
                ledger(tenant, parts, null, null, "Returned: SMS " + id + " was not sent", "system");
            });
        }
    }

    /** One message, sent now. Returns its id (0 if it was a repeat). */
    public long sendNow(String to, String text, String purpose, String entityType, Long entityId, String dedupeKey) {
        long id = queue(to, text, purpose, entityType, entityId, dedupeKey);
        if (id > 0) {
            deliver(id);
        }
        return id;
    }

    /**
     * For messages that must not hold up what the person is doing (a receipt after a repayment). Waits for the transaction to be
     * saved, then queues and sends in the background. A failure here is logged and never reaches the person.
     */
    public void later(String to, String text, String purpose, String entityType, Long entityId, String dedupeKey) {
        RequestContext context = RequestContext.get();
        Runnable work = () -> executor.execute(() -> {
            RequestContext.set(context);
            try {
                sendNow(to, text, purpose, entityType, entityId, dedupeKey);
            } catch (RuntimeException e) {
                log.info("SMS not sent ({}): {}", purpose, e.getMessage());
            } finally {
                RequestContext.clear();
            }
        });
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    work.run();
                }
            });
        } else {
            work.run();
        }
    }

    public void ledger(long tenantId, long change, BigDecimal price, String currency, String note, String by) {
        jdbc.sql("insert into sms_credit (tenant_id, change_amount, price, currency, note, created_by, created_at) values (?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(tenantId, change, price, currency == null || currency.isBlank() ? null : currency, note, by)).update();
    }

    // ---- what clients are told about their loans

    private record LoanFacts(long id, String number, String currency, String client, String phone, BigDecimal balance, String company) {
    }

    private LoanFacts facts(long loanId) {
        return jdbc.sql("""
                        select a.id, a.number, a.currency_code, c.full_name, c.phone,
                               coalesce((select sum(s.principal - s.principal_paid) from loan_schedule s where s.application_id = a.id), 0) balance, o.name
                        from loan_application a join loan_client c on c.id = a.client_id join company o on o.id = a.company_id where a.id = ?""")
                .param(loanId).query((rs, i) -> new LoanFacts(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getBigDecimal(6), rs.getString(7))).optional().orElse(null);
    }

    private static String money(String currency, BigDecimal amount) {
        return currency + " " + String.format("%,.2f", amount);
    }

    /** After a repayment is recorded, if the organisation wants clients to receive a receipt. */
    public void afterRepayment(long loanId, String receipt, BigDecimal amount, LocalDate date) {
        try {
            RequestContext c = RequestContext.get();
            Map<String, String> s = settings.effective(c.companyId(), c.branchId());
            LoanFacts f = facts(loanId);
            if (!"true".equals(s.get("sms.receipt")) || f == null || f.phone() == null || f.phone().isBlank() || !account(c.tenantId()).enabled()) {
                return;
            }
            later(f.phone(), fill(s.get("sms.templateReceipt"), Map.of("name", first(f.client()), "loan", f.number(), "receipt", receipt, "amount", money(f.currency(), amount),
                    "date", date.toString(), "balance", money(f.currency(), f.balance()), "company", f.company())), "RECEIPT", "LOAN", loanId, "RCPT:" + receipt);
        } catch (RuntimeException e) {
            log.info("Receipt SMS skipped: {}", e.getMessage());
        }
    }

    /** After a loan is paid out, if the organisation wants clients told. */
    public void afterDisbursement(long loanId, BigDecimal amount, LocalDate firstDue) {
        try {
            RequestContext c = RequestContext.get();
            Map<String, String> s = settings.effective(c.companyId(), c.branchId());
            LoanFacts f = facts(loanId);
            if (!"true".equals(s.get("sms.disbursed")) || f == null || f.phone() == null || f.phone().isBlank() || !account(c.tenantId()).enabled()) {
                return;
            }
            later(f.phone(), fill(s.get("sms.templateDisbursed"), Map.of("name", first(f.client()), "loan", f.number(), "amount", money(f.currency(), amount),
                    "due", firstDue == null ? "" : firstDue.toString(), "company", f.company())), "PAYOUT", "LOAN", loanId, "PAYOUT:" + loanId);
        } catch (RuntimeException e) {
            log.info("Payout SMS skipped: {}", e.getMessage());
        }
    }

    private static String first(String name) {
        return name == null ? "" : name.trim().split("\\s+")[0];
    }

    // ---- reminders

    /** Every morning, one server sends the day's reminders for every organisation that has SMS on and credits left. */
    @Scheduled(cron = "${app.sms.reminder-cron:0 0 7 * * *}")
    void dailyReminders() {
        jobs.run("sms-reminders", Duration.ofMinutes(50), false, () -> {
            record Who(long tenant, long company) {
            }
            List<Who> who = jdbc.sql("""
                            select distinct a.tenant_id, a.company_id from loan_application a join tenant_sms t on t.tenant_id = a.tenant_id
                            where a.status = 'DISBURSED' and t.enabled and t.balance > 0""").query((rs, i) -> new Who(rs.getLong(1), rs.getLong(2))).list();
            for (Who w : who) {
                try {
                    RequestContext.set(new RequestContext(w.tenant(), null, "system", null, w.company(), null, true, Set.of(), RequestContext.Client.NONE, false, false, null));
                    runReminders(LocalDate.now());
                } catch (RuntimeException e) {
                    log.warn("SMS reminders for company {} failed: {}", w.company(), e.getMessage());
                } finally {
                    RequestContext.clear();
                }
            }
        });
    }

    /** Reminds the clients of the current company whose instalments fall due on the chosen days around the given date. */
    public Map<String, Integer> runReminders(LocalDate today) {
        RequestContext c = RequestContext.get();
        Map<String, String> s = settings.effective(c.companyId(), null);
        int sent = 0, skipped = 0, failed = 0;
        outer:
        for (boolean before : new boolean[]{true, false}) {
            for (int days : days(s.get(before ? "sms.remindDaysBefore" : "sms.remindDaysAfter"))) {
                LocalDate due = before ? today.plusDays(days) : today.minusDays(days);
                var rows = jdbc.sql("""
                                select s.id row_id, a.id loan_id, a.number, a.currency_code, c.full_name, c.phone, o.name company,
                                       (s.principal - s.principal_paid) + (s.interest - s.interest_paid - s.interest_waived) due_amount
                                from loan_schedule s join loan_application a on a.id = s.application_id join loan_client c on c.id = a.client_id join company o on o.id = a.company_id
                                where a.tenant_id = ? and a.company_id = ? and a.status = 'DISBURSED' and s.due_date = ?
                                  and (s.principal - s.principal_paid) + (s.interest - s.interest_paid - s.interest_waived) > 0.004""")
                        .params(c.tenantId(), c.companyId(), due).query().listOfRows();
                for (var r : rows) {
                    String phone = (String) r.get("phone");
                    if (phone == null || phone.isBlank()) {
                        skipped++;
                        continue;
                    }
                    String text = fill(s.get(before ? "sms.templateBefore" : "sms.templateAfter"), Map.of("name", first((String) r.get("full_name")), "loan", (String) r.get("number"),
                            "amount", money((String) r.get("currency_code"), (BigDecimal) r.get("due_amount")), "due", due.toString(), "days", String.valueOf(days), "company", (String) r.get("company")));
                    try {
                        long id = sendNow(phone, text, "REMINDER", "LOAN", ((Number) r.get("loan_id")).longValue(), (before ? "REM:B:" : "REM:A:") + r.get("row_id") + ":" + days);
                        if (id > 0) {
                            sent++;
                        } else {
                            skipped++;
                        }
                    } catch (ApiException e) {
                        if (e.getMessage() != null && e.getMessage().contains("credit")) {
                            failed++;
                            break outer;
                        }
                        failed++;
                    }
                }
            }
        }
        return Map.of("sent", sent, "skipped", skipped, "failed", failed);
    }

    private static List<Integer> days(String text) {
        List<Integer> out = new ArrayList<>();
        for (String part : Objects.toString(text, "").split("[,;\\s]+")) {
            try {
                int d = Integer.parseInt(part.trim());
                if (d >= 0 && d <= 90 && !out.contains(d)) {
                    out.add(d);
                }
            } catch (NumberFormatException ignored) {
                // not a number: left out
            }
        }
        return out;
    }

    // ---- delivery reports

    @Scheduled(fixedDelay = 300_000, initialDelay = 120_000)
    void pollStatuses() {
        jobs.run("sms-status", Duration.ofMinutes(4), true, () -> refresh(null));
    }

    /** Asks the gateways what became of recent messages that were accepted but not yet confirmed. Returns how many changed. */
    public int refresh(Long tenantId) {
        var open = jdbc.sql("""
                        select id, provider_id, provider_ref from sms_message where status = 'SENT' and provider_ref is not null and provider_ref <> ''
                          and created_at > utc_timestamp(6) - interval 3 day and (? is null or tenant_id = ?) order by id limit 200""")
                .params(tenantId, tenantId).query().listOfRows();
        Map<Long, SmsGateway.Provider> providers = new HashMap<>();
        int changed = 0;
        for (var m : open) {
            long providerId = ((Number) m.get("provider_id")).longValue();
            try {
                SmsGateway.Provider p = providers.computeIfAbsent(providerId, gateway::provider);
                String status = gateway.status(p, (String) m.get("provider_ref"));
                if (status != null && !status.equals("SENT")) {
                    jdbc.sql("update sms_message set status = ?, updated_at = utc_timestamp(6), delivered_at = if(? = 'DELIVERED', utc_timestamp(6), delivered_at) where id = ?")
                            .params(status, status, m.get("id")).update();
                    changed++;
                }
            } catch (RuntimeException e) {
                log.debug("SMS status check failed: {}", e.getMessage());
            }
        }
        return changed;
    }
}
