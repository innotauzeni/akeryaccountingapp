package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import org.springframework.core.task.TaskExecutor;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Bulk email resold by the platform: the system owner gives an organisation prepaid credits, one per email.
 * Credits are taken when a campaign is queued and returned for messages that fail.
 */
@RestController
class BulkEmailController {
    record Send(@NotBlank @Size(max = 200) String subject, @NotBlank @Size(max = 10000) String body,
                @NotBlank @Pattern(regexp = "CUSTOMERS|SUPPLIERS|LOAN_CLIENTS|LIST") String audience, @Size(max = 60000) String addresses,
                @Email String replyTo) {
    }

    record OptOut(@NotBlank @Email String email) {
    }

    record Recipient(Long partyId, String name, String email) {
    }

    record Account(Long tenantId, String organisation, boolean enabled, Long providerId, long balance, long sent) {
    }

    record Change(boolean enabled, Long providerId, long credits, @PositiveOrZero BigDecimal price, @Size(max = 3) String currency,
                  @Size(max = 200) String note) {
    }

    record Entry(long change, BigDecimal price, String currency, String note, String by, LocalDateTime at) {
    }

    private final JdbcClient jdbc;
    private final EmailCampaignRepository campaigns;
    private final EmailProviderRepository providers;
    private final PlatformMailer mailer;
    private final TransactionTemplate transaction;
    private final TaskExecutor executor;
    private final LogService logs;

    BulkEmailController(JdbcClient jdbc, EmailCampaignRepository campaigns, EmailProviderRepository providers,
                        PlatformMailer mailer, TransactionTemplate transaction,
                        @org.springframework.beans.factory.annotation.Qualifier("applicationTaskExecutor") TaskExecutor executor,
                        LogService logs) {
        this.jdbc = jdbc;
        this.campaigns = campaigns;
        this.providers = providers;
        this.mailer = mailer;
        this.transaction = transaction;
        this.executor = executor;
        this.logs = logs;

    }

    // ---- organisation side

    @GetMapping("/api/bulk-email")
    @PreAuthorize("hasAuthority('COM.BULK.VIEW')")
    Map<String, Object> overview() {
        RequestContext c = RequestContext.get();
        Account account = account(c.tenantId());
        return Map.of("enabled", account.enabled(), "balance", account.balance(),
                "customers", recipients("CUSTOMER").size(), "suppliers", recipients("SUPPLIER").size(), "loanClients", loanClients().size(),
                "campaigns", campaigns.findTop100ByCompanyIdOrderByIdDesc(c.companyId()));
    }

    @PostMapping("/api/bulk-email")
    @PreAuthorize("hasAuthority('COM.BULK.CREATE')")
    Map<String, Integer> send(@Valid @RequestBody Send r) {
        RequestContext context = RequestContext.get();
        Account account = account(context.tenantId());
        EmailProvider provider = (account.providerId() != null ? providers.findById(account.providerId()) : mailer.defaultProvider())
                .filter(EmailProvider::isActive).orElse(null);
        if (!account.enabled() || provider == null) {
            throw ApiException.forbidden("Bulk email is not switched on for your organisation. Contact your provider");
        }
        List<Recipient> recipients = r.audience().equals("LIST") ? typed(r.addresses())
                : r.audience().equals("LOAN_CLIENTS") ? loanClients()
                : recipients(r.audience().equals("CUSTOMERS") ? "CUSTOMER" : "SUPPLIER");
        if (recipients.isEmpty() || recipients.size() > 5000) {
            throw ApiException.bad("Choose between 1 and 5000 recipients with an email address");
        }
        int total = recipients.size();
        EmailCampaign campaign = transaction.execute(tx -> {
            // The condition in the update stops two sends spending the same credits.
            if (jdbc.sql("update tenant_email set balance = balance - ? where tenant_id = ? and balance >= ?")
                    .params(total, context.tenantId(), total).update() == 0) {
                throw ApiException.bad("You need " + total + " email credits and have " + account(context.tenantId()).balance());
            }
            EmailCampaign e = new EmailCampaign();
            e.setCompanyId(context.companyId());
            e.setSubject(r.subject());
            e.setBody(r.body());
            e.setAudience(r.audience());
            e.setTotal(total);
            e.setStatus("SENDING");
            campaigns.save(e);
            credit(context.tenantId(), -total, null, null, "Campaign " + e.getId(), context.actor());
            return e;
        });
        logs.audit("SEND", "BulkEmail", campaign.getId(), null, Map.of("subject", r.subject(), "recipients", total));
        String company = jdbc.sql("select name from company where id = ? and tenant_id = ?")
                .params(context.companyId(), context.tenantId()).query(String.class).single();
        Long id = campaign.getId();
        // Replies, including unsubscribe requests, go to the person sending unless another address is given.
        String replyTo = r.replyTo() == null || r.replyTo().isBlank() ? context.email() : r.replyTo();
        executor.execute(() -> deliver(context, id, provider, company, replyTo, r, recipients));
        return Map.of("queued", total);
    }

