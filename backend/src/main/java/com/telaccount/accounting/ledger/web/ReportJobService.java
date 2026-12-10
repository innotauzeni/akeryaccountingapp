package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.platform.cluster.JobLock;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

/**
 * Reports too big to wait for on a screen: prepared on a background thread, one row at a time from the database so memory
 * stays small however large the report is, compressed, and kept in the database in pieces for a few days. Any server of a
 * group can hand the file out. The job runs with the signed-in person's own view of the data.
 */
@Service
class ReportJobService {
    private static final Logger log = LoggerFactory.getLogger(ReportJobService.class);
    static final long MAX_ROWS = 5_000_000L;
    private static final int CHUNK = 1 << 20;

    private final JdbcClient jdbc;
    private final DataSource dataSource;
    private final tools.jackson.databind.ObjectMapper json;
    private final ReportController reports;
    private final JobLock jobs;
    private final ExecutorService pool = Executors.newFixedThreadPool(2, task -> {
        Thread t = new Thread(task, "report-job");
        t.setDaemon(true);
        return t;
    });

    ReportJobService(JdbcClient jdbc, DataSource dataSource, tools.jackson.databind.ObjectMapper json, ReportController reports, JobLock jobs) {
        this.jdbc = jdbc;
        this.dataSource = dataSource;
        this.json = json;
        this.reports = reports;
        this.jobs = jobs;
    }

    long submit(String kind, String title, Map<String, Object> params) {
        RequestContext c = RequestContext.get();
        if (c.companyId() == null || c.branchId() == null && !c.companyWide()) {
            throw ApiException.forbidden("Select a company or branch");
        }
        if (jdbc.sql("select count(*) from report_job where tenant_id = ? and user_id = ? and status in ('QUEUED', 'RUNNING')").params(c.tenantId(), c.userId())
                .query(Long.class).single() >= 2) {
            throw ApiException.bad("Two downloads of yours are still being prepared. Wait for one to finish");
        }
        jdbc.sql("""
                        insert into report_job (tenant_id, company_id, branch_id, user_id, kind, title, params, status, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, 'QUEUED', utc_timestamp(6))""")
                .params(java.util.Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), c.userId(), kind, title, json.writeValueAsString(params))).update();
        long id = jdbc.sql("select max(id) from report_job where tenant_id = ? and user_id = ?").params(c.tenantId(), c.userId()).query(Long.class).single();
        var who = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        pool.execute(() -> execute(id, c, who, kind, params));
        return id;
    }

    private void execute(long id, RequestContext context, org.springframework.security.core.Authentication who, String kind, Map<String, Object> params) {
        RequestContext.set(context);
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(who);
        ChunkOut out = new ChunkOut(id);
        try {
            jdbc.sql("update report_job set status = 'RUNNING', started_at = utc_timestamp(6) where id = ?").param(id).update();
            long rows;
            try (Writer w = new OutputStreamWriter(new GZIPOutputStream(out, 65536), StandardCharsets.UTF_8)) {
                w.write('﻿'); // so a spreadsheet reads the letters correctly
                rows = switch (kind) {
                    case "general-ledger" -> generalLedger(w, params);
                    case "documents" -> documents(w, params);
                    default -> throw ApiException.bad("Unknown download");
                };
            }
            jdbc.sql("update report_job set status = 'DONE', row_count = ?, bytes = ?, finished_at = utc_timestamp(6) where id = ?").params(rows, out.total(), id).update();
        } catch (Exception e) {
            log.warn("Report download {} failed: {}", id, e.getMessage());
            jdbc.sql("delete from report_chunk where job_id = ?").param(id).update();
            String why = e instanceof ApiException ? e.getMessage() : "The report could not be prepared";
            jdbc.sql("update report_job set status = 'FAILED', error = ?, finished_at = utc_timestamp(6) where id = ?").params(why.length() > 480 ? why.substring(0, 480) : why, id).update();
        } finally {
            org.springframework.security.core.context.SecurityContextHolder.clearContext();
            RequestContext.clear();
        }
    }

