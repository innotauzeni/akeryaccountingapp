package com.telaccount.accounting.project;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.TradeDocument;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Charges the customer for time not yet billed, as a draft invoice to check and post. */
@RestController
@RequestMapping("/api/projects")
@Transactional
class ProjectBillingController {
    record Bill(@NotNull LocalDate date, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal hourlyRate, Long taxCodeId) {
    }

    private record Project(String name, Long partyId, long costCentreId) {
    }

    private record Work(String person, BigDecimal hours, LocalDate first, LocalDate last) {
    }

    private final JdbcClient jdbc;
    private final TradeService trade;
    private final EntityManager entities;
    private final LogService logs;

    ProjectBillingController(JdbcClient jdbc, TradeService trade, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.trade = trade;
        this.entities = entities;
        this.logs = logs;
    }

    /** Time is billable again if its invoice was cancelled or thrown away. */
    private static final String UNBILLED = " from project_time t left join trade_document d on d.id = t.invoice_id "
            + "where t.project_id = ? and (t.invoice_id is null or d.status = 'CANCELLED' or d.is_deleted)";

    @GetMapping("/{id}/unbilled")
    @PreAuthorize("hasAuthority('PRJ.PROJECT.VIEW')")
    Map<String, Object> unbilled(@PathVariable long id) {
        project(id);
        return Map.of("hours", jdbc.sql("select coalesce(sum(t.hours), 0)" + UNBILLED).param(id).query(BigDecimal.class).single(),
                "hourlyRate", jdbc.sql("select hourly_rate from project where id = ?").param(id).query(BigDecimal.class).single());
    }

    @PostMapping("/{id}/bill")
    @PreAuthorize("hasAuthority('PRJ.PROJECT.EDIT') and hasAuthority('AR.INVOICE.CREATE')")
    Map<String, Object> bill(@PathVariable long id, @Valid @RequestBody Bill r) {
        Project project = project(id);
        jdbc.sql("select id from project where id = ? for update").param(id).query(Long.class).single();
        if (project.partyId() == null) {
            throw ApiException.bad("Choose the project's customer first");
        }
        List<Work> work = jdbc.sql("select t.person, sum(t.hours) hours, min(t.work_date) first, max(t.work_date) last" + UNBILLED
                + " group by t.person order by t.person").param(id).query(Work.class).list();
        if (work.isEmpty()) {
            throw ApiException.bad("There is no unbilled time");
        }
        List<Long> times = jdbc.sql("select t.id" + UNBILLED).param(id).query(Long.class).list();
        String currency = jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
        List<TradeService.Line> lines = work.stream().map(w -> new TradeService.Line(null, null,
                project.name() + ": " + w.person() + ", " + w.first() + " to " + w.last() + " (hours)", w.hours(), r.hourlyRate(),
                BigDecimal.ZERO, r.taxCodeId(), project.costCentreId())).toList();
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(project.partyId(), r.date(), null, currency, null, false,
                null, null, null, lines));
        entities.flush();
        jdbc.sql("update project_time set invoice_id = :invoice where id in (:ids)").param("invoice", invoice.getId()).param("ids", times).update();
        jdbc.sql("update project set hourly_rate = ? where id = ?").params(r.hourlyRate(), id).update();
        logs.audit("BILL", "Project", id, null, Map.of("invoice", invoice.getId()));
        return Map.of("invoiceId", invoice.getId(), "number", Objects.toString(invoice.getDocumentNumber(), "Draft " + invoice.getId()));
    }

    private Project project(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select name, party_id, cost_centre_id from project where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Project.class).optional().orElseThrow(ApiException::notFound);
    }
}
