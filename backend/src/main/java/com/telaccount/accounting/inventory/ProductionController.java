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
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Making goods from other goods. Completing an order takes the materials out of stock at their average cost and brings
 * the finished goods in at that cost plus any labour and overheads added.
 */
@RestController
@RequestMapping("/api/manufacturing")
@Transactional
class ProductionController {
    record Part(@NotNull Long productId, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity) {
    }

    record Bom(@NotBlank @Size(max = 100) String name, @NotNull Long productId, @NotNull @Positive BigDecimal quantity,
               @NotEmpty @Size(max = 100) List<@Valid @NotNull Part> parts, Boolean active, Long workCentreId,
               @PositiveOrZero @Digits(integer = 6, fraction = 2) BigDecimal hours) {
    }

    record Order(@NotNull Long bomId, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity, @NotNull LocalDate date) {
    }

    record Complete(@NotNull LocalDate date, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal otherCost) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    private final JdbcClient jdbc;
    private final StockService stock;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final EntityManager entities;
    private final LogService logs;
    private final ScheduleController scheduler;

    ProductionController(JdbcClient jdbc, StockService stock, JournalService journals, PostingService posting,
                         NumberingService numbering, EntityManager entities, LogService logs, ScheduleController scheduler) {
        this.jdbc = jdbc;
        this.stock = stock;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.entities = entities;
        this.logs = logs;
        this.scheduler = scheduler;
    }

