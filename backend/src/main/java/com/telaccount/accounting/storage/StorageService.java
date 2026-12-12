package com.telaccount.accounting.storage;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.time.LocalDate;
import java.util.*;

/**
 * Keeps every uploaded file in a folder named after its company, with a folder for each branch:
 * <pre>acme-pvt-ltd-12 / harare-branch-31 / loan-document / 2026 / 3f2a…_id-card.pdf</pre>
 * The folder name carries the company's id so two companies with the same name never share one, and a renamed company
 * keeps finding its files because each file's full path is stored when it is saved.
 */
@Service
public class StorageService {
    public record Stored(long id, String fileName, String contentType, long size) {
    }

    public record Download(String fileName, String contentType, long size, InputStream content) {
    }

    private record Config(String provider, String localPath, String endpoint, String region, String bucket, String accessKey, String secretCipher,
                          boolean pathStyle, int maxFileMb, String stamp) {
    }

    private static final Set<String> EXTENSIONS = Set.of("pdf", "png", "jpg", "jpeg", "gif", "webp", "docx", "xlsx", "pptx", "doc", "xls", "ppt", "csv", "txt");

    private final JdbcClient jdbc;
    private final String secretKey;
    private final String defaultLocalPath;
    private volatile String builtStamp;
    private volatile ObjectStore remote;

    StorageService(JdbcClient jdbc, @Value("${app.secret-key}") String secretKey, @Value("${app.storage.local-path:./storage}") String defaultLocalPath) {
        this.jdbc = jdbc;
        this.secretKey = secretKey;
        this.defaultLocalPath = defaultLocalPath;
    }

    // ---- saving, reading, removing

