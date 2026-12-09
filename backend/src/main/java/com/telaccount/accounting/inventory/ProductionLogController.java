package com.telaccount.accounting.inventory;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.PostingService;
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
 * Production that goes on every day or shift rather than order by order (a mine, a quarry, a plant, a farm). Each entry
 * records what came out, hours run and lost, and may use stock as input. The output goes into stock at what its inputs
 * cost plus a rate per unit for everything else; the rate is checked against what the period really cost in the summary.
 */
@RestController
@RequestMapping("/api/manufacturing/logs")
@Transactional
class ProductionLogController {
    record Input(@NotNull Long productId, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity) {
    }

    record Entry(@NotNull LocalDate date, @Size(max = 30) String shift, Long workCentreId, @NotNull Long productId,
                 @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity,
                 @PositiveOrZero @Max(24) @Digits(integer = 2, fraction = 2) BigDecimal hoursRun,
                 @PositiveOrZero @Max(24) @Digits(integer = 2, fraction = 2) BigDecimal downtimeHours,
                 @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal conversionRate, @Size(max = 250) String notes,
                 @Size(max = 20) List<@Valid @NotNull Input> inputs, Map<Long, String> fields) {
    }

    record Cancel(@NotNull LocalDate date) {
    }

    private record Side(String key, BigDecimal amount, boolean debit) {
    }

    private final JdbcClient jdbc;
    private final StockService stock;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final EntityManager entities;
    private final LogService logs;
    private final ProductionFieldController fields;

