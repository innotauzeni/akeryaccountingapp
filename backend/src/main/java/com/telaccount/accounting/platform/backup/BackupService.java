package com.telaccount.accounting.platform.backup;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Comparator;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.GZIPOutputStream;

/**
 * Copies the whole database to a compressed file with mysqldump. The password reaches mysqldump through a login file
 * that exists only while it runs, never on the command line. Files are named by the server, never by a request.
 */
@Service
public class BackupService {
    private static final Logger log = LoggerFactory.getLogger(BackupService.class);
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");

    public record Settings(String folder, String program, boolean programFound, boolean scheduled, String schedule, int keepDays, boolean running,
                           String copyDir, boolean includeFiles, String problem) {
    }

    private final JdbcClient jdbc;
    private final Path folder;
    private final String program, url, user, password, schedule;
    private final boolean enabled;
    private final int keepDays;
    private final AtomicBoolean running = new AtomicBoolean();
    private final com.telaccount.accounting.platform.cluster.JobLock jobs;
    private final String defaultFiles;
    private final boolean catchUp;

    BackupService(JdbcClient jdbc, @Value("${app.backup.dir:backups}") String dir, @Value("${app.backup.mysqldump:mysqldump}") String program,
                  @Value("${app.backup.enabled:true}") boolean enabled, @Value("${app.backup.cron:0 30 23 * * *}") String schedule,
                  @Value("${app.backup.keep-days:30}") int keepDays, @Value("${spring.datasource.url}") String url,
                  @Value("${spring.datasource.username:}") String user, @Value("${spring.datasource.password:}") String password,
                  com.telaccount.accounting.platform.cluster.JobLock jobs, @Value("${app.storage.local-path:./storage}") String files,
                  @Value("${app.backup.catch-up:true}") boolean catchUp) {
        this.defaultFiles = files;
        this.catchUp = catchUp;
        this.jobs = jobs;
        this.jdbc = jdbc;
        this.folder = Path.of(dir).toAbsolutePath().normalize();
        this.program = locate(program);
        this.enabled = enabled;
        this.schedule = schedule;
        this.keepDays = Math.max(1, keepDays);
        this.url = url;
        this.user = user;
        this.password = password;
    }

    public Settings settings() {
        boolean found = programFound();
        return new Settings(folder.toString(), program, found, enabled, schedule, keepDays, running.get(), copyDir(), includeFiles(), problem());
    }

    /** What is wrong with the backups right now, in words, or null when all is well. */
    public String problem() {
        Map<String, Object> last = jdbc.sql("select status, message from db_backup order by id desc limit 1").query().listOfRows().stream().findFirst().orElse(null);
        if (last == null) {
            return "No backup has been taken yet";
        }
        if ("FAILED".equals(last.get("status"))) {
            return "The last backup failed: " + last.get("message");
        }
        if (jdbc.sql("select count(*) from db_backup where status = 'DONE' and created_at > utc_timestamp(6) - interval 26 hour").query(Long.class).single() == 0) {
            return "There has been no successful backup for more than a day";
        }
        return last.get("message") == null ? null : "The last backup was made, but " + last.get("message");
    }

    public void configure(String copyDir, boolean includeFiles) {
        String copy = copyDir == null || copyDir.isBlank() ? null : copyDir.trim();
        if (copy != null) {
            Path target = Path.of(copy).toAbsolutePath().normalize();
            if (target.equals(folder)) {
                throw new IllegalStateException("Choose a different folder from the backup folder itself, ideally on another drive");
            }
            try {
                Files.createDirectories(target);
                Files.delete(Files.createTempFile(target, "akery-", ".test"));
            } catch (IOException e) {
                throw new IllegalStateException("The application cannot write to " + target + ": " + e.getMessage());
            }
        }
        jdbc.sql("update backup_setting set copy_dir = ?, include_files = ? where id = 1").param(copy).param(includeFiles).update();
    }

    private String copyDir() {
        return jdbc.sql("select copy_dir from backup_setting where id = 1").query((rs, i) -> Optional.ofNullable(rs.getString(1))).single().orElse(null);
    }

    private boolean includeFiles() {
        return jdbc.sql("select include_files from backup_setting where id = 1").query(Boolean.class).single();
    }

    /** The uploaded files, when this server keeps them in a folder of its own (cloud storage is the provider's to back up). */
    private Path uploads() {
        Map<String, Object> s = jdbc.sql("select provider, local_path from storage_config where id = 1").query().listOfRows().stream().findFirst().orElse(null);
        if (s != null && !"LOCAL".equals(s.get("provider"))) {
            return null;
        }
        String path = s == null ? null : (String) s.get("local_path");
        Path dir = Path.of(path == null || path.isBlank() ? defaultFiles : path).toAbsolutePath().normalize();
        return Files.isDirectory(dir) ? dir : null;
    }

