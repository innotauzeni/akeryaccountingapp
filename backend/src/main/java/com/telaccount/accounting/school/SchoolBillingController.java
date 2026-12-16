package com.telaccount.accounting.school;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.sms.SmsService;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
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
 * Billing a term and chasing what is owed. Every active student who has not been billed for the term is billed the fees that apply to their grade and to day or
 * boarding, less any discount or bursary they have. The fees of all the children of one family go on one sales invoice to the parent. A student is billed once for a
 * term. Receipts are taken like any other, and the arrears and collection reports and the SMS reminders read straight from those invoices.
 */
@RestController
@RequestMapping("/api/school")
@Transactional
class SchoolBillingController {
    record BillRequest(@NotNull Long termId, Long classId, Boolean post, @Size(max = 2000) List<Long> studentIds) {
    }

    record Remind(Long termId, Boolean overdueOnly, @PositiveOrZero BigDecimal minOwing, @Size(max = 600) String message, Boolean dryRun) {
    }

    private record Fee(long id, String name, String feeType, String grade, String boarding, Long termId, BigDecimal amount, String currency) {
    }

    private record Pupil(long id, String admission, String name, String className, String grade, String boarding, long guardianId, String guardian) {
    }

    /** One student's bill in one currency. */
    record Bill(long studentId, String admissionNumber, String student, String className, long guardianId, String guardian, String currency, BigDecimal gross, BigDecimal discountPercent, BigDecimal net,
                List<Map<String, Object>> lines) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TradeService trade;
    private final PostingService posting;
    private final EntityManager entities;
    private final SmsService sms;
    private final SchoolAccounts accounts;

    SchoolBillingController(JdbcClient jdbc, LogService logs, TradeService trade, PostingService posting, EntityManager entities, SmsService sms, SchoolAccounts accounts) {
        this.accounts = accounts;
        this.jdbc = jdbc;
        this.logs = logs;
        this.trade = trade;
        this.posting = posting;
        this.entities = entities;
        this.sms = sms;
    }

    // ---- billing

    /** What billing the term would do now: each unbilled student with the fees that apply to them, and the students who have no fee that applies. */
    @GetMapping("/billing/preview")
    @PreAuthorize("hasAuthority('SCH.BILLING.VIEW')")
    Map<String, Object> preview(@RequestParam long termId, @RequestParam(required = false) Long classId) {
        Map<String, Object> term = term(termId);
        List<Pupil> unmatched = new ArrayList<>();
        List<Bill> bills = plan(termId, classId, null, unmatched);
        Map<String, BigDecimal> totals = new TreeMap<>();
        bills.forEach(b -> totals.merge(b.currency(), b.net(), BigDecimal::add));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("term", term);
        out.put("bills", bills);
        out.put("totals", totals.entrySet().stream().map(e -> Map.of("currency", e.getKey(), "amount", e.getValue())).toList());
        out.put("noFees", unmatched.stream().map(p -> Map.of("studentId", p.id(), "student", p.admission() + " " + p.name(), "className", p.className() == null ? "No class" : p.className())).toList());
        out.put("families", bills.stream().map(Bill::guardianId).distinct().count());
        return out;
    }

