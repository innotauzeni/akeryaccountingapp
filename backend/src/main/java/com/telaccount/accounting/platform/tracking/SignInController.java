package com.telaccount.accounting.platform.tracking;

import com.telaccount.accounting.identity.application.SecurityAdminService;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.*;
import java.time.format.DateTimeParseException;
import java.util.*;

/**
 * Sign-in history: list, details, patterns, usage and the heartbeat. A company sees the people who work in it;
 * the system owner, at home in the platform, sees everyone.
 */
@RestController
@RequestMapping("/api")
class SignInController {
    record Row(Long id, Instant signedIn, String name, String email, String result, long duration, String device,
               String ip, String location, boolean newDevice, boolean newPlace, boolean current, boolean canEnd, Long sessionId) {
    }

    record Detail(Row signIn, String typed, Instant lastActivity, Instant signedOut, String forwardedFor, String isp,
                  BigDecimal latitude, BigDecimal longitude, Integer accuracy, String locationSource, String deviceId,
                  String fingerprint, String userAgent, Map<String, Object> device, List<Screen> screens, List<Change> changes) {
    }

    record Screen(Instant opened, String title, String address, int activeSeconds) {
    }

    record Change(Instant at, String action, String record, String details) {
    }

    record Pattern(String name, String email, long successes, long failures, long devices, long addresses, long places,
                   long newDevices, long newPlaces, long seconds, Instant last) {
    }

    record Usage(String label, long count, long users, long seconds) {
    }

    record Ping(@NotBlank @Size(max = 500) String route, String title, boolean counting, Map<String, Object> device) {
    }

    private static final String ACTIVE_SECONDS =
            "if(l.event = 'SUCCESS', greatest(0, timestampdiff(second, l.created_at, coalesce(l.logout_at, l.last_activity_at, l.created_at))), 0)";

    private final JdbcClient jdbc;
    private final SignInService signIns;
    private final LogService logs;
    private final ObjectMapper json;
    private final int idleMinutes;
    private final SecurityAdminService security;

    SignInController(JdbcClient jdbc, SignInService signIns, LogService logs, ObjectMapper json,
                     @Value("${app.idle-minutes}") int idleMinutes, SecurityAdminService security) {
        this.security = security;
        this.jdbc = jdbc;
        this.signIns = signIns;
        this.logs = logs;
        this.json = json;
        this.idleMinutes = idleMinutes;
    }

    @PostMapping("/activity/ping")
    void ping(@Valid @RequestBody Ping body) {
        signIns.ping(body.route(), body.title(), body.counting(), body.device());
    }

    @PostMapping("/activity/idle")
    void idle() {
        signIns.end(RequestContext.get().sessionId(), "idle");
        jdbc.sql("update user_session set revoked = true where id = ?").param(RequestContext.get().sessionId()).update();
    }

    @GetMapping("/logins")
    @PreAuthorize("hasAuthority('LOG.LOGIN.VIEW')")
    PageResult<Row> list(@RequestParam Map<String, String> params) {
        Filter f = filter(params);
        int size = Math.clamp(number(params.get("size"), 20), 1, 200);
        long offset = (long) Math.max(number(params.get("page"), 0), 0) * size;
        long total = jdbc.sql("select count(*) from login_history l" + f.where()).params(f.values()).query(Long.class).single();
        List<Row> rows = jdbc.sql(select() + f.where() + " order by l.id desc limit " + size + " offset " + offset)
                .params(f.values()).query((rs, i) -> row(rs)).list();
        return new PageResult<>(rows, total);
    }

