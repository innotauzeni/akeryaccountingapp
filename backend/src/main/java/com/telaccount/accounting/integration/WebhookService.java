package com.telaccount.accounting.integration;

import com.telaccount.accounting.platform.logging.AuditRecorded;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import tools.jackson.databind.ObjectMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Tells other systems that something happened. The message is queued in the same transaction as the change, so it is
 * never sent for something that was rolled back, and never lost if the other system is down.
 */
@Service
class WebhookService {
    /** The events offered on screen: audit entity and action, written as name.action. */
    static final Map<String, String> EVENTS = new LinkedHashMap<>();

    static {
        EVENTS.put("sales_invoice.post", "Sales invoice posted");
        EVENTS.put("sales_invoice.reverse", "Sales invoice cancelled");
        EVENTS.put("sales_credit.post", "Credit note posted");
        EVENTS.put("purchase_bill.post", "Purchase invoice posted");
        EVENTS.put("receipt.create", "Customer receipt recorded");
        EVENTS.put("payment.create", "Supplier payment recorded");
        EVENTS.put("journal.post", "Journal posted");
        EVENTS.put("customer.save", "Customer added or changed");
        EVENTS.put("supplier.save", "Supplier added or changed");
        EVENTS.put("product.save", "Product added or changed");
        EVENTS.put("purchase_order.post", "Purchase order issued");
        EVENTS.put("goods_receipt.create", "Purchase receipt recorded");
        EVENTS.put("sales_order.post", "Sales order confirmed");
        EVENTS.put("delivery_note.create", "Delivery note created");
        EVENTS.put("loan_application.disburse", "Client loan paid out");
        EVENTS.put("loan_application.repay", "Client loan repayment");
        EVENTS.put("bureau_deal.create", "Currency bought or sold");
        EVENTS.put("payroll.post", "Payroll posted");
    }

    private static final int[] RETRY_MINUTES = {1, 5, 30, 120};

    record Due(long id, String event, String payload, int attempts, String url, String secretCipher, String fetchPath, String fetchKeyCipher, String template, String headersCipher,
               Long endpointId, Boolean endpointOn, String endpointHeadersCipher) {
    }