    @PostMapping("/billing")
    @PreAuthorize("hasAuthority('SCH.BILLING.CREATE') and hasAuthority('AR.INVOICE.CREATE')")
    Map<String, Object> bill(@Valid @RequestBody BillRequest r) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        Map<String, Object> term = term(r.termId());
        if (!"OPEN".equals(term.get("status"))) {
            throw ApiException.bad("That term is closed: open it again under Terms to bill it");
        }
        List<Bill> bills = plan(r.termId(), r.classId(), r.studentIds() == null || r.studentIds().isEmpty() ? null : new HashSet<>(r.studentIds()), new ArrayList<>());
        if (bills.isEmpty()) {
            throw ApiException.bad("Nobody is left to bill for this term");
        }
        boolean post = Boolean.TRUE.equals(r.post()) && c.permissions().contains("AR.INVOICE.POST");
        LocalDate due = LocalDate.parse((String) term.get("dueDate"));
        Map<String, List<Bill>> families = new LinkedHashMap<>();
        for (Bill b : bills) {
            families.computeIfAbsent(b.guardianId() + "|" + b.currency(), k -> new ArrayList<>()).add(b);
        }
        int invoices = 0, posted = 0;
        Map<String, BigDecimal> totals = new TreeMap<>();
        for (List<Bill> family : families.values()) {
            Bill first = family.getFirst();
            List<TradeService.Line> lines = new ArrayList<>();
            for (Bill b : family) {
                for (Map<String, Object> l : b.lines()) {
                    lines.add(new TradeService.Line(null, accounts.account((String) l.get("feeType")), l.get("name") + ": " + b.student() + (b.className() == null ? "" : " (" + b.className() + ")"), BigDecimal.ONE, (BigDecimal) l.get("amount"),
                            b.discountPercent().signum() > 0 ? b.discountPercent() : null, null));
                }
            }
            var invoice = trade.create(Kind.INVOICE, new TradeService.Draft(first.guardianId(), LocalDate.now(), due, first.currency(), null, false, (String) term.get("name"), null, null, lines));
            entities.flush();
            try {
                for (Bill b : family) {
                    jdbc.sql("insert into school_charge (tenant_id, company_id, student_id, term_id, document_id, gross, discount_percent, amount, currency_code, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                            .params(c.tenantId(), c.companyId(), b.studentId(), r.termId(), invoice.getId(), b.gross(), b.discountPercent(), b.net(), b.currency()).update();
                    totals.merge(b.currency(), b.net(), BigDecimal::add);
                }
            } catch (DuplicateKeyException e) {
                throw ApiException.bad("Some of these students were billed for the term a moment ago: refresh and look again");
            }
            invoices++;
            if (post && trade.rule(invoice).isEmpty()) {
                trade.post(Kind.INVOICE, invoice.getId());
                posted++;
            }
        }
        logs.audit("BILL", "SchoolTerm", term.get("name"), null, Map.of("students", bills.size(), "invoices", invoices));
        return Map.of("students", bills.size(), "invoices", invoices, "posted", posted, "totals", totals.entrySet().stream().map(e -> Map.of("currency", e.getKey(), "amount", e.getValue())).toList());
    }

