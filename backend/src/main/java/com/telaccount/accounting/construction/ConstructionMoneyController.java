package com.telaccount.accounting.construction;

import com.telaccount.accounting.inventory.StockService;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.setup.SystemAccounts;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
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
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Everything on a job that moves money. Site hours become labour cost when approved; materials and plant are charged to the
 * job when issued; subcontractors' work becomes a supplier bill with their retention held back; and progress claims become
 * the client's invoice, with our retention recorded as earned but not yet payable. All of it carries the job's cost centre.
 */
@RestController
@RequestMapping("/api/construction")
@Transactional
class ConstructionMoneyController {
    record Cell(@NotNull Long workerId, @NotNull LocalDate workDate, @NotNull @PositiveOrZero @Max(24) BigDecimal hours, @PositiveOrZero @Max(24) BigDecimal overtime) {
    }

    record Sheet(@NotNull @Size(max = 500) List<@Valid @NotNull Cell> cells) {
    }

    record Period(@NotNull LocalDate from, @NotNull LocalDate to) {
    }

    record Pay(@NotNull LocalDate from, @NotNull LocalDate to, @NotNull Long accountId) {
    }

    record Issue(@NotBlank @Pattern(regexp = "MATERIAL|PLANT") String kind, @NotNull LocalDate date, Long productId, @Size(max = 200) String description,
                 @NotNull @Positive BigDecimal quantity, @PositiveOrZero BigDecimal rate) {
    }

    record Sub(@NotNull Long supplierId, @NotBlank @Size(max = 300) String scope, @NotNull @Positive BigDecimal amount, @PositiveOrZero @Max(50) BigDecimal retentionPct) {
    }

    record Amount(@NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @NotNull LocalDate date) {
    }

    record Claim(@NotNull LocalDate date, Long taxCodeId) {
    }

    private record Job(long id, String code, String name, Long clientId, long centre, BigDecimal retentionPct, BigDecimal retentionHeld, String status) {
    }

    private final JdbcClient jdbc;
    private final TradeService trade;
    private final PostingService posting;
    private final JournalService journals;
    private final SystemAccounts accounts;
    private final StockService stock;
    private final EntityManager entities;
    private final LogService logs;

    ConstructionMoneyController(JdbcClient jdbc, TradeService trade, PostingService posting, JournalService journals, SystemAccounts accounts,
                                StockService stock, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.trade = trade;
        this.posting = posting;
        this.journals = journals;
        this.accounts = accounts;
        this.stock = stock;
        this.entities = entities;
        this.logs = logs;
    }

    // ---- timesheets

    @GetMapping("/{id}/timesheet")
    @PreAuthorize("hasAuthority('CON.SITE.VIEW')")
    Map<String, Object> timesheet(@PathVariable long id, @RequestParam LocalDate from) {
        job(id);
        return Map.of("cells", jdbc.sql("select worker_id workerId, cast(work_date as char) workDate, hours, overtime, cost, status, paid_journal_id is not null paid from con_time where project_id = ? and work_date between ? and ?")
                .params(id, from, from.plusDays(6)).query().listOfRows());
    }

    /** Saves a week. Days already approved are left as they are. */
    @PutMapping("/{id}/timesheet")
    @PreAuthorize("hasAuthority('CON.SITE.CREATE')")
    void save(@PathVariable long id, @Valid @RequestBody Sheet sheet) {
        RequestContext c = RequestContext.get();
        job(id);
        for (Cell x : sheet.cells()) {
            BigDecimal overtime = x.overtime() == null ? BigDecimal.ZERO : x.overtime();
            Map<String, Object> w = jdbc.sql("select hour_rate, overtime_rate from con_worker where id = ? and company_id = ? and tenant_id = ?").params(x.workerId(), c.companyId(), c.tenantId())
                    .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Unknown worker"));
            if (x.hours().add(overtime).compareTo(BigDecimal.valueOf(24)) > 0) {
                throw ApiException.bad("There are only 24 hours in a day");
            }
            if (x.hours().signum() + overtime.signum() > 0 && jdbc.sql("select coalesce(sum(hours + overtime), 0) from con_time where worker_id = ? and work_date = ? and project_id <> ?")
                    .params(x.workerId(), x.workDate(), id).query(BigDecimal.class).single().add(x.hours()).add(overtime).compareTo(BigDecimal.valueOf(24)) > 0) {
                throw ApiException.bad("That worker already has those hours on another job on " + x.workDate());
            }
            String status = jdbc.sql("select status from con_time where project_id = ? and worker_id = ? and work_date = ?").params(id, x.workerId(), x.workDate()).query(String.class).optional().orElse(null);
            if ("APPROVED".equals(status)) {
                continue;
            }
            if (x.hours().signum() == 0 && overtime.signum() == 0) {
                jdbc.sql("delete from con_time where project_id = ? and worker_id = ? and work_date = ?").params(id, x.workerId(), x.workDate()).update();
                continue;
            }
            BigDecimal cost = x.hours().multiply((BigDecimal) w.get("hour_rate")).add(overtime.multiply((BigDecimal) w.get("overtime_rate"))).setScale(2, RoundingMode.HALF_UP);
            jdbc.sql("insert into con_time (project_id, worker_id, work_date, hours, overtime, cost) values (?, ?, ?, ?, ?, ?) on duplicate key update hours = values(hours), overtime = values(overtime), cost = values(cost)")
                    .params(id, x.workerId(), x.workDate(), x.hours(), overtime, cost).update();
        }
    }