    /** Records an unsubscribe request: that address is left out of later campaigns to customers and suppliers. */
    @PostMapping("/api/bulk-email/opt-out")
    @PreAuthorize("hasAuthority('COM.BULK.CREATE')")
    Map<String, Integer> optOut(@Valid @RequestBody OptOut r) {
        RequestContext c = RequestContext.get();
        int changed = jdbc.sql("update party set email_opt_out = true where tenant_id = ? and company_id = ? and email = ?")
                .params(c.tenantId(), c.companyId(), r.email().trim()).update();
        if (changed == 0) {
            throw ApiException.bad("No customer or supplier has that email address");
        }
        logs.audit("UNSUBSCRIBE", "BulkEmail", null, null, r);
        return Map.of("updated", changed);
    }

    /** A restart stops any send in progress: close it and give back the credits for what had not gone. */
    @org.springframework.context.event.EventListener(org.springframework.boot.context.event.ApplicationReadyEvent.class)
    public void closeInterrupted() {
        record Open(long id, long tenantId, int total, int sent) {
        }
        for (Open c : jdbc.sql("select id, tenant_id, total, sent from email_campaign where status = 'SENDING'").query(Open.class).list()) {
            transaction.executeWithoutResult(tx -> {
                refund(c.tenantId(), c.id(), c.total() - c.sent());
                progress(c.id(), c.sent(), c.total() - c.sent(), "FAILED", "The server restarted while sending");
            });
        }
    }

    private void refund(long tenantId, long campaign, int credits) {
        if (credits > 0) {
            jdbc.sql("update tenant_email set balance = balance + ? where tenant_id = ?").params(credits, tenantId).update();
            credit(tenantId, credits, null, null, "Returned: not delivered, campaign " + campaign, "system");
        }
    }

    private void deliver(RequestContext context, Long id, EmailProvider provider, String company, String replyTo, Send r,
                         List<Recipient> recipients) {
        RequestContext.set(context);
        int sent = 0, failed = 0;
        String error = null;
        try {
            for (Recipient to : recipients) {
                String body = r.body().replace("{name}", to.name() == null ? "" : to.name());
                String footer = "Sent by " + company + (to.partyId() == null ? ""
                        : ". To stop these emails reply with UNSUBSCRIBE.");
                try {
                    mailer.send(provider, company, replyTo, to.email(),
                            r.subject(), body + "\n\n" + footer, PlatformMailer.html(r.subject(),
                                    "<p style=\"white-space:pre-line\">" + PlatformMailer.escape(body) + "</p>"
                                            + "<p style=\"color:#9ca3af;font-size:12px\">" + PlatformMailer.escape(footer) + "</p>"));
                    sent++;
                } catch (RuntimeException e) {
                    failed++;
                    error = e.getMessage();
                    // A provider that refuses everything should not be asked thousands of times.
                    if (sent == 0 && failed >= 5) {
                        failed = recipients.size();
                        break;
                    }
                }
                if ((sent + failed) % 20 == 0) {
                    progress(id, sent, failed, "SENDING", error);
                }
            }
        } finally {
            refund(context.tenantId(), id, recipients.size() - sent);
            progress(id, sent, recipients.size() - sent, sent == 0 ? "FAILED" : "SENT", error);
            RequestContext.clear();
        }
    }

    private void progress(Long id, int sent, int failed, String status, String error) {
        jdbc.sql("update email_campaign set sent = ?, failed = ?, status = ?, last_error = ?, updated_at = utc_timestamp(6) where id = ?")
                .params(Arrays.asList(sent, failed, status, error == null || error.length() <= 300 ? error : error.substring(0, 300), id))
                .update();
    }