    private List<Bill> plan(long termId, Long classId, Set<Long> only, List<Pupil> unmatched) {
        RequestContext c = RequestContext.get();
        List<Fee> fees = jdbc.sql("select id, name, fee_type feeType, grade, boarding, term_id termId, amount, currency_code currency from school_fee where company_id = ? and tenant_id = ? and active and (term_id is null or term_id = ?) order by fee_type, name")
                .params(c.companyId(), c.tenantId(), termId).query(Fee.class).list();
        Map<Long, BigDecimal> discount = new HashMap<>();
        for (Map<String, Object> x : jdbc.sql("select student_id, sum(percent) pct from school_concession where company_id = ? and tenant_id = ? and active and (term_id is null or term_id = ?) group by student_id")
                .params(c.companyId(), c.tenantId(), termId).query().listOfRows()) {
            discount.put(((Number) x.get("student_id")).longValue(), ((BigDecimal) x.get("pct")).min(BigDecimal.valueOf(100)));
        }
        Set<String> already = new HashSet<>();
        for (Map<String, Object> x : jdbc.sql("select student_id, currency_code from school_charge where term_id = ?").param(termId).query().listOfRows()) {
            already.add(x.get("student_id") + "|" + x.get("currency_code"));
        }
        List<Pupil> pupils = jdbc.sql("""
                select s.id, s.admission_number admission, concat(s.first_name, ' ', s.last_name) name, k.name className, k.grade, s.boarding, s.guardian_party_id guardianId, p.name guardian
                from school_student s left join school_class k on k.id = s.class_id join party p on p.id = s.guardian_party_id
                where s.company_id = ? and s.tenant_id = ? and s.status = 'ACTIVE' and (? is null or s.class_id = ?) and (? is null or s.branch_id = ?) order by k.name, s.last_name, s.first_name""")
                .params(c.companyId(), c.tenantId(), classId, classId, c.branchId(), c.branchId()).query(Pupil.class).list();
        List<Bill> out = new ArrayList<>();
        for (Pupil p : pupils) {
            if (only != null && !only.contains(p.id())) {
                continue;
            }
            BigDecimal pct = discount.getOrDefault(p.id(), BigDecimal.ZERO);
            Map<String, List<Fee>> byCurrency = new TreeMap<>();
            for (Fee f : fees) {
                if ((f.grade() == null || f.grade().equals(p.grade())) && (f.boarding() == null || f.boarding().equals(p.boarding()))) {
                    byCurrency.computeIfAbsent(f.currency(), k -> new ArrayList<>()).add(f);
                }
            }
            if (byCurrency.isEmpty()) {
                if (already.stream().noneMatch(a -> a.startsWith(p.id() + "|"))) {
                    unmatched.add(p);
                }
                continue;
            }
            for (var e : byCurrency.entrySet()) {
                if (already.contains(p.id() + "|" + e.getKey())) {
                    continue;
                }
                int decimals = posting.decimals(e.getKey());
                BigDecimal gross = BigDecimal.ZERO, net = BigDecimal.ZERO;
                List<Map<String, Object>> lines = new ArrayList<>();
                for (Fee f : e.getValue()) {
                    gross = gross.add(f.amount());
                    net = net.add(f.amount().multiply(BigDecimal.valueOf(100).subtract(pct)).divide(BigDecimal.valueOf(100), decimals, RoundingMode.HALF_UP));
                    lines.add(Map.of("name", f.name(), "amount", f.amount(), "feeType", f.feeType()));
                }
                out.add(new Bill(p.id(), p.admission(), p.name(), p.className(), p.guardianId(), p.guardian(), e.getKey(), gross, pct, net, lines));
            }
        }
        return out;
    }

