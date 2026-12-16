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
import java.time.LocalDate;
import java.util.*;

/**
 * School trips and tours. A trip has its date, place, cost for each student, the number of places and the last day for the parents' consent. Each trip is a cost centre of its own,
 * so the fees billed for it and the bills paid for it (the bus, the meals, the entry fees) can be read together as its surplus or loss. A student is booked with the parent's
 * consent recorded; only students whose parents have consented are billed.
 */
@RestController
@RequestMapping("/api/school/trips")
@Transactional
class SchoolTripController {
    record TripRow(long id, String name, String kind, String kindName, String destination, String tripDate, String returnDate, BigDecimal costPerStudent, String currencyCode, Integer capacity, String consentDeadline,
                   String teacherInCharge, String status, String notes, long costCentreId, long booked, long consented, BigDecimal billed) {
    }

    record TripRequest(@NotBlank @Size(max = 120) String name, @Size(max = 40) String kind, @Size(max = 150) String destination, @NotNull LocalDate tripDate, LocalDate returnDate,
                       @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal costPerStudent, @NotBlank String currencyCode, @Positive Integer capacity, LocalDate consentDeadline,
                       @Size(max = 120) String teacherInCharge, @Pattern(regexp = "OPEN|CLOSED|DONE") String status, @Size(max = 300) String notes) {
    }

    record Book(@NotEmpty @Size(max = 500) List<Long> studentIds, Boolean consent, @Size(max = 120) String consentBy) {
    }

    record EntryChange(Boolean consent, @Size(max = 120) String consentBy, @PositiveOrZero @Digits(integer = 10, fraction = 2) BigDecimal amount, @Pattern(regexp = "BOOKED|CANCELLED") String status, @Size(max = 200) String note) {
    }

    record Bill(Boolean post, Boolean requireConsent) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TransportLists lists;
    private final TradeService trade;
    private final EntityManager entities;
    private final SchoolAccounts accounts;

