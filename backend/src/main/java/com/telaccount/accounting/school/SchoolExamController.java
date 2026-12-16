package com.telaccount.accounting.school;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Examination entries: ZIMSEC (Grade 7, O-Level, A-Level) or any other board. A session has the fee (a fee for each subject or one fee for the whole entry, and a late fee after the
 * deadline). Each candidate is entered with the subjects, the candidate number the board gives, and the fee that follows from them. Billing the session raises one invoice for each
 * family. The money is collected for the board, so it goes to a liability account until the school pays it over.
 */
@RestController
@RequestMapping("/api/school/exams")
@Transactional
class SchoolExamController {
    record SessionRow(long id, String board, String boardName, String examLevel, String levelName, String name, int examYear, BigDecimal feePerSubject, BigDecimal flatFee, BigDecimal lateFee,
                      String currencyCode, String entryDeadline, String centreNumber, String status, String notes, long entries, BigDecimal feeTotal, long billed) {
    }

    record SessionRequest(@NotBlank @Size(max = 40) String board, @NotBlank @Size(max = 40) String examLevel, @NotBlank @Size(max = 100) String name, @NotNull @Min(2000) @Max(2100) Integer examYear,
                          @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal feePerSubject, @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal flatFee,
                          @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal lateFee, @NotBlank String currencyCode, LocalDate entryDeadline, @Size(max = 30) String centreNumber,
                          @Pattern(regexp = "OPEN|CLOSED") String status, @Size(max = 300) String notes) {
    }

    record Enter(@NotEmpty @Size(max = 500) List<Long> studentIds, @NotEmpty @Size(max = 40) List<String> subjects) {
    }

    record EntryChange(@Size(max = 30) String candidateNumber, @Size(max = 40) List<String> subjects, @Pattern(regexp = "ENTERED|WITHDRAWN") String status) {
    }

    record Bill(Boolean post) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TransportLists lists;
    private final TradeService trade;
    private final EntityManager entities;
    private final SchoolAccounts accounts;