    /** What has been billed for one student, term by term, and how much of it is still owed. */
    @GetMapping("/students/{id}/statement")
    @PreAuthorize("hasAuthority('SCH.STUDENT.VIEW')")
    Map<String, Object> statement(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> s = jdbc.sql("select s.id, s.admission_number admissionNumber, concat(s.first_name, ' ', s.last_name) name, k.name className, p.name guardian from school_student s left join school_class k on k.id = s.class_id join party p on p.id = s.guardian_party_id where s.id = ? and s.company_id = ? and s.tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        List<Map<String, Object>> rows = jdbc.sql("""
                select t.name term, cast(t.start_date as char) termStart, d.document_number invoice, d.status, cast(d.due_date as char) dueDate, x.currency_code currency, x.gross, x.discount_percent discountPercent, x.amount billed,
                  case when d.status = 'POSTED' then x.amount * (d.total - d.settled) / nullif(d.total, 0) else x.amount end owing
                from school_charge x join school_term t on t.id = x.term_id join trade_document d on d.id = x.document_id where x.student_id = ? order by t.start_date, x.id""").param(id).query().listOfRows();
        return Map.of("student", s, "rows", rows);
    }

    // ---- reports

    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('SCH.OVERVIEW.VIEW')")
    Map<String, Object> overview() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("students", jdbc.sql("select coalesce(sum(status = 'ACTIVE'), 0) active, coalesce(sum(status = 'SUSPENDED'), 0) suspended, coalesce(sum(status = 'LEFT'), 0) left_school, coalesce(sum(status = 'GRADUATED'), 0) graduated, count(*) total from school_student where company_id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query().singleRow());
        Map<String, Object> term = jdbc.sql("select id, name, cast(due_date as char) dueDate, status from school_term where company_id = ? and tenant_id = ? order by (status = 'OPEN') desc, start_date desc limit 1").params(c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElse(null);
        out.put("term", term);
        out.put("classes", jdbc.sql("select count(*) from school_class where company_id = ? and tenant_id = ? and active").params(c.companyId(), c.tenantId()).query(Long.class).single());
        if (term != null) {
            long termId = ((Number) term.get("id")).longValue();
            out.put("billedStudents", jdbc.sql("select count(distinct student_id) from school_charge where term_id = ?").param(termId).query(Long.class).single());
            out.put("unbilledStudents", jdbc.sql("select count(*) from school_student s where s.company_id = ? and s.tenant_id = ? and s.status = 'ACTIVE' and not exists (select 1 from school_charge x where x.student_id = s.id and x.term_id = ?)")
                    .params(c.companyId(), c.tenantId(), termId).query(Long.class).single());
            out.put("money", jdbc.sql("""
                    select x.currency_code currency, sum(x.amount) billed, coalesce(sum(case when d.status = 'POSTED' then x.amount * d.settled / nullif(d.total, 0) else 0 end), 0) collected
                    from school_charge x join trade_document d on d.id = x.document_id where x.term_id = ? group by x.currency_code""").param(termId).query().listOfRows());
        }
        out.put("guardiansOverdue", jdbc.sql("select count(distinct d.party_id) from trade_document d where d.id in (select document_id from school_charge) and d.status = 'POSTED' and not d.is_deleted and d.total > d.settled and d.due_date < utc_date() and d.tenant_id = ? and d.company_id = ?")
                .params(c.tenantId(), c.companyId()).query(Long.class).single());
        return out;
    }

    /** Families who owe fees: how much, how late, which children, and a phone number for the reminder. */
    @GetMapping("/reports/arrears")
    @PreAuthorize("hasAuthority('SCH.REPORT.VIEW')")
    List<Map<String, Object>> arrears(@RequestParam(required = false) Long termId, @RequestParam(defaultValue = "false") boolean overdueOnly) {
        return arrearsRows(termId, overdueOnly, null);
    }

    private List<Map<String, Object>> arrearsRows(Long termId, boolean overdueOnly, BigDecimal min) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                select d.party_id guardianId, p.name guardian, p.phone, d.currency_code currency, count(d.id) invoices, sum(d.total - d.settled) owing, cast(min(d.due_date) as char) oldestDue,
                  coalesce(max(datediff(utc_date(), d.due_date)), 0) daysLate,
                  (select group_concat(concat(s.first_name, ' ', s.last_name) order by s.first_name separator ', ') from school_student s where s.guardian_party_id = d.party_id and s.status = 'ACTIVE') students
                from trade_document d join party p on p.id = d.party_id
                where d.company_id = ? and d.tenant_id = ? and d.status = 'POSTED' and not d.is_deleted and d.total > d.settled
                  and d.id in (select document_id from school_charge where (? is null or term_id = ?)) and (not ? or d.due_date < utc_date())
                group by d.party_id, p.name, p.phone, d.currency_code order by owing desc""").params(c.companyId(), c.tenantId(), termId, termId, overdueOnly).query().listOfRows();
        return min == null ? rows : rows.stream().filter(r -> ((BigDecimal) r.get("owing")).compareTo(min) >= 0).toList();
    }

    /** For each class, how many students were billed for the term, how much, how much has been paid and what is left. */
    @GetMapping("/reports/collection")
    @PreAuthorize("hasAuthority('SCH.REPORT.VIEW')")
    List<Map<String, Object>> collection(@RequestParam long termId) {
        term(termId);
        return jdbc.sql("""
                select coalesce(k.name, 'No class') className, x.currency_code currency, count(distinct x.student_id) students, sum(x.amount) billed,
                  coalesce(sum(case when d.status = 'POSTED' then x.amount * d.settled / nullif(d.total, 0) else 0 end), 0) collected
                from school_charge x join school_student s on s.id = x.student_id left join school_class k on k.id = s.class_id join trade_document d on d.id = x.document_id
                where x.term_id = ? group by k.id, k.name, x.currency_code order by k.name""").param(termId).query().listOfRows();
    }

