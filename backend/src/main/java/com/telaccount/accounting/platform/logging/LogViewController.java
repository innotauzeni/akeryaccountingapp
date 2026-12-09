package com.telaccount.accounting.platform.logging;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Record details, and the system owner's views across every organisation. These use plain SQL because the owner
 * must read past the tenant filter; each endpoint checks who is asking.
 */
@RestController
@RequestMapping("/api")
class LogViewController {
    record Details(String title, List<List<String>> fields, List<List<String>> blocks) {
    }

    record ErrorRow(Long id, Instant createdAt, String organisation, String severity, String source, String status,
                    String message, String endpoint, String userEmail, String correlationId) {
    }

    record AuditRow(Long id, Instant createdAt, String organisation, String userEmail, String action, String entity,
                    String entityId, String ipAddress) {
    }

    record ErrorUpdate(@NotBlank @Pattern(regexp = "NEW|INVESTIGATING|RESOLVED") String status, @Size(max = 1000) String notes) {
    }

    private static final DateTimeFormatter SHOWN = DateTimeFormatter.ofPattern("dd MMM yyyy, HH:mm:ss");

    private final JdbcClient jdbc;
    private final ObjectMapper json;

    LogViewController(JdbcClient jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    // ---- system errors: system owner only

    @GetMapping("/errors")
    @PreAuthorize("hasAuthority('LOG.ERROR.VIEW')")
    PageResult<ErrorRow> errors(@RequestParam Map<String, String> params) {
        requireOwner();
        return page("system_error_log l left join tenant t on t.id = l.tenant_id",
                "l.id, l.created_at, coalesce(t.name, 'Before sign-in') organisation, l.severity, l.source, l.status, "
                        + "l.message, l.endpoint, l.user_email, l.correlation_id",
                List.of("l.message", "l.endpoint", "l.user_email", "l.correlation_id", "t.name"),
                Map.of("status", "l.status", "source", "l.source"), params, (rs, i) -> new ErrorRow(rs.getLong("id"), at(rs),
                        rs.getString("organisation"), rs.getString("severity"), rs.getString("source"), rs.getString("status"),
                        rs.getString("message"), rs.getString("endpoint"), rs.getString("user_email"), rs.getString("correlation_id")));
    }

    @GetMapping("/errors/{id}")
    @PreAuthorize("hasAuthority('LOG.ERROR.VIEW')")
    Details error(@PathVariable long id) {
        requireOwner();
        return jdbc.sql("select l.*, t.name organisation from system_error_log l left join tenant t on t.id = l.tenant_id where l.id = ?")
                .param(id).query((rs, i) -> new Details("System error " + rs.getString("correlation_id"), List.of(
                        field("When", SHOWN.format(at(rs).atZone(ZoneId.systemDefault()))), field("Organisation", rs.getString("organisation")),
                        field("User", rs.getString("user_email")), field("Where", rs.getString("endpoint")),
                        field("Source", rs.getString("source")), field("Severity", rs.getString("severity")),
                        field("Status", rs.getString("status")), field("Notes", rs.getString("notes")),
                        field("Company id", rs.getString("company_id")), field("Branch id", rs.getString("branch_id"))),
                        blocks("Message", rs.getString("message"), "Stack trace", rs.getString("stack_trace"))))
                .optional().orElseThrow(ApiException::notFound);
    }

    @PutMapping("/errors/{id}")
    @PreAuthorize("hasAuthority('LOG.ERROR.EDIT')")
    void updateError(@PathVariable long id, @Valid @RequestBody ErrorUpdate body) {
        requireOwner();
        if (jdbc.sql("update system_error_log set status = ?, notes = ? where id = ?")
                .params(Arrays.asList(body.status(), body.notes(), id)).update() == 0) {
            throw ApiException.notFound();
        }
    }

    /** Marks one error resolved without touching its notes. */
    @PostMapping("/errors/{id}/resolve")
    @PreAuthorize("hasAuthority('LOG.ERROR.EDIT')")
    void resolveError(@PathVariable long id) {
        requireOwner();
        if (jdbc.sql("update system_error_log set status = 'RESOLVED' where id = ?").param(id).update() == 0) {
            throw ApiException.notFound();
        }
    }

    @PostMapping("/errors/resolve-all")
    @PreAuthorize("hasAuthority('LOG.ERROR.EDIT')")
    Map<String, Integer> resolveAll() {
        requireOwner();
        return Map.of("changed", jdbc.sql("update system_error_log set status = 'RESOLVED' where status <> 'RESOLVED'").update());
    }

    @DeleteMapping("/errors/{id}")
    @PreAuthorize("hasAuthority('LOG.ERROR.DELETE')")
    void deleteError(@PathVariable long id) {
        requireOwner();
        if (jdbc.sql("delete from system_error_log where id = ?").param(id).update() == 0) {
            throw ApiException.notFound();
        }
    }

    /** Clears the errors already resolved. Open ones stay, so nothing unread is lost. */
    @PostMapping("/errors/clear-resolved")
    @PreAuthorize("hasAuthority('LOG.ERROR.DELETE')")
    Map<String, Integer> clearResolved() {
        requireOwner();
        return Map.of("deleted", jdbc.sql("delete from system_error_log where status = 'RESOLVED'").update());
    }

    // ---- audit

    @GetMapping("/platform/audit")
    @PreAuthorize("hasAuthority('PLT.AUDIT.VIEW')")
    PageResult<AuditRow> allAudit(@RequestParam Map<String, String> params) {
        requireOwner();
        return page("audit_log l join tenant t on t.id = l.tenant_id",
                "l.id, l.created_at, t.name organisation, l.user_email, l.action, l.entity, l.entity_id, l.ip_address",
                List.of("l.user_email", "l.entity", "l.entity_id", "l.ip_address", "t.name"),
                Map.of("action", "l.action"), params, (rs, i) -> new AuditRow(rs.getLong("id"), at(rs), rs.getString("organisation"),
                        rs.getString("user_email"), rs.getString("action"), rs.getString("entity"), rs.getString("entity_id"),
                        rs.getString("ip_address")));
    }

    @GetMapping("/platform/audit/{id}")
    @PreAuthorize("hasAuthority('PLT.AUDIT.VIEW')")
    Details anyAudit(@PathVariable long id) {
        requireOwner();
        return auditDetails(id, "", List.of());
    }

    /** An organisation sees its own records: those of the selected branch, or of the whole company. */
    @GetMapping("/audit/{id}")
    @PreAuthorize("hasAuthority('LOG.AUDIT.VIEW')")
    Details audit(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        return c.branchId() == null
                ? auditDetails(id, " and l.tenant_id = ? and l.company_id = ?", List.of(c.tenantId(), c.companyId()))
                : auditDetails(id, " and l.tenant_id = ? and l.branch_id = ?", List.of(c.tenantId(), c.branchId()));
    }

    private Details auditDetails(long id, String scope, List<Object> scopeValues) {
        List<Object> values = new ArrayList<>(List.of(id));
        values.addAll(scopeValues);
        return jdbc.sql("select l.*, co.name company, b.name branch, d.label device_label, d.browser, d.os "
                        + "from audit_log l left join company co on co.id = l.company_id left join branch b on b.id = l.branch_id "
                        + "left join user_device d on d.user_id = l.user_id and d.device_id = l.device_id where l.id = ?" + scope)
                .params(values)
                .query((rs, i) -> new Details(rs.getString("action") + " " + rs.getString("entity"), List.of(
                        field("When", SHOWN.format(at(rs).atZone(ZoneId.systemDefault()))), field("User", rs.getString("user_email")),
                        field("Company", rs.getString("company")), field("Branch", rs.getString("branch") == null ? "All branches" : rs.getString("branch")),
                        field("Record", rs.getString("entity") + " " + rs.getString("entity_id")), field("IP address", rs.getString("ip_address")),
                        field("Browser", rs.getString("browser")), field("Operating system", rs.getString("os")),
                        field("Device", rs.getString("device_label") != null ? rs.getString("device_label") : rs.getString("device_id")),
                        field("Location", rs.getString("latitude") == null ? null : rs.getString("latitude") + ", " + rs.getString("longitude"))),
                        blocks("Before", pretty(rs.getString("old_value")), "After", pretty(rs.getString("new_value")))))
                .optional().orElseThrow(ApiException::notFound);
    }

    /** Table, columns, searchable and filterable names are constants of this class; only values come from the caller. */
    private <T> PageResult<T> page(String from, String columns, List<String> search, Map<String, String> filters,
                                   Map<String, String> params, RowMapper<T> mapper) {
        StringBuilder where = new StringBuilder(" where 1 = 1");
        List<Object> values = new ArrayList<>();
        String q = params.getOrDefault("q", "").trim();
        if (!q.isEmpty()) {
            where.append(" and (").append(String.join(" or ", search.stream().map(s -> s + " like ?").toList())).append(")");
            search.forEach(s -> values.add("%" + q + "%"));
        }
        filters.forEach((name, column) -> {
            String value = params.getOrDefault("f_" + name, "");
            if (!value.isBlank()) {
                where.append(" and ").append(column).append(" = ?");
                values.add(value);
            }
        });
        try {
            if (!params.getOrDefault("from", "").isBlank()) {
                where.append(" and l.created_at >= ?");
                values.add(utc(LocalDate.parse(params.get("from"))));
            }
            if (!params.getOrDefault("to", "").isBlank()) {
                where.append(" and l.created_at < ?");
                values.add(utc(LocalDate.parse(params.get("to")).plusDays(1)));
            }
            int size = Math.clamp(Integer.parseInt(params.getOrDefault("size", "20")), 1, 200);
            int number = Math.max(Integer.parseInt(params.getOrDefault("page", "0")), 0);
            long total = jdbc.sql("select count(*) from " + from + where).params(values).query(Long.class).single();
            List<T> items = jdbc.sql("select " + columns + " from " + from + where + " order by l.id desc limit " + size
                    + " offset " + (long) number * size).params(values).query(mapper).list();
            return new PageResult<>(items, total);
        } catch (NumberFormatException | java.time.format.DateTimeParseException e) {
            throw ApiException.bad("Invalid filter");
        }
    }

    /** Log times are stored in UTC. */
    private static Instant at(ResultSet rs) throws SQLException {
        return rs.getObject("created_at", LocalDateTime.class).toInstant(ZoneOffset.UTC);
    }

    private static LocalDateTime utc(LocalDate day) {
        return LocalDateTime.ofInstant(day.atStartOfDay(ZoneId.systemDefault()).toInstant(), ZoneOffset.UTC);
    }

    private String pretty(String value) {
        return value == null ? null : json.writerWithDefaultPrettyPrinter().writeValueAsString(json.readTree(value));
    }

    private static List<String> field(String label, String value) {
        return Arrays.asList(label, value == null ? "" : value);
    }

    private static List<List<String>> blocks(String first, String a, String second, String b) {
        List<List<String>> blocks = new ArrayList<>();
        if (a != null) {
            blocks.add(List.of(first, a));
        }
        if (b != null) {
            blocks.add(List.of(second, b));
        }
        return blocks;
    }

    private static void requireOwner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can see this");
        }
    }
}