    private void zip(Path source, Path target) throws IOException {
        Path part = target.resolveSibling(target.getFileName() + ".part");
        try (ZipOutputStream out = new ZipOutputStream(Files.newOutputStream(part)); Stream<Path> all = Files.walk(source)) {
            // never the backups themselves, if someone keeps them inside the files folder
            for (Path file : all.filter(Files::isRegularFile).filter(f -> !f.startsWith(folder)).toList()) {
                out.putNextEntry(new ZipEntry(source.relativize(file).toString().replace('\\', '/')));
                Files.copy(file, out);
                out.closeEntry();
            }
        }
        Files.move(part, target, StandardCopyOption.REPLACE_EXISTING);
    }

    /** mysqldump is often not on the PATH on Windows: look where the usual installers put it. */
    private static String locate(String configured) {
        if (!configured.equals("mysqldump") || !System.getProperty("os.name", "").startsWith("Windows")) {
            return configured;
        }
        for (String root : List.of("C:/laragon/bin/mysql", "C:/Program Files/MySQL", "C:/xampp", "C:/Program Files/MariaDB")) {
            Path dir = Path.of(root);
            if (!Files.isDirectory(dir)) {
                continue;
            }
            try (Stream<Path> found = Files.find(dir, 3, (f, a) -> f.getFileName() != null && f.getFileName().toString().equalsIgnoreCase("mysqldump.exe"))) {
                Optional<Path> newest = found.max(Comparator.comparing(Path::toString));
                if (newest.isPresent()) {
                    return newest.get().toString();
                }
            } catch (IOException ignored) {
                // try the next place
            }
        }
        return configured;
    }

    /** A computer that was switched off at the appointed hour takes the backup once it is running again. */
    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT10M")
    void catchUp() {
        if (enabled && catchUp && jdbc.sql("select count(*) from db_backup where status = 'DONE' and created_at > utc_timestamp(6) - interval 24 hour").query(Long.class).single() == 0
                && jdbc.sql("select count(*) from db_backup where created_at > utc_timestamp(6) - interval 6 hour").query(Long.class).single() == 0) {
            jobs.run("backup-catch-up", java.time.Duration.ofMinutes(10), false, () -> run("SCHEDULED", "scheduler (catch-up)"));
        }
    }

    /** The file of a recorded backup, and only if it really is inside the backup folder. */
    public Path fileOf(String fileName) {
        Path file = folder.resolve(fileName).normalize();
        if (!file.startsWith(folder) || !file.getFileName().toString().equals(fileName) || !Files.isRegularFile(file)) {
            return null;
        }
        return file;
    }

    public void delete(String fileName) throws IOException {
        Path file = folder.resolve(fileName).normalize();
        if (file.startsWith(folder) && file.getFileName().toString().equals(fileName)) {
            Files.deleteIfExists(file);
        }
    }

    @Scheduled(cron = "${app.backup.cron:0 30 23 * * *}")
    void nightly() {
        // Every server fires at the same moment; the one that takes the lock backs up, and the lock outlasts the others' firing
        if (enabled) {
            jobs.run("backup-nightly", java.time.Duration.ofMinutes(10), false, () -> run("SCHEDULED", "scheduler"));
        }
    }

