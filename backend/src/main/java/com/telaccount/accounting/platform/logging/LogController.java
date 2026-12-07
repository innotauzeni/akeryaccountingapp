package com.telaccount.accounting.platform.logging;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.*;
import java.util.function.Function;

@RestController
@RequestMapping("/api")
class LogController {
    private static final Listing AUDIT = Listing.of("userEmail,entity,entityId,ipAddress", "action,entity", "createdAt,userEmail,action,entity");
    private static final Listing VISITS = Listing.of("userEmail,route,title,ipAddress", "", "createdAt,userEmail,route,activeSeconds");

    /** An audit row with who, where from and on what, ready to read. */
    record AuditView(Long id, Instant createdAt, String userName, String userEmail, String action, String entity,
                     String entityId, List<String> changes, String ipAddress, String isp, String location,
                     String locationSource, String deviceType, String device) {
    }

    private record Origin(String isp, String city, String region, String country, String locationSource,
                          String deviceType, String browser, String os) {
    }

    private final AuditLogRepository audits;
    private final PageVisitLogRepository visits;
    private final LogService service;
    private final JdbcClient jdbc;
    private final ObjectMapper json;

    LogController(AuditLogRepository audits, PageVisitLogRepository visits, LogService service, JdbcClient jdbc,
                  ObjectMapper json) {
        this.audits = audits;
        this.visits = visits;
        this.service = service;
        this.jdbc = jdbc;
        this.json = json;
    }

    /** A selected branch sees its own rows; "all branches" sees the company. */
    private static <T> Specification<T> inBranch() {
        RequestContext c = RequestContext.get();
        return (root, query, cb) -> c.branchId() != null
                ? cb.equal(root.get("branchId"), c.branchId())
                : cb.equal(root.get("companyId"), c.companyId());
    }

    @GetMapping("/audit")
    @PreAuthorize("hasAuthority('LOG.AUDIT.VIEW')")
    PageResult<AuditView> audit(@RequestParam Map<String, String> params) {
        var page = audits.findAll(AUDIT.<AuditLog>where(params).and(inBranch()), AUDIT.page(params));
        Map<Long, String> names = new HashMap<>();
        Map<Long, Origin> origins = new HashMap<>();
        List<Long> users = page.stream().map(AuditLog::getUserId).filter(Objects::nonNull).distinct().toList();
        List<Long> sessions = page.stream().map(AuditLog::getSessionId).filter(Objects::nonNull).distinct().toList();
        long tenant = RequestContext.get().tenantId();
        if (!users.isEmpty()) {
            // Only people of this organisation are named; the system owner stays "System support".
            jdbc.sql("select id, full_name from app_user where tenant_id = :tenant and id in (:ids)")
                    .param("tenant", tenant).param("ids", users).query(rs -> {
                        names.put(rs.getLong(1), rs.getString(2));
                    });
        }
        if (!sessions.isEmpty()) {
            jdbc.sql("select session_id, isp, city, region, country, location_source, device_type, browser, os "
                            + "from login_history where tenant_id = :tenant and session_id in (:ids)")
                    .param("tenant", tenant).param("ids", sessions).query(rs -> {
                        origins.put(rs.getLong(1), new Origin(rs.getString(2), rs.getString(3), rs.getString(4),
                                rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8), rs.getString(9)));
                    });
        }
        return PageResult.of(page, a -> {
            Origin o = a.getSessionId() == null ? null : origins.get(a.getSessionId());
            return new AuditView(a.getId(), a.getCreatedAt(), a.getUserId() == null ? null : names.get(a.getUserId()),
                    a.getUserEmail(), a.getAction(), a.getEntity(), a.getEntityId(),
                    changes(a.getOldValue(), a.getNewValue()), a.getIpAddress(), o == null ? null : o.isp(),
                    o == null ? null : place(o.city(), o.region(), o.country()), o == null ? null : o.locationSource(),
                    o == null ? null : o.deviceType(),
                    o == null || o.browser() == null ? null : o.browser() + " · " + o.os());
        });
    }

    @GetMapping("/visits")
    @PreAuthorize("hasAuthority('LOG.VISIT.VIEW')")
    PageResult<PageVisitLog> visits(@RequestParam Map<String, String> params) {
        return PageResult.of(visits.findAll(VISITS.<PageVisitLog>where(params).and(inBranch()), VISITS.page(params)), Function.identity());
    }

    record ClientError(@NotBlank String message, String stack, String route) {
    }

    @PostMapping("/activity/errors")
    Map<String, String> clientError(@Valid @RequestBody ClientError body) {
        return Map.of("reference", service.error("BROWSER", "ERROR", body.message(), body.stack(), body.route()));
    }

    static String place(String city, String region, String country) {
        String text = String.join(", ", new LinkedHashSet<>(java.util.stream.Stream.of(city, region, country)
                .filter(s -> s != null && !s.isBlank()).toList()));
        return text.isEmpty() ? null : text;
    }

    /** "field: before → after" for each value that differs, shortest useful form. */
    private List<String> changes(String before, String after) {
        JsonNode old = before == null ? null : json.readTree(before);
        JsonNode now = after == null ? null : json.readTree(after);
        JsonNode source = now != null ? now : old;
        List<String> lines = new ArrayList<>();
        if (source == null || !source.isObject()) {
            return lines;
        }
        for (var field : source.properties()) {
            JsonNode was = old == null ? null : old.get(field.getKey());
            JsonNode is = now == null ? null : now.get(field.getKey());
            if (Objects.equals(was, is)) {
                continue;
            }
            lines.add(field.getKey() + ": " + show(was) + " → " + show(is));
            if (lines.size() == 6) {
                break;
            }
        }
        return lines;
    }

    private static String show(JsonNode value) {
        if (value == null || value.isNull()) {
            return "—";
        }
        String text = value.isValueNode() ? value.asText() : value.toString();
        return text.isBlank() ? "—" : text.length() > 60 ? text.substring(0, 60) + "…" : text;
    }
}