    /** Active students counted by grade and by day or boarding. */
    @GetMapping("/reports/enrolment")
    @PreAuthorize("hasAuthority('SCH.REPORT.VIEW')")
    List<Map<String, Object>> enrolment() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select coalesce(g.name, 'No class') grade, coalesce(b.name, 'Not said') boarding, count(*) students, coalesce(sum(s.gender = 'M'), 0) boys, coalesce(sum(s.gender = 'F'), 0) girls
                from school_student s left join school_class k on k.id = s.class_id
                left join transport_list g on g.company_id = s.company_id and g.list_key = 'GRADE' and g.code = k.grade
                left join transport_list b on b.company_id = s.company_id and b.list_key = 'BOARDING' and b.code = s.boarding
                where s.company_id = ? and s.tenant_id = ? and s.status = 'ACTIVE' group by g.name, k.grade, b.name order by min(coalesce(g.sort_order, 999)), b.name""").params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    // ---- reminders

    /** Sends each family that owes fees an SMS saying how much and for whom. A family is never sent the same reminder twice in a day. */
    @PostMapping("/reminders")
    @PreAuthorize("hasAuthority('SCH.REPORT.CREATE')")
    Map<String, Object> remind(@Valid @RequestBody Remind r) {
        RequestContext c = RequestContext.get();
        boolean dry = Boolean.TRUE.equals(r.dryRun());
        if (!dry && !sms.account(c.tenantId()).enabled()) {
            throw ApiException.bad("SMS is not switched on for your organisation. Contact your provider, or use the arrears list to phone the families");
        }
        String school = jdbc.sql("select name from company where id = ?").param(c.companyId()).query(String.class).single();
        String template = r.message() == null || r.message().isBlank()
                ? "Dear {guardian}, school fees of {amount} for {students} are outstanding at {school}. Please pay as soon as you can. Thank you." : r.message();
        int sent = 0, already = 0, noPhone = 0, failed = 0;
        List<String> problems = new ArrayList<>();
        List<Map<String, Object>> preview = new ArrayList<>();
        List<Map<String, Object>> rows = arrearsRows(r.termId(), !Boolean.FALSE.equals(r.overdueOnly()), r.minOwing());
        for (Map<String, Object> row : rows) {
            String phone = (String) row.get("phone");
            String text = template.replace("{guardian}", (String) row.get("guardian")).replace("{amount}", row.get("currency") + " " + String.format(Locale.ROOT, "%,.2f", row.get("owing")))
                    .replace("{students}", Objects.toString(row.get("students"), "your child")).replace("{school}", school).replace("{due}", Objects.toString(row.get("oldestDue"), ""));
            if (phone == null || phone.isBlank()) {
                noPhone++;
                continue;
            }
            if (dry) {
                preview.add(Map.of("guardian", row.get("guardian"), "phone", phone, "text", text));
                continue;
            }
            try {
                long id = sms.queue(phone, text, "SCHOOL_FEES", "PARTY", ((Number) row.get("guardianId")).longValue(), "SCHFEE:" + row.get("guardianId") + ":" + row.get("currency") + ":" + LocalDate.now());
                if (id == 0) {
                    already++;
                } else {
                    sent++;
                }
            } catch (ApiException e) {
                failed++;
                if (problems.size() < 5) {
                    problems.add(row.get("guardian") + ": " + e.getMessage());
                }
            }
        }
        if (!dry) {
            logs.audit("REMIND", "SchoolFees", rows.size(), null, Map.of("sent", sent));
        }
        return Map.of("families", rows.size(), "sent", sent, "alreadySentToday", already, "noPhone", noPhone, "failed", failed, "problems", problems, "preview", preview);
    }

    private Map<String, Object> term(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, name, cast(due_date as char) dueDate, status from school_term where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Choose one of your terms"));
    }
}