    /** Takes one backup and records how it went. Returns the recorded row id. */
    public long run(String kind, String by) {
        if (!running.compareAndSet(false, true)) {
            throw new IllegalStateException("A backup is already running");
        }
        long started = System.nanoTime();
        String name = "telaccount-" + LocalDateTime.now().format(STAMP) + ".sql.gz";
        String status = "DONE", message = null, filesName = null;
        long size = 0;
        try {
            Files.createDirectories(folder);
            size = dump(folder.resolve(name));
            // The database is the record. Trouble with the files or the second copy is reported, without losing it.
            try {
                Path uploads = includeFiles() ? uploads() : null;
                if (uploads != null) {
                    filesName = name.replace("telaccount-", "akery-files-").replace(".sql.gz", ".zip");
                    zip(uploads, folder.resolve(filesName));
                }
                String copy = copyDir();
                if (copy != null) {
                    Path target = Path.of(copy);
                    Files.createDirectories(target);
                    Files.copy(folder.resolve(name), target.resolve(name), StandardCopyOption.REPLACE_EXISTING);
                    if (filesName != null) {
                        Files.copy(folder.resolve(filesName), target.resolve(filesName), StandardCopyOption.REPLACE_EXISTING);
                    }
                }
            } catch (IOException e) {
                message = clip("the files or the second copy failed: " + e.getMessage());
                log.error("Backup copy failed: {}", message);
            }
            prune();
        } catch (Exception e) {
            status = "FAILED";
            message = clip(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            log.error("Database backup failed: {}", message);
            // The system owner sees it under System Errors, not only in this page's list
            jdbc.sql("insert into system_error_log (tenant_id, correlation_id, source, severity, message, endpoint, status, created_at) values (0, uuid(), 'SERVER', 'ERROR', ?, 'Database backup', 'NEW', utc_timestamp(6))")
                    .param("Database backup failed (" + kind.toLowerCase() + "): " + message).update();
            try {
                Files.deleteIfExists(folder.resolve(name));
            } catch (IOException ignored) {
                // nothing to clean up
            }
        } finally {
            running.set(false);
        }
        jdbc.sql("insert into db_backup (file_name, size_bytes, kind, status, message, seconds, created_by, created_at, files_name) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6), ?)")
                .param(name).param(size).param(kind).param(status).param(message).param((int) TimeUnit.NANOSECONDS.toSeconds(System.nanoTime() - started)).param(by).param(filesName).update();
        return jdbc.sql("select max(id) from db_backup").query(Long.class).single();
    }

    private long dump(Path target) throws IOException, InterruptedException {
        // jdbc:mysql://host:port/database?options
        URI uri = URI.create(url.replaceFirst("^jdbc:", ""));
        String database = uri.getPath().replaceFirst("^/", "");
        Path login = Files.createTempFile("akery-", ".cnf");
        Path part = target.resolveSibling(target.getFileName() + ".part");
        try {
            Files.writeString(login, "[client]\nhost=" + uri.getHost() + "\nport=" + (uri.getPort() < 0 ? 3306 : uri.getPort())
                    + "\nuser=" + quote(user) + "\npassword=" + quote(password) + "\n", StandardCharsets.UTF_8);
            Process p = new ProcessBuilder(List.of(program, "--defaults-extra-file=" + login, "--single-transaction", "--routines", "--triggers",
                    "--hex-blob", "--no-tablespaces", "--set-gtid-purged=OFF", database)).start();
            // The error text is read on its own thread, or a full pipe could stop mysqldump.
            StringBuilder errors = new StringBuilder();
            Thread reader = Thread.ofVirtual().start(() -> {
                try (InputStream in = p.getErrorStream()) {
                    errors.append(new String(in.readNBytes(4000), StandardCharsets.UTF_8));
                } catch (IOException ignored) {
                    // the exit code tells the story
                }
            });
            try (InputStream in = p.getInputStream(); OutputStream out = new GZIPOutputStream(Files.newOutputStream(part))) {
                in.transferTo(out);
            }
            if (!p.waitFor(10, TimeUnit.MINUTES)) {
                p.destroyForcibly();
                throw new IOException("mysqldump took longer than 10 minutes");
            }
            reader.join(2000);
            if (p.exitValue() != 0) {
                throw new IOException("mysqldump failed: " + errors.toString().replace(password.isEmpty() ? "\u0000" : password, "***").trim());
            }
            Files.move(part, target, StandardCopyOption.REPLACE_EXISTING);
            return Files.size(target);
        } finally {
            Files.deleteIfExists(login);
            Files.deleteIfExists(part);
        }
    }

    private void prune() {
        String copy = copyDir();
        for (String name : jdbc.sql("select file_name from db_backup where created_at < utc_timestamp(6) - interval ? day union all select files_name from db_backup where files_name is not null and created_at < utc_timestamp(6) - interval ? day")
                .param(keepDays).param(keepDays).query(String.class).list()) {
            try {
                delete(name);
                if (copy != null) {
                    Files.deleteIfExists(Path.of(copy).resolve(name));
                }
            } catch (IOException e) {
                log.warn("Could not remove old backup {}", name);
            }
        }
        jdbc.sql("delete from db_backup where created_at < utc_timestamp(6) - interval ? day").param(keepDays).update();
    }

    private boolean programFound() {
        try {
            Process p = new ProcessBuilder(program, "--version").redirectErrorStream(true).start();
            p.getInputStream().readAllBytes();
            return p.waitFor(10, TimeUnit.SECONDS) && p.exitValue() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    private static String quote(String value) {
        return "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    private static String clip(String text) {
        return text.length() > 480 ? text.substring(0, 480) : text;
    }
}
