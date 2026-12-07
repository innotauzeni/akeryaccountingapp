package com.telaccount.accounting.fiscal;

import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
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
 * HTTPS calls to FiscalHub. The address is platform configuration, never typed by a subscriber,
 * so nobody can point the server at an internal address.
 */
@Component
class FiscalHubClient {
    record Answer(int status, JsonNode body) {
        boolean ok() {
            return status >= 200 && status < 300;
        }
    }

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final ObjectMapper json;
    private final String baseUrl;

    FiscalHubClient(ObjectMapper json, @Value("${app.fiscal.base-url}") String baseUrl) {
        this.json = json;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
    }

    Answer get(String token, String path) {
        return send(token, HttpRequest.newBuilder(URI.create(baseUrl + path)).GET());
    }

    Answer post(String token, String path, Object body) {
        return send(token, HttpRequest.newBuilder(URI.create(baseUrl + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))));
    }

    byte[] pdf(String token, String path) {
        try {
            HttpResponse<byte[]> res = http.send(HttpRequest.newBuilder(URI.create(baseUrl + path))
                    .header("Authorization", "Bearer " + token).timeout(Duration.ofSeconds(30)).build(),
                    HttpResponse.BodyHandlers.ofByteArray());
            if (res.statusCode() != 200) {
                throw ApiException.bad("FiscalHub could not produce the invoice (" + res.statusCode() + ")");
            }
            return res.body();
        } catch (IOException e) {
            throw unreachable();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unreachable();
        }
    }

    private Answer send(String token, HttpRequest.Builder request) {
        try {
            HttpResponse<String> res = http.send(request.header("Authorization", "Bearer " + token)
                    .timeout(Duration.ofSeconds(30)).build(), HttpResponse.BodyHandlers.ofString());
            JsonNode body;
            try {
                body = res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
            } catch (RuntimeException notJson) {
                body = json.createObjectNode();
            }
            return new Answer(res.statusCode(), body);
        } catch (IOException e) {
            throw unreachable();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unreachable();
        }
    }

    private static ApiException unreachable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                "FiscalHub cannot be reached. Try again: the same sale is never fiscalised twice");
    }
}
