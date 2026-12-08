package com.telaccount.accounting.project;

import com.telaccount.accounting.identity.application.AccessGuard;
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

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Jobs for customers. A project owns a cost centre: income and costs tagged with it on invoices, bills, cash and
 * journals are its result. Time recorded here is a note of effort and its cost; it posts nothing.
 */
@RestController
@RequestMapping("/api/projects")
@Transactional
class ProjectController {
    record Save(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 150) String name, Long partyId,
                @Pattern(regexp = "PLANNED|ACTIVE|ON_HOLD|DONE|CANCELLED") String status, LocalDate startDate, LocalDate endDate,
                @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal contractValue,
                @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal costBudget) {
    }

    record Task(@NotBlank @Size(max = 200) String title, @Size(max = 150) String assignee, LocalDate dueDate) {
    }

    record Time(@NotNull LocalDate workDate, @NotBlank @Size(max = 150) String person,
                @NotNull @Positive @Digits(integer = 5, fraction = 2) BigDecimal hours,
                @NotNull @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal hourlyCost, @Size(max = 250) String note) {
    }

    private final JdbcClient jdbc;
    private final AccessGuard guard;
    private final LogService logs;

    ProjectController(JdbcClient jdbc, AccessGuard guard, LogService logs) {
        this.jdbc = jdbc;
        this.guard = guard;
        this.logs = logs;
    }

    private static final String SELECT = """
            select x.id, x.code, x.name, x.party_id partyId, p.name customer, x.cost_centre_id costCentreId, x.status,
              cast(x.start_date as char) startDate, cast(x.end_date as char) endDate, x.contract_value contractValue, x.cost_budget costBudget, x.hourly_rate hourlyRate,
              coalesce((select sum(l.base_credit - l.base_debit) from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id
                where l.cost_centre_id = x.cost_centre_id and j.status in ('POSTED', 'REVERSED') and a.account_type = 'INCOME'), 0) income,
              coalesce((select sum(l.base_debit - l.base_credit) from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id
                where l.cost_centre_id = x.cost_centre_id and j.status in ('POSTED', 'REVERSED') and a.account_type = 'EXPENSE'), 0) cost,
              coalesce((select sum(t.hours) from project_time t where t.project_id = x.id), 0) hours,
              coalesce((select sum(t.hours * t.hourly_cost) from project_time t where t.project_id = x.id), 0) timeCost,
              (select count(*) from project_task k where k.project_id = x.id and not k.done) openTasks
            from project x left join party p on p.id = x.party_id
            where x.company_id = ? and x.tenant_id = ?""";

    @GetMapping
    @PreAuthorize("hasAuthority('PRJ.PROJECT.VIEW')")
    Map<String, Object> all() {
        RequestContext c = RequestContext.get();
        return Map.of("projects", jdbc.sql(SELECT + " order by x.status, x.code").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('PRJ.PROJECT.VIEW')")
    Map<String, Object> one(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> project = jdbc.sql(SELECT + " and x.id = ?").params(c.companyId(), c.tenantId(), id)
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        return Map.of("project", project,
                "tasks", jdbc.sql("select id, title, assignee, cast(due_date as char) dueDate, done from project_task where project_id = ? order by done, due_date is null, due_date, id")
                        .param(id).query().listOfRows(),
                "time", jdbc.sql("select cast(work_date as char) workDate, person, hours, hourly_cost hourlyCost, note from project_time where project_id = ? order by work_date desc, id desc limit 200")
                        .param(id).query().listOfRows(),
                "entries", jdbc.sql("""
                                select cast(j.journal_date as char) date, j.journal_number number, coalesce(l.description, j.description) description, a.name account,
                                  a.account_type accountType, if(a.account_type = 'INCOME', l.base_credit - l.base_debit, l.base_debit - l.base_credit) amount
                                from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id join project x on x.cost_centre_id = l.cost_centre_id
                                where x.id = ? and j.status in ('POSTED', 'REVERSED') and a.account_type in ('INCOME', 'EXPENSE') order by j.journal_date desc, l.id desc limit 300""")
                        .param(id).query().listOfRows());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('PRJ.PROJECT.CREATE')")
    void create(@Valid @RequestBody Save r) {
        check(r);
        RequestContext c = RequestContext.get();
        String centre = r.code().trim();
        try {
            jdbc.sql("insert into cost_centre (tenant_id, company_id, code, name) values (?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), centre, r.name().substring(0, Math.min(r.name().length(), 100))).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That code is already used by a project or cost centre");
        }
        long centreId = jdbc.sql("select id from cost_centre where company_id = ? and tenant_id = ? and code = ?")
                .params(c.companyId(), c.tenantId(), centre).query(Long.class).single();
        jdbc.sql("insert into project (tenant_id, company_id, code, name, party_id, cost_centre_id, status, start_date, end_date, contract_value, cost_budget) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), centre, r.name().trim(), r.partyId(), centreId, r.status() == null ? "ACTIVE" : r.status(),
                        r.startDate(), r.endDate(), zero(r.contractValue()), zero(r.costBudget()))).update();
        logs.audit("CREATE", "Project", r.code(), null, r);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('PRJ.PROJECT.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Save r) {
        own(id);
        check(r);
        jdbc.sql("update project set name = ?, party_id = ?, status = coalesce(?, status), start_date = ?, end_date = ?, contract_value = ?, cost_budget = ? where id = ?")
                .params(Arrays.asList(r.name().trim(), r.partyId(), r.status(), r.startDate(), r.endDate(), zero(r.contractValue()), zero(r.costBudget()), id)).update();
        logs.audit("UPDATE", "Project", id, null, r);
    }

    @PostMapping("/{id}/tasks")
    @PreAuthorize("hasAuthority('PRJ.PROJECT.EDIT')")
    void addTask(@PathVariable long id, @Valid @RequestBody Task r) {
        own(id);
        jdbc.sql("insert into project_task (project_id, title, assignee, due_date) values (?, ?, ?, ?)")
                .params(Arrays.asList(id, r.title().trim(), r.assignee(), r.dueDate())).update();
    }

    @PostMapping("/{id}/tasks/{task}/toggle")
    @PreAuthorize("hasAuthority('PRJ.PROJECT.EDIT')")
    void toggle(@PathVariable long id, @PathVariable long task) {
        own(id);
        jdbc.sql("update project_task set done = not done where id = ? and project_id = ?").params(task, id).update();
    }

    @PostMapping("/{id}/time")
    @PreAuthorize("hasAuthority('PRJ.PROJECT.EDIT')")
    void addTime(@PathVariable long id, @Valid @RequestBody Time r) {
        own(id);
        jdbc.sql("insert into project_time (project_id, work_date, person, hours, hourly_cost, note) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, r.workDate(), r.person().trim(), r.hours(), r.hourlyCost(), r.note())).update();
    }

    private void check(Save r) {
        guard.requireCompanyWide();
        RequestContext c = RequestContext.get();
        if (r.partyId() != null && jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'")
                .params(r.partyId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a customer of this company");
        }
        if (r.startDate() != null && r.endDate() != null && r.endDate().isBefore(r.startDate())) {
            throw ApiException.bad("The project cannot end before it starts");
        }
    }

    private void own(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from project where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }

    private static BigDecimal zero(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value;
    }
}
