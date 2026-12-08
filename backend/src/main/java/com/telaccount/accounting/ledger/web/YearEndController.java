package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Closing a fiscal year: every period is locked and the year's result is recorded. No closing journal is posted, so the
 * year's profit and loss stays readable; reports of later years already carry the result forward in equity.
 */
@RestController
@RequestMapping("/api/year-end")
@Transactional
class YearEndController {
    record Year(long id, String name, LocalDate startDate, LocalDate endDate, boolean closed, String closedBy, BigDecimal result, long unposted) {
    }

    private final JdbcClient jdbc;
    private final AccessGuard guard;
    private final LogService logs;

    YearEndController(JdbcClient jdbc, AccessGuard guard, LogService logs) {
        this.jdbc = jdbc;
        this.guard = guard;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('FIN.YEAREND.VIEW')")
    List<Year> years() {
        guard.requireCompanyWide();
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select y.id, y.name, y.start_date, y.end_date, y.closed_at is not null closed, y.closed_by,
                          coalesce(y.result, (select coalesce(sum(b.credit - b.debit), 0) from account_daily_balance b join account a on a.id = b.account_id
                             where b.company_id = y.company_id and b.tenant_id = y.tenant_id and a.account_type in ('INCOME', 'EXPENSE')
                               and b.balance_date between y.start_date and y.end_date)) result,
                          (select count(*) from journal j where j.company_id = y.company_id and j.tenant_id = y.tenant_id
                             and j.status in ('DRAFT', 'SUBMITTED', 'APPROVED') and j.journal_date between y.start_date and y.end_date) unposted
                        from fiscal_year y where y.company_id = ? and y.tenant_id = ? and not y.is_deleted order by y.start_date""")
                .params(c.companyId(), c.tenantId()).query(Year.class).list();
    }

    @PostMapping("/{id}/close")
    @PreAuthorize("hasAuthority('FIN.YEAREND.POST')")
    void close(@PathVariable long id) {
        List<Year> all = years();
        Year year = find(all, id);
        if (year.closed()) {
            throw ApiException.bad("That year is already closed");
        }
        if (all.stream().anyMatch(y -> !y.closed() && y.startDate().isBefore(year.startDate()))) {
            throw ApiException.bad("Close the earlier years first");
        }
        if (!year.endDate().isBefore(LocalDate.now())) {
            throw ApiException.bad("The year has not ended yet: it runs to " + year.endDate());
        }
        if (year.unposted() > 0) {
            throw ApiException.bad(year.unposted() + " journal(s) in the year are not posted. Post or delete them first");
        }
        jdbc.sql("update accounting_period set open = false where fiscal_year_id = ? and tenant_id = ?").params(id, RequestContext.get().tenantId()).update();
        jdbc.sql("update fiscal_year set closed_at = utc_timestamp(6), closed_by = ?, result = ? where id = ?")
                .params(RequestContext.get().actor(), year.result(), id).update();
        logs.audit("CLOSE", "FiscalYear", id, null, Map.of("result", year.result()));
    }

    /** The latest closed year only; its periods stay locked until opened one by one. */
    @PostMapping("/{id}/reopen")
    @PreAuthorize("hasAuthority('FIN.YEAREND.REVERSE')")
    void reopen(@PathVariable long id) {
        List<Year> all = years();
        Year year = find(all, id);
        if (!year.closed() || all.stream().anyMatch(y -> y.closed() && y.startDate().isAfter(year.startDate()))) {
            throw ApiException.bad("Only the latest closed year can be reopened");
        }
        jdbc.sql("update fiscal_year set closed_at = null, closed_by = null, result = null where id = ?").param(id).update();
        logs.audit("REOPEN", "FiscalYear", id, null, null);
    }

    private static Year find(List<Year> all, long id) {
        return all.stream().filter(y -> y.id() == id).findFirst().orElseThrow(ApiException::notFound);
    }
}