    /** Approving puts the labour on the job and records the wages as owed. */
    @PostMapping("/{id}/timesheet/approve")
    @PreAuthorize("hasAuthority('CON.SITE.EDIT')")
    Map<String, Object> approve(@PathVariable long id, @Valid @RequestBody Period r) {
        Job job = job(id);
        BigDecimal total = jdbc.sql("select coalesce(sum(cost), 0) from con_time where project_id = ? and status = 'DRAFT' and work_date between ? and ?").params(id, r.from(), r.to()).query(BigDecimal.class).single();
        if (total.signum() <= 0) {
            throw ApiException.bad("There is nothing waiting to be approved for those days");
        }
        long journal = post(job, "CON_LABOUR", "CON_WAGES", total, r.to(), "Site labour " + r.from() + " to " + r.to() + ", " + job.code());
        jdbc.sql("update con_time set status = 'APPROVED', journal_id = ? where project_id = ? and status = 'DRAFT' and work_date between ? and ?").params(journal, id, r.from(), r.to()).update();
        logs.audit("APPROVE", "Timesheet", id, null, Map.of("from", r.from(), "to", r.to(), "cost", total));
        return Map.of("cost", total);
    }

    /** What each worker is owed from approved days not yet paid, across all jobs. */
    @GetMapping("/wages")
    @PreAuthorize("hasAuthority('CON.SITE.VIEW')")
    List<Map<String, Object>> wages(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select w.id workerId, w.name, w.phone, sum(t.hours) hours, sum(t.overtime) overtime, sum(t.cost) amount from con_time t join con_worker w on w.id = t.worker_id
                        where w.company_id = ? and w.tenant_id = ? and t.status = 'APPROVED' and t.paid_journal_id is null and t.work_date between ? and ? group by w.id, w.name, w.phone order by w.name""")
                .params(c.companyId(), c.tenantId(), from, to).query().listOfRows();
    }

    @PostMapping("/wages/pay")
    @PreAuthorize("hasAuthority('CON.SITE.EDIT')")
    Map<String, Object> pay(@Valid @RequestBody Pay r) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first");
        }
        moneyAccount(r.accountId());
        List<Long> ids = jdbc.sql("select t.id from con_time t join con_worker w on w.id = t.worker_id where w.company_id = ? and w.tenant_id = ? and t.status = 'APPROVED' and t.paid_journal_id is null and t.work_date between ? and ? for update")
                .params(c.companyId(), c.tenantId(), r.from(), r.to()).query(Long.class).list();
        if (ids.isEmpty()) {
            throw ApiException.bad("No approved wages are waiting for those days");
        }
        BigDecimal total = jdbc.sql("select sum(cost) from con_time where id in (:ids)").param("ids", ids).query(BigDecimal.class).single();
        accounts.ensureFor("CON_WAGES");
        String text = "Site wages " + r.from() + " to " + r.to();
        BigDecimal none = BigDecimal.ZERO;
        long journal = journals.postSystem("CASH", c.branchId(), LocalDate.now(), baseCurrency(), BigDecimal.ONE, text, "Wages", List.of(
                new SystemLine(posting.account("CON_WAGES"), text, total, none, total, none), new SystemLine(r.accountId(), text, none, total, none, total))).getId();
        entities.flush();
        jdbc.sql("update con_time set paid_journal_id = :journal where id in (:ids)").param("journal", journal).param("ids", ids).update();
        logs.audit("PAY", "SiteWages", c.companyId(), null, total);
        return Map.of("amount", total);
    }

    // ---- materials and plant to site

    @PostMapping("/{id}/issues")
    @PreAuthorize("hasAuthority('CON.SITE.CREATE')")
    Map<String, Object> issue(@PathVariable long id, @Valid @RequestBody Issue r) {
        RequestContext c = RequestContext.get();
        Job job = job(id);
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first");
        }
        BigDecimal amount;
        String description = r.description() == null ? "" : r.description().trim();
        Long journal;
        if (r.kind().equals("MATERIAL") && r.productId() != null) {
            String product = jdbc.sql("select name from product where id = ? and company_id = ? and tenant_id = ?").params(r.productId(), c.companyId(), c.tenantId()).query(String.class).optional()
                    .orElseThrow(() -> ApiException.bad("Unknown product"));
            if (!stock.tracked(r.productId())) {
                throw ApiException.bad("That product is not kept in stock: enter it with a rate instead");
            }
            amount = stock.issue(c.branchId(), r.productId(), r.quantity(), new StockService.Source("SITE_ISSUE", id, job.code(), r.date(), null)).abs();
            description = description.isEmpty() ? product : product + ": " + description;
            journal = amount.signum() == 0 ? null : post(job, "CON_MATERIALS", "INVENTORY", amount, r.date(), "Materials to " + job.code() + ": " + description);
        } else {
            if (description.isEmpty() || r.rate() == null || r.rate().signum() <= 0) {
                throw ApiException.bad("Say what it is and its rate");
            }
            if (r.kind().equals("MATERIAL")) {
                // bought straight for the site: record it on the supplier's bill with the job's cost centre instead
                throw ApiException.bad("Choose a stock item. Materials bought straight for the site go on the supplier's bill, against this job's cost centre");
            }
            amount = r.quantity().multiply(r.rate()).setScale(2, RoundingMode.HALF_UP);
            journal = post(job, "CON_PLANT", "CON_PLANT_RECOVERY", amount, r.date(), "Plant on " + job.code() + ": " + description);
        }
        jdbc.sql("insert into con_issue (project_id, kind, issued_on, product_id, description, quantity, amount, journal_id, created_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, r.kind(), r.date(), r.productId(), description, r.quantity(), amount, journal, c.actor())).update();
        return Map.of("amount", amount);
    }

    // ---- subcontractors

    @PostMapping("/{id}/subcontracts")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    void addSub(@PathVariable long id, @Valid @RequestBody Sub r) {
        RequestContext c = RequestContext.get();
        job(id);
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'SUPPLIER'").params(r.supplierId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the subcontractor from your suppliers");
        }
        jdbc.sql("insert into con_sub (project_id, supplier_id, scope, amount, retention_pct) values (?, ?, ?, ?, ?)")
                .params(id, r.supplierId(), r.scope().trim(), r.amount(), r.retentionPct() == null ? BigDecimal.ZERO : r.retentionPct()).update();
    }

    /** Work certified to a subcontractor: a draft bill for what is payable now, their retention held back. */
    @PostMapping("/{id}/subcontracts/{sub}/certify")
    @PreAuthorize("hasAuthority('CON.CLAIM.CREATE')")
    Map<String, Object> certify(@PathVariable long id, @PathVariable long sub, @Valid @RequestBody Amount r) {
        Job job = job(id);
        Map<String, Object> s = sub(id, sub);
        BigDecimal claimed = (BigDecimal) s.get("claimed"), agreed = (BigDecimal) s.get("amount");
        if (claimed.add(r.amount()).compareTo(agreed) > 0) {
            throw ApiException.bad("Only " + agreed.subtract(claimed).setScale(2, RoundingMode.HALF_UP) + " is left on this subcontract");
        }
        BigDecimal retention = r.amount().multiply((BigDecimal) s.get("retention_pct")).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        accounts.ensureFor("CON_SUBCONTRACT");
        accounts.ensureFor("CON_RETENTION_HELD");
        String text = "Subcontract work, " + job.code() + ": " + s.get("scope");
        TradeDocument bill = trade.create(Kind.BILL, new TradeService.Draft(((Number) s.get("supplier_id")).longValue(), r.date(), r.date(), baseCurrency(), null, false,
                job.code(), "Certified work less retention", null, List.of(new TradeService.Line(null, posting.account("CON_SUBCONTRACT"), text.length() > 250 ? text.substring(0, 250) : text,
                BigDecimal.ONE, r.amount().subtract(retention), null, null, job.centre()))));
        entities.flush();
        if (retention.signum() > 0) {
            post(job, "CON_SUBCONTRACT", "CON_RETENTION_HELD", retention, r.date(), "Retention held, " + job.code());
        }
        jdbc.sql("update con_sub set claimed = claimed + ?, retention_held = retention_held + ? where id = ?").params(r.amount(), retention, sub).update();
        return Map.of("billId", bill.getId(), "payable", r.amount().subtract(retention), "retention", retention);
    }

    @PostMapping("/{id}/subcontracts/{sub}/release")
    @PreAuthorize("hasAuthority('CON.CLAIM.CREATE')")
    Map<String, Object> releaseSub(@PathVariable long id, @PathVariable long sub, @Valid @RequestBody Amount r) {
        Job job = job(id);
        Map<String, Object> s = sub(id, sub);
        if (r.amount().compareTo((BigDecimal) s.get("retention_held")) > 0) {
            throw ApiException.bad("Only " + ((BigDecimal) s.get("retention_held")).setScale(2, RoundingMode.HALF_UP) + " is held");
        }
        accounts.ensureFor("CON_RETENTION_HELD");
        TradeDocument bill = trade.create(Kind.BILL, new TradeService.Draft(((Number) s.get("supplier_id")).longValue(), r.date(), r.date(), baseCurrency(), null, false,
                job.code(), "Retention released", null, List.of(new TradeService.Line(null, posting.account("CON_RETENTION_HELD"), "Retention released, " + job.code(), BigDecimal.ONE, r.amount(), null, null, job.centre()))));
        entities.flush();
        jdbc.sql("update con_sub set retention_held = retention_held - ? where id = ?").params(r.amount(), sub).update();
        return Map.of("billId", bill.getId());
    }

    // ---- progress claims to the client

    /** Work done to date less what was claimed before: a draft invoice for it, with the retention set aside. */
    @PostMapping("/{id}/claims")
    @PreAuthorize("hasAuthority('CON.CLAIM.CREATE')")
    Map<String, Object> claim(@PathVariable long id, @Valid @RequestBody Claim r) {
        Job job = job(id);
        if (job.clientId() == null) {
            throw ApiException.bad("Choose the job's client first");
        }
        jdbc.sql("select id from project where id = ? for update").param(id).query(Long.class).single();
        BigDecimal toDate = jdbc.sql("select coalesce(sum(quantity * rate * percent_done / 100), 0) from con_boq where project_id = ?").param(id).query(BigDecimal.class).single()
                .add(jdbc.sql("select coalesce(sum(amount), 0) from con_variation where project_id = ? and status = 'APPROVED'").param(id).query(BigDecimal.class).single())
                .setScale(2, RoundingMode.HALF_UP);
        BigDecimal before = jdbc.sql("select coalesce(sum(this_claim), 0) from con_claim where project_id = ? and kind = 'PROGRESS'").param(id).query(BigDecimal.class).single();
        BigDecimal now = toDate.subtract(before);
        if (now.signum() <= 0) {
            throw ApiException.bad("Nothing more to claim: update the progress on the bill of quantities first");
        }
        BigDecimal retention = now.multiply(job.retentionPct()).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        int number = jdbc.sql("select coalesce(max(number), 0) + 1 from con_claim where project_id = ?").param(id).query(Integer.class).single();
        accounts.ensureFor("CON_INCOME");
        accounts.ensureFor("CON_RETENTION_OWED");
        long income = posting.account("CON_INCOME");
        String text = "Progress claim " + number + ", " + job.code() + " " + job.name() + ": work to " + r.date()
                + (retention.signum() > 0 ? " (less retention " + retention.toPlainString() + ")" : "");
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(job.clientId(), r.date(), null, baseCurrency(), null, false, job.code(), "Progress claim " + number, null,
                List.of(new TradeService.Line(null, income, text.length() > 250 ? text.substring(0, 250) : text, BigDecimal.ONE, now.subtract(retention), null, r.taxCodeId(), job.centre()))));
        entities.flush();
        if (retention.signum() > 0) {
            // earned now, payable later
            long owed = posting.account("CON_RETENTION_OWED");
            String what = "Retention on claim " + number + ", " + job.code();
            BigDecimal none = BigDecimal.ZERO;
            journals.postSystem("AR", branch(), r.date(), baseCurrency(), BigDecimal.ONE, what, job.code(), List.of(
                    new SystemLine(owed, what, retention, none, retention, none), new SystemLine(income, what, none, retention, none, retention, job.centre())));
            entities.flush();
        }
        jdbc.sql("insert into con_claim (project_id, number, claim_date, work_to_date, this_claim, retention, kind, invoice_id) values (?, ?, ?, ?, ?, ?, 'PROGRESS', ?)")
                .params(id, number, r.date(), toDate, now, retention, invoice.getId()).update();
        jdbc.sql("update con_job set retention_held = retention_held + ? where project_id = ?").params(retention, id).update();
        logs.audit("CLAIM", "ConstructionJob", id, null, Map.of("number", number, "amount", now));
        return Map.of("invoiceId", invoice.getId(), "claimed", now, "retention", retention);
    }

    record Opening(@NotNull LocalDate date, @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @PositiveOrZero @Digits(integer = 12, fraction = 2) BigDecimal retention) {
    }

    /**
     * For a job already running when the company starts here: what was claimed before, so that it is not claimed again, and
     * the retention the client still holds. Nothing is posted: those balances belong in the books' opening balances.
     */
    @PostMapping("/{id}/claims/opening")
    @PreAuthorize("hasAuthority('CON.CLAIM.CREATE')")
    void opening(@PathVariable long id, @Valid @RequestBody Opening r) {
        job(id);
        jdbc.sql("select id from project where id = ? for update").param(id).query(Long.class).single();
        if (jdbc.sql("select count(*) from con_claim where project_id = ?").param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("Claims brought forward can only be entered before the first claim");
        }
        BigDecimal retention = r.retention() == null ? BigDecimal.ZERO : r.retention();
        if (retention.compareTo(r.amount()) > 0) {
            throw ApiException.bad("The retention cannot be more than what was claimed");
        }
        jdbc.sql("insert into con_claim (project_id, number, claim_date, work_to_date, this_claim, retention, kind, invoice_id) values (?, 1, ?, ?, ?, ?, 'PROGRESS', null)")
                .params(id, r.date(), r.amount(), r.amount(), retention).update();
        jdbc.sql("update con_job set retention_held = retention_held + ? where project_id = ?").params(retention, id).update();
        logs.audit("CLAIM", "ConstructionJob", id, null, Map.of("broughtForward", r.amount()));
    }

    @PostMapping("/{id}/retention/release")
    @PreAuthorize("hasAuthority('CON.CLAIM.CREATE')")
    Map<String, Object> release(@PathVariable long id, @Valid @RequestBody Amount r) {
        Job job = job(id);
        if (r.amount().compareTo(job.retentionHeld()) > 0) {
            throw ApiException.bad("Only " + job.retentionHeld().setScale(2, RoundingMode.HALF_UP) + " of retention is outstanding");
        }
        accounts.ensureFor("CON_RETENTION_OWED");
        int number = jdbc.sql("select coalesce(max(number), 0) + 1 from con_claim where project_id = ?").param(id).query(Integer.class).single();
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(job.clientId(), r.date(), null, baseCurrency(), null, false, job.code(), "Retention release", null,
                List.of(new TradeService.Line(null, posting.account("CON_RETENTION_OWED"), "Retention released, " + job.code() + " " + job.name(), BigDecimal.ONE, r.amount(), null, null, job.centre()))));
        entities.flush();
        jdbc.sql("insert into con_claim (project_id, number, claim_date, work_to_date, this_claim, retention, kind, invoice_id) values (?, ?, ?, 0, ?, 0, 'RETENTION', ?)")
                .params(id, number, r.date(), r.amount(), invoice.getId()).update();
        jdbc.sql("update con_job set retention_held = retention_held - ? where project_id = ?").params(r.amount(), id).update();
        return Map.of("invoiceId", invoice.getId());
    }

    // ---- helpers

    private long post(Job job, String debit, String credit, BigDecimal amount, LocalDate date, String text) {
        accounts.ensureFor(debit);
        accounts.ensureFor(credit);
        BigDecimal none = BigDecimal.ZERO;
        String what = text.length() > 250 ? text.substring(0, 250) : text;
        long journal = journals.postSystem("CASH", branch(), date, baseCurrency(), BigDecimal.ONE, what, job.code(), List.of(
                new SystemLine(posting.account(debit), what, amount, none, amount, none, job.centre()),
                new SystemLine(posting.account(credit), what, none, amount, none, amount))).getId();
        entities.flush();
        return journal;
    }

    private Job job(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select p.id, p.code, p.name, p.party_id clientId, p.cost_centre_id centre, j.retention_pct retentionPct, j.retention_held retentionHeld, p.status
                        from project p join con_job j on j.project_id = p.id where p.id = ? and p.company_id = ? and p.tenant_id = ?""")
                .params(id, c.companyId(), c.tenantId()).query(Job.class).optional().orElseThrow(ApiException::notFound);
    }

    private Map<String, Object> sub(long job, long id) {
        return jdbc.sql("select * from con_sub where id = ? and project_id = ? for update").params(id, job).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first");
        }
        return branch;
    }

    private void moneyAccount(long account) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active")
                .params(account, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the bank or cash account");
        }
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }
}
