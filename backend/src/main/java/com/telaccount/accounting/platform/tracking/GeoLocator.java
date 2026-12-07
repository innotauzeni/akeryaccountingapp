package com.telaccount.accounting.platform.tracking;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.InetAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Arrays;

/** Town and internet provider of a public IP address, looked up after sign-in without making anyone wait. */
@Component
class GeoLocator {
    private static final Logger log = LoggerFactory.getLogger(GeoLocator.class);
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final JdbcClient jdbc;
    private final ObjectMapper json;
    private final boolean enabled;
    private final String url;

    GeoLocator(JdbcClient jdbc, ObjectMapper json, @Value("${app.geoip.enabled}") boolean enabled,
               @Value("${app.geoip.url}") String url) {
        this.jdbc = jdbc;
        this.json = json;
        this.enabled = enabled;
        this.url = url;
    }

    static boolean isPublic(String ip) {
        try {
            if (ip == null || !ip.matches("[0-9a-fA-F.:]+")) {
                return false;
            }
            InetAddress a = InetAddress.getByName(ip);
            byte first = a.getAddress()[0];
            boolean uniqueLocal = a.getAddress().length == 16 && (first & 0xfe) == 0xfc;
            return !(a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress() || uniqueLocal);
        } catch (Exception e) {
            return false;
        }
    }

    @Async
    public void locate(Long loginId, String ip) {
        if (!enabled || !isPublic(ip)) {
            return;
        }
        try {
            HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(url.replace("{ip}", ip)))
                    .timeout(Duration.ofSeconds(4)).build(), HttpResponse.BodyHandlers.ofString());
            JsonNode body = json.readTree(res.body());
            if (res.statusCode() != 200 || !body.path("success").asBoolean(true)) {
                return;
            }
            String city = text(body, "city"), country = text(body, "country");
            // The browser's own position, when shared, is more exact than the provider's.
            jdbc.sql("""
                            update login_history set city = ?, region = ?, country = ?, isp = ?,
                              latitude = if(location_source = 'browser', latitude, ?),
                              longitude = if(location_source = 'browser', longitude, ?),
                              location_source = coalesce(location_source, 'ip') where id = ?""")
                    .params(Arrays.asList(city, text(body, "region"), country, text(body.path("connection"), "isp"),
                            body.path("latitude").isNumber() ? body.path("latitude").decimalValue() : null,
                            body.path("longitude").isNumber() ? body.path("longitude").decimalValue() : null, loginId))
                    .update();
            jdbc.sql("""
                            update login_history l set new_location = true where l.id = ? and l.user_id is not null
                              and exists (select 1 from (select * from login_history) e where e.user_id = l.user_id and e.id < l.id and e.country is not null)
                              and not exists (select 1 from (select * from login_history) e where e.user_id = l.user_id and e.id < l.id
                                and e.country <=> l.country and e.city <=> l.city)""")
                    .param(loginId).update();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (Exception e) {
            log.warn("Location of a sign-in could not be looked up: {}", e.getMessage());
        }
    }

    private static String text(JsonNode node, String field) {
        String value = node.path(field).asText("");
        return value.isBlank() ? null : value.length() > 80 ? value.substring(0, 80) : value;
    }
}