    @GetMapping("/logins/{id}")
    @PreAuthorize("hasAuthority('LOG.LOGIN.VIEW')")
    @Transactional(readOnly = true)
    public Detail detail(@PathVariable long id) {
        Filter f = filter(Map.of());
        List<Object> values = new ArrayList<>(f.values());
        values.add(id);
        return jdbc.sql(select() + f.where() + " and l.id = ?").params(values).query((rs, i) -> {
            Row row = row(rs);
            long session = row.sessionId() == null ? -1 : row.sessionId();
            // A company sees only what the user did inside that company.
            RequestContext c = RequestContext.get();
            boolean platform = c.owner() && !c.support();
            String own = platform ? "" : " and company_id = ?";
            List<Object> scope = new ArrayList<>(List.of(session));
            if (!platform) {
                scope.add(c.companyId());
            }
            List<Screen> screens = jdbc.sql("select created_at, title, route, active_seconds from page_visit_log where session_id = ?" + own + " order by id limit 300")
                    .params(scope).query((v, n) -> new Screen(time(v, "created_at"), v.getString("title"), v.getString("route"), v.getInt("active_seconds"))).list();
            List<Change> changes = jdbc.sql("select created_at, action, entity, entity_id, coalesce(new_value, old_value) detail from audit_log where session_id = ?" + own + " order by id limit 300")
                    .params(scope).query((v, n) -> new Change(time(v, "created_at"), v.getString("action"),
                            v.getString("entity") + " #" + v.getString("entity_id"), cut(v.getString("detail")))).list();
            @SuppressWarnings("unchecked")
            Map<String, Object> device = rs.getString("device_details") == null ? Map.of()
                    : json.readValue(rs.getString("device_details"), Map.class);
            return new Detail(row, rs.getString("identifier"), time(rs, "last_activity_at"), time(rs, "logout_at"),
                    rs.getString("forwarded_for"), rs.getString("isp"), rs.getBigDecimal("latitude"), rs.getBigDecimal("longitude"),
                    (Integer) rs.getObject("accuracy"), rs.getString("location_source"), rs.getString("device_id"),
                    rs.getString("fingerprint"), rs.getString("user_agent"), device, screens, changes);
        }).optional().orElseThrow(ApiException::notFound);
    }

    /** One line per person: how often, from how many devices and places, and what was unusual. */
    @GetMapping("/logins/patterns")
    @PreAuthorize("hasAuthority('LOG.LOGIN.VIEW')")
    List<Pattern> patterns(@RequestParam Map<String, String> params) {
        Filter f = filter(params);
        return jdbc.sql("select max(u.full_name) name, coalesce(max(l.user_email), max(l.identifier)) email, "
                        + "sum(l.event = 'SUCCESS') successes, sum(l.event <> 'SUCCESS') failures, count(distinct l.device_id) devices, "
                        + "count(distinct l.ip_address) addresses, count(distinct concat_ws(', ', l.city, l.country)) places, "
                        + "sum(l.new_device) new_devices, sum(l.new_location) new_places, sum(" + ACTIVE_SECONDS + ") seconds, "
                        + "max(l.created_at) last_at from login_history l left join app_user u on u.id = l.user_id" + f.where()
                        + " group by coalesce(concat('u', l.user_id), concat('i', l.identifier)) "
                        + "order by failures desc, new_devices desc, last_at desc limit 200")
                .params(f.values())
                .query((rs, i) -> new Pattern(rs.getString("name"), rs.getString("email"), rs.getLong("successes"),
                        rs.getLong("failures"), rs.getLong("devices"), rs.getLong("addresses"), rs.getLong("places"),
                        rs.getLong("new_devices"), rs.getLong("new_places"), rs.getLong("seconds"), time(rs, "last_at")))
                .list();
    }

