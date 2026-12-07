package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.*;
import java.util.stream.Collectors;

/** Sends one message through a provider the system owner configured. */
@Service
class PlatformMailer {
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final EmailProviderRepository providers;
    private final MailService smtp;
    private final ObjectMapper json;
    private final String secretKey;
    private final String overrideUrl;

    PlatformMailer(EmailProviderRepository providers, MailService smtp, ObjectMapper json,
                   @Value("${app.secret-key}") String secretKey, @Value("${app.mail.override-url}") String overrideUrl) {
        this.providers = providers;
        this.smtp = smtp;
        this.json = json;
        this.secretKey = secretKey;
        this.overrideUrl = overrideUrl;
    }

    Optional<EmailProvider> defaultProvider() {
        return providers.findFirstByDefaultSenderTrueAndActiveTrue();
    }

    @SuppressWarnings("unchecked")
    Map<String, String> settings(EmailProvider p) {
        return p.getSettings() == null ? new HashMap<>() : new HashMap<String, String>(json.readValue(p.getSettings(), Map.class));
    }

    @SuppressWarnings("unchecked")
    Map<String, String> secrets(EmailProvider p) {
        if (p.getSecretsCipher() == null) {
            return new HashMap<>();
        }
        String[] parts = p.getSecretsCipher().split(":", 2);
        return new HashMap<String, String>(json.readValue(Encryptors.delux(key(), parts[0]).decrypt(parts[1]), Map.class));
    }

    String encrypt(Map<String, String> secrets) {
        byte[] salt = new byte[8];
        new SecureRandom().nextBytes(salt);
        String hex = HexFormat.of().formatHex(salt);
        return hex + ":" + Encryptors.delux(key(), hex).encrypt(json.writeValueAsString(secrets));
    }

    void send(EmailProvider p, String fromName, String replyTo, String to, String subject, String text, String html) {
        ProviderType type = ProviderType.valueOf(p.getProviderType());
        Map<String, String> config = settings(p);
        config.putAll(secrets(p));
        ProviderType.Message message = new ProviderType.Message(p.getFromAddress(),
                fromName != null ? fromName : p.getFromName(), replyTo, to, subject.replaceAll("[\r\n]", " "), text, html);
        if (type.isSmtp()) {
            try {
                smtp.send(new MailService.Config(config.get("host"), Integer.parseInt(config.getOrDefault("port", "587")),
                        config.getOrDefault("security", "STARTTLS"), config.get("username"),
                        config.get("password") == null ? null : smtp.encrypt(config.get("password")),
                        message.from(), message.fromName(), false, true), List.of(to), message.subject(), text, html, replyTo);
            } catch (MailException e) {
                throw refused(String.valueOf(e.getMostSpecificCause().getMessage()));
            }
            return;
        }
        post(type == ProviderType.CUSTOM_API ? custom(config, message) : type.request(config, message));
    }

    private ProviderType.Request custom(Map<String, String> config, ProviderType.Message m) {
        String body = config.getOrDefault("body", "");
        Map<String, String> values = Map.of("to", m.to(), "from", m.from(), "fromName", Objects.toString(m.fromName(), ""),
                "subject", m.subject(), "text", m.text(), "html", m.html());
        for (var e : values.entrySet()) {
            // Quote as JSON and drop the surrounding quotes, so a message can never break out of its string.
            String quoted = json.writeValueAsString(e.getValue());
            body = body.replace("{{" + e.getKey() + "}}", quoted.substring(1, quoted.length() - 1));
        }
        String header = config.get("headerName");
        return new ProviderType.Request(config.get("url"),
                header == null || header.isBlank() ? Map.of() : Map.of(header, Objects.toString(config.get("headerValue"), "")),
                null, json.readTree(body), "application/json");
    }

    private void post(ProviderType.Request request) {
        try {
            String url = overrideUrl.isBlank() ? request.url() : overrideUrl;
            if (overrideUrl.isBlank() && !url.startsWith("https://")) {
                throw ApiException.bad("The provider address must start with https://");
            }
            String body, contentType = request.contentType();
            if (request.form() == null) {
                body = json.writeValueAsString(request.body());
            } else {
                // A random boundary, so nothing typed into a message can end a part early.
                String boundary = "part-" + UUID.randomUUID();
                body = request.form().entrySet().stream()
                        .map(e -> "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + e.getKey()
                                + "\"\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n" + e.getValue() + "\r\n")
                        .collect(Collectors.joining()) + "--" + boundary + "--\r\n";
                contentType += "; boundary=" + boundary;
            }
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20))
                    .header("Content-Type", contentType).POST(HttpRequest.BodyPublishers.ofString(body));
            request.headers().forEach(builder::header);
            HttpResponse<String> response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 300) {
                throw refused(response.statusCode() + " " + response.body());
            }
        } catch (IOException e) {
            throw refused("it could not be reached");
        } catch (IllegalArgumentException e) {
            throw refused("the address or a header is invalid");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw refused("the request was interrupted");
        }
    }

    private static ApiException refused(String why) {
        return ApiException.bad("The email provider refused: " + (why.length() > 250 ? why.substring(0, 250) : why));
    }

    private String key() {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so provider keys cannot be stored");
        }
        return secretKey;
    }

    /** A simple branded message body. */
    static String html(String heading, String paragraphs) {
        return "<div style=\"font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#1f2937\">"
                + "<h2 style=\"color:#0b2a66;border-bottom:3px solid #e9ab1f;padding-bottom:8px\">" + escape(heading) + "</h2>"
                + paragraphs + "</div>";
    }

    static String escape(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }
}
