package com.telaccount.accounting.school;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * The school itself: its terms, classes and students, the fee structure and the discounts and bursaries some students have. A student belongs to a class and has a
 * guardian, who is one of the company's customers and is the one billed. Grades, kinds of fee, day or boarding and the other drop-down choices come from the
 * school's own lists.
 */
@RestController
@RequestMapping("/api/school")
@Transactional
class SchoolController {
    record TermRow(long id, String name, int termYear, String startDate, String endDate, String dueDate, String status, long billed) {
    }

    record TermRequest(@NotBlank @Size(max = 80) String name, @NotNull @Min(2000) @Max(2100) Integer termYear, @NotNull LocalDate startDate, @NotNull LocalDate endDate, @NotNull LocalDate dueDate,
                       @Pattern(regexp = "OPEN|CLOSED") String status) {
    }

    record ClassRow(long id, String name, String grade, String gradeName, String teacher, boolean active, long students) {
    }

    record ClassRequest(@NotBlank @Size(max = 80) String name, @NotBlank @Size(max = 40) String grade, @Size(max = 120) String teacher, Boolean active) {
    }

    record StudentRow(long id, String admissionNumber, String firstName, String lastName, String fullName, String gender, String dateOfBirth, Long classId, String className, String grade, String gradeName,
                      String boarding, String boardingName, long guardianId, String guardian, String guardianPhone, String status, String admittedOn, String leftOn, String exitReason, String notes, BigDecimal owing,
                      String idNumber, String emergencyContact, String emergencyPhone, String medicalNotes, String previousSchool, String hostel) {
    }

    record StudentRequest(@NotBlank @Size(max = 80) String firstName, @NotBlank @Size(max = 80) String lastName, @Pattern(regexp = "M|F") String gender, LocalDate dateOfBirth, Long classId,
                          @NotNull Long guardianId, @Size(max = 40) String boarding, LocalDate admittedOn, @Pattern(regexp = "ACTIVE|LEFT|GRADUATED|SUSPENDED") String status, LocalDate leftOn,
                          @Size(max = 40) String exitReason, @Size(max = 300) String notes, @Size(max = 40) String idNumber, @Size(max = 120) String emergencyContact, @Size(max = 40) String emergencyPhone,
                          @Size(max = 300) String medicalNotes, @Size(max = 150) String previousSchool) {
    }

    record FeeRow(long id, String name, String feeType, String feeTypeName, String grade, String gradeName, String boarding, String boardingName, Long termId, String term, BigDecimal amount, String currencyCode, boolean active) {
    }

    record FeeRequest(@NotBlank @Size(max = 100) String name, @NotBlank @Size(max = 40) String feeType, @Size(max = 40) String grade, @Size(max = 40) String boarding, Long termId,
                      @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @NotBlank String currencyCode, Boolean active) {
    }

    record ConcessionRow(long id, long studentId, String student, String kind, String kindName, BigDecimal percent, Long termId, String term, String note, boolean active) {
    }

    record ConcessionRequest(@NotNull Long studentId, @NotBlank @Size(max = 40) String kind, @NotNull @Positive @DecimalMax("100") @Digits(integer = 3, fraction = 2) BigDecimal percent, Long termId,
                             @Size(max = 200) String note, Boolean active) {
    }

    record Promote(@NotNull Long fromClassId, Long toClassId, Boolean graduate) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final NumberingService numbering;
    private final TransportLists lists;

