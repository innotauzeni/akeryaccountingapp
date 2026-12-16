package com.telaccount.accounting.school;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.*;

/**
 * Boarding accommodation: the hostels (with the number of beds, whether boys or girls, and the warden) and which boarder sleeps in which hostel, room and bed. A place is refused
 * when the hostel is full, is for the other sex, or the bed is taken. A student has one place at a time; moving them ends the old one. The reports show how full each hostel is and
 * which boarders have no bed.
 */
@RestController
@RequestMapping("/api/school")
@Transactional
class SchoolHostelController {
    record HostelRow(long id, String name, String gender, int capacity, String warden, boolean active, long occupied, long free) {
    }

    record HostelRequest(@NotBlank @Size(max = 100) String name, @Pattern(regexp = "M|F") String gender, @NotNull @Positive @Max(5000) Integer capacity, @Size(max = 120) String warden, Boolean active) {
    }

    record PlaceRow(long id, long studentId, String student, String admissionNumber, String gender, long hostelId, String hostel, String room, String bed, String fromDate, String toDate, boolean current) {
    }

    record PlaceRequest(@NotNull Long studentId, @NotNull Long hostelId, @Size(max = 30) String room, @Size(max = 30) String bed, LocalDate fromDate, LocalDate toDate) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    SchoolHostelController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    // ---- hostels

    @GetMapping("/hostels")
    @PreAuthorize("hasAuthority('SCH.HOSTEL.VIEW')")
    PageResult<HostelRow> hostels(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<HostelRow> rows = jdbc.sql("""
                select h.id, h.name, h.gender, h.capacity, h.warden, h.active,
                  (select count(*) from school_accommodation a where a.hostel_id = h.id and (a.to_date is null or a.to_date >= utc_date())) occupied,
                  h.capacity - (select count(*) from school_accommodation a where a.hostel_id = h.id and (a.to_date is null or a.to_date >= utc_date())) free
                from school_hostel h where h.company_id = ? and h.tenant_id = ? order by h.name""").params(c.companyId(), c.tenantId()).query(HostelRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + (r.warden() == null ? "" : r.warden()));
    }

