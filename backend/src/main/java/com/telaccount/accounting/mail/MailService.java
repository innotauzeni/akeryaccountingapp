package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.approval.ApprovalStepOpened;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.scheduling.annotation.Async;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionalEventListener;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.security.SecureRandom;
import java.util.*;

/** Sends mail through the SMTP server each company configures. */
@Service
class MailService {
    record Config(String host, int port, String security, String username, String passwordCipher, String fromAddress,
                  String fromName, boolean notifyApprovals, boolean active) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final String secretKey;
    private final boolean allowPrivate;

    MailService(JdbcClient jdbc, LogService logs, @Value("${app.secret-key}") String secretKey,
                @Value("${app.mail.allow-private-hosts}") boolean allowPrivate) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.secretKey = secretKey;
        this.allowPrivate = allowPrivate;
    }

    Optional<Config> config(Long companyId) {
        return jdbc.sql("""
                        select host, port, security, username, password_cipher, from_address, from_name, notify_approvals, active
                        from email_config where company_id = ? and tenant_id = ?""")
                .params(companyId, RequestContext.get().tenantId()).query(Config.class).optional();
    }

    String encrypt(String password) {
        byte[] salt = new byte[8];
        new SecureRandom().nextBytes(salt);
        String hex = HexFormat.of().formatHex(salt);
        return hex + ":" + Encryptors.delux(key(), hex).encrypt(password);
    }

    /** Stops the server being used to reach machines inside its own network. */
    void requireAllowed(String host, int port) {
        if (!List.of(25, 465, 587, 2525).contains(port) && !allowPrivate) {
            throw ApiException.bad("Use a mail port: 25, 465, 587 or 2525");
        }
        try {
            for (InetAddress a : InetAddress.getAllByName(host)) {
                if (!allowPrivate && (a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress())) {
                    throw ApiException.bad("That mail server address is not allowed");
                }
            }
        } catch (UnknownHostException e) {
            throw ApiException.bad("The mail server name cannot be found");
        }
    }

    void send(Config c, Collection<String> to, String subject, String text) {
        send(c, to, subject, text, null, null);
    }

    void send(Config c, Collection<String> to, String subject, String text, String html, String replyTo) {
        requireAllowed(c.host(), c.port());
        JavaMailSenderImpl sender = new JavaMailSenderImpl();
        sender.setHost(c.host());
        sender.setPort(c.port());
        Properties p = sender.getJavaMailProperties();
        p.put("mail.smtp.connectiontimeout", "10000");
        p.put("mail.smtp.timeout", "15000");
        p.put("mail.smtp.writetimeout", "15000");
        if (c.security().equals("SSL")) {
            p.put("mail.smtp.ssl.enable", "true");
        } else if (c.security().equals("STARTTLS")) {
            p.put("mail.smtp.starttls.enable", "true");
            p.put("mail.smtp.starttls.required", "true");
        }
        if (c.username() != null && !c.username().isBlank() && c.passwordCipher() != null) {
            String[] parts = c.passwordCipher().split(":", 2);
            sender.setUsername(c.username());
            sender.setPassword(Encryptors.delux(key(), parts[0]).decrypt(parts[1]));
            p.put("mail.smtp.auth", "true");
        }
        String from = c.fromName() == null || c.fromName().isBlank() ? c.fromAddress()
                : "\"" + c.fromName().replaceAll("[\"\r\n]", "") + "\" <" + c.fromAddress() + ">";
        for (String address : to) {
            try {
                var message = sender.createMimeMessage();
                var helper = new org.springframework.mail.javamail.MimeMessageHelper(message, html != null, "UTF-8");
                helper.setFrom(from);
                helper.setTo(address);
                if (replyTo != null) {
                    helper.setReplyTo(replyTo);
                }
                helper.setSubject(subject.replaceAll("[\r\n]", " "));
                if (html != null) {
                    helper.setText(text, html);
                } else {
                    helper.setText(text);
                }
                sender.send(message);
            } catch (jakarta.mail.MessagingException e) {
                throw new org.springframework.mail.MailPreparationException(e);
            }
        }
    }

    /** Tells the approvers of a step, after the submission is saved and without making anyone wait. */
    @Async
    @TransactionalEventListener
    public void notifyApprovers(ApprovalStepOpened event) {
        RequestContext.set(event.context());
        try {
            Config config = config(event.companyId()).filter(c -> c.active() && c.notifyApprovals()).orElse(null);
            if (config == null) {
                return;
            }
            String who = event.approverType().equals("USER") ? "u.id in (:ids)" : """
                    exists (select 1 from user_branch_access a where a.user_id = u.id and a.role_id in (:ids) and not a.is_deleted
                      and a.company_id = :company and (a.branch_id is null or a.branch_id = :branch))""";
            var query = jdbc.sql("select u.email from app_user u where u.tenant_id = :tenant and u.active and not u.system_owner "
                            + "and (:self or u.id <> :submitter) and " + who)
                    .param("tenant", event.context().tenantId()).param("ids", event.approverIds())
                    .param("self", event.allowSelf()).param("submitter", event.context().userId());
            if (event.approverType().equals("ROLE")) {
                query = query.param("company", event.companyId()).param("branch", event.branchId());
            }
            List<String> to = query.query(String.class).list();
            send(config, to, "Waiting for your approval: " + event.title(),
                    event.title() + "\n\nStep: " + event.stepName() + "\n\nSign in and open My Approvals to decide.");
        } catch (RuntimeException e) {
            logs.serverError(e, "approval notification");
        } finally {
            RequestContext.clear();
        }
    }

    private String key() {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so passwords cannot be stored");
        }
        return secretKey;
    }
}