    @GetMapping("/logins/usage")
    @PreAuthorize("hasAuthority('LOG.LOGIN.VIEW')")
    Map<String, List<Usage>> usage(@RequestParam Map<String, String> params) {
        Filter f = filter(params);
        Map<String, List<Usage>> result = new LinkedHashMap<>();
        // The grouping expressions are constants; only filter values come from the caller.
        String[][] groups = {{"Devices", "coalesce(l.device_type, 'Unknown')"}, {"Browsers", "coalesce(l.browser, 'Unknown')"},
                {"Systems", "coalesce(l.os, 'Unknown')"}, {"Places", "coalesce(nullif(concat_ws(', ', l.city, l.country), ''), 'Not known')"}};
        for (String[] g : groups) {
            result.put(g[0], usageOf("select " + g[1] + " label, count(*) n, count(distinct l.user_id) users, sum(" + ACTIVE_SECONDS
                    + ") seconds from login_history l" + f.where() + " and l.event = 'SUCCESS' group by label order by n desc limit 20", f.values()));
        }
        List<Object> values = new ArrayList<>(f.values());
        result.put("Screens", usageOf("select coalesce(nullif(v.title, ''), v.route) label, count(*) n, count(distinct v.user_id) users, "
                + "sum(v.active_seconds) seconds from page_visit_log v where v.session_id in (select l.session_id from login_history l"
                + f.where() + ") group by label order by n desc limit 30", values));
        return result;
    }

    /** Ends a live session from the history. */
    @PostMapping("/logins/{id}/end")
    @PreAuthorize("hasAuthority('SEC.SESSION.DELETE')")
    @Transactional
    public void end(@PathVariable long id) {
        Row row = detail(id).signIn();
        if (!row.canEnd()) {
            throw ApiException.bad("That session is not active");
        }
        RequestContext c = RequestContext.get();
        if (c.owner() && !c.support()) {
            jdbc.sql("update user_session set revoked = true where id = ?").param(row.sessionId()).update();
            logs.audit("END_SESSION", "UserSession", row.sessionId(), null, Map.of("user", String.valueOf(row.email())));
        } else {
            // Refuses to end the session of someone with more authority than the caller.
            security.endSession(row.sessionId());
        }
        jdbc.sql("update login_history set logout_at = utc_timestamp(6), logout_reason = 'forced' where id = ?").param(id).update();
    }

    private record Filter(String where, List<Object> values) {
    }

    private Filter filter(Map<String, String> p) {
        RequestContext c = RequestContext.get();
        StringBuilder where = new StringBuilder(" where l.event in ('SUCCESS', 'FAILED', 'BLOCKED')");
        List<Object> values = new ArrayList<>();
        boolean platform = c.owner() && !c.support();
        if (!platform) {
            if (!c.companyWide()) {
                throw ApiException.forbidden("Only company-wide users can see this");
            }
            where.append(" and l.tenant_id = ? and exists (select 1 from user_branch_access a where a.user_id = l.user_id "
                    + "and a.company_id = ? and not a.is_deleted)");
            values.add(c.tenantId());
            values.add(c.companyId());
        }
        String q = p.getOrDefault("q", "").trim();
        if (!q.isEmpty()) {
            List<String> columns = List.of("l.user_email", "l.identifier", "l.ip_address", "l.city", "l.country", "l.browser",
                    "l.os", "l.device_model", "l.device_id", "l.isp");
            where.append(" and (").append(String.join(" or ", columns.stream().map(x -> x + " like ?").toList()))
                    .append(" or exists (select 1 from app_user n where n.id = l.user_id and n.full_name like ?))");
            for (int i = 0; i <= columns.size(); i++) {
                values.add("%" + q + "%");
            }
        }
        String result = p.getOrDefault("result", "");
        if (!result.isBlank()) {
            where.append(" and l.event = ?");
            values.add(result);
        }
        if (p.getOrDefault("unusual", "").equals("true")) {
            where.append(" and (l.new_device or l.new_location or l.event <> 'SUCCESS')");
        }
        try {
            if (!p.getOrDefault("from", "").isBlank()) {
                where.append(" and l.created_at >= ?");
                values.add(utc(LocalDate.parse(p.get("from"))));
            }
            if (!p.getOrDefault("to", "").isBlank()) {
                where.append(" and l.created_at < ?");
                values.add(utc(LocalDate.parse(p.get("to")).plusDays(1)));
            }
        } catch (DateTimeParseException e) {
            throw ApiException.bad("Invalid date");
        }
        return new Filter(where.toString(), values);
    }

