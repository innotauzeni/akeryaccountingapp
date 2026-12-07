package com.telaccount.accounting.ledger.web;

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
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Departments, projects or activities that amounts can be tagged with, and what each one earned and spent. */
@RestController
@RequestMapping("/api")
class CostCentreController {
    record Request(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 100) String name, boolean active) {
    }

    record Centre(long id, String code, String name, boolean active) {
    }

    record Amount(Long centreId, String centre, String account, String accountType, BigDecimal amount) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    CostCentreController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping("/cost-centres")
    @PreAuthorize("hasAuthority('FIN.COSTCENTRE.VIEW')")
    PageResult<Centre> list(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Centre> rows = jdbc.sql("select id, code, name, active from cost_centre where company_id = ? and tenant_id = ? order by code")
                .params(c.companyId(), c.tenantId()).query(Centre.class).list();
        return Listing.inMemory(rows, params, r -> r.code() + " " + r.name());
    }

    @PostMapping("/cost-centres")
    @PreAuthorize("hasAuthority('FIN.COSTCENTRE.CREATE')")
    void create(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into cost_centre (tenant_id, company_id, code, name, active) values (?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), r.code().trim(), r.name(), r.active()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That code is already used");
        }
        logs.audit("CREATE", "CostCentre", r.code(), null, r);
    }

    @PutMapping("/cost-centres/{id}")
    @PreAuthorize("hasAuthority('FIN.COSTCENTRE.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        try {
            if (jdbc.sql("update cost_centre set code = ?, name = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(r.code().trim(), r.name(), r.active(), id, c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That code is already used");
        }
        logs.audit("UPDATE", "CostCentre", id, null, r);
    }

    /** Income and expense accounts by cost centre. Untagged amounts are listed too, so the totals match profit and loss. */
    @GetMapping("/reports/cost-centres")
    @PreAuthorize("hasAuthority('RPT.COSTCENTRE.VIEW')")
    List<Amount> report(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select l.cost_centre_id centre_id, coalesce(concat(k.code, ' ', k.name), 'Not allocated') centre,
                               concat(a.code, ' ', a.name) account, a.account_type,
                               sum(if(a.account_type = 'INCOME', l.base_credit - l.base_debit, l.base_debit - l.base_credit)) amount
                        from journal j
                        join journal_line l on l.journal_id = j.id
                        join account a on a.id = l.account_id
                        left join cost_centre k on k.id = l.cost_centre_id
                        where j.tenant_id = :tenant and j.company_id = :company and j.status in ('POSTED', 'REVERSED')
                          and j.journal_date between :from and :to and (:branch is null or j.branch_id = :branch)
                          and a.account_type in ('INCOME', 'EXPENSE')
                        group by l.cost_centre_id, k.code, k.name, a.code, a.name, a.account_type
                        having amount <> 0
                        order by l.cost_centre_id is null, k.code, a.account_type desc, a.code""")
                .param("tenant", c.tenantId()).param("company", c.companyId()).param("branch", c.branchId())
                .param("from", from).param("to", to).query(Amount.class).list();
    }
}
