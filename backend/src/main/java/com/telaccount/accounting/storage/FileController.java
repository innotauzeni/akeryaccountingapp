package com.telaccount.accounting.storage;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Documents a company keeps: uploaded into its own folder, listed by what they belong to, downloaded and deleted. */
@RestController
@RequestMapping("/api/files")
@Transactional
class FileController {
    private static final java.util.regex.Pattern KIND = java.util.regex.Pattern.compile("[A-Z][A-Z_]{1,29}");

    private final JdbcClient jdbc;
    private final StorageService storage;
    private final LogService logs;

    FileController(JdbcClient jdbc, StorageService storage, LogService logs) {
        this.jdbc = jdbc;
        this.storage = storage;
        this.logs = logs;
    }

    @PostMapping(consumes = "multipart/form-data")
    @PreAuthorize("hasAuthority('SET.FILE.CREATE')")
    public Map<String, Object> upload(@RequestParam MultipartFile file, @RequestParam(defaultValue = "DOCUMENT") String purpose,
                                      @RequestParam(required = false) String entityType, @RequestParam(required = false) Long entityId) throws IOException {
        if (purpose.equals("DMS") || purpose.equals("CARHIRE") || purpose.equals("INSURE") || purpose.equals("CONSTRUCT") || !KIND.matcher(purpose).matches() || entityType != null && !KIND.matcher(entityType).matches()) {
            throw ApiException.bad("Unknown kind of file");
        }
        if (entityType != null && entityId == null || entityType == null && entityId != null) {
            throw ApiException.bad("Say what the file belongs to, or leave both out");
        }
        StorageService.Stored s = storage.save(file.getOriginalFilename(), file.getBytes(), purpose, entityType, entityId);
        logs.audit("UPLOAD", "File", s.id(), null, Map.of("name", s.fileName(), "size", s.size()));
        return Map.of("id", s.id(), "fileName", s.fileName(), "contentType", s.contentType(), "size", s.size());
    }

    /** The files for one record, or the company's library when no record is given. Newest first. */
    @GetMapping
    @PreAuthorize("hasAuthority('SET.FILE.VIEW')")
    public Map<String, Object> list(@RequestParam(required = false) String entityType, @RequestParam(required = false) Long entityId,
                                    @RequestParam(required = false) Long branchId, @RequestParam(required = false) String purpose,
                                    @RequestParam(required = false) String q, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        RequestContext c = RequestContext.get();
        int limit = Math.max(1, Math.min(size, 200)), offset = Math.max(0, page) * limit;
        String where = """
                 from stored_file f left join branch b on b.id = f.branch_id
                 where f.tenant_id = :tenant and f.company_id = :company and f.deleted_at is null and f.purpose not in ('DMS', 'CARHIRE', 'INSURE', 'CONSTRUCT')
                   and (:wide or f.branch_id is null or f.branch_id = :myBranch)
                   and (:entityType is null or f.entity_type = :entityType) and (:entityId is null or f.entity_id = :entityId)
                   and (:branch is null or f.branch_id = :branch) and (:purpose is null or f.purpose = :purpose)
                   and (:q is null or f.file_name like concat('%', :q, '%'))""";
        var total = jdbc.sql("select count(*) " + " " + where);
        var rows = jdbc.sql("""
                select f.id, f.file_name fileName, f.content_type contentType, f.size_bytes size, f.purpose, f.entity_type entityType, f.entity_id entityId,
                       f.branch_id branchId, b.name branch, f.uploaded_by uploadedBy, cast(f.uploaded_at as char) uploadedAt""" + " " + where + " order by f.id desc limit :limit offset :offset");
        for (var stmt : List.of(total, rows)) {
            stmt.param("tenant", c.tenantId()).param("company", c.companyId()).param("wide", c.companyWide()).param("myBranch", c.branchId())
                    .param("entityType", entityType).param("entityId", entityId).param("branch", branchId).param("purpose", purpose).param("q", q == null || q.isBlank() ? null : q);
        }
        return Map.of("total", total.query(Long.class).single(), "items", rows.param("limit", limit).param("offset", offset).query().listOfRows());
    }

    /** What this company uses, by branch, against what the organisation's plan includes. */
    @GetMapping("/usage")
    @PreAuthorize("hasAuthority('SET.FILE.VIEW')")
    public Map<String, Object> usage() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("companyBytes", jdbc.sql("select coalesce(sum(size_bytes), 0) from stored_file where tenant_id = ? and company_id = ? and deleted_at is null")
                .params(c.tenantId(), c.companyId()).query(Long.class).single());
        out.put("organisationBytes", storage.used(c.tenantId()));
        out.put("byBranch", jdbc.sql("""
                        select b.id branchId, coalesce(b.name, 'Company-wide') branch, count(*) files, sum(f.size_bytes) bytes
                        from stored_file f left join branch b on b.id = f.branch_id
                        where f.tenant_id = ? and f.company_id = ? and f.deleted_at is null group by b.id, b.name order by bytes desc""")
                .params(c.tenantId(), c.companyId()).query().listOfRows());
        List<Map<String, Object>> plan = jdbc.sql("""
                        select p.included_storage_gb includedGb, s.storage_cap_gb capGb from tenant_subscription s left join billing_plan p on p.id = s.plan_id
                        where s.tenant_id = ?""").param(c.tenantId()).query().listOfRows();
        out.put("includedGb", plan.isEmpty() ? null : plan.getFirst().get("includedGb"));
        out.put("capGb", plan.isEmpty() ? null : plan.getFirst().get("capGb"));
        return out;
    }

    /** Files of the document library are only reached through it, where folder access is checked and every download is recorded. */
    private void notManaged(long id) {
        if (jdbc.sql("select count(*) from stored_file where id = ? and purpose in ('DMS', 'CARHIRE', 'INSURE', 'CONSTRUCT')").param(id).query(Long.class).single() > 0) {
            throw ApiException.notFound();
        }
    }

    @GetMapping("/{id}/download")
    @PreAuthorize("hasAuthority('SET.FILE.VIEW')")
    public ResponseEntity<InputStreamResource> download(@PathVariable long id) {
        notManaged(id);
        StorageService.Download d = storage.open(id);
        return ResponseEntity.ok()
                .header("Content-Type", d.contentType())
                .header("Content-Length", String.valueOf(d.size()))
                .header("Content-Disposition", ContentDisposition.attachment().filename(d.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .body(new InputStreamResource(d.content()));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('SET.FILE.DELETE')")
    public void delete(@PathVariable long id) {
        notManaged(id);
        storage.remove(id);
        logs.audit("DELETE", "File", id, null, null);
    }

    static BigDecimal gb(long bytes) {
        return BigDecimal.valueOf(bytes).divide(BigDecimal.valueOf(1L << 30), 8, java.math.RoundingMode.HALF_UP);
    }
}