    @PostMapping("/hostels")
    @PreAuthorize("hasAuthority('SCH.HOSTEL.CREATE')")
    void addHostel(@Valid @RequestBody HostelRequest r) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into school_hostel (tenant_id, company_id, name, gender, capacity, warden, active, created_at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), r.name().trim(), r.gender(), r.capacity(), r.warden(), !Boolean.FALSE.equals(r.active())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a hostel with that name");
        }
        logs.audit("CREATE", "SchoolHostel", r.name(), null, r);
    }

    @PutMapping("/hostels/{id}")
    @PreAuthorize("hasAuthority('SCH.HOSTEL.EDIT')")
    void updateHostel(@PathVariable long id, @Valid @RequestBody HostelRequest r) {
        RequestContext c = RequestContext.get();
        long in = jdbc.sql("select count(*) from school_accommodation where hostel_id = ? and (to_date is null or to_date >= utc_date())").param(id).query(Long.class).single();
        if (r.capacity() < in) {
            throw ApiException.bad(in + " students sleep here now: the capacity cannot be less than that");
        }
        try {
            if (jdbc.sql("update school_hostel set name = ?, gender = ?, capacity = ?, warden = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(r.name().trim(), r.gender(), r.capacity(), r.warden(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a hostel with that name");
        }
        logs.audit("UPDATE", "SchoolHostel", id, null, r);
    }

    // ---- who sleeps where

    @GetMapping("/accommodation")
    @PreAuthorize("hasAuthority('SCH.ACCOM.VIEW')")
    PageResult<PlaceRow> places(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<PlaceRow> rows = jdbc.sql("""
                select a.id, a.student_id studentId, concat(s.first_name, ' ', s.last_name) student, s.admission_number admissionNumber, s.gender, a.hostel_id hostelId, h.name hostel, a.room, a.bed,
                  cast(a.from_date as char) fromDate, cast(a.to_date as char) toDate, (a.to_date is null or a.to_date >= utc_date()) current
                from school_accommodation a join school_student s on s.id = a.student_id join school_hostel h on h.id = a.hostel_id
                where a.company_id = ? and a.tenant_id = ? order by (a.to_date is null or a.to_date >= utc_date()) desc, h.name, a.room, a.bed""").params(c.companyId(), c.tenantId()).query(PlaceRow.class).list();
        return Listing.inMemory(rows, params, r -> r.student() + " " + r.admissionNumber() + " " + r.hostel() + " " + (r.room() == null ? "" : r.room()));
    }

    @PostMapping("/accommodation")
    @PreAuthorize("hasAuthority('SCH.ACCOM.CREATE')")
    void place(@Valid @RequestBody PlaceRequest r) {
        RequestContext c = RequestContext.get();
        check(r, 0);
        jdbc.sql("insert into school_accommodation (tenant_id, company_id, student_id, hostel_id, room, bed, from_date, to_date, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), c.companyId(), r.studentId(), r.hostelId(), blank(r.room()), blank(r.bed()), r.fromDate() == null ? LocalDate.now() : r.fromDate(), r.toDate()).update();
        logs.audit("CREATE", "SchoolAccommodation", r.studentId(), null, r);
    }

    /** Moves the student to another hostel, room or bed, or ends their stay by giving the last day. */
    @PutMapping("/accommodation/{id}")
    @PreAuthorize("hasAuthority('SCH.ACCOM.EDIT')")
    void move(@PathVariable long id, @Valid @RequestBody PlaceRequest r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from school_accommodation where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        boolean ending = r.toDate() != null && r.toDate().isBefore(LocalDate.now());
        if (!ending) {
            check(r, id);
        }
        jdbc.sql("update school_accommodation set hostel_id = ?, room = ?, bed = ?, from_date = coalesce(?, from_date), to_date = ? where id = ?")
                .params(r.hostelId(), blank(r.room()), blank(r.bed()), r.fromDate(), r.toDate(), id).update();
        logs.audit("UPDATE", "SchoolAccommodation", id, null, r);
    }

    private void check(PlaceRequest r, long exceptId) {
        RequestContext c = RequestContext.get();
        Map<String, Object> s = jdbc.sql("select status, boarding, gender, concat(first_name, ' ', last_name) name from school_student where id = ? and company_id = ? and tenant_id = ?").params(r.studentId(), c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Choose your own student"));
        if (!"ACTIVE".equals(s.get("status"))) {
            throw ApiException.bad("Only a student who is at the school can have a bed");
        }
        if (!"BOARDER".equals(s.get("boarding")) && !"FLEXI".equals(s.get("boarding"))) {
            throw ApiException.bad(s.get("name") + " is not a boarder: change them to boarder (or flexi) on their record first");
        }
        Map<String, Object> h = jdbc.sql("select gender, capacity, active, name from school_hostel where id = ? and company_id = ? and tenant_id = ?").params(r.hostelId(), c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Choose one of your hostels"));
        if (!flag(h.get("active"))) {
            throw ApiException.bad("That hostel is not in use");
        }
        if (h.get("gender") != null && s.get("gender") != null && !h.get("gender").equals(s.get("gender"))) {
            throw ApiException.bad(h.get("name") + " is for " + ("M".equals(h.get("gender")) ? "boys" : "girls") + " only");
        }
        long other = jdbc.sql("select count(*) from school_accommodation where student_id = ? and id <> ? and (to_date is null or to_date >= utc_date())").params(r.studentId(), exceptId).query(Long.class).single();
        if (other > 0) {
            throw ApiException.bad(s.get("name") + " already has a place: move that one instead, or end it first");
        }
        long used = jdbc.sql("select count(*) from school_accommodation where hostel_id = ? and id <> ? and (to_date is null or to_date >= utc_date())").params(r.hostelId(), exceptId).query(Long.class).single();
        if (used >= ((Number) h.get("capacity")).longValue()) {
            throw ApiException.bad(h.get("name") + " is full: " + h.get("capacity") + " beds");
        }
        if (blank(r.bed()) != null && jdbc.sql("select count(*) from school_accommodation where hostel_id = ? and coalesce(room, '') = coalesce(?, '') and bed = ? and id <> ? and (to_date is null or to_date >= utc_date())")
                .params(r.hostelId(), blank(r.room()), r.bed().trim(), exceptId).query(Long.class).single() > 0) {
            throw ApiException.bad("That bed is taken");
        }
    }

    // ---- reports

    /** How full each hostel is. */
    @GetMapping("/reports/hostels")
    @PreAuthorize("hasAuthority('SCH.REPORT.VIEW')")
    List<Map<String, Object>> occupancy() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select h.name hostel, case h.gender when 'M' then 'Boys' when 'F' then 'Girls' else 'Mixed' end forWhom, h.warden, h.capacity,
                  (select count(*) from school_accommodation a where a.hostel_id = h.id and (a.to_date is null or a.to_date >= utc_date())) occupied
                from school_hostel h where h.company_id = ? and h.tenant_id = ? and h.active order by h.name""").params(c.companyId(), c.tenantId()).query().listOfRows().stream().map(r -> {
            Map<String, Object> m = new LinkedHashMap<>(r);
            long cap = ((Number) r.get("capacity")).longValue(), used = ((Number) r.get("occupied")).longValue();
            m.put("free", cap - used);
            m.put("percent", cap == 0 ? 0 : Math.round(100.0 * used / cap));
            return m;
        }).toList();
    }

    /** Boarders who are at the school and have no bed. */
    @GetMapping("/reports/boarders-without-bed")
    @PreAuthorize("hasAuthority('SCH.REPORT.VIEW')")
    List<Map<String, Object>> withoutBed() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                select s.admission_number admissionNumber, concat(s.first_name, ' ', s.last_name) student, s.gender, k.name className, p.name guardian, p.phone guardianPhone
                from school_student s left join school_class k on k.id = s.class_id left join party p on p.id = s.guardian_party_id
                where s.company_id = ? and s.tenant_id = ? and s.status = 'ACTIVE' and s.boarding in ('BOARDER', 'FLEXI')
                  and not exists (select 1 from school_accommodation a where a.student_id = s.id and (a.to_date is null or a.to_date >= utc_date())) order by s.last_name, s.first_name""").params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static boolean flag(Object o) {
        return o instanceof Boolean b ? b : o != null && ((Number) o).intValue() != 0;
    }
}
