package com.telaccount.accounting.platform.backup;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

/** Database backups. A backup holds every organisation's records, so only the system owner may see or take one. */
@RestController
@RequestMapping("/api/backups")
class BackupController {
    record Row(long id, String fileName, long sizeBytes, String kind, String status, String message, int seconds, String createdBy, java.time.Instant createdAt) {
    }

    private final BackupService backups;
    private final JdbcClient jdbc;
    private final LogService logs;

    BackupController(BackupService backups, JdbcClient jdbc, LogService logs) {
        this.backups = backups;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('LOG.BACKUP.VIEW')")
    Map<String, Object> list() {
        owner();
        List<Row> rows = jdbc.sql("select id, file_name, size_bytes, kind, status, message, seconds, created_by, created_at from db_backup order by id desc limit 200")
                .query((rs, i) -> new Row(rs.getLong(1), rs.getString(2), rs.getLong(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getInt(7),
                        rs.getString(8), rs.getObject(9, java.time.LocalDateTime.class).toInstant(java.time.ZoneOffset.UTC))).list();
        return Map.of("settings", backups.settings(), "items", rows);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('LOG.BACKUP.CREATE')")
    Map<String, Object> create() {
        owner();
        long id;
        try {
            id = backups.run("MANUAL", RequestContext.get().actor());
        } catch (IllegalStateException e) {
            throw ApiException.bad(e.getMessage());
        }
        Row row = find(id);
        logs.audit("CREATE", "DatabaseBackup", id, null, row.fileName());
        if (row.status().equals("FAILED")) {
            throw ApiException.bad("The backup failed: " + row.message());
        }
        return Map.of("id", id, "fileName", row.fileName(), "sizeBytes", row.sizeBytes());
    }

    record Change(String copyDir, boolean includeFiles) {
    }

    /** Where the second copy goes and whether uploaded files are saved too. */
    @org.springframework.web.bind.annotation.PutMapping("/settings")
    @PreAuthorize("hasAuthority('LOG.BACKUP.CREATE')")
    void settings(@org.springframework.web.bind.annotation.RequestBody Change r) {
        owner();
        try {
            backups.configure(r.copyDir(), r.includeFiles());
        } catch (IllegalStateException | java.nio.file.InvalidPathException e) {
            throw ApiException.bad(e.getMessage());
        }
        logs.audit("UPDATE", "DatabaseBackup", 1L, null, r);
    }

    @GetMapping("/{id}/download")
    @PreAuthorize("hasAuthority('LOG.BACKUP.EXPORT')")
    ResponseEntity<Resource> download(@PathVariable long id) {
        owner();
        Row row = find(id);
        Path file = backups.fileOf(row.fileName());
        if (file == null) {
            throw ApiException.bad("The file is not on this server. With several servers, keep the backup folder on storage they all share");
        }
        logs.audit("EXPORT", "DatabaseBackup", id, null, row.fileName());
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/gzip"))
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(row.fileName()).build().toString())
                .body(new FileSystemResource(file));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('LOG.BACKUP.DELETE')")
    void delete(@PathVariable long id) throws IOException {
        owner();
        Row row = find(id);
        backups.delete(row.fileName());
        jdbc.sql("delete from db_backup where id = ?").param(id).update();
        logs.audit("DELETE", "DatabaseBackup", id, row.fileName(), null);
    }

    private Row find(long id) {
        return jdbc.sql("select id, file_name, size_bytes, kind, status, message, seconds, created_by, created_at from db_backup where id = ?").param(id)
                .query((rs, i) -> new Row(rs.getLong(1), rs.getString(2), rs.getLong(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getInt(7),
                        rs.getString(8), rs.getObject(9, java.time.LocalDateTime.class).toInstant(java.time.ZoneOffset.UTC))).optional().orElseThrow(ApiException::notFound);
    }

    private static void owner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }
}