    ProductionLogController(JdbcClient jdbc, StockService stock, JournalService journals, PostingService posting, NumberingService numbering,
                            EntityManager entities, LogService logs, ProductionFieldController fields) {
        this.jdbc = jdbc;
        this.stock = stock;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.entities = entities;
        this.logs = logs;
        this.fields = fields;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('MFG.LOG.VIEW')")
    Map<String, Object> list(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam(required = false) Long productId) {
        RequestContext c = RequestContext.get();
        if (to.isBefore(from) || from.plusYears(2).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to two years");
        }
        var rows = jdbc.sql("""
                        select l.id, l.log_number number, cast(l.log_date as char) date, l.shift, w.name workCentre, p.name product, l.quantity, l.hours_run hoursRun,
                          l.downtime_hours downtimeHours, l.conversion_rate conversionRate, l.input_cost inputCost, l.value, l.notes, l.status,
                          if(l.quantity = 0, 0, round(l.value / l.quantity, 4)) unitCost
                        from prod_log l join product p on p.id = l.product_id left join mfg_work_centre w on w.id = l.work_centre_id
                        where l.company_id = :company and l.tenant_id = :tenant and l.log_date between :from and :to and (:branch is null or l.branch_id = :branch)
                          and (:product is null or l.product_id = :product) order by l.log_date desc, l.id desc limit 2000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to).param("product", productId)
                .query().listOfRows();
        List<Long> ids = rows.stream().map(r -> ((Number) r.get("id")).longValue()).toList();
        var inputs = new HashMap<Long, List<Map<String, Object>>>();
        if (!ids.isEmpty()) {
            jdbc.sql("select i.log_id, p.name product, i.quantity, i.cost from prod_log_input i join product p on p.id = i.product_id where i.log_id in (:ids)").param("ids", ids)
                    .query((rs, n) -> inputs.computeIfAbsent(rs.getLong(1), k -> new ArrayList<>()).add(Map.of("product", rs.getString(2), "quantity", rs.getBigDecimal(3), "cost", rs.getBigDecimal(4)))).list();
        }
        return Map.of("logs", rows, "inputs", inputs, "fields", fields.list("LOG", true), "values", fields.valuesOf("LOG", ids));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('MFG.LOG.CREATE')")
    Map<String, Object> create(@Valid @RequestBody Entry r) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Choose a branch at the top right first");
        }
        long branch = c.branchId();
        List<Input> inputs = r.inputs() == null ? List.of() : r.inputs();
        tracked(r.productId(), "The product made");
        Set<Long> seen = new HashSet<>(List.of(r.productId()));
        for (Input in : inputs) {
            tracked(in.productId(), "Each material used");
            if (!seen.add(in.productId())) {
                throw ApiException.bad("List each material once, and not the product made");
            }
        }
        if (r.workCentreId() != null && jdbc.sql("select count(*) from mfg_work_centre where id = ? and company_id = ? and tenant_id = ?")
                .params(r.workCentreId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown work centre");
        }
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "PRODUCTION_LOG"), branch, r.date());
        jdbc.sql("""
                        insert into prod_log (tenant_id, company_id, branch_id, log_number, log_date, shift, work_centre_id, product_id, quantity, hours_run, downtime_hours,
                          conversion_rate, notes, status, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, r.date(), blank(r.shift()), r.workCentreId(), r.productId(), r.quantity(),
                        orZero(r.hoursRun()), orZero(r.downtimeHours()), orZero(r.conversionRate()), blank(r.notes()), c.actor())).update();
        long id = jdbc.sql("select id from prod_log where company_id = ? and log_number = ?").params(c.companyId(), number).query(Long.class).single();

        var source = new StockService.Source("PRODUCTION_LOG", id, number, r.date());
        BigDecimal inputCost = BigDecimal.ZERO;
        for (Input in : inputs) {
            BigDecimal cost = stock.issue(branch, in.productId(), in.quantity(), source);
            jdbc.sql("insert into prod_log_input (log_id, product_id, quantity, cost) values (?, ?, ?, ?)").params(id, in.productId(), in.quantity(), cost).update();
            inputCost = inputCost.add(cost);
        }
        BigDecimal conversion = r.quantity().multiply(orZero(r.conversionRate())).setScale(2, RoundingMode.HALF_UP);
        BigDecimal value = inputCost.add(conversion);
        // Output goes in as a batch named after the entry (matters only for products kept by batch)
        stock.receive(branch, r.productId(), r.quantity(), value, source, new StockService.Lot(number, null));
        Long journal = post(branch, r.date(), "Production log " + number, number, new Side("INVENTORY", value, true),
                new Side("INVENTORY", inputCost, false), new Side("MFG_ABSORBED", conversion, false));
        jdbc.sql("update prod_log set input_cost = ?, value = ?, journal_id = ? where id = ?").params(Arrays.asList(inputCost, value, journal, id)).update();
        fields.save("LOG", id, r.fields());
        logs.audit("CREATE", "ProductionLog", number, null, Map.of("product", r.productId(), "quantity", r.quantity(), "value", value));
        return Map.of("id", id, "number", number, "value", value);
    }

    /** Takes the entry back while its output is still in stock: the inputs return and the output leaves. */
    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAuthority('MFG.LOG.REVERSE')")
    void cancel(@PathVariable long id, @Valid @RequestBody Cancel r) {
        RequestContext c = RequestContext.get();
        record Found(String status, Long journalId, long branchId) {
        }
        Found f = jdbc.sql("select status, journal_id journalId, branch_id branchId from prod_log where id = ? and company_id = ? and tenant_id = ? for update")
                .params(id, c.companyId(), c.tenantId()).query((rs, n) -> new Found(rs.getString(1), rs.getObject(2, Long.class), rs.getLong(3))).list().stream().findFirst()
                .orElseThrow(ApiException::notFound);
        if (c.branchId() != null && f.branchId() != c.branchId()) {
            throw ApiException.bad("This entry belongs to another branch");
        }
        if (!f.status().equals("POSTED")) {
            throw ApiException.bad("Already cancelled");
        }
        stock.reverse("PRODUCTION_LOG", id, r.date());
        if (f.journalId() != null) {
            journals.reverseSystem(f.journalId(), r.date());
            entities.flush();
        }
        jdbc.sql("update prod_log set status = 'CANCELLED' where id = ?").param(id).update();
        logs.audit("REVERSE", "ProductionLog", id, null, null);
    }

    /**
     * What a period really cost against what was put into stock. Choose the expense accounts that belong to the work (fuel,
     * labour, explosives...); not the account the rate is credited to. Hours lost are shown against hours run.
     */
    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('MFG.LOG.VIEW')")
    Map<String, Object> summary(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam(required = false) Long productId,
                                @RequestParam(required = false) List<Long> accounts) {
        RequestContext c = RequestContext.get();
        if (to.isBefore(from) || from.plusYears(2).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to two years");
        }
        record Totals(BigDecimal quantity, BigDecimal hoursRun, BigDecimal downtime, BigDecimal absorbed, long entries) {
        }
        Totals t = jdbc.sql("""
                        select coalesce(sum(quantity), 0) quantity, coalesce(sum(hours_run), 0) hoursRun, coalesce(sum(downtime_hours), 0) downtime,
                          coalesce(sum(value - input_cost), 0) absorbed, count(*) entries
                        from prod_log where company_id = :company and tenant_id = :tenant and status = 'POSTED' and log_date between :from and :to
                          and (:branch is null or branch_id = :branch) and (:product is null or product_id = :product)""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to).param("product", productId)
                .query(Totals.class).single();
        BigDecimal actual = BigDecimal.ZERO;
        if (accounts != null && !accounts.isEmpty()) {
            actual = jdbc.sql("""
                            select coalesce(sum(b.debit - b.credit), 0) from account_daily_balance b join account a on a.id = b.account_id
                            where b.tenant_id = :tenant and b.company_id = :company and a.company_id = :company and b.balance_date between :from and :to
                              and (:branch is null or b.branch_id = :branch) and b.account_id in (:accounts)""")
                    .param("tenant", c.tenantId()).param("company", c.companyId()).param("branch", c.branchId()).param("from", from).param("to", to).param("accounts", accounts)
                    .query(BigDecimal.class).single();
        }
        boolean any = t.quantity().signum() > 0;
        BigDecimal hours = t.hoursRun().add(t.downtime());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("entries", t.entries());
        out.put("quantity", t.quantity());
        out.put("hoursRun", t.hoursRun());
        out.put("downtime", t.downtime());
        out.put("utilisation", hours.signum() == 0 ? null : t.hoursRun().multiply(BigDecimal.valueOf(100)).divide(hours, 1, RoundingMode.HALF_UP));
        out.put("quantityPerHour", t.hoursRun().signum() == 0 ? null : t.quantity().divide(t.hoursRun(), 4, RoundingMode.HALF_UP));
        out.put("absorbed", t.absorbed());
        out.put("absorbedPerUnit", any ? t.absorbed().divide(t.quantity(), 4, RoundingMode.HALF_UP) : null);
        out.put("actualCost", actual);
        out.put("actualPerUnit", any && accounts != null && !accounts.isEmpty() ? actual.divide(t.quantity(), 4, RoundingMode.HALF_UP) : null);
        out.put("variance", actual.subtract(t.absorbed()));
        return out;
    }

    private void tracked(Long product, String what) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from product where id = ? and company_id = ? and tenant_id = ? and track_stock and active and not is_deleted")
                .params(product, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad(what + " must be a product whose stock is tracked");
        }
    }

    private Long post(long branch, LocalDate date, String text, String reference, Side... sides) {
        BigDecimal zero = BigDecimal.ZERO;
        List<SystemLine> lines = Arrays.stream(sides).filter(x -> x.amount().signum() != 0)
                .map(x -> new SystemLine(posting.account(x.key()), text, x.debit() ? x.amount() : zero, x.debit() ? zero : x.amount(),
                        x.debit() ? x.amount() : zero, x.debit() ? zero : x.amount())).toList();
        if (lines.isEmpty()) {
            return null;
        }
        String currency = jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
        Long journal = journals.postSystem("STOCK", branch, date, currency, BigDecimal.ONE, text, reference, lines).getId();
        entities.flush();
        return journal;
    }

    private static BigDecimal orZero(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value;
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
