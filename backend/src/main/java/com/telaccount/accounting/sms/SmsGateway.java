package com.telaccount.accounting.sms;

import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Talks to the SMS gateways. One message at a time: it builds the request each gateway expects, reads the answer, and says
 * plainly why a message was refused. A gateway that answers 200 with a failure inside (eSolutions does) is treated as a failure.
 */
@Service
public class SmsGateway {
    public record Provider(long id, String name, SmsProviderType type, String sender, Map<String, String> config) {
    }

    public record Sent(String reference, String status) {
    }

    /** The gateway said no, or could not be reached. The message is safe to show to the person sending. */
    public static class Refused extends RuntimeException {
        Refused(String message) {
            super(message);
        }
    }

    private record Reply(int status, String body) {
    }

    private static final String ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final JdbcClient jdbc;
    private final ObjectMapper json;
    private final String secretKey;
    private final String override;

    SmsGateway(JdbcClient jdbc, ObjectMapper json, @Value("${app.secret-key}") String secretKey, @Value("${app.sms.override-url:}") String override) {
        this.jdbc = jdbc;
        this.json = json;
        this.secretKey = secretKey;
        this.override = override == null ? "" : override.trim().replaceAll("/+$", "");
    }

    // ---- providers and their stored keys

    public Provider provider(long id) {
        var row = jdbc.sql("select name, provider_type, sender_id, settings, secrets_cipher from sms_provider where id = ?").param(id)
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        Map<String, String> config = new HashMap<>(settingsOf((String) row.get("settings")));
        config.putAll(secretsOf((String) row.get("secrets_cipher")));
        return new Provider(id, (String) row.get("name"), SmsProviderType.valueOf((String) row.get("provider_type")), (String) row.get("sender_id"), config);
    }

    @SuppressWarnings("unchecked")
    public Map<String, String> settingsOf(String text) {
        return text == null || text.isBlank() ? new HashMap<>() : new HashMap<String, String>(json.readValue(text, Map.class));
    }

    @SuppressWarnings("unchecked")
    public Map<String, String> secretsOf(String cipher) {
        if (cipher == null) {
            return new HashMap<>();
        }
        String[] parts = cipher.split(":", 2);
        return new HashMap<String, String>(json.readValue(Encryptors.delux(key(), parts[0]).decrypt(parts[1]), Map.class));
    }

    public String encrypt(Map<String, String> secrets) {
        byte[] salt = new byte[8];
        new SecureRandom().nextBytes(salt);
        String hex = HexFormat.of().formatHex(salt);
        return hex + ":" + Encryptors.delux(key(), hex).encrypt(json.writeValueAsString(secrets));
    }

