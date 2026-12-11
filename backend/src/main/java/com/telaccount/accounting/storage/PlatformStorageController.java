package com.telaccount.accounting.storage;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

/** The platform owner chooses where files are kept, tests it, and sees who uses how much so extra space can be charged. */
@RestController
@RequestMapping("/api/platform/storage")
@Transactional
class PlatformStorageController {
    record ConfigRequest(@NotBlank @Pattern(regexp = "LOCAL|S3") String provider, @Size(max = 300) String localPath, @Size(max = 300) String endpoint,
                         @Size(max = 40) String region, @Size(max = 100) String bucket, @Size(max = 200) String accessKey, @Size(max = 200) String secretKey,
                         Boolean pathStyle, @NotNull @Min(1) @Max(50) Integer maxFileMb) {
    }

    record Cap(@PositiveOrZero BigDecimal capGb) {
    }

    private final JdbcClient jdbc;
    private final StorageService storage;
    private final LogService logs;

    PlatformStorageController(JdbcClient jdbc, StorageService storage, LogService logs) {
        this.jdbc = jdbc;
        this.storage = storage;
        this.logs = logs;
    }

    private static void owner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }

    /** The saved choice. The secret key is never sent back, only whether one is stored. */
    @GetMapping
    @PreAuthorize("hasAuthority('PLT.STORAGE.VIEW')")
    public Map<String, Object> config() {
        owner();
        Map<String, Object> row = new LinkedHashMap<>(jdbc.sql("""
                        select provider, local_path localPath, endpoint, region, bucket, access_key accessKey, (secret_cipher is not null) hasSecret,
                               path_style pathStyle, max_file_mb maxFileMb from storage_config where id = 1""").query().listOfRows().getFirst());
        row.put("hasSecret", truth(row.get("hasSecret")));
        row.put("pathStyle", truth(row.get("pathStyle")));
        return row;
    }

    @PutMapping
    @PreAuthorize("hasAuthority('PLT.STORAGE.EDIT')")
    public void save(@Valid @RequestBody ConfigRequest r) {
        owner();
        if (r.provider().equals("S3")) {
            if (blank(r.bucket()) || blank(r.accessKey())) {
                throw ApiException.bad("Enter the bucket name and the access key");
            }
            boolean hasSecret = jdbc.sql("select count(*) from storage_config where id = 1 and secret_cipher is not null").query(Long.class).single() > 0;
            if (blank(r.secretKey()) && !hasSecret) {
                throw ApiException.bad("Enter the secret key");
            }
            if (!blank(r.endpoint()) && !r.endpoint().trim().matches("https?://[^\\s]+")) {
                throw ApiException.bad("The endpoint must start with https://");
            }
        }
        if (r.provider().equals("LOCAL")) {
            // Choosing the local disk leaves any saved bucket details alone, so the bucket can be chosen again later.
            jdbc.sql("update storage_config set provider = 'LOCAL', local_path = ?, max_file_mb = ?, updated_by = ?, updated_at = utc_timestamp(6) where id = 1")
                    .params(emptyToNull(r.localPath()), r.maxFileMb(), RequestContext.get().actor()).update();
            logs.audit("SAVE", "StorageConfig", "1", null, Map.of("provider", "LOCAL"));
            return;
        }
        String cipher = blank(r.secretKey()) ? null : storage.encrypt(r.secretKey().trim());
        jdbc.sql("""
                        update storage_config set provider = ?, local_path = ?, endpoint = ?, region = ?, bucket = ?, access_key = ?,
                          secret_cipher = coalesce(?, secret_cipher), path_style = ?, max_file_mb = ?, updated_by = ?, updated_at = utc_timestamp(6) where id = 1""")
                .params(Arrays.asList(r.provider(), emptyToNull(r.localPath()), emptyToNull(r.endpoint()), emptyToNull(r.region()), emptyToNull(r.bucket()),
                        emptyToNull(r.accessKey()), cipher, r.pathStyle() == null || r.pathStyle(), r.maxFileMb(), RequestContext.get().actor())).update();
        // the secret is not written to the audit trail
        logs.audit("SAVE", "StorageConfig", "1", null, Map.of("provider", r.provider(), "bucket", Objects.toString(r.bucket(), ""), "keyChanged", cipher != null));
    }

    /** Writes a small file, reads it back and deletes it, using what is saved. */
    @PostMapping("/test")
    @PreAuthorize("hasAuthority('PLT.STORAGE.EDIT')")
    public Map<String, Object> test() {
        owner();
        String problem = storage.check();
        return problem == null ? Map.of("ok", true, "message", "Saved, read back and removed a test file.") : Map.of("ok", false, "message", problem);
    }

    /** What every organisation stores, against its plan, with the extra space to charge for. */
    @GetMapping("/usage")
    @PreAuthorize("hasAuthority('PLT.STORAGE.VIEW')")
    public Map<String, Object> usage() {
        owner();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select t.id tenantId, t.name organisation, coalesce(u.files, 0) files, coalesce(u.bytes, 0) bytes, p.name plan,
                               p.included_storage_gb includedGb, p.storage_price_per_gb pricePerGb, s.storage_cap_gb capGb
                        from tenant t
                        left join (select tenant_id, count(*) files, sum(size_bytes) bytes from stored_file where deleted_at is null group by tenant_id) u on u.tenant_id = t.id
                        left join tenant_subscription s on s.tenant_id = t.id left join billing_plan p on p.id = s.plan_id
                        where not t.platform order by bytes desc""").query().listOfRows();
        long total = 0;
        BigDecimal extra = BigDecimal.ZERO;
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            long bytes = ((Number) r.get("bytes")).longValue();
            total += bytes;
            Map<String, Object> m = new LinkedHashMap<>(r);
            BigDecimal usedGb = FileController.gb(bytes);
            BigDecimal over = r.get("includedGb") == null ? BigDecimal.ZERO : usedGb.subtract((BigDecimal) r.get("includedGb")).max(BigDecimal.ZERO).setScale(1, RoundingMode.UP);
            BigDecimal charge = r.get("pricePerGb") == null ? BigDecimal.ZERO : over.multiply((BigDecimal) r.get("pricePerGb")).setScale(2, RoundingMode.HALF_UP);
            m.put("usedGb", usedGb);
            m.put("overGb", over);
            m.put("charge", charge);
            extra = extra.add(charge);
            out.add(m);
        }
        return Map.of("organisations", out, "totalBytes", total, "extraCharge", extra);
    }

    /** A hard limit for one organisation: uploads stop when it is reached. Empty removes the limit. */
    @PutMapping("/cap/{tenantId}")
    @PreAuthorize("hasAuthority('PLT.STORAGE.EDIT')")
    public void cap(@PathVariable long tenantId, @Valid @RequestBody Cap r) {
        owner();
        if (jdbc.sql("select count(*) from tenant where id = ? and not platform").param(tenantId).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        jdbc.sql("insert into tenant_subscription (tenant_id, storage_cap_gb, updated_at) values (?, ?, utc_timestamp(6)) on duplicate key update storage_cap_gb = values(storage_cap_gb)")
                .params(tenantId, r.capGb()).update();
        logs.audit("SET_CAP", "Organisation", tenantId, null, r);
    }

    private static boolean truth(Object v) {
        return v instanceof Boolean b ? b : v instanceof Number n && n.intValue() != 0;
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }

    private static String emptyToNull(String s) {
        return blank(s) ? null : s.trim();
    }
}