    private final JdbcClient jdbc;
    private final ObjectMapper json;
    private final String secretKey;
    private final boolean allowPrivate;
    private final boolean allowHttp;
    private final com.telaccount.accounting.platform.cluster.JobLock jobs;
    private final PayloadMapper mapper;
    private final Loopback loopback;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER).build();

    WebhookService(JdbcClient jdbc, ObjectMapper json, @Value("${app.secret-key}") String secretKey,
                   @Value("${app.webhooks.allow-private-hosts:false}") boolean allowPrivate,
                   @Value("${app.webhooks.allow-http:true}") boolean allowHttp,
                   com.telaccount.accounting.platform.cluster.JobLock jobs, PayloadMapper mapper, Loopback loopback) {
        this.jobs = jobs;
        this.mapper = mapper;
        this.loopback = loopback;
        this.jdbc = jdbc;
        this.json = json;
        this.secretKey = secretKey;
        this.allowPrivate = allowPrivate;
        this.allowHttp = allowHttp;
    }

    @TransactionalEventListener(phase = TransactionPhase.BEFORE_COMMIT, fallbackExecution = true)
    public void queue(AuditRecorded e) {
        if (e.companyId() == null) {
            return;
        }
        String event = e.entity().replaceAll("([a-z])([A-Z])", "$1_$2").toLowerCase(Locale.ROOT) + "." + e.action().toLowerCase(Locale.ROOT);
        if (!EVENTS.containsKey(event)) {
            return;
        }
        List<Long> hooks = jdbc.sql("""
                        select id from webhook where company_id = ? and tenant_id = ? and active
                        and (events = '*' or find_in_set(?, events))""")
                .params(e.companyId(), e.tenantId(), event).query(Long.class).list();
        for (Long hook : hooks) {
            enqueue(hook, event, e.companyId(), e.branchId(), e.entityId());
        }
    }

    void enqueue(long hook, String event, Long company, Long branch, String entityId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("id", UUID.randomUUID().toString());
        body.put("event", event);
        body.put("occurredAt", Instant.now().toString());
        body.put("companyId", company);
        body.put("branchId", branch);
        body.put("recordId", entityId);
        jdbc.sql("""
                        insert into webhook_delivery (webhook_id, event, payload, status, next_attempt_at, created_at)
                        values (?, ?, ?, 'PENDING', utc_timestamp(6), utc_timestamp(6))""")
                .params(hook, event, json.writeValueAsString(body)).update();
    }

    /** Sends what is due. With several servers, only the one holding the lock sends, so nothing goes out twice. */
    @Scheduled(fixedDelayString = "${app.webhooks.interval-ms:10000}", initialDelay = 5000)
    public void deliver() {
        jobs.run("webhooks", Duration.ofMinutes(3), true, this::sendDue);
    }

    private void sendDue() {
        List<Due> due = jdbc.sql("""
                        select d.id, d.event, d.payload, d.attempts, coalesce(concat(trim(trailing '/' from e.base_url), w.path), w.url) url, w.secret_cipher, w.fetch_path, w.fetch_key_cipher, w.template,
                               w.headers_cipher, w.endpoint_id, e.active endpoint_on, e.headers_cipher endpoint_headers_cipher from webhook_delivery d
                        join webhook w on w.id = d.webhook_id left join integration_endpoint e on e.id = w.endpoint_id
                        where d.status = 'PENDING' and d.next_attempt_at <= utc_timestamp(6) and w.active order by d.id limit 20""")
                .query(Due.class).list();
        for (Due d : due) {
            Integer code = null;
            String error = null;
            try {
                if (d.endpointId() != null && !Boolean.TRUE.equals(d.endpointOn())) {
                    throw ApiException.bad("The connection this webhook uses is switched off or removed");
                }
                requireAllowed(d.url());
                String payload = shape(d);
                HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(d.url())).timeout(Duration.ofSeconds(10));
                // headers the other system asks for, such as its own key; kept encrypted, and unable to replace the ones this system sets
                Map<String, String> merged = new LinkedHashMap<>(headers(d.endpointHeadersCipher()));
                merged.putAll(headers(d.headersCipher()));
                for (Map.Entry<String, String> h : merged.entrySet()) {
                    request.header(h.getKey(), h.getValue());
                }
                HttpResponse<Void> response = http.send(request
                        .header("Content-Type", "application/json")
                        .header("User-Agent", "Akery-Webhooks")
                        .header("X-Akery-Event", d.event())
                        .header("X-Akery-Delivery", String.valueOf(d.id()))
                        .header("X-Akery-Signature", "sha256=" + sign(decrypt(d.secretCipher()), payload))
                        .POST(HttpRequest.BodyPublishers.ofString(payload)).build(), HttpResponse.BodyHandlers.discarding());
                code = response.statusCode();
                if (code >= 300) {
                    error = "Answered " + code;
                }
            } catch (IOException e) {
                error = "Could not be reached";
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } catch (RuntimeException e) {
                error = e.getMessage();
            }
            int attempts = d.attempts() + 1;
            String status = error == null ? "SENT" : attempts > RETRY_MINUTES.length ? "FAILED" : "PENDING";
            int wait = status.equals("PENDING") ? RETRY_MINUTES[attempts - 1] : 0;
            jdbc.sql("""
                            update webhook_delivery set status = ?, attempts = ?, response_code = ?, error = ?,
                              next_attempt_at = utc_timestamp(6) + interval ? minute where id = ?""")
                    .params(Arrays.asList(status, attempts, code, error == null || error.length() <= 300 ? error : error.substring(0, 300),
                            wait, d.id()))
                    .update();
        }
    }

    /** Asks the other system's address for its front page, to show that it can be reached from here and what it answers. */
    Map<String, Object> probe(String url, Map<String, String> headers) {
        requireAllowed(url);
        long t0 = System.nanoTime();
        try {
            HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(8)).header("User-Agent", "Akery-Webhooks").GET();
            headers.forEach(b::header);
            HttpResponse<Void> r = http.send(b.build(), HttpResponse.BodyHandlers.discarding());
            return Map.of("reached", true, "status", r.statusCode(), "ms", (System.nanoTime() - t0) / 1_000_000);
        } catch (IOException e) {
            return Map.of("reached", false, "error", "It could not be reached from this server: " + (e.getMessage() == null ? "no answer" : e.getMessage()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Map.of("reached", false, "error", "Interrupted");
        }
    }

    /** Reads JSON from another system's address (a connector that fetches its own data). Public addresses only, a few megabytes at most. */
    tools.jackson.databind.JsonNode fetchJson(String url, Map<String, String> headers) {
        requireAllowed(url);
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20)).header("User-Agent", "Akery-Connector").header("Accept", "application/json").GET();
        headers.forEach(b::header);
        try {
            HttpResponse<java.io.InputStream> r = http.send(b.build(), HttpResponse.BodyHandlers.ofInputStream());
            byte[] body;
            try (java.io.InputStream in = r.body()) {
                body = in.readNBytes(3 * 1024 * 1024 + 1);
            }
            if (r.statusCode() / 100 != 2) {
                throw ApiException.bad("The source answered HTTP " + r.statusCode());
            }
            if (body.length > 3 * 1024 * 1024) {
                throw ApiException.bad("The source sent more than 3 MB. Ask it for a smaller page, for example ?limit=50");
            }
            try {
                return json.readTree(body);
            } catch (RuntimeException e) {
                throw ApiException.bad("The source did not send JSON");
            }
        } catch (IOException e) {
            throw ApiException.bad("The source could not be reached from this server: " + (e.getMessage() == null ? "no answer" : e.getMessage()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ApiException.bad("Interrupted");
        }
    }

    /** Names an integration may not set, because this system sets them or the transport needs them. */
    private static final Set<String> RESERVED = Set.of("host", "content-length", "content-type", "connection", "transfer-encoding", "user-agent", "expect", "upgrade", "te", "trailer", "keep-alive", "proxy-authorization");

    /** "Name: value" on each line, checked and turned into one encrypted text. Null when there are none. */
    String encryptHeaders(String lines) {
        Map<String, String> map = parseHeaders(lines);
        return map.isEmpty() ? null : encrypt(json.writeValueAsString(map));
    }

    static Map<String, String> parseHeaders(String lines) {
        Map<String, String> out = new LinkedHashMap<>();
        if (lines == null || lines.isBlank()) {
            return out;
        }
        for (String line : lines.split("\\r?\\n")) {
            if (line.isBlank()) {
                continue;
            }
            int colon = line.indexOf(':');
            String name = colon < 0 ? "" : line.substring(0, colon).trim();
            String value = colon < 0 ? "" : line.substring(colon + 1).trim();
            if (!name.matches("[A-Za-z0-9-]{1,60}") || value.isEmpty() || value.length() > 600 || value.chars().anyMatch(c -> c < 32 || c == 127)) {
                throw ApiException.bad("Write each header as Name: value, for example Authorization: Bearer abc123");
            }
            String lower = name.toLowerCase(Locale.ROOT);
            if (RESERVED.contains(lower) || lower.startsWith("x-akery")) {
                throw ApiException.bad("The header " + name + " is set by this system and cannot be replaced");
            }
            out.put(name, value);
        }
        if (out.size() > 10) {
            throw ApiException.bad("Up to 10 headers");
        }
        return out;
    }

    Map<String, String> headers(String cipher) {
        if (cipher == null) {
            return Map.of();
        }
        Map<String, String> out = new LinkedHashMap<>();
        json.readTree(decrypt(cipher)).properties().forEach(e -> out.put(e.getKey(), e.getValue().asText()));
        return out;
    }

    /** The names only, so a screen can show which headers are set without ever showing their values. */
    List<String> headerNames(String cipher) {
        return new ArrayList<>(headers(cipher).keySet());
    }

    /**
     * What is actually sent. A webhook can fetch the record that changed (through this system's own API, with a key of its own) and reshape it with a template,
     * so the other system receives the JSON it expects, with the data in it, and does not have to call back.
     */
    private String shape(Due d) {
        if (d.fetchPath() == null && d.template() == null) {
            return d.payload();
        }
        tools.jackson.databind.node.ObjectNode source = (tools.jackson.databind.node.ObjectNode) json.readTree(d.payload());
        if (d.fetchPath() != null && d.fetchKeyCipher() != null && !d.event().equals("test.ping")) {
            String id = source.path("recordId").asText("");
            String path = d.fetchPath().replace("{recordId}", java.net.URLEncoder.encode(id, StandardCharsets.UTF_8));
            Long branch = source.hasNonNull("branchId") ? source.get("branchId").asLong() : null;
            Loopback.Answer a = loopback.call("GET", path, null, "Bearer " + decrypt(d.fetchKeyCipher()), branch, source.hasNonNull("companyId") ? source.get("companyId").asLong() : null);
            if (!a.ok()) {
                throw ApiException.bad("The record could not be fetched. " + Loopback.reason(a));
            }
            source.set("data", a.body());
        }
        if (d.template() == null) {
            return json.writeValueAsString(source);
        }
        return json.writeValueAsString(mapper.map(json.readTree(d.template()), new PayloadMapper.Scope(source, source, json.createArrayNode())));
    }

    /** Only public https addresses, so a webhook cannot be used to reach machines inside this server's network. */
    void requireAllowed(String url) {
        URI uri;
        try {
            uri = URI.create(url);
        } catch (IllegalArgumentException e) {
            throw ApiException.bad("That is not a valid address");
        }
        if (uri.getHost() == null || uri.getUserInfo() != null
                || !("https".equals(uri.getScheme()) || (allowPrivate || allowHttp) && "http".equals(uri.getScheme()))) {
            throw ApiException.bad(allowHttp ? "The address must start with https:// or http://" : "The address must start with https://");
        }
        try {
            for (InetAddress a : InetAddress.getAllByName(uri.getHost())) {
                boolean internal = a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress()
                        || a.isMulticastAddress() || a.getAddress().length == 16 && (a.getAddress()[0] & 0xfe) == 0xfc;
                if (!allowPrivate && internal) {
                    throw ApiException.bad("That address is not allowed");
                }
            }
        } catch (UnknownHostException e) {
            throw ApiException.bad("The server name cannot be found");
        }
    }

    String encrypt(String secret) {
        byte[] salt = new byte[8];
        new SecureRandom().nextBytes(salt);
        String hex = HexFormat.of().formatHex(salt);
        return hex + ":" + Encryptors.delux(key(), hex).encrypt(secret);
    }

    private String decrypt(String cipher) {
        String[] parts = cipher.split(":", 2);
        return Encryptors.delux(key(), parts[0]).decrypt(parts[1]);
    }

    private String key() {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so secrets cannot be stored");
        }
        return secretKey;
    }

    private static String sign(String secret, String body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
