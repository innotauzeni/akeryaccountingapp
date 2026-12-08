package com.telaccount.accounting.ledger.web;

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

/** Budgets and how the books compare with them. Income and expenses are both written as positive figures. */
@RestController
@RequestMapping("/api/budgets")
@Transactional
class BudgetController {
    record Line(@NotNull Long accountId, @NotNull @Size(min = 12, max = 12) List<@NotNull @Digits(integer = 14, fraction = 4) BigDecimal> amounts) {
    }

    record Save(@NotBlank @Size(max = 100) String name, @NotNull LocalDate startDate, Long branchId, Long costCentreId,
                @NotNull @Size(max = 1000) List<@Valid @NotNull Line> lines) {
    }

    record Budget(long id, String name, LocalDate startDate, Long branchId, String branch, Long costCentreId, String costCentre,
                  String status, String approvedBy, BigDecimal income, BigDecimal expense) {
    }

    record Row(long accountId, String code, String name, String accountType, BigDecimal[] budget, BigDecimal[] actual) {
    }

    private record Figure(long accountId, int monthNo, BigDecimal amount) {
    }

    private record Account(long id, String code, String name, String accountType) {
    }

    private final JdbcClient jdbc;
    private final AccessGuard guard;
    private final LogService logs;

    BudgetController(JdbcClient jdbc, AccessGuard guard, LogService logs) {
        this.jdbc = jdbc;
        this.guard = guard;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAnyAuthority('FIN.BUDGET.VIEW', 'RPT.BUDGET.VIEW')")
    List<Budget> list() {
        return budgets("");
    }

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('FIN.BUDGET.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "accounts", accounts(),
                "branches", jdbc.sql("select id, name from branch where company_id = ? and tenant_id = ? and not is_deleted order by name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "costCentres", jdbc.sql("select id, concat(code, ' ', name) name from cost_centre where company_id = ? and tenant_id = ? and active order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('FIN.BUDGET.VIEW')")
    Map<String, Object> one(@PathVariable long id) {
        Budget budget = find(id);
        Map<Long, BigDecimal[]> lines = months(figures(id));
        return Map.of("budget", budget, "lines", lines.entrySet().stream()
                .map(e -> Map.of("accountId", e.getKey(), "amounts", e.getValue())).toList());
    }

    /** What the books show for twelve months, to start a new budget from. */
    @GetMapping("/actuals")
    @PreAuthorize("hasAuthority('FIN.BUDGET.CREATE')")
    List<Map<String, Object>> actuals(@RequestParam LocalDate startDate, @RequestParam(required = false) Long branchId,
                                      @RequestParam(required = false) Long costCentreId) {
        guard.requireCompanyWide();
        return months(posted(startDate.withDayOfMonth(1), branchId, costCentreId)).entrySet().stream()
                .map(e -> Map.<String, Object>of("accountId", e.getKey(), "amounts", e.getValue())).toList();
    }

    /** Every account that was budgeted or used, month by month. */
    @GetMapping("/{id}/variance")
    @PreAuthorize("hasAuthority('RPT.BUDGET.VIEW')")
    Map<String, Object> variance(@PathVariable long id) {
        Budget budget = find(id);
        Map<Long, BigDecimal[]> planned = months(figures(id));
        Map<Long, BigDecimal[]> actual = months(posted(budget.startDate(), budget.branchId(), budget.costCentreId()));
        BigDecimal[] none = new BigDecimal[12];
        Arrays.fill(none, BigDecimal.ZERO);
        List<Row> rows = accounts().stream()
                .filter(a -> planned.containsKey(a.id()) || actual.containsKey(a.id()))
                .map(a -> new Row(a.id(), a.code(), a.name(), a.accountType(), planned.getOrDefault(a.id(), none), actual.getOrDefault(a.id(), none)))
                .toList();
        return Map.of("budget", budget, "rows", rows);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('FIN.BUDGET.CREATE')")
    Map<String, Long> create(@Valid @RequestBody Save body) {
        check(body);
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into budget (tenant_id, company_id, branch_id, cost_centre_id, name, start_date, created_by, created_at) "
                            + "values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), body.branchId(), body.costCentreId(), body.name().trim(),
                            body.startDate().withDayOfMonth(1), c.actor())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a budget with that name");
        }
        long id = jdbc.sql("select id from budget where company_id = ? and tenant_id = ? and name = ?")
                .params(c.companyId(), c.tenantId(), body.name().trim()).query(Long.class).single();
        fill(id, body.lines());
        logs.audit("CREATE", "Budget", id, null, body.name());
        return Map.of("id", id);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('FIN.BUDGET.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Save body) {
        check(body);
        draft(id);
        try {
            jdbc.sql("update budget set name = ?, start_date = ?, branch_id = ?, cost_centre_id = ? where id = ?")
                    .params(Arrays.asList(body.name().trim(), body.startDate().withDayOfMonth(1), body.branchId(), body.costCentreId(), id)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a budget with that name");
        }
        jdbc.sql("delete from budget_line where budget_id = ?").param(id).update();
        fill(id, body.lines());
        logs.audit("UPDATE", "Budget", id, null, body.name());
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('FIN.BUDGET.DELETE')")
    void delete(@PathVariable long id) {
        guard.requireCompanyWide();
        draft(id);
        jdbc.sql("delete from budget where id = ?").param(id).update();
        logs.audit("DELETE", "Budget", id, null, null);
    }

    /** An approved budget is fixed until it is reopened. */
    @PostMapping("/{id}/approve")
    @PreAuthorize("hasAuthority('FIN.BUDGET.APPROVE')")
    void approve(@PathVariable long id) {
        guard.requireCompanyWide();
        draft(id);
        jdbc.sql("update budget set status = 'APPROVED', approved_by = ?, approved_at = utc_timestamp(6) where id = ?")
                .params(RequestContext.get().actor(), id).update();
        logs.audit("APPROVE", "Budget", id, null, null);
    }

    @PostMapping("/{id}/reopen")
    @PreAuthorize("hasAuthority('FIN.BUDGET.APPROVE')")
    void reopen(@PathVariable long id) {
        guard.requireCompanyWide();
        find(id);
        jdbc.sql("update budget set status = 'DRAFT', approved_by = null, approved_at = null where id = ?").param(id).update();
        logs.audit("REOPEN", "Budget", id, null, null);
    }

    private void check(Save body) {
        guard.requireCompanyWide();
        RequestContext c = RequestContext.get();
        if (body.branchId() != null) {
            owned("branch", body.branchId(), "Choose a branch of this company");
        }
        if (body.costCentreId() != null) {
            owned("cost_centre", body.costCentreId(), "Choose a cost centre of this company");
        }
        Set<Long> allowed = new HashSet<>();
        accounts().forEach(a -> allowed.add(a.id()));
        Set<Long> seen = new HashSet<>();
        for (Line line : body.lines()) {
            if (!allowed.contains(line.accountId()) || !seen.add(line.accountId())) {
                throw ApiException.bad("Budget each income or expense account once");
            }
        }
    }

    private void owned(String table, long id, String complaint) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from " + table + " where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad(complaint);
        }
    }

    private void fill(long id, List<Line> lines) {
        for (Line line : lines) {
            for (int month = 0; month < 12; month++) {
                if (line.amounts().get(month).signum() != 0) {
                    jdbc.sql("insert into budget_line (budget_id, account_id, month_no, amount) values (?, ?, ?, ?)")
                            .params(id, line.accountId(), month, line.amounts().get(month)).update();
                }
            }
        }
    }

    private void draft(long id) {
        if (!find(id).status().equals("DRAFT")) {
            throw ApiException.bad("This budget is approved. Reopen it to change it");
        }
    }

    private Budget find(long id) {
        return budgets(" and b.id = " + id).stream().findFirst().orElseThrow(ApiException::notFound);
    }

    /** Someone limited to branches sees only the budget of the branch they are in. */
    private List<Budget> budgets(String extra) {
        RequestContext c = RequestContext.get();
        String mine = c.companyWide() ? "" : " and b.branch_id = " + (c.branchId() == null ? 0 : c.branchId().longValue());
        return jdbc.sql("""
                        select b.id, b.name, b.start_date, b.branch_id, r.name branch, b.cost_centre_id, k.name cost_centre, b.status, b.approved_by,
                          coalesce((select sum(l.amount) from budget_line l join account a on a.id = l.account_id where l.budget_id = b.id and a.account_type = 'INCOME'), 0) income,
                          coalesce((select sum(l.amount) from budget_line l join account a on a.id = l.account_id where l.budget_id = b.id and a.account_type = 'EXPENSE'), 0) expense
                        from budget b left join branch r on r.id = b.branch_id left join cost_centre k on k.id = b.cost_centre_id
                        where b.company_id = ? and b.tenant_id = ?""" + mine + extra + " order by b.start_date desc, b.name")
                .params(c.companyId(), c.tenantId()).query(Budget.class).list();
    }

    private List<Account> accounts() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, code, name, account_type from account where company_id = ? and tenant_id = ? and postable and not is_deleted
                        and account_type in ('INCOME', 'EXPENSE') order by code""")
                .params(c.companyId(), c.tenantId()).query(Account.class).list();
    }

    private List<Figure> figures(long id) {
        return jdbc.sql("select account_id, month_no, amount from budget_line where budget_id = ?").param(id).query(Figure.class).list();
    }

    private List<Figure> posted(LocalDate start, Long branchId, Long costCentreId) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select l.account_id, timestampdiff(month, :start, j.journal_date) month_no,
                          sum(if(a.account_type = 'INCOME', l.base_credit - l.base_debit, l.base_debit - l.base_credit)) amount
                        from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id
                        where j.tenant_id = :tenant and j.company_id = :company and j.status in ('POSTED', 'REVERSED')
                          and j.journal_date >= :start and j.journal_date < :end and a.account_type in ('INCOME', 'EXPENSE')
                          and (:branch is null or j.branch_id = :branch) and (:centre is null or l.cost_centre_id = :centre)
                        group by l.account_id, month_no""")
                .param("tenant", c.tenantId()).param("company", c.companyId()).param("start", start).param("end", start.plusYears(1))
                .param("branch", branchId).param("centre", costCentreId)
                .query(Figure.class).list();
    }

    private static Map<Long, BigDecimal[]> months(List<Figure> figures) {
        Map<Long, BigDecimal[]> out = new LinkedHashMap<>();
        for (Figure f : figures) {
            out.computeIfAbsent(f.accountId(), k -> {
                BigDecimal[] empty = new BigDecimal[12];
                Arrays.fill(empty, BigDecimal.ZERO);
                return empty;
            })[f.monthNo()] = f.amount();
        }
        return out;
    }
}