    @GetMapping("/boms")
    @PreAuthorize("hasAnyAuthority('MFG.BOM.VIEW', 'MFG.ORDER.VIEW')")
    Map<String, Object> boms() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "boms", jdbc.sql("""
                                select b.id, b.name, b.product_id productId, p.name product, b.quantity, b.active, b.work_centre_id workCentreId, b.hours from mfg_bom b
                                join product p on p.id = b.product_id where b.company_id = ? and b.tenant_id = ? order by b.name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "parts", jdbc.sql("""
                                select l.bom_id bomId, l.product_id productId, p.name product, l.quantity from mfg_bom_line l
                                join mfg_bom b on b.id = l.bom_id join product p on p.id = l.product_id where b.company_id = ? and b.tenant_id = ?""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "products", jdbc.sql("""
                                select p.id, concat(p.code, ' ', p.name) name, coalesce(s.quantity, 0) inStock, p.purchase_price cost from product p
                                left join stock_balance s on s.product_id = p.id and s.branch_id = :branch
                                where p.company_id = :company and p.tenant_id = :tenant and p.track_stock and p.active and not p.is_deleted order by p.name""")
                        .param("branch", c.branchId()).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows());
    }

    @PostMapping("/boms")
    @PreAuthorize("hasAuthority('MFG.BOM.CREATE')")
    void createBom(@Valid @RequestBody Bom r) {
        check(r);
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into mfg_bom (tenant_id, company_id, name, product_id, quantity) values (?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), r.name().trim(), r.productId(), r.quantity()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a bill of materials with that name");
        }
        parts(jdbc.sql("select id from mfg_bom where company_id = ? and tenant_id = ? and name = ?")
                .params(c.companyId(), c.tenantId(), r.name().trim()).query(Long.class).single(), r);
        logs.audit("CREATE", "BillOfMaterials", r.name(), null, r);
    }

    @PutMapping("/boms/{id}")
    @PreAuthorize("hasAuthority('MFG.BOM.EDIT')")
    void updateBom(@PathVariable long id, @Valid @RequestBody Bom r) {
        check(r);
        bom(id);
        jdbc.sql("update mfg_bom set name = ?, product_id = ?, quantity = ?, active = ? where id = ?")
                .params(r.name().trim(), r.productId(), r.quantity(), !Boolean.FALSE.equals(r.active()), id).update();
        jdbc.sql("delete from mfg_bom_line where bom_id = ?").param(id).update();
        parts(id, r);
        logs.audit("UPDATE", "BillOfMaterials", id, null, r);
    }

    @GetMapping("/orders")
    @PreAuthorize("hasAuthority('MFG.ORDER.VIEW')")
    List<Map<String, Object>> orders() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select o.id, o.order_number number, cast(o.order_date as char) date, b.name bom, p.name product, o.quantity, o.status,
                          o.material_cost materialCost, o.other_cost otherCost, cast(o.completed_on as char) completedOn, cast(o.scheduled_start as char) scheduledStart, cast(o.scheduled_end as char) scheduledEnd
                        from mfg_order o join mfg_bom b on b.id = o.bom_id join product p on p.id = b.product_id
                        where o.company_id = :company and o.tenant_id = :tenant and (:branch is null or o.branch_id = :branch) order by o.id desc limit 500""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows();
    }

    @PostMapping("/orders")
    @PreAuthorize("hasAuthority('MFG.ORDER.CREATE')")
    void createOrder(@Valid @RequestBody Order r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        bom(r.bomId());
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "PRODUCTION"), branch, r.date());
        jdbc.sql("insert into mfg_order (tenant_id, company_id, branch_id, order_number, bom_id, quantity, order_date, status, created_by, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, 'PLANNED', ?, utc_timestamp(6))")
                .params(c.tenantId(), c.companyId(), branch, number, r.bomId(), r.quantity(), r.date(), c.actor()).update();
        long id = jdbc.sql("select id from mfg_order where company_id = ? and tenant_id = ? and order_number = ?")
                .params(c.companyId(), c.tenantId(), number).query(Long.class).single();
        jdbc.sql("update mfg_order o join mfg_bom b on b.id = o.bom_id set o.work_centre_id = b.work_centre_id, o.hours = round(b.hours * o.quantity / b.quantity, 2) where o.id = ?")
                .param(id).update();
        scheduler.place(id, r.date());
        logs.audit("CREATE", "ProductionOrder", number, null, r);
    }

    private record Recipe(long productId, BigDecimal makes) {
    }

    /** Materials leave stock and wait in work in progress until the goods are finished. */
    @PostMapping("/orders/{id}/start")
    @PreAuthorize("hasAuthority('MFG.ORDER.POST')")
    void start(@PathVariable long id, @Valid @RequestBody OnDate r) {
        issueMaterials(id, order(id, "PLANNED"), r.date());
    }

    private BigDecimal issueMaterials(long id, Found o, LocalDate date) {
        Recipe recipe = recipe(o);
        var source = new StockService.Source("PRODUCTION", id, o.number(), date);
        BigDecimal materials = BigDecimal.ZERO;
        for (Part part : jdbc.sql("select product_id, quantity from mfg_bom_line where bom_id = ? order by product_id").param(o.bomId()).query(Part.class).list()) {
            BigDecimal needed = part.quantity().multiply(o.quantity()).divide(recipe.makes(), 4, RoundingMode.HALF_UP);
            materials = materials.add(stock.issue(o.branchId(), part.productId(), needed, source));
        }
        Long journal = post(o, date, "Materials into production " + o.number(),
                new Side("MFG_WIP", materials, true), new Side("INVENTORY", materials, false));
        jdbc.sql("update mfg_order set status = 'IN_PROGRESS', started_on = ?, material_cost = ?, start_journal_id = ? where id = ?")
                .params(Arrays.asList(date, materials, journal, id)).update();
        return materials;
    }

    /** Finished goods come into stock at what the materials, labour and overheads cost. */
    @PostMapping("/orders/{id}/complete")
    @PreAuthorize("hasAuthority('MFG.ORDER.POST')")
    void complete(@PathVariable long id, @Valid @RequestBody Complete r) {
        Found o = order(id, "PLANNED", "IN_PROGRESS");
        BigDecimal materials = o.status().equals("PLANNED") ? issueMaterials(id, o, r.date())
                : jdbc.sql("select material_cost from mfg_order where id = ?").param(id).query(BigDecimal.class).single();
        BigDecimal other = r.otherCost() == null ? BigDecimal.ZERO : r.otherCost();
        stock.receive(o.branchId(), recipe(o).productId(), o.quantity(), materials.add(other),
                new StockService.Source("PRODUCTION", id, o.number(), r.date()));
        Long journal = post(o, r.date(), "Production " + o.number(), new Side("INVENTORY", materials.add(other), true),
                new Side("MFG_WIP", materials, false), new Side("MFG_ABSORBED", other, false));
        jdbc.sql("update mfg_order set status = 'COMPLETED', completed_on = ?, other_cost = ?, journal_id = ? where id = ?")
                .params(Arrays.asList(r.date(), other, journal, id)).update();
        logs.audit("POST", "ProductionOrder", id, null, Map.of("materials", materials, "other", other));
    }

    /** A planned order is simply cancelled; started or finished work is undone while the goods are still in stock. */
    @PostMapping("/orders/{id}/cancel")
    @PreAuthorize("hasAuthority('MFG.ORDER.REVERSE')")
    void cancel(@PathVariable long id, @Valid @RequestBody OnDate r) {
        Found o = order(id, "PLANNED", "IN_PROGRESS", "COMPLETED");
        if (!o.status().equals("PLANNED")) {
            stock.reverse("PRODUCTION", id, r.date());
            Long started = jdbc.sql("select start_journal_id from mfg_order where id = ?").param(id)
                    .query((rs, n) -> rs.getObject(1, Long.class)).list().getFirst();
            for (Long journal : java.util.stream.Stream.of(o.journalId(), started).filter(Objects::nonNull).toList()) {
                journals.reverseSystem(journal, r.date());
            }
            entities.flush();
        }
        jdbc.sql("update mfg_order set status = 'CANCELLED' where id = ?").param(id).update();
        logs.audit("REVERSE", "ProductionOrder", id, null, null);
    }

    private Recipe recipe(Found o) {
        return jdbc.sql("select product_id, quantity makes from mfg_bom where id = ?").param(o.bomId()).query(Recipe.class).single();
    }

    private record Side(String key, BigDecimal amount, boolean debit) {
    }

    private Long post(Found o, LocalDate date, String text, Side... sides) {
        BigDecimal zero = BigDecimal.ZERO;
        List<SystemLine> lines = Arrays.stream(sides).filter(x -> x.amount().signum() != 0)
                .map(x -> new SystemLine(posting.account(x.key()), text, x.debit() ? x.amount() : zero, x.debit() ? zero : x.amount(),
                        x.debit() ? x.amount() : zero, x.debit() ? zero : x.amount())).toList();
        if (lines.isEmpty()) {
            return null;
        }
        String currency = jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
        Long journal = journals.postSystem("STOCK", o.branchId(), date, currency, BigDecimal.ONE, text, o.number(), lines).getId();
        entities.flush();
        return journal;
    }

    private record Found(String number, long branchId, long bomId, BigDecimal quantity, String status, Long journalId) {
    }

    private Found order(long id, String... allowed) {
        RequestContext c = RequestContext.get();
        Found o = jdbc.sql("select order_number number, branch_id, bom_id, quantity, status, journal_id from mfg_order "
                        + "where id = ? and company_id = ? and tenant_id = ? for update")
                .params(id, c.companyId(), c.tenantId()).query(Found.class).optional().orElseThrow(ApiException::notFound);
        if (o.branchId() != branch()) {
            throw ApiException.bad("This order belongs to another branch");
        }
        if (!Arrays.asList(allowed).contains(o.status())) {
            throw ApiException.bad("This order is " + o.status().toLowerCase(Locale.ROOT));
        }
        return o;
    }

    private void check(Bom r) {
        RequestContext c = RequestContext.get();
        Set<Long> seen = new HashSet<>();
        for (Long product : java.util.stream.Stream.concat(java.util.stream.Stream.of(r.productId()), r.parts().stream().map(Part::productId)).toList()) {
            if (!seen.add(product)) {
                throw ApiException.bad("List each material once, and not the product being made");
            }
            if (jdbc.sql("select count(*) from product where id = ? and company_id = ? and tenant_id = ? and track_stock and not is_deleted")
                    .params(product, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
                throw ApiException.bad("Only products whose stock is tracked can be made or used");
            }
        }
    }

    private void parts(long bom, Bom r) {
        if (r.workCentreId() != null && jdbc.sql("select count(*) from mfg_work_centre where id = ? and company_id = ? and tenant_id = ?")
                .params(r.workCentreId(), RequestContext.get().companyId(), RequestContext.get().tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown work centre");
        }
        jdbc.sql("update mfg_bom set work_centre_id = ?, hours = ? where id = ?")
                .params(Arrays.asList(r.workCentreId(), r.hours() == null ? BigDecimal.ZERO : r.hours(), bom)).update();
        r.parts().forEach(p -> jdbc.sql("insert into mfg_bom_line (bom_id, product_id, quantity) values (?, ?, ?)")
                .params(bom, p.productId(), p.quantity()).update());
    }

    private void bom(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from mfg_bom where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Choose a branch at the top right first");
        }
        return branch;
    }
}
