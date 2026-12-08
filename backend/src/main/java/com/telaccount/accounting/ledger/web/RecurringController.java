package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.domain.Journal;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.*;

/** Journals that come round again: each is a copy of an existing journal, made when it falls due. */
@RestController
@RequestMapping("/api/recurring-journals")
@Transactional
class RecurringController {
    record Save(@NotBlank @Size(max = 100) String name, @NotNull Long journalId, @NotBlank @Pattern(regexp = "WEEKLY|MONTHLY|QUARTERLY|YEARLY") String frequency,
                @NotNull LocalDate nextDate, LocalDate endDate, boolean autoPost) {
    }

    private record Due(long id, String name, long sourceJournalId, String frequency, LocalDate nextDate, LocalDate endDate, boolean autoPost) {
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final LogService logs;

    RecurringController(JdbcClient jdbc, JournalService journals, LogService logs) {
        this.jdbc = jdbc;
        this.journals = journals;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('FIN.RECUR.VIEW')")
    Map<String, Object> list() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "recurring", jdbc.sql("""
                                select r.id, r.name, j.journal_number journal, j.description, r.frequency, cast(r.next_date as char) nextDate,
                                  cast(r.end_date as char) endDate, r.auto_post autoPost, r.active
                                from recurring_journal r join journal j on j.id = r.source_journal_id
                                where r.company_id = :company and r.tenant_id = :tenant and (:branch is null or r.branch_id = :branch) order by r.next_date""")
                        .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows(),
                "journals", jdbc.sql("""
                                select id, concat(journal_number, ' · ', description) name from journal
                                where company_id = :company and tenant_id = :tenant and branch_id = :branch and status = 'POSTED' and source = 'MANUAL'
                                order by id desc limit 200""")
                        .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('FIN.RECUR.CREATE')")
    void create(@Valid @RequestBody Save r) {
        RequestContext c = RequestContext.get();
        Journal source = journals.find(r.journalId());
        try {
            jdbc.sql("insert into recurring_journal (tenant_id, company_id, branch_id, name, source_journal_id, frequency, next_date, end_date, auto_post) "
                            + "values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), source.getBranchId(), r.name().trim(), source.getId(), r.frequency(),
                            r.nextDate(), r.endDate(), r.autoPost())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a recurring journal with that name");
        }
        logs.audit("CREATE", "RecurringJournal", r.name(), null, r);
    }

    @PostMapping("/{id}/toggle")
    @PreAuthorize("hasAuthority('FIN.RECUR.EDIT')")
    void toggle(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update recurring_journal set active = not active where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
    }

    /** Makes every journal of this branch that has fallen due, including ones missed. All of them, or none. */
    @PostMapping("/run")
    @PreAuthorize("hasAuthority('FIN.RECUR.CREATE') and hasAuthority('FIN.JOURNAL.CREATE')")
    Map<String, Integer> run() {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Choose a branch at the top right first");
        }
        List<Due> due = jdbc.sql("""
                        select id, name, source_journal_id, frequency, next_date, end_date, auto_post from recurring_journal
                        where company_id = ? and tenant_id = ? and branch_id = ? and active and next_date <= ? for update""")
                .params(c.companyId(), c.tenantId(), c.branchId(), LocalDate.now()).query(Due.class).list();
        int made = 0, posted = 0;
        for (Due d : due) {
            Journal source = journals.find(d.sourceJournalId());
            List<JournalService.Line> lines = source.getLines().stream()
                    .map(l -> new JournalService.Line(l.getAccountId(), l.getDescription(), l.getDebit(), l.getCredit(), l.getCostCentreId())).toList();
            LocalDate date = d.nextDate();
            while (!date.isAfter(LocalDate.now()) && (d.endDate() == null || !date.isAfter(d.endDate())) && made < 200) {
                Journal journal = journals.create(new JournalService.Draft(date, source.getCurrencyCode(), null, source.getDescription(), d.name(), lines));
                made++;
                if (d.autoPost() && c.permissions().contains("FIN.JOURNAL.POST") && journals.rule(journal).isEmpty()) {
                    journals.post(journal.getId());
                    posted++;
                }
                date = next(date, d.frequency(), d.nextDate());
            }
            jdbc.sql("update recurring_journal set next_date = ?, active = (? is null or ? <= ?) where id = ?")
                    .params(Arrays.asList(date, d.endDate(), date, d.endDate(), d.id())).update();
        }
        return Map.of("made", made, "posted", posted);
    }

    /** Month ends stay month ends: the 31st does not slip to the 28th for good. */
    private static LocalDate next(LocalDate date, String frequency, LocalDate anchor) {
        if (frequency.equals("WEEKLY")) {
            return date.plusWeeks(1);
        }
        LocalDate moved = date.plusMonths(frequency.equals("MONTHLY") ? 1 : frequency.equals("QUARTERLY") ? 3 : 12);
        int day = anchor.getDayOfMonth() == anchor.lengthOfMonth() ? moved.lengthOfMonth() : Math.min(anchor.getDayOfMonth(), moved.lengthOfMonth());
        return moved.withDayOfMonth(day);
    }
}
