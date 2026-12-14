package com.telaccount.accounting.crm;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Replies from customers, filed on the customer. A mail service that can pass incoming mail on to a web address (Postmark, Mailgun, SendGrid, or an
 * automation such as Zapier, Make or n8n watching an inbox) posts each message to the company's secret address. The sender is matched to a lead or a
 * customer by email address; the message is noted on them and counts as a conversation. Mail from strangers is ignored. This does not read anyone's
 * mailbox: the mail has to be sent on by a service the company sets up.
 */
@RestController
@RequestMapping("/api")
@Transactional
class CrmInboundController {
    private static final Pattern ADDRESS = Pattern.compile("([A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,})");
    private static final Pattern QUOTED = Pattern.compile("(?m)^(>.*|On .{5,120} wrote:\\s*|-{2,}\\s*Original Message\\s*-{2,}.*|From:\\s.*|_{5,})$");
    private static final int PER_HOUR = 600;

    private final JdbcClient jdbc;
    private final LogService logs;
    private final LeadScoring scoring;

    CrmInboundController(JdbcClient jdbc, LogService logs, LeadScoring scoring) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.scoring = scoring;
    }

    @GetMapping("/crm/inbound")
    @PreAuthorize("hasAuthority('CRM.TEAM.VIEW')")
    Map<String, Object> status() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("select token_prefix tokenPrefix, received, filed, cast(last_used_at as char) lastUsedAt from crm_inbound where company_id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
        return rows.isEmpty() ? Map.of("configured", false) : Map.of("configured", true, "tokenPrefix", rows.getFirst().get("tokenPrefix"), "received", rows.getFirst().get("received"),
                "filed", rows.getFirst().get("filed"), "lastUsedAt", Objects.toString(rows.getFirst().get("lastUsedAt"), ""));
    }

    /** Makes (or replaces) the secret address. The secret is shown once. */
    @PostMapping("/crm/inbound/new-secret")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    Map<String, Object> newSecret() {
        RequestContext c = RequestContext.get();
        String token = CrmTokens.create();
        jdbc.sql("insert into crm_inbound (company_id, tenant_id, token_hash, token_prefix, created_at) values (?, ?, ?, ?, utc_timestamp(6)) "
                        + "on duplicate key update token_hash = values(token_hash), token_prefix = values(token_prefix)")
                .params(c.companyId(), c.tenantId(), CrmTokens.hash(token), CrmTokens.prefix(token)).update();
        logs.audit("ROTATE", "CrmInbound", c.companyId(), null, null);
        return Map.of("token", token);
    }

    @PostMapping(value = "/public/crm-email/{token}", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<?> json(@PathVariable String token, @RequestBody JsonNode body) {
        Map<String, String> f = new HashMap<>();
        flatten("", body, f, 0);
        return receive(token, f);
    }

    @PostMapping(value = "/public/crm-email/{token}", consumes = {MediaType.APPLICATION_FORM_URLENCODED_VALUE, MediaType.MULTIPART_FORM_DATA_VALUE})
    ResponseEntity<?> form(@PathVariable String token, @RequestParam Map<String, String> params) {
        Map<String, String> f = new HashMap<>();
        params.forEach((k, v) -> f.put(k.toLowerCase(Locale.ROOT), v));
        return receive(token, f);
    }

    /** Nested JSON (Postmark's "FromFull": {"Email": ...}) becomes "fromfull.email". */
    private static void flatten(String prefix, JsonNode node, Map<String, String> out, int depth) {
        if (depth > 3) {
            return;
        }
        node.properties().forEach(e -> {
            String key = (prefix + e.getKey()).toLowerCase(Locale.ROOT);
            if (e.getValue().isValueNode()) {
                out.put(key, e.getValue().asString(""));
            } else if (e.getValue().isObject()) {
                flatten(key + ".", e.getValue(), out, depth + 1);
            }
        });
    }

    private ResponseEntity<?> receive(String token, Map<String, String> f) {
        Map<String, Object> inbox = jdbc.sql("select company_id, tenant_id from crm_inbound where token_hash = ?").param(CrmTokens.hash(token.trim())).query().listOfRows().stream().findFirst().orElse(null);
        if (inbox == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
        }
        long company = ((Number) inbox.get("company_id")).longValue(), tenant = ((Number) inbox.get("tenant_id")).longValue();
        if (jdbc.sql("select count(*) from throttle_event where kind = ? and ip_address = '*' and created_at > utc_timestamp(6) - interval 60 minute").param("IN" + company).query(Long.class).single() >= PER_HOUR) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many messages just now");
        }
        jdbc.sql("insert into throttle_event (kind, ip_address, created_at) values (?, '*', utc_timestamp(6))").param("IN" + company).update();
        jdbc.sql("update crm_inbound set received = received + 1, last_used_at = utc_timestamp(6) where company_id = ?").param(company).update();

        String from = address(first(f, "fromfull.email", "from", "sender", "from_email", "from-email"));
        String subject = CrmTokens.clean(first(f, "subject"), 200);
        String text = CrmTokens.clean(first(f, "stripped-text", "strippedtext", "strippedtextreply", "textbody", "text", "body-plain", "body_plain", "body"), 20_000);
        if (from == null || text == null || text.isEmpty()) {
            return ResponseEntity.ok(Map.of("filed", false, "reason", "no sender or no text"));
        }
        String reply = reply(text);
        String id = first(f, "message-id", "messageid", "message_id");
        String fingerprint = CrmTokens.hash(id.isEmpty() ? from + "|" + subject + "|" + text.substring(0, Math.min(200, text.length())) : id);
        if (jdbc.sql("insert ignore into crm_email_seen (company_id, message_hash, seen_at) values (?, ?, utc_timestamp(6))").params(company, fingerprint).update() == 0) {
            return ResponseEntity.ok(Map.of("filed", false, "reason", "already filed"));
        }
        Long lead = jdbc.sql("select id from crm_lead where company_id = ? and tenant_id = ? and lower(email) = ? order by id desc limit 1").params(company, tenant, from).query(Long.class).optional().orElse(null);
        Long party = lead != null ? null : jdbc.sql("select id from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and not is_deleted and lower(email) = ? order by id desc limit 1")
                .params(company, tenant, from).query(Long.class).optional().orElse(null);
        if (lead == null && party == null) {
            return ResponseEntity.ok(Map.of("filed", false, "reason", "not a lead or customer"));
        }
        String title = subject == null || subject.isEmpty() ? "(no subject)" : subject;
        String owner = lead != null ? jdbc.sql("select owner from crm_lead where id = ?").param(lead).query(String.class).optional().orElse(null)
                : jdbc.sql("select owner from crm_lead where party_id = ? order by id desc limit 1").param(party).query(String.class).optional().orElse(null);
        jdbc.sql("insert into crm_note (tenant_id, company_id, lead_id, party_id, body, created_by, created_at) values (?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(tenant, company, lead, party, "Email from " + from + ": " + title + "\n\n" + clip(reply, 1800), from)).update();
        jdbc.sql("insert into crm_activity (tenant_id, company_id, kind, subject, due_date, done_at, outcome, owner, lead_id, party_id, created_at) values (?, ?, 'EMAIL', ?, utc_date(), utc_timestamp(6), ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(tenant, company, clip("Reply received: " + title, 200), clip(reply, 400), owner, lead, party)).update();
        jdbc.sql("update crm_inbound set filed = filed + 1 where company_id = ?").param(company).update();
        if (lead != null) {
            scoring.changed(lead);
        }
        return ResponseEntity.ok(Map.of("filed", true));
    }

    /** The new message without the quoted history under it. */
    private static String reply(String text) {
        StringBuilder out = new StringBuilder();
        for (String line : text.split("\n")) {
            if (QUOTED.matcher(line).matches()) {
                break;
            }
            out.append(line).append('\n');
        }
        String r = out.toString().trim();
        return r.isEmpty() ? text.trim() : r;
    }

    private static String address(String value) {
        if (value == null) {
            return null;
        }
        Matcher m = ADDRESS.matcher(value);
        return m.find() ? m.group(1).toLowerCase(Locale.ROOT) : null;
    }

    private static String clip(String v, int max) {
        return v == null || v.length() <= max ? v : v.substring(0, max);
    }

    private static String first(Map<String, String> f, String... keys) {
        for (String k : keys) {
            String v = f.get(k);
            if (v != null && !v.isBlank()) {
                return v;
            }
        }
        return "";
    }
}