    private String key() {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so gateway keys cannot be stored");
        }
        return secretKey;
    }

    // ---- sending

    /** digits is the number without a plus sign, in international form (263771234567). */
    public Sent send(Provider p, String digits, String text, String sender) {
        String from = sender == null || sender.isBlank() ? p.sender() : sender;
        return switch (p.type()) {
            case ESOLUTIONS -> eSolutions(p, digits, text, from);
            case NHUME -> nhume(p, digits, text, from);
            case TWILIO -> twilio(p, digits, text, from);
            case AFRICASTALKING -> africasTalking(p, digits, text, from);
            case CUSTOM_API -> custom(p, digits, text, from);
        };
    }

    private Sent eSolutions(Provider p, String to, String text, String from) {
        String reference = random(10);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("originator", from == null ? "" : from);
        body.put("destination", to);
        body.put("messageText", text);
        body.put("messageReference", reference);
        body.put("messageDate", LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss")));
        body.put("messageValidity", "03:00");
        // Left blank so the message goes at once: any value here would schedule it.
        body.put("sendDateTime", "");
        Reply r = call("POST", base(p) + "/single", Map.of("Authorization", basic(p.config().get("username"), p.config().get("password")), "Accept", "application/json"),
                json.writeValueAsString(body), "application/json");
        JsonNode j = parse(r.body());
        // eSolutions answers 200 for business failures (bad credentials, no credit) with status FAILED and a narrative.
        if (r.status() >= 300 || "FAILED".equalsIgnoreCase(j.path("status").asText(""))) {
            String why = j.path("narrative").asText("");
            throw new Refused("eSolutions: " + (why.isBlank() ? "HTTP " + r.status() + " " + shorten(r.body()) : why));
        }
        return new Sent(reference, "SENT");
    }

    private Sent nhume(Provider p, String to, String text, String from) {
        Map<String, Object> body = new LinkedHashMap<>();
        if (from != null && !from.isBlank()) {
            body.put("from", from);
        }
        body.put("to", to);
        body.put("message", text);
        Reply r = call("POST", base(p) + "/sms/send", Map.of("Authorization", "Bearer " + p.config().get("apiKey"), "Accept", "application/json"),
                json.writeValueAsString(body), "application/json");
        if (r.status() >= 300) {
            throw new Refused("Nhume: " + shorten(r.body()));
        }
        return new Sent(parse(r.body()).path("data").path("id").asText(""), "SENT");
    }

    private Sent twilio(Provider p, String to, String text, String from) {
        String service = p.config().getOrDefault("messagingServiceSid", "");
        if (service.isBlank() && (from == null || from.isBlank())) {
            throw new Refused("Twilio needs a sender number or a messaging service");
        }
        String form = "To=" + enc("+" + to) + "&" + (service.isBlank() ? "From=" + enc(from) : "MessagingServiceSid=" + enc(service)) + "&Body=" + enc(text);
        String sid = p.config().get("accountSid");
        Reply r = call("POST", "https://api.twilio.com/2010-04-01/Accounts/" + enc(sid) + "/Messages.json",
                Map.of("Authorization", basic(sid, p.config().get("authToken")), "Accept", "application/json"), form, "application/x-www-form-urlencoded");
        JsonNode j = parse(r.body());
        if (r.status() >= 300) {
            String why = j.path("message").asText("");
            throw new Refused("Twilio: " + (why.isBlank() ? "HTTP " + r.status() + " " + shorten(r.body()) : why));
        }
        return new Sent(j.path("sid").asText(""), "SENT");
    }

    private Sent africasTalking(Provider p, String to, String text, String from) {
        String host = "sandbox".equals(p.config().get("environment")) ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com";
        String form = "username=" + enc(p.config().get("username")) + "&to=" + enc("+" + to) + "&message=" + enc(text) + (from == null || from.isBlank() ? "" : "&from=" + enc(from));
        Reply r = call("POST", host + "/version1/messaging", Map.of("apiKey", Objects.toString(p.config().get("apiKey"), ""), "Accept", "application/json"),
                form, "application/x-www-form-urlencoded");
        JsonNode data = parse(r.body()).path("SMSMessageData"), recipient = data.path("Recipients").path(0);
        int code = recipient.path("statusCode").asInt(-1);
        // 100 processed, 101 sent, 102 queued. Anything else is a refusal with its own wording.
        if (r.status() >= 300 || code != 100 && code != 101 && code != 102) {
            String why = recipient.path("status").asText("");
            throw new Refused("Africa's Talking: " + (why.isBlank() ? data.path("Message").asText(shorten(r.body())) : why));
        }
        return new Sent(recipient.path("messageId").asText(""), "SENT");
    }

    private Sent custom(Provider p, String to, String text, String from) {
        String reference = random(12), type = "FORM".equals(p.config().get("contentType")) ? "application/x-www-form-urlencoded" : "application/json";
        Map<String, String> values = Map.of("to", to, "toPlus", "+" + to, "from", from == null ? "" : from, "text", text, "reference", reference);
        String body = p.config().getOrDefault("body", "");
        for (var e : values.entrySet()) {
            String safe;
            if (type.equals("application/json")) {
                // Quoted as JSON and the outer quotes dropped, so a message can never break out of its string.
                String quoted = json.writeValueAsString(e.getValue());
                safe = quoted.substring(1, quoted.length() - 1);
            } else {
                safe = enc(e.getValue());
            }
            body = body.replace("{{" + e.getKey() + "}}", safe);
        }
        String header = p.config().get("headerName");
        Reply r = call("POST", p.config().get("url"), header == null || header.isBlank() ? Map.of() : Map.of(header, Objects.toString(p.config().get("headerValue"), "")), body, type);
        String needed = p.config().getOrDefault("successContains", "");
        if (r.status() >= 300 || !needed.isBlank() && !r.body().toLowerCase(Locale.ROOT).contains(needed.toLowerCase(Locale.ROOT))) {
            throw new Refused("The gateway refused: " + r.status() + " " + shorten(r.body()));
        }
        return new Sent(reference, "SENT");
    }

    // ---- delivery status and balance, where the gateway offers them

    /** DELIVERED, FAILED or SENT; null when the gateway cannot say. */
    public String status(Provider p, String reference) {
        if (reference == null || reference.isBlank()) {
            return null;
        }
        try {
            switch (p.type()) {
                case ESOLUTIONS -> {
                    Reply r = call("GET", base(p) + "/single/" + enc(reference), Map.of("Authorization", basic(p.config().get("username"), p.config().get("password")), "Accept", "application/json"), null, null);
                    return r.status() >= 300 ? null : mapStatus(parse(r.body()).path("status").asText(""));
                }
                case NHUME -> {
                    Reply r = call("GET", base(p) + "/sms/messages/" + enc(reference), Map.of("Authorization", "Bearer " + p.config().get("apiKey"), "Accept", "application/json"), null, null);
                    return r.status() >= 300 ? null : mapStatus(parse(r.body()).path("data").path("status").asText(""));
                }
                case TWILIO -> {
                    String sid = p.config().get("accountSid");
                    Reply r = call("GET", "https://api.twilio.com/2010-04-01/Accounts/" + enc(sid) + "/Messages/" + enc(reference) + ".json",
                            Map.of("Authorization", basic(sid, p.config().get("authToken")), "Accept", "application/json"), null, null);
                    return r.status() >= 300 ? null : mapStatus(parse(r.body()).path("status").asText(""));
                }
                default -> {
                    return null;
                }
            }
        } catch (Refused e) {
            return null;
        }
    }

    /** What the gateway says is left on the account, for the owner's test screen. Null when it does not say. */
    public String balance(Provider p) {
        try {
            switch (p.type()) {
                case NHUME -> {
                    Reply r = call("GET", base(p) + "/sms/balance", Map.of("Authorization", "Bearer " + p.config().get("apiKey"), "Accept", "application/json"), null, null);
                    return r.status() >= 300 ? null : parse(r.body()).path("data").path("balance").asText("") + " SMS credits";
                }
                case TWILIO -> {
                    String sid = p.config().get("accountSid");
                    Reply r = call("GET", "https://api.twilio.com/2010-04-01/Accounts/" + enc(sid) + "/Balance.json", Map.of("Authorization", basic(sid, p.config().get("authToken")), "Accept", "application/json"), null, null);
                    JsonNode j = parse(r.body());
                    return r.status() >= 300 ? null : j.path("balance").asText("") + " " + j.path("currency").asText("");
                }
                case AFRICASTALKING -> {
                    String host = "sandbox".equals(p.config().get("environment")) ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com";
                    Reply r = call("GET", host + "/version1/user?username=" + enc(p.config().get("username")), Map.of("apiKey", Objects.toString(p.config().get("apiKey"), ""), "Accept", "application/json"), null, null);
                    return r.status() >= 300 ? null : parse(r.body()).path("UserData").path("balance").asText(null);
                }
                default -> {
                    return null;
                }
            }
        } catch (Refused e) {
            return null;
        }
    }

    static String mapStatus(String raw) {
        String s = raw == null ? "" : raw.toUpperCase(Locale.ROOT);
        if (s.contains("UNDELIV") || s.contains("FAIL") || s.contains("REJECT") || s.contains("EXPIRE")) {
            return "FAILED";
        }
        return s.contains("DELIVER") ? "DELIVERED" : "SENT";
    }

    // ---- plumbing

    private String base(Provider p) {
        String b = Objects.toString(p.config().get("baseUrl"), "").trim().replaceAll("/+$", "");
        if (b.isBlank()) {
            throw new Refused("The gateway address is not set");
        }
        return b;
    }

    /** With a test address set, only the host changes: the path the gateway would see stays the same. */
    private String target(String url) {
        if (override.isBlank()) {
            if (url == null || !url.startsWith("https://")) {
                throw new Refused("The gateway address must start with https://");
            }
            return url;
        }
        URI original = URI.create(url);
        return override + original.getRawPath() + (original.getRawQuery() == null ? "" : "?" + original.getRawQuery());
    }

    private Reply call(String method, String url, Map<String, String> headers, String body, String contentType) {
        try {
            HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(target(url))).timeout(Duration.ofSeconds(20));
            headers.forEach(b::header);
            if ("POST".equals(method)) {
                b.header("Content-Type", contentType).POST(HttpRequest.BodyPublishers.ofString(body == null ? "" : body));
            } else {
                b.GET();
            }
            HttpResponse<String> r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            return new Reply(r.statusCode(), r.body());
        } catch (IOException e) {
            throw new Refused("the gateway could not be reached");
        } catch (IllegalArgumentException e) {
            throw new Refused("the gateway address or a header is invalid");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Refused("the request was interrupted");
        }
    }

    private JsonNode parse(String text) {
        try {
            return json.readTree(text == null || text.isBlank() ? "{}" : text);
        } catch (RuntimeException e) {
            return json.createObjectNode();
        }
    }

    private static String basic(String user, String password) {
        return "Basic " + Base64.getEncoder().encodeToString((Objects.toString(user, "") + ":" + Objects.toString(password, "")).getBytes(StandardCharsets.UTF_8));
    }

    private static String enc(String s) {
        return URLEncoder.encode(Objects.toString(s, ""), StandardCharsets.UTF_8);
    }

    private static String shorten(String s) {
        String t = Objects.toString(s, "").replaceAll("\\s+", " ").trim();
        return t.length() > 200 ? t.substring(0, 200) : t;
    }

    private static String random(int n) {
        SecureRandom r = new SecureRandom();
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < n; i++) {
            out.append(ALPHABET.charAt(r.nextInt(ALPHABET.length())));
        }
        return out.toString();
    }
}