// ---- the reports

    /** Every entry of every account for the dates, with the opening balance, the running balance and the closing balance of each. */
    private long generalLedger(Writer w, Map<String, Object> p) throws IOException, SQLException {
        LocalDate from = LocalDate.parse((String) p.get("from")), to = LocalDate.parse((String) p.get("to"));
        Long only = p.get("accountId") == null ? null : ((Number) p.get("accountId")).longValue();
        RequestContext c = RequestContext.get();
        List<ReportController.TrialRow> accounts = reports.trialBalance(from, to).rows().stream()
                .filter(r -> r.accountId() != null && (only == null || only.equals(r.accountId()))).toList();
        Set<Long> known = new HashSet<>();
        accounts.forEach(a -> known.add(a.accountId()));
        String sql = """
                select a.id account_id, j.journal_date, j.journal_number, coalesce(l.description, j.description) description, j.reference, b.name branch,
                       l.base_debit, l.base_credit
                from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id join branch b on b.id = j.branch_id
                where j.tenant_id = ? and j.company_id = ? and j.status in ('POSTED','REVERSED') and j.journal_date between ? and ?"""
                + (c.branchId() == null ? "" : " and j.branch_id = ?") + (only == null ? "" : " and l.account_id = ?")
                + " order by a.code, j.journal_date, j.id, l.line_no";
        long written = 0;
        w.write("Account,Name,Date,Journal,Description,Reference,Branch,Debit,Credit,Balance (debit +, credit -)\r\n");
        try (Connection con = dataSource.getConnection(); PreparedStatement ps = con.prepareStatement(sql, ResultSet.TYPE_FORWARD_ONLY, ResultSet.CONCUR_READ_ONLY)) {
            ps.setFetchSize(Integer.MIN_VALUE); // one row at a time, so a huge ledger never sits in memory
            int i = 1;
            ps.setLong(i++, c.tenantId());
            ps.setLong(i++, c.companyId());
            ps.setObject(i++, from);
            ps.setObject(i++, to);
            if (c.branchId() != null) {
                ps.setLong(i++, c.branchId());
            }
            if (only != null) {
                ps.setLong(i, only);
            }
            try (ResultSet rs = ps.executeQuery()) {
                boolean has = rs.next();
                for (ReportController.TrialRow account : accounts) {
                    while (has && !known.contains(rs.getLong("account_id"))) {
                        has = rs.next();
                    }
                    String head = text(account.code()) + "," + text(account.name()) + ",";
                    w.write(head + ",,Opening balance,,,,," + account.opening().toPlainString() + "\r\n");
                    BigDecimal balance = account.opening(), debit = BigDecimal.ZERO, credit = BigDecimal.ZERO;
                    while (has && rs.getLong("account_id") == account.accountId()) {
                        BigDecimal d = rs.getBigDecimal("base_debit"), cr = rs.getBigDecimal("base_credit");
                        balance = balance.add(d).subtract(cr);
                        debit = debit.add(d);
                        credit = credit.add(cr);
                        w.write(head + rs.getDate("journal_date").toLocalDate() + "," + text(rs.getString("journal_number")) + "," + text(rs.getString("description")) + ","
                                + text(rs.getString("reference")) + "," + text(rs.getString("branch")) + "," + (d.signum() == 0 ? "" : d.toPlainString()) + ","
                                + (cr.signum() == 0 ? "" : cr.toPlainString()) + "," + balance.toPlainString() + "\r\n");
                        has = rs.next();
                        if (++written > MAX_ROWS) {
                            throw ApiException.bad("That is more than " + MAX_ROWS + " lines. Choose shorter dates");
                        }
                    }
                    w.write(head + ",,Closing balance,,,," + debit.toPlainString() + "," + credit.toPlainString() + "," + balance.toPlainString() + "\r\n");
                }
            }
        }
        return written;
    }

    /** Every document of one kind (invoices, bills, credit notes...) dated within the range. */
    private long documents(Writer w, Map<String, Object> p) throws IOException, SQLException {
        LocalDate from = LocalDate.parse((String) p.get("from")), to = LocalDate.parse((String) p.get("to"));
        Kind kind = Arrays.stream(Kind.values()).filter(k -> k.slug.equals(p.get("documentKind"))).findFirst().orElseThrow(() -> ApiException.bad("Unknown kind of document"));
        RequestContext c = RequestContext.get();
        String sql = """
                select d.document_number, d.document_date, d.due_date, p.code party_code, p.name party, d.currency_code, d.exchange_rate, d.net_total, d.tax_total,
                       d.total, d.base_total, d.status, d.reference
                from trade_document d left join party p on p.id = d.party_id
                where d.tenant_id = ? and d.company_id = ? and d.document_type = ? and not d.is_deleted and d.document_date between ? and ?"""
                + (c.branchId() == null ? "" : " and d.branch_id = ?") + " order by d.document_date, d.id";
        long written = 0;
        w.write("Number,Date,Due,Code,Name,Currency,Rate,Net,Tax,Total,Total in base currency,Status,Reference\r\n");
        try (Connection con = dataSource.getConnection(); PreparedStatement ps = con.prepareStatement(sql, ResultSet.TYPE_FORWARD_ONLY, ResultSet.CONCUR_READ_ONLY)) {
            ps.setFetchSize(Integer.MIN_VALUE);
            int i = 1;
            ps.setLong(i++, c.tenantId());
            ps.setLong(i++, c.companyId());
            ps.setString(i++, kind.documentType);
            ps.setObject(i++, from);
            ps.setObject(i++, to);
            if (c.branchId() != null) {
                ps.setLong(i, c.branchId());
            }
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    w.write(text(rs.getString("document_number")) + "," + rs.getDate("document_date").toLocalDate() + "," + (rs.getDate("due_date") == null ? "" : rs.getDate("due_date").toLocalDate()) + ","
                            + text(rs.getString("party_code")) + "," + text(rs.getString("party")) + "," + text(rs.getString("currency_code")) + "," + rs.getBigDecimal("exchange_rate").toPlainString() + ","
                            + rs.getBigDecimal("net_total").toPlainString() + "," + rs.getBigDecimal("tax_total").toPlainString() + "," + rs.getBigDecimal("total").toPlainString() + ","
                            + rs.getBigDecimal("base_total").toPlainString() + "," + text(rs.getString("status")) + "," + text(rs.getString("reference")) + "\r\n");
                    if (++written > MAX_ROWS) {
                        throw ApiException.bad("That is more than " + MAX_ROWS + " documents. Choose shorter dates");
                    }
                }
            }
        }
        return written;
    }

    /** A cell of text for a CSV file. A leading = + - or @ is defused so a spreadsheet never runs it as a formula. */
    static String text(String value) {
        if (value == null) {
            return "";
        }
        String t = !value.isEmpty() && "=+-@\t\r".indexOf(value.charAt(0)) >= 0 ? "'" + value : value;
        return t.contains(",") || t.contains("\"") || t.contains("\n") || t.contains("\r") ? "\"" + t.replace("\"", "\"\"") + "\"" : t;
    }

    // ---- keeping and handing out the file

    /** The file as it was made, read back a piece at a time. */
    InputStream open(long id) {
        return new GZIPInputStreamOf(id);
    }

    private final class GZIPInputStreamOf extends InputStream {
        private final long job;
        private int seq;
        private byte[] current = new byte[0];
        private int at;
        private final InputStream gzip;

        GZIPInputStreamOf(long job) {
            this.job = job;
            try {
                this.gzip = new GZIPInputStream(new InputStream() {
                    @Override
                    public int read() throws IOException {
                        byte[] one = new byte[1];
                        return read(one, 0, 1) < 0 ? -1 : one[0] & 0xff;
                    }

                    @Override
                    public int read(byte[] b, int off, int len) throws IOException {
                        while (at >= current.length) {
                            List<byte[]> next = jdbc.sql("select data from report_chunk where job_id = ? and seq = ?").params(job, seq).query((rs, n) -> rs.getBytes(1)).list();
                            if (next.isEmpty()) {
                                return -1;
                            }
                            current = next.getFirst();
                            at = 0;
                            seq++;
                        }
                        int n = Math.min(len, current.length - at);
                        System.arraycopy(current, at, b, off, n);
                        at += n;
                        return n;
                    }
                }, 65536);
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        }

        @Override
        public int read() throws IOException {
            return gzip.read();
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            return gzip.read(b, off, len);
        }

        @Override
        public void close() throws IOException {
            gzip.close();
        }
    }

    /** Stores what is written to it a megabyte at a time. */
    private final class ChunkOut extends OutputStream {
        private final long job;
        private final ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        private int seq;
        private long total;

        ChunkOut(long job) {
            this.job = job;
        }

        long total() {
            return total;
        }

        @Override
        public void write(int b) {
            buffer.write(b);
            if (buffer.size() >= CHUNK) {
                save();
            }
        }

        @Override
        public void write(byte[] b, int off, int len) {
            buffer.write(b, off, len);
            if (buffer.size() >= CHUNK) {
                save();
            }
        }

        private void save() {
            if (buffer.size() == 0) {
                return;
            }
            jdbc.sql("insert into report_chunk (job_id, seq, data) values (?, ?, ?)").params(job, seq++, buffer.toByteArray()).update();
            total += buffer.size();
            buffer.reset();
        }

        @Override
        public void close() {
            save();
        }
    }

    /** Old downloads go after a week, and jobs a restart left half done are marked failed. */
    @Scheduled(fixedDelay = 3_600_000, initialDelay = 120_000)
    void sweep() {
        jobs.run("sweep-reports", Duration.ofMinutes(50), false, () -> {
            jdbc.sql("delete from report_job where created_at < utc_timestamp(6) - interval 7 day").update();
            jdbc.sql("""
                    update report_job set status = 'FAILED', error = 'It was stopped before it finished. Ask for it again', finished_at = utc_timestamp(6)
                    where status in ('QUEUED', 'RUNNING') and created_at < utc_timestamp(6) - interval 3 hour""").update();
        });
    }
}
