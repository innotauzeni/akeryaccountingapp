package com.telaccount.accounting.integration;

import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/**
 * Calls this system's own API from the inside, as the person or key that asked. A connector uses it, so everything it does goes through the same
 * checks, permissions, audit trail and numbering as a person at a screen, and nothing about those rules is repeated here.
 */
@Component
public class Loopback {
    public record Answer(int status, JsonNode body, String raw) {
        public boolean ok() {
            return status >= 200 && status < 300;
        }
    }

    private final Environment env;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).followRedirects(HttpClient.Redirect.NEVER).build();

    Loopback(Environment env, ObjectMapper json) {
        this.env = env;
        this.json = json;
    }

    /** Only this system's own API, and never the connector doors themselves, so a connector cannot call itself. */
    static void requireOwnApi(String path) {
        if (!path.startsWith("/api/") || path.contains("..") || path.contains("//") || path.contains("\\") || path.contains("@")
                || path.startsWith("/api/inbound") || path.startsWith("/api/connectors") || path.startsWith("/api/public/")) {
            throw ApiException.bad("A step can only call this system's own API, for example /api/customers. \"" + path + "\" is not allowed");
        }
    }

    public Answer call(String method, String path, JsonNode body, String authorization, Long branchId, Long companyId) {
        requireOwnApi(path);
        String port = env.getProperty("local.server.port", env.getProperty("server.port", "8080"));
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).timeout(Duration.ofSeconds(30))
                .header("Authorization", authorization).header("Accept", "application/json").header("User-Agent", "Akery-Connector");
        // a person signed in is placed in a company and a branch by these two headers; without them a document would be made "for all branches"
        if (companyId != null) {
            b.header("X-Company-Id", String.valueOf(companyId));
        }
        if (branchId != null) {
            b.header("X-Branch-Id", String.valueOf(branchId));
        }
        String m = method.toUpperCase(java.util.Locale.ROOT);
        if (!java.util.Set.of("GET", "POST", "PUT", "PATCH", "DELETE").contains(m)) {
            throw ApiException.bad("A step's method must be GET, POST, PUT, PATCH or DELETE");
        }
        if (body != null && !m.equals("GET") && !m.equals("DELETE")) {
            b.header("Content-Type", "application/json").method(m, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        } else {
            b.method(m, HttpRequest.BodyPublishers.noBody());
        }
        try {
            HttpResponse<String> r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            JsonNode parsed = null;
            try {
                parsed = r.body() == null || r.body().isBlank() ? null : json.readTree(r.body());
            } catch (RuntimeException e) {
                // not JSON: the text is kept
            }
            return new Answer(r.statusCode(), parsed, r.body());
        } catch (IOException e) {
            throw ApiException.bad("The call to " + path + " could not be made: " + e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ApiException.bad("The call was interrupted");
        }
    }

    /** What a failed call said, in a line a person can read. */
    public static String reason(Answer a) {
        if (a.body() != null && a.body().isObject()) {
            String detail = a.body().has("detail") ? a.body().get("detail").asText() : a.body().has("message") ? a.body().get("message").asText() : null;
            if (detail != null) {
                return "HTTP " + a.status() + ": " + detail;
            }
        }
        String raw = a.raw() == null ? "" : a.raw();
        return "HTTP " + a.status() + (raw.isBlank() ? "" : ": " + (raw.length() > 200 ? raw.substring(0, 200) : raw));
    }
}