    SchoolExamController(JdbcClient jdbc, LogService logs, TransportLists lists, TradeService trade, EntityManager entities, SchoolAccounts accounts) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.lists = lists;
        this.trade = trade;
        this.entities = entities;
        this.accounts = accounts;
    }

    // ---- sessions

    @GetMapping("/sessions")
    @PreAuthorize("hasAuthority('SCH.EXAMSESSION.VIEW')")
    PageResult<SessionRow> sessions(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<SessionRow> rows = jdbc.sql("""
                select s.id, s.board, coalesce(b.name, s.board) boardName, s.exam_level examLevel, coalesce(l.name, s.exam_level) levelName, s.name, s.exam_year examYear, s.fee_per_subject feePerSubject, s.flat_fee flatFee,
                  s.late_fee lateFee, s.currency_code currencyCode, cast(s.entry_deadline as char) entryDeadline, s.centre_number centreNumber, s.status, s.notes,
                  (select count(*) from school_exam_entry e where e.session_id = s.id and e.status = 'ENTERED') entries,
                  (select coalesce(sum(e.fee), 0) from school_exam_entry e where e.session_id = s.id and e.status = 'ENTERED') feeTotal,
                  (select count(*) from school_exam_entry e where e.session_id = s.id and e.document_id is not null) billed
                from school_exam_session s left join transport_list b on b.company_id = s.company_id and b.list_key = 'EXAM_BOARD' and b.code = s.board
                left join transport_list l on l.company_id = s.company_id and l.list_key = 'EXAM_LEVEL' and l.code = s.exam_level
                where s.company_id = ? and s.tenant_id = ? order by s.exam_year desc, s.name""").params(c.companyId(), c.tenantId()).query(SessionRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + r.boardName() + " " + r.levelName());
    }

    @PostMapping("/sessions")
    @PreAuthorize("hasAuthority('SCH.EXAMSESSION.CREATE')")
    void addSession(@Valid @RequestBody SessionRequest r) {
        RequestContext c = RequestContext.get();
        checkSession(r);
        try {
            jdbc.sql("insert into school_exam_session (tenant_id, company_id, board, exam_level, name, exam_year, fee_per_subject, flat_fee, late_fee, currency_code, entry_deadline, centre_number, status, notes, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.board(), r.examLevel(), r.name().trim(), r.examYear(), r.feePerSubject(), r.flatFee(), zero(r.lateFee()), r.currencyCode(), r.entryDeadline(), r.centreNumber(),
                            r.status() == null ? "OPEN" : r.status(), r.notes())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already an examination session with that name");
        }
        logs.audit("CREATE", "SchoolExamSession", r.name(), null, r);
    }

    @PutMapping("/sessions/{id}")
    @PreAuthorize("hasAuthority('SCH.EXAMSESSION.EDIT')")
    void updateSession(@PathVariable long id, @Valid @RequestBody SessionRequest r) {
        RequestContext c = RequestContext.get();
        checkSession(r);
        if (jdbc.sql("select count(*) from school_exam_entry where session_id = ? and document_id is not null").param(id).query(Long.class).single() > 0) {
            BigDecimal[] was = jdbc.sql("select fee_per_subject, flat_fee, late_fee from school_exam_session where id = ?").param(id).query((rs, i) -> new BigDecimal[]{rs.getBigDecimal(1), rs.getBigDecimal(2), rs.getBigDecimal(3)}).single();
            if (!same(was[0], r.feePerSubject()) || !same(was[1], r.flatFee()) || !same(was[2], zero(r.lateFee()))) {
                throw ApiException.bad("Some entries have been billed: the fees cannot change now. Close this session and make a new one for the new fee");
            }
        }
        try {
            if (jdbc.sql("update school_exam_session set board = ?, exam_level = ?, name = ?, exam_year = ?, fee_per_subject = ?, flat_fee = ?, late_fee = ?, currency_code = ?, entry_deadline = ?, centre_number = ?, status = coalesce(?, status), notes = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(Arrays.asList(r.board(), r.examLevel(), r.name().trim(), r.examYear(), r.feePerSubject(), r.flatFee(), zero(r.lateFee()), r.currencyCode(), r.entryDeadline(), r.centreNumber(), r.status(), r.notes(), id, c.companyId(), c.tenantId())).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already an examination session with that name");
        }
        logs.audit("UPDATE", "SchoolExamSession", id, null, r);
    }

    private void checkSession(SessionRequest r) {
        lists.require("EXAM_BOARD", r.board());
        lists.require("EXAM_LEVEL", r.examLevel());
        if (r.feePerSubject() == null && r.flatFee() == null) {
            throw ApiException.bad("Give the fee: a fee for each subject, or one fee for the whole entry");
        }
        if (jdbc.sql("select count(*) from currency where code = ? and active").param(r.currencyCode()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown currency " + r.currencyCode());
        }
    }

    // ---- entries

    @GetMapping("/sessions/{id}/entries")
    @PreAuthorize("hasAuthority('SCH.EXAMENTRY.VIEW')")
    Map<String, Object> entries(@PathVariable long id) {
        Map<String, Object> s = session(id);
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                select e.id, e.student_id studentId, st.admission_number admissionNumber, concat(st.first_name, ' ', st.last_name) student, st.gender, cast(st.date_of_birth as char) dateOfBirth, st.id_number idNumber,
                  k.name className, p.name guardian, p.phone guardianPhone, e.candidate_number candidateNumber, e.fee, e.late, e.status, d.document_number invoice,
                  case when d.status = 'POSTED' then e.fee * (d.total - d.settled) / nullif(d.total, 0) else null end owing
                from school_exam_entry e join school_student st on st.id = e.student_id left join school_class k on k.id = st.class_id left join party p on p.id = st.guardian_party_id
                left join trade_document d on d.id = e.document_id
                where e.session_id = ? order by k.name, st.last_name, st.first_name""").param(id).query().listOfRows();
        Map<Long, List<Map<String, Object>>> subjects = new HashMap<>();
        jdbc.sql("select x.entry_id, x.subject code, coalesce(l.name, x.subject) name from school_exam_subject x join school_exam_entry e on e.id = x.entry_id left join transport_list l on l.company_id = ? and l.list_key = 'SUBJECT' and l.code = x.subject where e.session_id = ? order by name")
                .params(c.companyId(), id).query().listOfRows().forEach(r -> subjects.computeIfAbsent(((Number) r.get("entry_id")).longValue(), k -> new ArrayList<>()).add(Map.of("code", r.get("code"), "name", r.get("name"))));
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<>(r);
            List<Map<String, Object>> subs = subjects.getOrDefault(((Number) r.get("id")).longValue(), List.of());
            m.put("subjects", subs);
            m.put("subjectCount", subs.size());
            out.add(m);
        }
        Map<String, Object> total = new LinkedHashMap<>();
        total.put("entries", out.stream().filter(e -> "ENTERED".equals(e.get("status"))).count());
        total.put("subjects", out.stream().filter(e -> "ENTERED".equals(e.get("status"))).mapToLong(e -> ((Number) e.get("subjectCount")).longValue()).sum());
        BigDecimal fees = out.stream().filter(e -> "ENTERED".equals(e.get("status"))).map(e -> (BigDecimal) e.get("fee")).reduce(BigDecimal.ZERO, BigDecimal::add);
        total.put("fees", fees);
        BigDecimal owing = out.stream().filter(e -> "ENTERED".equals(e.get("status")) && e.get("owing") != null).map(e -> (BigDecimal) e.get("owing")).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal unbilled = out.stream().filter(e -> "ENTERED".equals(e.get("status")) && e.get("invoice") == null).map(e -> (BigDecimal) e.get("fee")).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal billed = fees.subtract(unbilled);
        total.put("billed", billed);
        total.put("unbilled", unbilled);
        total.put("collected", billed.subtract(owing));
        total.put("owing", owing);
        return Map.of("session", s, "entries", out, "totals", total);
    }

    /** Enters students for the session with the subjects chosen, and works out each one's fee. A student already entered is left as they are. */
    @PostMapping("/sessions/{id}/entries")
    @PreAuthorize("hasAuthority('SCH.EXAMENTRY.CREATE')")
    Map<String, Object> enter(@PathVariable long id, @Valid @RequestBody Enter r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> s = session(id);
        if (!"OPEN".equals(s.get("status"))) {
            throw ApiException.bad("This session is closed for entries");
        }
        Set<String> subjects = checkSubjects(r.subjects());
        boolean late = s.get("entryDeadline") != null && LocalDate.parse((String) s.get("entryDeadline")).isBefore(LocalDate.now());
        int entered = 0, already = 0;
        for (Long studentId : new LinkedHashSet<>(r.studentIds())) {
            Map<String, Object> st = jdbc.sql("select status from school_student where id = ? and company_id = ? and tenant_id = ?").params(studentId, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst()
                    .orElseThrow(() -> ApiException.bad("Choose your own students"));
            if (!"ACTIVE".equals(st.get("status"))) {
                throw ApiException.bad("Only students who are at the school can be entered");
            }
            try {
                jdbc.sql("insert into school_exam_entry (tenant_id, company_id, session_id, student_id, fee, late, status, created_at) values (?, ?, ?, ?, ?, ?, 'ENTERED', utc_timestamp(6))")
                        .params(c.tenantId(), c.companyId(), id, studentId, fee(s, subjects.size(), late), late).update();
            } catch (DuplicateKeyException e) {
                already++;
                continue;
            }
            long entry = jdbc.sql("select id from school_exam_entry where session_id = ? and student_id = ?").params(id, studentId).query(Long.class).single();
            for (String sub : subjects) {
                jdbc.sql("insert into school_exam_subject (entry_id, subject) values (?, ?)").params(entry, sub).update();
            }
            entered++;
        }
        logs.audit("ENTER", "SchoolExamSession", s.get("name"), null, r);
        return Map.of("entered", entered, "alreadyEntered", already, "late", late);
    }

    /** The candidate number the board gave, the subjects (until the entry is billed), or withdrawing the entry (also only until it is billed). */
    @PutMapping("/entries/{entryId}")
    @PreAuthorize("hasAuthority('SCH.EXAMENTRY.EDIT')")
    void change(@PathVariable long entryId, @Valid @RequestBody EntryChange r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> e = jdbc.sql("select e.id, e.session_id, e.document_id, e.late, e.status from school_exam_entry e where e.id = ? and e.company_id = ? and e.tenant_id = ?").params(entryId, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        boolean billed = e.get("document_id") != null;
        if (r.candidateNumber() != null) {
            jdbc.sql("update school_exam_entry set candidate_number = ? where id = ?").params(r.candidateNumber().isBlank() ? null : r.candidateNumber().trim(), entryId).update();
        }
        if (r.subjects() != null && !r.subjects().isEmpty()) {
            if (billed) {
                throw ApiException.bad("This entry has been billed: the subjects cannot change. Raise a credit note and enter the student again");
            }
            Set<String> subjects = checkSubjects(r.subjects());
            Map<String, Object> s = session(((Number) e.get("session_id")).longValue());
            jdbc.sql("delete from school_exam_subject where entry_id = ?").param(entryId).update();
            for (String sub : subjects) {
                jdbc.sql("insert into school_exam_subject (entry_id, subject) values (?, ?)").params(entryId, sub).update();
            }
            boolean late = flag(e.get("late"));
            jdbc.sql("update school_exam_entry set fee = ? where id = ?").params(fee(s, subjects.size(), late), entryId).update();
        }
        if (r.status() != null && !r.status().equals(e.get("status"))) {
            if (billed) {
                throw ApiException.bad("This entry has been billed: withdraw it with a credit note on the invoice");
            }
            jdbc.sql("update school_exam_entry set status = ? where id = ?").params(r.status(), entryId).update();
        }
        logs.audit("UPDATE", "SchoolExamEntry", entryId, null, r);
    }

    /** One invoice for each family for the session's entries that have not been billed, on the examination fees account. */
    @PostMapping("/sessions/{id}/bill")
    @PreAuthorize("hasAuthority('SCH.BILLING.CREATE') and hasAuthority('AR.INVOICE.CREATE')")
    Map<String, Object> bill(@PathVariable long id, @RequestBody(required = false) Bill b) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        Map<String, Object> s = session(id);
        List<Map<String, Object>> due = jdbc.sql("""
                select e.id, e.fee, st.guardian_party_id guardian, concat(st.first_name, ' ', st.last_name) student, (select count(*) from school_exam_subject x where x.entry_id = e.id) subjects
                from school_exam_entry e join school_student st on st.id = e.student_id where e.session_id = ? and e.status = 'ENTERED' and e.document_id is null order by st.guardian_party_id, st.last_name""").param(id).query().listOfRows();
        if (due.isEmpty()) {
            throw ApiException.bad("Every entry has been billed already");
        }
        boolean post = b != null && Boolean.TRUE.equals(b.post()) && c.permissions().contains("AR.INVOICE.POST");
        long account = accounts.account("EXAM");
        Map<Long, List<Map<String, Object>>> families = new LinkedHashMap<>();
        due.forEach(d -> families.computeIfAbsent(((Number) d.get("guardian")).longValue(), k -> new ArrayList<>()).add(d));
        int invoices = 0, posted = 0;
        BigDecimal total = BigDecimal.ZERO;
        for (var family : families.entrySet()) {
            List<TradeService.Line> lines = new ArrayList<>();
            for (Map<String, Object> d : family.getValue()) {
                int n = ((Number) d.get("subjects")).intValue();
                lines.add(new TradeService.Line(null, account, s.get("boardName") + " " + s.get("name") + ": " + d.get("student") + " (" + n + (n == 1 ? " subject)" : " subjects)"), BigDecimal.ONE, (BigDecimal) d.get("fee"), null, null));
                total = total.add((BigDecimal) d.get("fee"));
            }
            var invoice = trade.create(Kind.INVOICE, new TradeService.Draft(family.getKey(), LocalDate.now(), s.get("entryDeadline") == null ? null : LocalDate.parse((String) s.get("entryDeadline")), (String) s.get("currencyCode"), null, false,
                    (String) s.get("name"), null, null, lines));
            entities.flush();
            for (Map<String, Object> d : family.getValue()) {
                jdbc.sql("update school_exam_entry set document_id = ? where id = ?").params(invoice.getId(), d.get("id")).update();
            }
            invoices++;
            if (post && trade.rule(invoice).isEmpty()) {
                trade.post(Kind.INVOICE, invoice.getId());
                posted++;
            }
        }
        logs.audit("BILL", "SchoolExamSession", s.get("name"), null, Map.of("entries", due.size(), "invoices", invoices));
        return Map.of("entries", due.size(), "invoices", invoices, "posted", posted, "amount", total, "currency", s.get("currencyCode"));
    }

    // ---- helpers

    private Map<String, Object> session(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select s.id, s.name, s.board, coalesce(b.name, s.board) boardName, s.exam_level examLevel, coalesce(l.name, s.exam_level) levelName, s.exam_year examYear, s.fee_per_subject feePerSubject, s.flat_fee flatFee,
                  s.late_fee lateFee, s.currency_code currencyCode, cast(s.entry_deadline as char) entryDeadline, s.centre_number centreNumber, s.status
                from school_exam_session s left join transport_list b on b.company_id = s.company_id and b.list_key = 'EXAM_BOARD' and b.code = s.board
                left join transport_list l on l.company_id = s.company_id and l.list_key = 'EXAM_LEVEL' and l.code = s.exam_level
                where s.id = ? and s.company_id = ? and s.tenant_id = ?""").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private Set<String> checkSubjects(List<String> given) {
        Set<String> subjects = new LinkedHashSet<>(given);
        for (String sub : subjects) {
            lists.require("SUBJECT", sub);
        }
        if (subjects.isEmpty()) {
            throw ApiException.bad("Choose at least one subject");
        }
        return subjects;
    }

    /** One flat fee for the entry, or a fee for each subject; and the late fee on top when the entry is after the deadline. */
    private static BigDecimal fee(Map<String, Object> s, int subjects, boolean late) {
        BigDecimal flat = (BigDecimal) s.get("flatFee"), each = (BigDecimal) s.get("feePerSubject");
        BigDecimal fee = flat != null ? flat : each.multiply(BigDecimal.valueOf(subjects));
        return (late ? fee.add((BigDecimal) s.get("lateFee")) : fee).setScale(2, RoundingMode.HALF_UP);
    }

    private static boolean same(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    private static BigDecimal zero(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    private static boolean flag(Object o) {
        return o instanceof Boolean b ? b : o != null && ((Number) o).intValue() != 0;
    }
}