    SchoolTripController(JdbcClient jdbc, LogService logs, TransportLists lists, TradeService trade, EntityManager entities, SchoolAccounts accounts) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.lists = lists;
        this.trade = trade;
        this.entities = entities;
        this.accounts = accounts;
    }

    private static final String SELECT = """
            select t.id, t.name, t.kind, coalesce(k.name, t.kind) kindName, t.destination, cast(t.trip_date as char) tripDate, cast(t.return_date as char) returnDate, t.cost_per_student costPerStudent,
              t.currency_code currencyCode, t.capacity, cast(t.consent_deadline as char) consentDeadline, t.teacher_in_charge teacherInCharge, t.status, t.notes, t.cost_centre_id costCentreId,
              (select count(*) from school_trip_entry e where e.trip_id = t.id and e.status = 'BOOKED') booked,
              (select count(*) from school_trip_entry e where e.trip_id = t.id and e.status = 'BOOKED' and e.consent) consented,
              (select coalesce(sum(e.amount), 0) from school_trip_entry e where e.trip_id = t.id and e.status = 'BOOKED' and e.document_id is not null) billed
            from school_trip t left join transport_list k on k.company_id = t.company_id and k.list_key = 'TRIP_KIND' and k.code = t.kind
            where t.company_id = ? and t.tenant_id = ?""";

    @GetMapping
    @PreAuthorize("hasAuthority('SCH.TRIP.VIEW')")
    PageResult<TripRow> trips(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<TripRow> rows = jdbc.sql(SELECT + " order by t.trip_date desc").params(c.companyId(), c.tenantId()).query(TripRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + (r.destination() == null ? "" : r.destination()) + " " + (r.teacherInCharge() == null ? "" : r.teacherInCharge()));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('SCH.TRIP.CREATE')")
    void add(@Valid @RequestBody TripRequest r) {
        RequestContext c = RequestContext.get();
        check(r);
        String base = "TR-" + r.name().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
        base = base.substring(0, Math.min(base.length(), 14));
        String code = base;
        for (int i = 2; jdbc.sql("select count(*) from cost_centre where company_id = ? and tenant_id = ? and code = ?").params(c.companyId(), c.tenantId(), code).query(Long.class).single() > 0; i++) {
            code = base + "-" + i;
        }
        jdbc.sql("insert into cost_centre (tenant_id, company_id, code, name) values (?, ?, ?, ?)").params(c.tenantId(), c.companyId(), code, ("Trip: " + r.name().trim()).substring(0, Math.min(100, 6 + r.name().trim().length()))).update();
        long centre = jdbc.sql("select id from cost_centre where company_id = ? and tenant_id = ? and code = ?").params(c.companyId(), c.tenantId(), code).query(Long.class).single();
        try {
            jdbc.sql("insert into school_trip (tenant_id, company_id, name, kind, destination, trip_date, return_date, cost_per_student, currency_code, capacity, consent_deadline, teacher_in_charge, status, notes, cost_centre_id, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), blank(r.kind()), r.destination(), r.tripDate(), r.returnDate(), r.costPerStudent(), r.currencyCode(), r.capacity(), r.consentDeadline(),
                            r.teacherInCharge(), r.status() == null ? "OPEN" : r.status(), r.notes(), centre)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a trip with that name");
        }
        logs.audit("CREATE", "SchoolTrip", r.name(), null, r);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('SCH.TRIP.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody TripRequest r) {
        RequestContext c = RequestContext.get();
        check(r);
        try {
            if (jdbc.sql("update school_trip set name = ?, kind = ?, destination = ?, trip_date = ?, return_date = ?, cost_per_student = ?, currency_code = ?, capacity = ?, consent_deadline = ?, teacher_in_charge = ?, status = coalesce(?, status), notes = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(Arrays.asList(r.name().trim(), blank(r.kind()), r.destination(), r.tripDate(), r.returnDate(), r.costPerStudent(), r.currencyCode(), r.capacity(), r.consentDeadline(), r.teacherInCharge(), r.status(), r.notes(), id, c.companyId(), c.tenantId())).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a trip with that name");
        }
        logs.audit("UPDATE", "SchoolTrip", id, null, r);
    }

    private void check(TripRequest r) {
        lists.require("TRIP_KIND", blank(r.kind()));
        if (r.returnDate() != null && r.returnDate().isBefore(r.tripDate())) {
            throw ApiException.bad("The trip cannot return before it leaves");
        }
        if (jdbc.sql("select count(*) from currency where code = ? and active").param(r.currencyCode()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown currency " + r.currencyCode());
        }
    }

    // ---- bookings

    @GetMapping("/{id}/entries")
    @PreAuthorize("hasAuthority('SCH.TRIPENTRY.VIEW')")
    Map<String, Object> entries(@PathVariable long id) {
        TripRow t = trip(id);
        List<Map<String, Object>> rows = jdbc.sql("""
                select e.id, e.student_id studentId, st.admission_number admissionNumber, concat(st.first_name, ' ', st.last_name) student, st.gender, k.name className, p.name guardian, p.phone guardianPhone,
                  st.emergency_contact emergencyContact, st.emergency_phone emergencyPhone, st.medical_notes medicalNotes, e.consent, e.consent_by consentBy, e.amount, e.status, e.note, d.document_number invoice,
                  case when d.status = 'POSTED' then e.amount * (d.total - d.settled) / nullif(d.total, 0) else null end owing
                from school_trip_entry e join school_student st on st.id = e.student_id left join school_class k on k.id = st.class_id left join party p on p.id = st.guardian_party_id left join trade_document d on d.id = e.document_id
                where e.trip_id = ? order by k.name, st.last_name, st.first_name""").param(id).query().listOfRows();
        BigDecimal billed = BigDecimal.ZERO, owing = BigDecimal.ZERO, unbilled = BigDecimal.ZERO;
        for (Map<String, Object> e : rows) {
            if (!"BOOKED".equals(e.get("status"))) {
                continue;
            }
            BigDecimal amount = (BigDecimal) e.get("amount");
            if (e.get("invoice") == null) {
                unbilled = unbilled.add(amount);
            } else {
                billed = billed.add(amount);
                if (e.get("owing") != null) {
                    owing = owing.add((BigDecimal) e.get("owing"));
                }
            }
        }
        RequestContext c = RequestContext.get();
        Map<String, Object> ledger = jdbc.sql("""
                select coalesce(sum(case when a.account_type = 'INCOME' then l.base_credit - l.base_debit else 0 end), 0) income, coalesce(sum(case when a.account_type = 'EXPENSE' then l.base_debit - l.base_credit else 0 end), 0) cost
                from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id where l.cost_centre_id = ? and j.status in ('POSTED', 'REVERSED')""").param(t.costCentreId()).query().singleRow();
        return Map.of("trip", t, "entries", rows, "totals", Map.of("billed", billed, "unbilled", unbilled, "collected", billed.subtract(owing), "owing", owing, "ledgerIncome", ledger.get("income"), "ledgerCost", ledger.get("cost"),
                "surplus", ((BigDecimal) ledger.get("income")).subtract((BigDecimal) ledger.get("cost"))));
    }

    /** Books students on the trip. The parent's consent is recorded with who gave it; a place is refused once the trip is full. */
    @PostMapping("/{id}/entries")
    @PreAuthorize("hasAuthority('SCH.TRIPENTRY.CREATE')")
    Map<String, Object> book(@PathVariable long id, @Valid @RequestBody Book r) {
        RequestContext c = RequestContext.get();
        TripRow t = trip(id);
        if (!"OPEN".equals(t.status())) {
            throw ApiException.bad("This trip is not open for bookings");
        }
        boolean consent = Boolean.TRUE.equals(r.consent());
        if (consent && (r.consentBy() == null || r.consentBy().isBlank())) {
            throw ApiException.bad("Say who gave the consent (the parent or guardian)");
        }
        int booked = 0, already = 0;
        for (Long studentId : new LinkedHashSet<>(r.studentIds())) {
            String status = jdbc.sql("select status from school_student where id = ? and company_id = ? and tenant_id = ?").params(studentId, c.companyId(), c.tenantId()).query(String.class).optional().orElseThrow(() -> ApiException.bad("Choose your own students"));
            if (!"ACTIVE".equals(status)) {
                throw ApiException.bad("Only students who are at the school can be booked");
            }
            long taken = jdbc.sql("select count(*) from school_trip_entry where trip_id = ? and status = 'BOOKED'").param(id).query(Long.class).single();
            if (t.capacity() != null && taken >= t.capacity()) {
                throw ApiException.bad("The trip is full: " + t.capacity() + " places");
            }
            try {
                jdbc.sql("insert into school_trip_entry (tenant_id, company_id, trip_id, student_id, consent, consent_by, amount, status, created_at) values (?, ?, ?, ?, ?, ?, ?, 'BOOKED', utc_timestamp(6))")
                        .params(c.tenantId(), c.companyId(), id, studentId, consent, consent ? r.consentBy().trim() : null, t.costPerStudent()).update();
                booked++;
            } catch (DuplicateKeyException e) {
                // booked before, or cancelled before: a cancelled booking is brought back
                if (jdbc.sql("update school_trip_entry set status = 'BOOKED', consent = ?, consent_by = ?, amount = ? where trip_id = ? and student_id = ? and status = 'CANCELLED' and document_id is null")
                        .params(consent, consent ? r.consentBy().trim() : null, t.costPerStudent(), id, studentId).update() > 0) {
                    booked++;
                } else {
                    already++;
                }
            }
        }
        logs.audit("BOOK", "SchoolTrip", t.name(), null, r);
        return Map.of("booked", booked, "alreadyBooked", already);
    }

    @PutMapping("/entries/{entryId}")
    @PreAuthorize("hasAuthority('SCH.TRIPENTRY.EDIT')")
    void change(@PathVariable long entryId, @Valid @RequestBody EntryChange r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> e = jdbc.sql("select id, document_id, status from school_trip_entry where id = ? and company_id = ? and tenant_id = ?").params(entryId, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        boolean billed = e.get("document_id") != null;
        if (billed && (r.amount() != null || "CANCELLED".equals(r.status()))) {
            throw ApiException.bad("This booking has been billed: change the amount or cancel it with a credit note on the invoice");
        }
        if (Boolean.TRUE.equals(r.consent()) && (r.consentBy() == null || r.consentBy().isBlank())) {
            throw ApiException.bad("Say who gave the consent (the parent or guardian)");
        }
        jdbc.sql("update school_trip_entry set consent = coalesce(?, consent), consent_by = case when ? is null then consent_by when ? then ? else null end, amount = coalesce(?, amount), status = coalesce(?, status), note = coalesce(?, note) where id = ?")
                .params(r.consent(), r.consent(), r.consent(), r.consentBy(), r.amount(), r.status(), r.note(), entryId).update();
        logs.audit("UPDATE", "SchoolTripEntry", entryId, null, r);
    }

    /** Bills the booked students (whose parents have consented, unless told otherwise) who have not been billed: one invoice for each family, on the trip account, tagged with the trip's cost centre. */
    @PostMapping("/{id}/bill")
    @PreAuthorize("hasAuthority('SCH.BILLING.CREATE') and hasAuthority('AR.INVOICE.CREATE')")
    Map<String, Object> bill(@PathVariable long id, @RequestBody(required = false) Bill b) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        TripRow t = trip(id);
        boolean needConsent = b == null || !Boolean.FALSE.equals(b.requireConsent());
        List<Map<String, Object>> due = jdbc.sql("""
                select e.id, e.amount, st.guardian_party_id guardian, concat(st.first_name, ' ', st.last_name) student from school_trip_entry e join school_student st on st.id = e.student_id
                where e.trip_id = ? and e.status = 'BOOKED' and e.document_id is null and (? = false or e.consent) order by st.guardian_party_id, st.last_name""").params(id, needConsent).query().listOfRows();
        if (due.isEmpty()) {
            throw ApiException.bad(needConsent ? "Nobody is left to bill: only students whose parents have consented are billed" : "Everybody booked has been billed already");
        }
        boolean post = b != null && Boolean.TRUE.equals(b.post()) && c.permissions().contains("AR.INVOICE.POST");
        long account = accounts.account("TRIP");
        Map<Long, List<Map<String, Object>>> families = new LinkedHashMap<>();
        due.forEach(d -> families.computeIfAbsent(((Number) d.get("guardian")).longValue(), k -> new ArrayList<>()).add(d));
        int invoices = 0, posted = 0;
        BigDecimal total = BigDecimal.ZERO;
        for (var family : families.entrySet()) {
            List<TradeService.Line> lines = new ArrayList<>();
            for (Map<String, Object> d : family.getValue()) {
                lines.add(new TradeService.Line(null, account, "Trip: " + t.name() + (t.destination() == null ? "" : " to " + t.destination()) + ", " + d.get("student"), BigDecimal.ONE, (BigDecimal) d.get("amount"), null, null, t.costCentreId()));
                total = total.add((BigDecimal) d.get("amount"));
            }
            var invoice = trade.create(Kind.INVOICE, new TradeService.Draft(family.getKey(), LocalDate.now(), t.consentDeadline() == null ? null : LocalDate.parse(t.consentDeadline()), t.currencyCode(), null, false, t.name(), null, null, lines));
            entities.flush();
            for (Map<String, Object> d : family.getValue()) {
                jdbc.sql("update school_trip_entry set document_id = ? where id = ?").params(invoice.getId(), d.get("id")).update();
            }
            invoices++;
            if (post && trade.rule(invoice).isEmpty()) {
                trade.post(Kind.INVOICE, invoice.getId());
                posted++;
            }
        }
        logs.audit("BILL", "SchoolTrip", t.name(), null, Map.of("students", due.size(), "invoices", invoices));
        return Map.of("students", due.size(), "invoices", invoices, "posted", posted, "amount", total, "currency", t.currencyCode());
    }

    private TripRow trip(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql(SELECT + " and t.id = ?").params(c.companyId(), c.tenantId(), id).query(TripRow.class).optional().orElseThrow(ApiException::notFound);
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s;
    }
}