    SchoolController(JdbcClient jdbc, LogService logs, NumberingService numbering, TransportLists lists) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.numbering = numbering;
        this.lists = lists;
    }

    // ---- choices for every school form

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('SCH.STUDENT.VIEW','SCH.CLASS.VIEW','SCH.TERM.VIEW','SCH.FEE.VIEW','SCH.CONCESSION.VIEW','SCH.BILLING.VIEW','SCH.REPORT.VIEW','SCH.OVERVIEW.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("grades", lists.options("GRADE"));
        out.put("feeTypes", lists.options("FEE_TYPE"));
        out.put("boardings", lists.options("BOARDING"));
        out.put("concessionKinds", lists.options("CONCESSION_KIND"));
        out.put("exitReasons", lists.options("EXIT_REASON"));
        out.put("classes", jdbc.sql("select id, name from school_class where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("terms", jdbc.sql("select id, name from school_term where company_id = ? and tenant_id = ? order by start_date desc").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("guardians", jdbc.sql("select id, concat(name, if(phone is null, '', concat(' (', phone, ')'))) name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("students", jdbc.sql("select id, concat(admission_number, ' ', first_name, ' ', last_name) name from school_student where company_id = ? and tenant_id = ? and status = 'ACTIVE' order by last_name, first_name")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("examBoards", lists.options("EXAM_BOARD"));
        out.put("examLevels", lists.options("EXAM_LEVEL"));
        out.put("subjects", lists.options("SUBJECT"));
        out.put("tripKinds", lists.options("TRIP_KIND"));
        out.put("hostels", jdbc.sql("select id, name from school_hostel where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("boarders", jdbc.sql("select id, concat(admission_number, ' ', first_name, ' ', last_name) name from school_student where company_id = ? and tenant_id = ? and status = 'ACTIVE' and boarding in ('BOARDER', 'FLEXI') order by last_name, first_name")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type in ('INCOME', 'LIABILITY') order by code")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("trips", jdbc.sql("select id, name from school_trip where company_id = ? and tenant_id = ? order by trip_date desc").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("examSessions", jdbc.sql("select id, name from school_exam_session where company_id = ? and tenant_id = ? order by exam_year desc, name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows());
        out.put("baseCurrency", jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single());
        return out;
    }

    // ---- terms

    @GetMapping("/terms")
    @PreAuthorize("hasAuthority('SCH.TERM.VIEW')")
    PageResult<TermRow> terms(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<TermRow> rows = jdbc.sql("""
                select t.id, t.name, t.term_year termYear, cast(t.start_date as char) startDate, cast(t.end_date as char) endDate, cast(t.due_date as char) dueDate, t.status,
                  (select count(*) from school_charge x where x.term_id = t.id) billed
                from school_term t where t.company_id = ? and t.tenant_id = ? order by t.start_date desc""").params(c.companyId(), c.tenantId()).query(TermRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name());
    }

    @PostMapping("/terms")
    @PreAuthorize("hasAuthority('SCH.TERM.CREATE')")
    void addTerm(@Valid @RequestBody TermRequest r) {
        RequestContext c = RequestContext.get();
        checkTerm(r);
        try {
            jdbc.sql("insert into school_term (tenant_id, company_id, name, term_year, start_date, end_date, due_date, status, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), r.name().trim(), r.termYear(), r.startDate(), r.endDate(), r.dueDate(), r.status() == null ? "OPEN" : r.status()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a term with that name");
        }
        logs.audit("CREATE", "SchoolTerm", r.name(), null, r);
    }

    @PutMapping("/terms/{id}")
    @PreAuthorize("hasAuthority('SCH.TERM.EDIT')")
    void updateTerm(@PathVariable long id, @Valid @RequestBody TermRequest r) {
        RequestContext c = RequestContext.get();
        checkTerm(r);
        try {
            if (jdbc.sql("update school_term set name = ?, term_year = ?, start_date = ?, end_date = ?, due_date = ?, status = coalesce(?, status) where id = ? and company_id = ? and tenant_id = ?")
                    .params(r.name().trim(), r.termYear(), r.startDate(), r.endDate(), r.dueDate(), r.status(), id, c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a term with that name");
        }
        logs.audit("UPDATE", "SchoolTerm", id, null, r);
    }

    private static void checkTerm(TermRequest r) {
        if (!r.endDate().isAfter(r.startDate())) {
            throw ApiException.bad("The term has to end after it starts");
        }
        if (r.dueDate().isBefore(r.startDate().minusDays(90)) || r.dueDate().isAfter(r.endDate().plusDays(90))) {
            throw ApiException.bad("The fees fall due around the term: choose a due date within three months of it");
        }
    }

    // ---- classes

    @GetMapping("/classes")
    @PreAuthorize("hasAuthority('SCH.CLASS.VIEW')")
    PageResult<ClassRow> classes(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<ClassRow> rows = jdbc.sql("""
                select k.id, k.name, k.grade, coalesce(g.name, k.grade) gradeName, k.teacher, k.active, (select count(*) from school_student s where s.class_id = k.id and s.status = 'ACTIVE') students
                from school_class k left join transport_list g on g.company_id = k.company_id and g.list_key = 'GRADE' and g.code = k.grade
                where k.company_id = ? and k.tenant_id = ? order by k.grade, k.name""").params(c.companyId(), c.tenantId()).query(ClassRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + r.gradeName() + " " + (r.teacher() == null ? "" : r.teacher()));
    }

    @PostMapping("/classes")
    @PreAuthorize("hasAuthority('SCH.CLASS.CREATE')")
    void addClass(@Valid @RequestBody ClassRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("GRADE", r.grade());
        try {
            jdbc.sql("insert into school_class (tenant_id, company_id, name, grade, teacher, active, created_at) values (?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), r.name().trim(), r.grade(), r.teacher(), !Boolean.FALSE.equals(r.active())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a class with that name");
        }
        logs.audit("CREATE", "SchoolClass", r.name(), null, r);
    }

    @PutMapping("/classes/{id}")
    @PreAuthorize("hasAuthority('SCH.CLASS.EDIT')")
    void updateClass(@PathVariable long id, @Valid @RequestBody ClassRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("GRADE", r.grade());
        try {
            if (jdbc.sql("update school_class set name = ?, grade = ?, teacher = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(r.name().trim(), r.grade(), r.teacher(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a class with that name");
        }
        logs.audit("UPDATE", "SchoolClass", id, null, r);
    }

    /** Moves every active student of a class up to the next one, or, for the last year, marks them as having completed school. */
    @PostMapping("/classes/promote")
    @PreAuthorize("hasAuthority('SCH.CLASS.EDIT')")
    Map<String, Object> promote(@Valid @RequestBody Promote r) {
        RequestContext c = RequestContext.get();
        classOf(r.fromClassId());
        boolean graduate = Boolean.TRUE.equals(r.graduate());
        if (graduate == (r.toClassId() != null)) {
            throw ApiException.bad("Choose the class they move to, or say they have completed school, not both");
        }
        int n;
        if (graduate) {
            n = jdbc.sql("update school_student set status = 'GRADUATED', left_on = ?, exit_reason = 'COMPLETED', class_id = class_id where class_id = ? and status = 'ACTIVE' and company_id = ? and tenant_id = ?")
                    .params(LocalDate.now(), r.fromClassId(), c.companyId(), c.tenantId()).update();
        } else {
            if (r.toClassId().equals(r.fromClassId())) {
                throw ApiException.bad("Choose a different class to move them to");
            }
            classOf(r.toClassId());
            n = jdbc.sql("update school_student set class_id = ? where class_id = ? and status = 'ACTIVE' and company_id = ? and tenant_id = ?").params(r.toClassId(), r.fromClassId(), c.companyId(), c.tenantId()).update();
        }
        logs.audit("PROMOTE", "SchoolClass", r.fromClassId(), null, r);
        return Map.of("students", n);
    }

    // ---- students

    @GetMapping("/students")
    @PreAuthorize("hasAuthority('SCH.STUDENT.VIEW')")
    PageResult<StudentRow> students(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<StudentRow> rows = jdbc.sql("""
                select s.id, s.admission_number admissionNumber, s.first_name firstName, s.last_name lastName, concat(s.first_name, ' ', s.last_name) fullName, s.gender, cast(s.date_of_birth as char) dateOfBirth,
                  s.class_id classId, k.name className, k.grade, g.name gradeName, s.boarding, coalesce(b.name, s.boarding) boardingName, s.guardian_party_id guardianId, p.name guardian, p.phone guardianPhone, s.status,
                  cast(s.admitted_on as char) admittedOn, cast(s.left_on as char) leftOn, s.exit_reason exitReason, s.notes,
                  coalesce((select sum(x.amount * (d.total - d.settled) / nullif(d.total, 0)) from school_charge x join trade_document d on d.id = x.document_id and d.status = 'POSTED' and not d.is_deleted
                            where x.student_id = s.id and d.total > d.settled), 0) owing,
                  s.id_number idNumber, s.emergency_contact emergencyContact, s.emergency_phone emergencyPhone, s.medical_notes medicalNotes, s.previous_school previousSchool,
                  (select h.name from school_accommodation a join school_hostel h on h.id = a.hostel_id where a.student_id = s.id and (a.to_date is null or a.to_date >= utc_date()) limit 1) hostel
                from school_student s left join school_class k on k.id = s.class_id left join party p on p.id = s.guardian_party_id
                left join transport_list g on g.company_id = s.company_id and g.list_key = 'GRADE' and g.code = k.grade
                left join transport_list b on b.company_id = s.company_id and b.list_key = 'BOARDING' and b.code = s.boarding
                where s.company_id = ? and s.tenant_id = ? and (? is null or s.branch_id = ?) order by s.last_name, s.first_name""")
                .params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query(StudentRow.class).list();
        return Listing.inMemory(rows, params, r -> r.admissionNumber() + " " + r.fullName() + " " + nz(r.className()) + " " + nz(r.guardian()) + " " + nz(r.guardianPhone()));
    }

    @PostMapping("/students")
    @PreAuthorize("hasAuthority('SCH.STUDENT.CREATE')")
    Map<String, Object> addStudent(@Valid @RequestBody StudentRequest r) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        check(r);
        LocalDate admitted = r.admittedOn() == null ? LocalDate.now() : r.admittedOn();
        String number = numbering.next(numbering.sequence(c.companyId(), c.branchId(), "STUDENT"), c.branchId(), admitted);
        jdbc.sql("insert into school_student (tenant_id, company_id, branch_id, admission_number, first_name, last_name, gender, date_of_birth, class_id, guardian_party_id, boarding, status, admitted_on, notes, id_number, emergency_contact, emergency_phone, medical_notes, previous_school, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), number, r.firstName().trim(), r.lastName().trim(), r.gender(), r.dateOfBirth(), r.classId(), r.guardianId(), blank(r.boarding()), admitted, r.notes(),
                        blank(r.idNumber()), blank(r.emergencyContact()), blank(r.emergencyPhone()), blank(r.medicalNotes()), blank(r.previousSchool()))).update();
        logs.audit("CREATE", "SchoolStudent", number, null, r);
        return Map.of("admissionNumber", number);
    }

    @PutMapping("/students/{id}")
    @PreAuthorize("hasAuthority('SCH.STUDENT.EDIT')")
    void updateStudent(@PathVariable long id, @Valid @RequestBody StudentRequest r) {
        RequestContext c = RequestContext.get();
        check(r);
        String status = r.status() == null ? "ACTIVE" : r.status();
        if (!status.equals("ACTIVE") && !status.equals("SUSPENDED")) {
            if (blank(r.exitReason()) == null) {
                throw ApiException.bad("Say why the student is leaving");
            }
            lists.require("EXIT_REASON", blank(r.exitReason()));
        }
        int n = jdbc.sql("""
                update school_student set first_name = ?, last_name = ?, gender = ?, date_of_birth = ?, class_id = ?, guardian_party_id = ?, boarding = ?, status = ?, left_on = ?, exit_reason = ?, notes = ?,
                  id_number = ?, emergency_contact = ?, emergency_phone = ?, medical_notes = ?, previous_school = ?
                where id = ? and company_id = ? and tenant_id = ?""")
                .params(Arrays.asList(r.firstName().trim(), r.lastName().trim(), r.gender(), r.dateOfBirth(), r.classId(), r.guardianId(), blank(r.boarding()), status,
                        status.equals("ACTIVE") || status.equals("SUSPENDED") ? null : (r.leftOn() == null ? LocalDate.now() : r.leftOn()), status.equals("ACTIVE") || status.equals("SUSPENDED") ? null : blank(r.exitReason()),
                        r.notes(), blank(r.idNumber()), blank(r.emergencyContact()), blank(r.emergencyPhone()), blank(r.medicalNotes()), blank(r.previousSchool()), id, c.companyId(), c.tenantId())).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "SchoolStudent", id, null, r);
    }

    private void check(StudentRequest r) {
        RequestContext c = RequestContext.get();
        if (r.classId() != null) {
            classOf(r.classId());
        }
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted").params(r.guardianId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the parent or guardian from your customers: add them under Customers first");
        }
        lists.require("BOARDING", blank(r.boarding()));
        if (r.dateOfBirth() != null && r.dateOfBirth().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date of birth cannot be in the future");
        }
    }

    private void classOf(Long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from school_class where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your classes");
        }
    }

    // ---- fee structure

    @GetMapping("/fees")
    @PreAuthorize("hasAuthority('SCH.FEE.VIEW')")
    PageResult<FeeRow> fees(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<FeeRow> rows = jdbc.sql("""
                select f.id, f.name, f.fee_type feeType, coalesce(ft.name, f.fee_type) feeTypeName, f.grade, g.name gradeName, f.boarding, b.name boardingName, f.term_id termId, t.name term, f.amount,
                  f.currency_code currencyCode, f.active
                from school_fee f left join school_term t on t.id = f.term_id
                left join transport_list ft on ft.company_id = f.company_id and ft.list_key = 'FEE_TYPE' and ft.code = f.fee_type
                left join transport_list g on g.company_id = f.company_id and g.list_key = 'GRADE' and g.code = f.grade
                left join transport_list b on b.company_id = f.company_id and b.list_key = 'BOARDING' and b.code = f.boarding
                where f.company_id = ? and f.tenant_id = ? order by f.fee_type, f.grade, f.name""").params(c.companyId(), c.tenantId()).query(FeeRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + r.feeTypeName() + " " + nz(r.gradeName()) + " " + nz(r.term()));
    }

    @PostMapping("/fees")
    @PreAuthorize("hasAuthority('SCH.FEE.CREATE')")
    void addFee(@Valid @RequestBody FeeRequest r) {
        RequestContext c = RequestContext.get();
        checkFee(r);
        jdbc.sql("insert into school_fee (tenant_id, company_id, name, fee_type, grade, boarding, term_id, amount, currency_code, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.feeType(), blank(r.grade()), blank(r.boarding()), r.termId(), r.amount(), r.currencyCode(), !Boolean.FALSE.equals(r.active()))).update();
        logs.audit("CREATE", "SchoolFee", r.name(), null, r);
    }

    @PutMapping("/fees/{id}")
    @PreAuthorize("hasAuthority('SCH.FEE.EDIT')")
    void updateFee(@PathVariable long id, @Valid @RequestBody FeeRequest r) {
        RequestContext c = RequestContext.get();
        checkFee(r);
        if (jdbc.sql("update school_fee set name = ?, fee_type = ?, grade = ?, boarding = ?, term_id = ?, amount = ?, currency_code = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), r.feeType(), blank(r.grade()), blank(r.boarding()), r.termId(), r.amount(), r.currencyCode(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "SchoolFee", id, null, r);
    }

    private void checkFee(FeeRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("FEE_TYPE", r.feeType());
        lists.require("GRADE", blank(r.grade()));
        lists.require("BOARDING", blank(r.boarding()));
        if (r.termId() != null && jdbc.sql("select count(*) from school_term where id = ? and company_id = ? and tenant_id = ?").params(r.termId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your terms");
        }
        if (jdbc.sql("select count(*) from currency where code = ? and active").param(r.currencyCode()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown currency " + r.currencyCode());
        }
    }

    // ---- discounts and bursaries

    @GetMapping("/concessions")
    @PreAuthorize("hasAuthority('SCH.CONCESSION.VIEW')")
    PageResult<ConcessionRow> concessions(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<ConcessionRow> rows = jdbc.sql("""
                select x.id, x.student_id studentId, concat(s.admission_number, ' ', s.first_name, ' ', s.last_name) student, x.kind, coalesce(k.name, x.kind) kindName, x.percent, x.term_id termId, t.name term, x.note, x.active
                from school_concession x join school_student s on s.id = x.student_id left join school_term t on t.id = x.term_id
                left join transport_list k on k.company_id = x.company_id and k.list_key = 'CONCESSION_KIND' and k.code = x.kind
                where x.company_id = ? and x.tenant_id = ? order by s.last_name, s.first_name""").params(c.companyId(), c.tenantId()).query(ConcessionRow.class).list();
        return Listing.inMemory(rows, params, r -> r.student() + " " + r.kindName() + " " + nz(r.note()));
    }

    @PostMapping("/concessions")
    @PreAuthorize("hasAuthority('SCH.CONCESSION.CREATE')")
    void addConcession(@Valid @RequestBody ConcessionRequest r) {
        RequestContext c = RequestContext.get();
        checkConcession(r);
        jdbc.sql("insert into school_concession (tenant_id, company_id, student_id, kind, percent, term_id, note, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), c.companyId(), r.studentId(), r.kind(), r.percent(), r.termId(), r.note(), !Boolean.FALSE.equals(r.active())).update();
        logs.audit("CREATE", "SchoolConcession", r.studentId(), null, r);
    }

    @PutMapping("/concessions/{id}")
    @PreAuthorize("hasAuthority('SCH.CONCESSION.EDIT')")
    void updateConcession(@PathVariable long id, @Valid @RequestBody ConcessionRequest r) {
        RequestContext c = RequestContext.get();
        checkConcession(r);
        if (jdbc.sql("update school_concession set student_id = ?, kind = ?, percent = ?, term_id = ?, note = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(r.studentId(), r.kind(), r.percent(), r.termId(), r.note(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "SchoolConcession", id, null, r);
    }

    private void checkConcession(ConcessionRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("CONCESSION_KIND", r.kind());
        if (jdbc.sql("select count(*) from school_student where id = ? and company_id = ? and tenant_id = ?").params(r.studentId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your students");
        }
        if (r.termId() != null && jdbc.sql("select count(*) from school_term where id = ? and company_id = ? and tenant_id = ?").params(r.termId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your terms");
        }
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
