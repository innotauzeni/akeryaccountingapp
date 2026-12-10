package com.telaccount.accounting.platform.numbering;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Configurable document numbers. Tokens: {BRANCH} {COMPANY} {YYYY} {YY} {MM} {SEQ:n}.
 * The counter row stays locked until the caller commits, so a rolled back document leaves no gap.
 */
@Service
public class NumberingService {
    private static final Pattern SEQ = Pattern.compile("\\{SEQ(?::(\\d{1,2}))?}");

    private final NumberSequenceRepository sequences;
    private final JdbcClient jdbc;

    NumberingService(NumberSequenceRepository sequences, JdbcClient jdbc) {
        this.sequences = sequences;
        this.jdbc = jdbc;
    }

    /**
     * Gives a new company the default numbering for every kind of document. Done once when the company is made, so the first
     * documents of a busy day never race to create it.
     */
    public void seed(Long tenantId, Long companyId) {
        jdbc.sql("""
                insert ignore into number_sequence (tenant_id, company_id, document_type, pattern, reset_period, uuid, created_at)
                select ?, ?, code, default_pattern, default_reset, uuid(), now(6) from document_type""")
                .params(tenantId, companyId).update();
    }

    /** The branch's own sequence, else the company's, created from the document type default. */
    @Transactional(propagation = Propagation.MANDATORY)
    public NumberSequence sequence(Long companyId, Long branchId, String documentType) {
        return sequences.findByCompanyIdAndBranchIdAndDocumentType(companyId, branchId, documentType)
                .or(() -> sequences.findByCompanyIdAndBranchIdAndDocumentType(companyId, 0L, documentType))
                .orElseGet(() -> {
                    jdbc.sql("""
                            insert ignore into number_sequence (tenant_id, company_id, document_type, pattern, reset_period, uuid, created_at)
                            select ?, ?, code, default_pattern, default_reset, ?, now(6) from document_type where code = ?""")
                            .params(RequestContext.get().tenantId(), companyId, UUID.randomUUID().toString(), documentType).update();
                    // Another request may have created it at the same moment, so read it with a locking read
                    return sequences.findLatest(companyId, 0L, documentType)
                            .orElseThrow(() -> ApiException.bad("Unknown document type " + documentType));
                });
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public String next(NumberSequence s, Long branchId, LocalDate date) {
        String period = switch (s.getResetPeriod()) {
            case "YEAR" -> String.valueOf(date.getYear());
            case "MONTH" -> "%d-%02d".formatted(date.getYear(), date.getMonthValue());
            default -> "ALL";
        };
        // Raising the first number moves the sequence forward; it never goes back, so numbers are not reused.
        // A pattern that shows the branch counts per branch; otherwise all branches share one counter.
        long counterBranch = s.getPattern().contains("{BRANCH}") ? branchId : 0;
        jdbc.sql("""
                insert into number_counter (sequence_id, branch_id, period_key, current_value) values (?, ?, ?, last_insert_id(?))
                on duplicate key update current_value = last_insert_id(greatest(current_value + 1, ?))""")
                .params(s.getId(), counterBranch, period, s.getStartNumber(), s.getStartNumber()).update();
        long value = jdbc.sql("select last_insert_id()").query(Long.class).single();
        return format(s.getPattern(), code("branch", branchId), code("company", s.getCompanyId()), date, value);
    }

    private String code(String table, Long id) {
        return jdbc.sql("select code from " + table + " where id = ? and tenant_id = ?")
                .params(id, RequestContext.get().tenantId()).query(String.class).single();
    }

    public static String format(String pattern, String branch, String company, LocalDate date, long value) {
        String text = pattern.replace("{BRANCH}", branch).replace("{COMPANY}", company)
                .replace("{YYYY}", String.valueOf(date.getYear()))
                .replace("{YY}", "%02d".formatted(date.getYear() % 100))
                .replace("{MM}", "%02d".formatted(date.getMonthValue()));
        Matcher m = SEQ.matcher(text);
        return m.replaceAll(r -> {
            String digits = String.valueOf(value);
            int width = r.group(1) == null ? 1 : Integer.parseInt(r.group(1));
            return "0".repeat(Math.max(0, width - digits.length())) + digits;
        });
    }

    /** Refuses patterns that would eventually repeat a number. */
    public static void validate(String pattern, String resetPeriod) {
        if (!SEQ.matcher(pattern).find()) {
            throw ApiException.bad("The pattern must contain {SEQ} or {SEQ:n}");
        }
        boolean year = pattern.contains("{YYYY}") || pattern.contains("{YY}");
        if (resetPeriod.equals("YEAR") && !year || resetPeriod.equals("MONTH") && !(year && pattern.contains("{MM}"))) {
            throw ApiException.bad("A sequence that restarts needs the year (and month) in its pattern");
        }
        if (pattern.length() > 40) {
            throw ApiException.bad("The pattern is too long");
        }
    }
}
