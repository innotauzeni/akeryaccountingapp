package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import jakarta.servlet.http.HttpServletResponse;

import java.io.InputStream;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Big reports as downloads: ask for one, carry on working, and fetch the file when it is ready. Each person sees only their own. */
@RestController
@RequestMapping("/api/report-jobs")
class ReportJobController {
    record NewJob(@NotBlank @Pattern(regexp = "general-ledger|documents") String kind, @NotNull LocalDate from, @NotNull LocalDate to, Long accountId, String documentKind) {
    }

    record Row(long id, String kind, String title, String status, long rows, long bytes, String error, java.time.Instant createdAt, java.time.Instant finishedAt) {
    }

    private final ReportJobService jobs;
    private final JdbcClient jdbc;

    ReportJobController(ReportJobService jobs, JdbcClient jdbc) {
        this.jobs = jobs;
        this.jdbc = jdbc;
    }

    @PostMapping
    @PreAuthorize("hasAuthority('RPT.EXPORTS.VIEW')")
    Map<String, Object> create(@Valid @RequestBody NewJob r) {
        RequestContext c = RequestContext.get();
        if (r.to().isBefore(r.from()) || r.from().plusYears(5).isBefore(r.to())) {
            throw ApiException.bad("Choose a period of up to five years");
        }
        Map<String, Object> params = new HashMap<>();
        params.put("from", r.from().toString());
        params.put("to", r.to().toString());
        String title;
        if (r.kind().equals("general-ledger")) {
            require("RPT.LEDGER.EXPORT");
            require("RPT.LEDGER.VIEW");
            if (r.accountId() != null) {
                if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ?").params(r.accountId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
                    throw ApiException.notFound();
                }
                params.put("accountId", r.accountId());
            }
            title = "General ledger " + r.from() + " to " + r.to();
        } else {
            Kind kind = Arrays.stream(Kind.values()).filter(k -> k.slug.equals(r.documentKind())).findFirst().orElseThrow(() -> ApiException.bad("Choose the kind of document"));
            require(kind.permission + ".EXPORT");
            params.put("documentKind", kind.slug);
            title = kind.slug.replace('-', ' ') + " " + r.from() + " to " + r.to();
        }
        return Map.of("id", jobs.submit(r.kind(), title, params));
    }

    @GetMapping
    @PreAuthorize("hasAuthority('RPT.EXPORTS.VIEW')")
    List<Row> mine() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, kind, title, status, row_count, bytes, error, created_at, finished_at from report_job
                        where tenant_id = ? and user_id = ? order by id desc limit 50""")
                .params(c.tenantId(), c.userId()).query((rs, n) -> new Row(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getLong(6),
                        rs.getString(7), rs.getObject(8, java.time.LocalDateTime.class).toInstant(ZoneOffset.UTC),
                        rs.getObject(9, java.time.LocalDateTime.class) == null ? null : rs.getObject(9, java.time.LocalDateTime.class).toInstant(ZoneOffset.UTC))).list();
    }

    @GetMapping("/{id}/download")
    @PreAuthorize("hasAuthority('RPT.EXPORTS.VIEW')")
    void download(@PathVariable long id, HttpServletResponse response) throws java.io.IOException {
        Row row = own(id);
        if (!row.status().equals("DONE")) {
            throw ApiException.bad(row.status().equals("FAILED") ? "That download failed: " + row.error() : "It is not ready yet");
        }
        String name = row.title().replaceAll("[^A-Za-z0-9._-]+", "-") + ".csv";
        response.setContentType("text/csv;charset=UTF-8");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString());
        try (InputStream in = jobs.open(id)) {
            in.transferTo(response.getOutputStream());
        }
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('RPT.EXPORTS.VIEW')")
    void delete(@PathVariable long id) {
        own(id);
        jdbc.sql("delete from report_job where id = ?").param(id).update();
    }

    private Row own(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, kind, title, status, row_count, bytes, error, created_at, finished_at from report_job
                        where id = ? and tenant_id = ? and user_id = ?""")
                .params(id, c.tenantId(), c.userId()).query((rs, n) -> new Row(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5), rs.getLong(6), rs.getString(7), null, null))
                .list().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private static void require(String permission) {
        if (!RequestContext.get().permissions().contains(permission)) {
            throw ApiException.forbidden("You do not have permission to download this");
        }
    }
}
