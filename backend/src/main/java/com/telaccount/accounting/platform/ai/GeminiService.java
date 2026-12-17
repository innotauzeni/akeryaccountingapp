package com.telaccount.accounting.platform.ai;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.security.crypto.keygen.KeyGenerators;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;

/**
 * Asks Google Gemini for an answer that follows a schema. The key belongs to the system owner: saved on the Setup Assistant screen
 * (encrypted) or given to the server as app.gemini.api-key. Only the text a caller passes is sent, so callers leave out personal data.
 */
@Service
public class GeminiService {
    private static final String DEFAULT_MODEL = "gemini-flash-latest";

    private final JdbcClient jdbc;
    private final LogService logs;
    private final JsonMapper json;
    private final String secretKey;
    private final String propertyKey;
    private final String baseUrl;

    GeminiService(JdbcClient jdbc, LogService logs, JsonMapper json, @Value("${app.secret-key}") String secretKey,
                  @Value("${app.gemini.api-key:}") String propertyKey,
                  @Value("${app.gemini.base-url:https://generativelanguage.googleapis.com}") String baseUrl) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.json = json;
        this.secretKey = secretKey;
        this.propertyKey = propertyKey;
        this.baseUrl = baseUrl;
    }

    private record Stored(String cipher, String model) {
    }

    private Optional<Stored> stored() {
        return jdbc.sql("select gemini_key_cipher cipher, gemini_model model from ai_config where id = 1").query(Stored.class).optional();
    }

    public boolean available() {
        return !propertyKey.isBlank() || stored().filter(s -> s.cipher() != null).isPresent();
    }

    public String model() {
        return stored().map(Stored::model).filter(m -> m != null && !m.isBlank()).orElse(DEFAULT_MODEL);
    }

    /** An empty key keeps the one already saved. */
    public void save(String apiKey, String model) {
        String cipher = null;
        if (apiKey != null && !apiKey.isBlank()) {
            if (secretKey.length() < 24) {
                throw ApiException.bad("Set APP_SECRET_KEY (24 characters or more) on the server before saving a key");
            }
            String salt = KeyGenerators.string().generateKey();
            cipher = salt + ":" + Encryptors.delux(secretKey, salt).encrypt(apiKey.trim());
        }
        jdbc.sql("insert into ai_config (id, model, enabled, gemini_key_cipher, gemini_model) values (1, 'claude-opus-5-5', false, ?, ?) "
                        + "on duplicate key update gemini_key_cipher = coalesce(values(gemini_key_cipher), gemini_key_cipher), gemini_model = coalesce(values(gemini_model), gemini_model)")
                .params(Arrays.asList(cipher, model == null || model.isBlank() ? null : model)).update();
        logs.audit("UPDATE", "AiConfig", 1L, null, Map.of("provider", "gemini", "model", model == null ? "" : model));
    }

    public String ask(String kind, int perHour, String system, String user, Map<String, Object> schema) {
        long tenant = RequestContext.get().tenantId();
        if (jdbc.sql("select count(*) from ai_usage where tenant_id = ? and kind = ? and created_at > utc_timestamp(6) - interval 1 hour")
                .params(tenant, kind).query(Long.class).single() >= perHour) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Your organisation has used the AI assistant a lot this hour. Try again later");
        }
        jdbc.sql("insert into ai_usage (tenant_id, kind, created_at) values (?, ?, utc_timestamp(6))").params(tenant, kind).update();
        return send(system, user, schema);
    }

    private String send(String system, String user, Map<String, Object> schema) {
        String key = stored().map(Stored::cipher).filter(Objects::nonNull).map(this::decrypt).orElse(propertyKey);
        if (key.isBlank()) {
            throw ApiException.bad("Gemini is not set up on this system");
        }
        Map<String, Object> body = Map.of(
                "systemInstruction", Map.of("parts", List.of(Map.of("text", system))),
                "contents", List.of(Map.of("role", "user", "parts", List.of(Map.of("text", user)))),
                "generationConfig", Map.of("responseMimeType", "application/json", "responseSchema", schema));
        try (HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build()) {
            HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/v1beta/models/" + model() + ":generateContent"))
                    .timeout(Duration.ofSeconds(90)).header("Content-Type", "application/json").header("x-goog-api-key", key)
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build();
            HttpResponse<String> reply = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (reply.statusCode() == 429) {
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "The AI service is busy. Try again in a minute");
            }
            if (reply.statusCode() != 200) {
                throw ApiException.bad("The AI service could not do that (error " + reply.statusCode() + "). The system owner should check the key and model");
            }
            JsonNode text = json.readTree(reply.body()).path("candidates").path(0).path("content").path("parts").path(0).path("text");
            if (text.asString("").isBlank()) {
                throw ApiException.bad("The AI sent no answer. Please try again");
            }
            return text.asString("");
        } catch (ApiException e) {
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw ApiException.bad("The AI service could not be reached");
        } catch (Exception e) {
            logs.serverError(e, "Gemini");
            throw ApiException.bad("The AI service could not be reached");
        }
    }

    /**
     * For a visitor who has no organisation yet (the sign-up page). Counted against the platform itself, with one ceiling for
     * everyone, so strangers cannot run up the owner's bill.
     */
    public String askPublic(int perHour, String system, String user, Map<String, Object> schema) {
        long platform = jdbc.sql("select coalesce(min(id), 0) from tenant where platform").query(Long.class).single();
        if (jdbc.sql("select count(*) from ai_usage where tenant_id = ? and kind = 'SIGNUP' and created_at > utc_timestamp(6) - interval 1 hour").param(platform).query(Long.class).single() >= perHour) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "The assistant is busy");
        }
        jdbc.sql("insert into ai_usage (tenant_id, kind, created_at) values (?, 'SIGNUP', utc_timestamp(6))").param(platform).update();
        return send(system, user, schema);
    }

    private String decrypt(String cipher) {
        String[] parts = cipher.split(":", 2);
        return Encryptors.delux(secretKey, parts[0]).decrypt(parts[1]);
    }
}