    private static String select() {
        return "select l.*, u.full_name, s.revoked, s.expires_at, "
                + "timestampdiff(minute, l.last_activity_at, utc_timestamp(6)) quiet, " + ACTIVE_SECONDS + " duration "
                + "from login_history l left join app_user u on u.id = l.user_id left join user_session s on s.id = l.session_id";
    }

    private Row row(ResultSet rs) throws SQLException {
        RequestContext c = RequestContext.get();
        String event = rs.getString("event"), reason = rs.getString("logout_reason");
        Long session = (Long) rs.getObject("session_id");
        boolean open = event.equals("SUCCESS") && rs.getObject("logout_at") == null && session != null
                && !rs.getBoolean("revoked") && rs.getLong("quiet") <= (idleMinutes == 0 ? 60 : idleMinutes) + 1L;
        String result = event.equals("FAILED") ? "Failed sign-in" : event.equals("BLOCKED") ? "Blocked (too many attempts)"
                : "idle".equals(reason) ? "Signed out: inactive" : "forced".equals(reason) ? "Signed out by an administrator"
                : rs.getObject("logout_at") != null ? "Signed out" : open ? "Signed in now"
                : rs.getBoolean("revoked") ? "Session was ended" : "Ended without sign-out";
        String device = String.join(" · ", java.util.stream.Stream.of(rs.getString("device_type"), rs.getString("device_model"),
                rs.getString("os"), rs.getString("browser")).filter(x -> x != null && !x.isBlank()).toList());
        String location = java.util.stream.Stream.of(rs.getString("city"), rs.getString("country"))
                .filter(x -> x != null && !x.isBlank()).distinct().reduce((a, b) -> a + ", " + b).orElse("");
        if (rs.getBigDecimal("latitude") != null && "browser".equals(rs.getString("location_source"))) {
            location = (location + " (" + rs.getBigDecimal("latitude").stripTrailingZeros().toPlainString() + ", "
                    + rs.getBigDecimal("longitude").stripTrailingZeros().toPlainString() + ")").trim();
        }
        if (location.isEmpty()) {
            location = rs.getString("ip_address") != null && !GeoLocator.isPublic(rs.getString("ip_address"))
                    ? "Local / office network" : "Not known";
        }
        boolean current = session != null && session.equals(c.sessionId());
        return new Row(rs.getLong("id"), time(rs, "created_at"), rs.getString("full_name"),
                rs.getString("user_email") != null ? rs.getString("user_email") : rs.getString("identifier"), result,
                rs.getLong("duration"), device, rs.getString("ip_address"), location, rs.getBoolean("new_device"),
                rs.getBoolean("new_location"), current, open && !current && c.permissions().contains("SEC.SESSION.DELETE"), session);
    }

    private List<Usage> usageOf(String sql, List<Object> values) {
        return jdbc.sql(sql).params(values)
                .query((rs, i) -> new Usage(rs.getString("label"), rs.getLong("n"), rs.getLong("users"), rs.getLong("seconds"))).list();
    }

    /** Times are stored in UTC. */
    private static Instant time(ResultSet rs, String column) throws SQLException {
        LocalDateTime value = rs.getObject(column, LocalDateTime.class);
        return value == null ? null : value.toInstant(ZoneOffset.UTC);
    }

    private static LocalDateTime utc(LocalDate day) {
        return LocalDateTime.ofInstant(day.atStartOfDay(ZoneId.systemDefault()).toInstant(), ZoneOffset.UTC);
    }

    private static int number(String value, int otherwise) {
        try {
            return value == null ? otherwise : Integer.parseInt(value);
        } catch (NumberFormatException e) {
            throw ApiException.bad("Invalid number");
        }
    }

    private static String cut(String s) {
        return s == null || s.length() <= 120 ? s : s.substring(0, 120) + "…";
    }
}