    private List<Recipient> recipients(String kind) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id party_id, name, email from party where tenant_id = ? and company_id = ? and kind = ? "
                        + "and active and not is_deleted and not email_opt_out and email like '%_@_%' order by name")
                .params(c.tenantId(), c.companyId(), kind).query(Recipient.class).list();
    }

    /** Clients of the lending side, who have an email address. They have no unsubscribe link of their own, so the footer says how to stop. */
    private List<Recipient> loanClients() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select cast(null as signed) party_id, full_name name, email from loan_client where tenant_id = ? and company_id = ? and (? or branch_id = ?) "
                        + "and status <> 'REJECTED' and email like '%_@_%' order by full_name")
                .params(c.tenantId(), c.companyId(), c.companyWide(), c.branchId()).query(Recipient.class).list();
    }

    private static List<Recipient> typed(String addresses) {
        return Arrays.stream(Objects.toString(addresses, "").split("[\\s,;]+"))
                .filter(a -> a.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")).distinct()
                .map(a -> new Recipient(null, "", a)).toList();
    }

    // ---- system owner side

    @GetMapping("/api/platform/email-credits")
    @PreAuthorize("hasAuthority('PLT.RESELL.VIEW')")
    List<Account> accounts() {
        requireOwner();
        return jdbc.sql("""
                        select t.id tenant_id, t.name organisation, coalesce(e.enabled, false) enabled, e.provider_id,
                               coalesce(e.balance, 0) balance,
                               (select coalesce(sum(c.sent), 0) from email_campaign c where c.tenant_id = t.id) sent
                        from tenant t left join tenant_email e on e.tenant_id = t.id where not t.platform order by t.name""")
                .query(Account.class).list();
    }

    @GetMapping("/api/platform/email-credits/{tenantId}/history")
    @PreAuthorize("hasAuthority('PLT.RESELL.VIEW')")
    List<Entry> history(@PathVariable long tenantId) {
        requireOwner();
        return jdbc.sql("select change_amount `change`, price, currency, note, created_by `by`, created_at `at` from email_credit "
                        + "where tenant_id = ? order by id desc limit 100")
                .param(tenantId)
                .query((rs, i) -> new Entry(rs.getLong("change"), rs.getBigDecimal("price"), rs.getString("currency"),
                        rs.getString("note"), rs.getString("by"), rs.getObject("at", LocalDateTime.class)))
                .list();
    }

    @PutMapping("/api/platform/email-credits/{tenantId}")
    @PreAuthorize("hasAuthority('PLT.RESELL.EDIT')")
    void change(@PathVariable long tenantId, @Valid @RequestBody Change r) {
        requireOwner();
        if (jdbc.sql("select count(*) from tenant where id = ? and not platform").param(tenantId).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        if (r.providerId() != null && providers.findById(r.providerId()).isEmpty()) {
            throw ApiException.bad("Unknown provider");
        }
        transaction.executeWithoutResult(tx -> {
            jdbc.sql("insert ignore into tenant_email (tenant_id) values (?)").param(tenantId).update();
            if (jdbc.sql("update tenant_email set enabled = ?, provider_id = ?, balance = balance + ? where tenant_id = ? and balance + ? >= 0")
                    .params(Arrays.asList(r.enabled(), r.providerId(), r.credits(), tenantId, r.credits())).update() == 0) {
                throw ApiException.bad("You cannot take away more credits than they have");
            }
            if (r.credits() != 0) {
                credit(tenantId, r.credits(), r.price(), r.currency(), r.note(), RequestContext.get().actor());
            }
        });
        logs.audit("SAVE", "EmailCredits", tenantId, null, r);
    }

    private Account account(long tenantId) {
        return jdbc.sql("select tenant_id, '' organisation, enabled, provider_id, balance, 0 sent from tenant_email where tenant_id = ?")
                .param(tenantId).query(Account.class).optional()
                .orElse(new Account(tenantId, "", false, null, 0, 0));
    }

    private void credit(long tenantId, long change, BigDecimal price, String currency, String note, String by) {
        jdbc.sql("insert into email_credit (tenant_id, change_amount, price, currency, note, created_by, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(tenantId, change, price, currency == null || currency.isBlank() ? null : currency, note, by))
                .update();
    }

    private static void requireOwner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }
}
