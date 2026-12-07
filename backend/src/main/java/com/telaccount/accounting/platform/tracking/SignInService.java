package com.telaccount.accounting.platform.tracking;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LoginHistory;
import com.telaccount.accounting.platform.logging.LoginHistoryRepository;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.*;

/** Writes the sign-in record and keeps it up to date while the user works. */
@Service
public class SignInService {
    private static final List<String> DETAILS = List.of("screen", "window", "timezone", "language", "platform",
            "processors", "memory", "touch", "connection", "model", "platformVersion");

    private final LoginHistoryRepository logins;
    private final GeoLocator geo;
    private final JdbcClient jdbc;
    private final ObjectMapper json;

    SignInService(LoginHistoryRepository logins, GeoLocator geo, JdbcClient jdbc, ObjectMapper json) {
        this.logins = logins;
        this.geo = geo;
        this.jdbc = jdbc;
        this.json = json;
    }

    /** The caller has set the request context to the user's tenant (or none, for an unknown name). */
    public void record(String result, String identifier, Long sessionId, String forwardedFor) {
        RequestContext c = RequestContext.get();
        LoginHistory row = new LoginHistory(c, result);
        row.session(sessionId);
        row.setIdentifier(cut(identifier, 190));
        row.setForwardedFor(cut(forwardedFor, 255));
        DeviceParser.Device device = DeviceParser.parse(c.client().userAgent(), null, null, null);
        row.setDeviceType(device.type());
        row.setDeviceModel(device.model());
        row.setBrowser(device.browser());
        row.setOs(device.os());
        row.setLocationSource(c.client().latitude() == null ? null : "browser");
        if (result.equals("SUCCESS")) {
            row.setLastActivityAt(Instant.now());
            if (c.userId() != null && c.client().deviceId() != null) {
                boolean used = jdbc.sql("select exists(select 1 from login_history where user_id = ? and event = 'SUCCESS')")
                        .param(c.userId()).query(Boolean.class).single();
                row.setNewDevice(used && !jdbc.sql("select exists(select 1 from login_history where user_id = ? and event = 'SUCCESS' and device_id = ?)")
                        .params(c.userId(), c.client().deviceId()).query(Boolean.class).single());
            }
        }
        logins.saveAndFlush(row);
        geo.locate(row.getId(), c.client().ip());
    }

    /** reason: signout or idle. */
    public void end(Long sessionId, String reason) {
        jdbc.sql("update login_history set logout_at = utc_timestamp(6), logout_reason = ? where session_id = ? and logout_at is null")
                .params(reason, sessionId).update();
    }

    /**
     * Heartbeat from the screen: keeps the sign-in fresh, adds active time to the page being viewed, and stores the
     * device details the first time they arrive.
     */
    public void ping(String route, String title, boolean counting, Map<String, Object> device) {
        RequestContext c = RequestContext.get();
        jdbc.sql("update login_history set last_activity_at = utc_timestamp(6) where session_id = ?")
                .param(c.sessionId()).update();
        if (device != null) {
            describe(c, device);
        }
        record Last(Long id, String route, long age) {
        }
        Last last = jdbc.sql("""
                        select id, route, timestampdiff(second, coalesce(last_seen_at, created_at), utc_timestamp(6)) age
                        from page_visit_log where session_id = ? order by id desc limit 1""")
                .param(c.sessionId()).query(Last.class).optional().orElse(null);
        String path = cut(route, 250);
        if (last != null) {
            // Time since the last heartbeat belongs to the page that was open then, capped to ignore sleeping tabs.
            long seconds = counting ? Math.clamp(last.age(), 0, 90) : 0;
            boolean same = last.route().equals(path) && last.age() < 180;
            jdbc.sql("update page_visit_log set active_seconds = active_seconds + ?, last_seen_at = utc_timestamp(6) where id = ?")
                    .params(seconds, last.id()).update();
            if (same) {
                return;
            }
        }
        jdbc.sql("""
                        insert into page_visit_log (tenant_id, company_id, branch_id, user_id, user_email, route, title, session_id,
                          ip_address, device_id, user_agent, created_at, last_seen_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6), utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), c.userId(), c.actor(), path, cut(title, 190),
                        c.sessionId(), c.client().ip(), c.client().deviceId(), c.client().userAgent()))
                .update();
    }

    private void describe(RequestContext c, Map<String, Object> sent) {
        Map<String, Object> details = new LinkedHashMap<>();
        for (String key : DETAILS) {
            Object value = sent.get(key);
            if (value != null && !value.toString().isBlank()) {
                details.put(key, cut(value.toString(), 80));
            }
        }
        DeviceParser.Device device = DeviceParser.parse(c.client().userAgent(), (String) details.get("model"),
                (String) details.get("platform"), (String) details.get("platformVersion"));
        // The window size changes; the rest identifies the machine.
        String stable = c.client().userAgent() + details.entrySet().stream()
                .filter(e -> !e.getKey().equals("window") && !e.getKey().equals("connection")).map(Object::toString).toList();
        jdbc.sql("""
                        update login_history set device_details = ?, fingerprint = ?, os = ?, device_model = ?
                        where session_id = ? and device_details is null""")
                .params(Arrays.asList(json.writeValueAsString(details), sha256(stable), device.os(), device.model(), c.sessionId()))
                .update();
    }

    private static String sha256(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