    /** Checks the file, keeps it in the company's folder and records it. Returns what was stored. */
    public Stored save(String originalName, byte[] content, String purpose, String entityType, Long entityId) {
        RequestContext c = RequestContext.get();
        if (c.companyId() == null) {
            throw ApiException.bad("Select a company first");
        }
        Config cfg = config();
        if (content == null || content.length == 0) {
            throw ApiException.bad("The file is empty");
        }
        if (content.length > cfg.maxFileMb() * 1024L * 1024L) {
            throw ApiException.bad("Files can be up to " + cfg.maxFileMb() + " MB");
        }
        String name = cleanName(originalName);
        String type = sniff(content, name);
        if (type == null) {
            throw ApiException.bad("That file type is not accepted. Upload a PDF, picture (PNG, JPG, GIF, WebP), Word, Excel, PowerPoint, CSV or text file");
        }
        BigDecimal cap = jdbc.sql("select storage_cap_gb from tenant_subscription where tenant_id = ?").param(c.tenantId()).query(BigDecimal.class).list().stream()
                .filter(Objects::nonNull).findFirst().orElse(null);
        if (cap != null && used(c.tenantId()) + content.length > cap.multiply(BigDecimal.valueOf(1L << 30)).longValue()) {
            throw ApiException.bad("Your organisation's file storage is full (" + cap.stripTrailingZeros().toPlainString() + " GB). Delete files you no longer need, or ask for more space");
        }
        String key = folder(c.companyId(), c.branchId()) + "/" + slug(purpose, "file") + "/" + LocalDate.now().getYear() + "/" + UUID.randomUUID() + "_" + name;
        try {
            store(cfg).put(key, content, type);
        } catch (IOException e) {
            throw ApiException.bad("The file could not be saved to storage: " + shortMessage(e));
        }
        try {
            var holder = new GeneratedKeyHolder();
            jdbc.sql("""
                            insert into stored_file (tenant_id, company_id, branch_id, provider, object_key, file_name, content_type, size_bytes, purpose,
                              entity_type, entity_id, uploaded_by, uploaded_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), cfg.provider(), key, name, type, (long) content.length, purpose,
                            entityType, entityId, c.actor())).update(holder);
            return new Stored(holder.getKey().longValue(), name, type, content.length);
        } catch (RuntimeException e) {
            try {
                store(cfg).delete(key);
            } catch (IOException ignored) {
                // nothing more to do: the object is orphaned, the record never existed
            }
            throw e;
        }
    }

    /** The file's bytes, for someone allowed to see this company's documents. */
    public Download open(long id) {
        Map<String, Object> f = find(id);
        Config cfg = config();
        try {
            InputStream in = storeFor((String) f.get("provider"), cfg).get((String) f.get("object_key"));
            return new Download((String) f.get("file_name"), (String) f.get("content_type"), ((Number) f.get("size_bytes")).longValue(), in);
        } catch (IOException e) {
            throw ApiException.bad("The file could not be read from storage: " + shortMessage(e));
        }
    }

    /** A file of any organisation, for the system owner checking a proof of payment. The caller must have checked that it is the owner. */
    public Download openAny(long id) {
        List<Map<String, Object>> rows = jdbc.sql("select provider, object_key, file_name, content_type, size_bytes from stored_file where id = ? and deleted_at is null").param(id).query().listOfRows();
        if (rows.isEmpty()) {
            throw ApiException.notFound();
        }
        Map<String, Object> f = rows.getFirst();
        try {
            InputStream in = storeFor((String) f.get("provider"), config()).get((String) f.get("object_key"));
            return new Download((String) f.get("file_name"), (String) f.get("content_type"), ((Number) f.get("size_bytes")).longValue(), in);
        } catch (IOException e) {
            throw ApiException.bad("The file could not be read from storage: " + shortMessage(e));
        }
    }

    /** Removes the file from storage and from the company's list, freeing the space it used. */
    public void remove(long id) {
        Map<String, Object> f = find(id);
        try {
            storeFor((String) f.get("provider"), config()).delete((String) f.get("object_key"));
        } catch (IOException e) {
            throw ApiException.bad("The file could not be deleted from storage: " + shortMessage(e));
        }
        jdbc.sql("update stored_file set deleted_at = utc_timestamp(6) where id = ?").param(id).update();
    }

    private Map<String, Object> find(long id) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select provider, object_key, file_name, content_type, size_bytes from stored_file
                        where id = ? and tenant_id = ? and company_id = ? and deleted_at is null
                          and (? or branch_id is null or branch_id = ?)""")
                .params(id, c.tenantId(), c.companyId(), c.companyWide(), c.branchId()).query().listOfRows();
        if (rows.isEmpty()) {
            throw ApiException.notFound();
        }
        return rows.getFirst();
    }

    // ---- how much is used

    /** Bytes held by an organisation, for the space limit and for billing. */
    public long used(long tenantId) {
        return jdbc.sql("select coalesce(sum(size_bytes), 0) from stored_file where tenant_id = ? and deleted_at is null").param(tenantId).query(Long.class).single();
    }

    // ---- where files live

    private Config config() {
        return jdbc.sql("""
                        select provider, local_path, endpoint, region, bucket, access_key, secret_cipher, path_style, max_file_mb,
                               coalesce(cast(updated_at as char), '') stamp from storage_config where id = 1""")
                .query((rs, n) -> new Config(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
                        rs.getString(7), rs.getBoolean(8), rs.getInt(9), rs.getString(10))).single();
    }

    private ObjectStore store(Config cfg) {
        return storeFor(cfg.provider(), cfg);
    }

    /** Files remember the provider they were saved with, so switching providers never strands what is already stored. */
    private ObjectStore storeFor(String provider, Config cfg) {
        if (provider.equals("LOCAL")) {
            return new LocalObjectStore(Path.of(cfg.localPath() == null || cfg.localPath().isBlank() ? defaultLocalPath : cfg.localPath()));
        }
        if (cfg.bucket() == null || cfg.accessKey() == null || cfg.secretCipher() == null) {
            throw ApiException.bad("File storage has not been set up. The platform owner chooses it under Platform Control > File Storage");
        }
        ObjectStore built = remote;
        if (built == null || !cfg.stamp().equals(builtStamp)) {
            synchronized (this) {
                built = new S3ObjectStore(cfg.endpoint(), cfg.region(), cfg.bucket(), cfg.accessKey(), decrypt(cfg.secretCipher()), cfg.pathStyle());
                remote = built;
                builtStamp = cfg.stamp();
            }
        }
        return built;
    }

    /** Used by the platform owner's "test" button: writes, reads back and removes a small file using the settings as saved. */
    String check() {
        Config cfg = config();
        String key = "_akery-check/" + UUID.randomUUID() + ".txt";
        byte[] text = "Akery storage check".getBytes(StandardCharsets.UTF_8);
        try {
            ObjectStore s = store(cfg);
            s.put(key, text, "text/plain");
            try (InputStream in = s.get(key)) {
                if (!Arrays.equals(in.readAllBytes(), text)) {
                    throw new IOException("what was read back differs from what was written");
                }
            }
            s.delete(key);
            return null;
        } catch (IOException | RuntimeException e) {
            return shortMessage(e);
        }
    }

    String encrypt(String secret) {
        if (secretKey.length() < 24) {
            throw ApiException.bad("The server has no APP_SECRET_KEY, so keys cannot be stored");
        }
        byte[] salt = new byte[8];
        new SecureRandom().nextBytes(salt);
        String hex = HexFormat.of().formatHex(salt);
        return hex + ":" + Encryptors.delux(secretKey, hex).encrypt(secret);
    }

    private String decrypt(String cipher) {
        String[] parts = cipher.split(":", 2);
        return Encryptors.delux(secretKey, parts[0]).decrypt(parts[1]);
    }

    // ---- folder names and file checks

    /** companies and branches become folder names: lower case, letters and digits, with the id on the end. */
    private String folder(long company, Long branch) {
        String c = jdbc.sql("select name from company where id = ?").param(company).query(String.class).list().stream().findFirst().orElse("company");
        String b = "_company";
        if (branch != null) {
            b = slug(jdbc.sql("select name from branch where id = ?").param(branch).query(String.class).list().stream().findFirst().orElse("branch"), "branch") + "-" + branch;
        }
        return slug(c, "company") + "-" + company + "/" + b;
    }

    static String slug(String text, String fallback) {
        String s = Normalizer.normalize(text == null ? "" : text, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
        if (s.length() > 40) {
            s = s.substring(0, 40).replaceAll("-+$", "");
        }
        return s.isEmpty() ? fallback : s;
    }

    private static String cleanName(String original) {
        String n = Objects.toString(original, "file").replace('\\', '/');
        n = n.substring(n.lastIndexOf('/') + 1).replaceAll("[^A-Za-z0-9._ -]", "_").trim();
        if (n.isEmpty() || n.startsWith(".")) {
            n = "file" + n;
        }
        return n.length() > 120 ? n.substring(n.length() - 120) : n;
    }

    /** The real type, judged from the first bytes and the extension together, never from what the browser says. */
    static String sniff(byte[] b, String name) {
        int dot = name.lastIndexOf('.');
        String ext = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
        if (!EXTENSIONS.contains(ext)) {
            return null;
        }
        boolean zip = b.length > 4 && b[0] == 'P' && b[1] == 'K' && b[2] == 3 && b[3] == 4;
        boolean ole = b.length > 4 && (b[0] & 0xFF) == 0xD0 && (b[1] & 0xFF) == 0xCF && (b[2] & 0xFF) == 0x11 && (b[3] & 0xFF) == 0xE0;
        return switch (ext) {
            case "pdf" -> b.length > 5 && new String(b, 0, 5, StandardCharsets.ISO_8859_1).equals("%PDF-") ? "application/pdf" : null;
            case "png" -> b.length > 4 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G' ? "image/png" : null;
            case "jpg", "jpeg" -> b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF ? "image/jpeg" : null;
            case "gif" -> b.length > 4 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8' ? "image/gif" : null;
            case "webp" -> b.length > 12 && new String(b, 0, 4, StandardCharsets.ISO_8859_1).equals("RIFF") && new String(b, 8, 4, StandardCharsets.ISO_8859_1).equals("WEBP") ? "image/webp" : null;
            case "docx" -> zip ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : null;
            case "xlsx" -> zip ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : null;
            case "pptx" -> zip ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : null;
            case "doc" -> ole ? "application/msword" : null;
            case "xls" -> ole ? "application/vnd.ms-excel" : null;
            case "ppt" -> ole ? "application/vnd.ms-powerpoint" : null;
            default -> {
                // csv and txt: text only
                for (int i = 0; i < Math.min(b.length, 8192); i++) {
                    if (b[i] == 0) {
                        yield null;
                    }
                }
                yield ext.equals("csv") ? "text/csv" : "text/plain";
            }
        };
    }

    private static String shortMessage(Exception e) {
        String m = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        return m.length() > 200 ? m.substring(0, 200) : m;
    }
}
