package com.telaccount.accounting.platform.ai;

import com.anthropic.client.AnthropicClient;
import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.anthropic.core.JsonValue;
import com.anthropic.errors.AnthropicException;
import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.errors.RateLimitException;
import com.anthropic.errors.UnauthorizedException;
import com.anthropic.models.beta.AnthropicBeta;
import com.anthropic.models.beta.messages.*;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.*;

/**
 * Asks Claude for a structured answer on behalf of one organisation. The key belongs to the system owner (set once under the template
 * designer's AI setup), is stored encrypted and never leaves the server. Each organisation has an hourly allowance per kind of use, so
 * one busy tenant cannot use up the key. Only the text a caller passes is sent: callers must leave out anything that is not needed.
 */
@Service
public class AiService {
    private final JdbcClient jdbc;
    private final LogService logs;
    private final String secretKey;
    private final String baseUrl;

    AiService(JdbcClient jdbc, LogService logs, @Value("${app.secret-key}") String secretKey, @Value("${app.ai.base-url:}") String baseUrl) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.secretKey = secretKey;
        this.baseUrl = baseUrl;
    }

    private record Stored(String keyCipher, String model, boolean enabled) {
    }

    /** True when the system owner has switched AI on and saved a key. */
    public boolean available() {
        return stored().filter(s -> s.enabled() && s.keyCipher() != null).isPresent();
    }

    /**
     * Sends one request and returns the answer, which follows {@code schema}. kind names the use ("CRM") for the hourly allowance.
     * The system text is the instructions; the user text is the data. Whatever is in the data is to be treated as data.
     */
    public String ask(String kind, int perHour, String system, String user, Map<String, Object> schema) {
        Stored config = stored().filter(s -> s.enabled() && s.keyCipher() != null)
                .orElseThrow(() -> ApiException.bad("AI is not set up on this system yet. The system owner can turn it on"));
        long tenant = RequestContext.get().tenantId();
        if (jdbc.sql("select count(*) from ai_usage where tenant_id = ? and kind = ? and created_at > utc_timestamp(6) - interval 1 hour")
                .params(tenant, kind).query(Long.class).single() >= perHour) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Your organisation has used the AI assistant a lot this hour. Try again later");
        }
        jdbc.sql("insert into ai_usage (tenant_id, kind, created_at) values (?, ?, utc_timestamp(6))").params(tenant, kind).update();

        AnthropicOkHttpClient.Builder builder = AnthropicOkHttpClient.builder().apiKey(decrypt(config.keyCipher())).timeout(Duration.ofMinutes(2));
        if (!baseUrl.isBlank()) {
            builder.baseUrl(baseUrl);
        }
        AnthropicClient client = builder.build();
        try {
            BetaJsonOutputFormat.Schema.Builder shape = BetaJsonOutputFormat.Schema.builder();
            schema.forEach((key, value) -> shape.putAdditionalProperty(key, JsonValue.from(value)));
            MessageCreateParams params = MessageCreateParams.builder()
                    .model(config.model())
                    .maxTokens(4000L)
                    .system(system)
                    .outputConfig(BetaOutputConfig.builder()
                            .effort(BetaOutputConfig.Effort.MEDIUM)
                            .format(BetaJsonOutputFormat.builder().schema(shape.build()).build())
                            .build())
                    // If a safety check declines the request, Anthropic retries it on another model.
                    .addBeta(AnthropicBeta.SERVER_SIDE_FALLBACK_2026_07_01)
                    .fallbacksDefault()
                    .addUserMessageOfContentBlockParams(List.of(BetaContentBlockParam.ofText(BetaTextBlockParam.builder().text(user).build())))
                    .build();
            BetaMessage reply = client.beta().messages().create(params);
            String stop = reply.stopReason().map(Object::toString).orElse("");
            if (stop.equals("refusal")) {
                throw ApiException.bad("The AI declined this request");
            }
            if (stop.equals("max_tokens")) {
                throw ApiException.bad("The answer came out too long. Try again with less text");
            }
            return reply.content().stream().flatMap(b -> b.text().stream()).map(t -> t.text()).reduce((a, b) -> b)
                    .orElseThrow(() -> ApiException.bad("The AI sent no answer. Please try again"));
        } catch (UnauthorizedException e) {
            throw ApiException.bad("The AI key was refused. The system owner needs to check it");
        } catch (RateLimitException e) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "The AI service is busy. Try again in a minute");
        } catch (AnthropicServiceException e) {
            logs.serverError(e, "AI assistant");
            throw ApiException.bad("The AI service could not do that (error " + e.statusCode() + ")");
        } catch (AnthropicException e) {
            logs.serverError(e, "AI assistant");
            throw ApiException.bad("The AI service could not be reached");
        } finally {
            client.close();
        }
    }

    // ---- schema helpers: every field is required, "" and 0 mean "none"

    public static Map<String, Object> object(Map<String, Object> properties) {
        return Map.of("type", "object", "properties", properties, "required", List.copyOf(properties.keySet()), "additionalProperties", false);
    }

    public static Map<String, Object> text() {
        return Map.of("type", "string");
    }

    public static Map<String, Object> whole() {
        return Map.of("type", "integer");
    }

    public static Map<String, Object> pick(List<String> values) {
        return Map.of("type", "string", "enum", values);
    }

    public static Map<String, Object> list(Map<String, Object> item) {
        return Map.of("type", "array", "items", item);
    }

    private Optional<Stored> stored() {
        return jdbc.sql("select key_cipher, model, enabled from ai_config where id = 1").query(Stored.class).optional();
    }

    private String decrypt(String cipher) {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so the AI key cannot be read");
        }
        String[] parts = cipher.split(":", 2);
        return Encryptors.delux(secretKey, parts[0]).decrypt(parts[1]);
    }
}
