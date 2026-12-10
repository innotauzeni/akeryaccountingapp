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
import java.util.function.Function;

/**
 * Making goods from other goods. Completing an order takes the materials out of stock at their average cost and brings
 * the finished goods in at that cost plus any labour and overheads added.
 */
@RestController
@RequestMapping("/api/manufacturing")
@Transactional
class ProductionController {
    record Part(@NotNull Long productId, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity,
                @DecimalMin("0") @DecimalMax("90") @Digits(integer = 2, fraction = 2) BigDecimal scrapPercent) {
    }

    /** Another product the recipe yields. CO shares the joint cost; BY is credited at a fixed value per unit, which lowers the cost of the rest. */
    record Output(@NotNull Long productId, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity,
                  @NotBlank @Pattern(regexp = "CO|BY") String role, @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal unitValue,
                  @PositiveOrZero @Max(36500) Integer shelfLifeDays) {
    }

    record Bom(@NotBlank @Size(max = 100) String name, @NotNull Long productId, @NotNull @Positive BigDecimal quantity,
               @NotEmpty @Size(max = 100) List<@Valid @NotNull Part> parts, Boolean active, Long workCentreId,
               @PositiveOrZero @Digits(integer = 6, fraction = 2) BigDecimal hours,
               @Pattern(regexp = "QUANTITY|VALUE") String allocation, @Size(max = 30) List<@Valid @NotNull Output> outputs,
               @PositiveOrZero @Max(36500) Integer shelfLifeDays, @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal standardCost) {
    }

    /** What really came out of one extra output, when it differs from the recipe. */
    record Made(@NotNull Long productId, @NotNull @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal quantity) {
    }

    record Order(@NotNull Long bomId, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity, @NotNull LocalDate date) {
    }

    /** otherCost is on top of the labour and overheads worked out from the work centre; quantityMade defaults to the quantity planned. */
    record Complete(@NotNull LocalDate date, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal otherCost,
                    @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantityMade, @Size(max = 30) List<@Valid @NotNull Made> outputs,
                    Map<Long, String> fields) {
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
    private final ProductionFieldController fieldValues;

    ProductionController(JdbcClient jdbc, StockService stock, JournalService journals, PostingService posting,
                         NumberingService numbering, EntityManager entities, LogService logs, ScheduleController scheduler,
                         ProductionFieldController fieldValues) {
        this.jdbc = jdbc;
        this.stock = stock;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.entities = entities;
        this.logs = logs;
        this.scheduler = scheduler;
        this.fieldValues = fieldValues;
    }

    @GetMapping("/boms")
    @PreAuthorize("hasAnyAuthority('MFG.BOM.VIEW', 'MFG.ORDER.VIEW')")
    Map<String, Object> boms() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "boms", jdbc.sql("""
                                select b.id, b.name, b.product_id productId, p.name product, b.quantity, b.active, b.work_centre_id workCentreId, b.hours, b.allocation, b.shelf_life_days shelfLifeDays, b.standard_cost standardCost from mfg_bom b
                                join product p on p.id = b.product_id where b.company_id = ? and b.tenant_id = ? order by b.name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "parts", jdbc.sql("""
                                select l.bom_id bomId, l.product_id productId, p.name product, l.quantity, l.scrap_percent scrapPercent from mfg_bom_line l
                                join mfg_bom b on b.id = l.bom_id join product p on p.id = l.product_id where b.company_id = ? and b.tenant_id = ?""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "outputs", jdbc.sql("""
                                select o.bom_id bomId, o.product_id productId, p.name product, o.role, o.quantity, o.unit_value unitValue, o.shelf_life_days shelfLifeDays from mfg_bom_output o
                                join mfg_bom b on b.id = o.bom_id join product p on p.id = o.product_id where b.company_id = ? and b.tenant_id = ? order by o.id""")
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
        jdbc.sql("delete from mfg_bom_output where bom_id = ?").param(id).update();
        parts(id, r);
        logs.audit("UPDATE", "BillOfMaterials", id, null, r);
    }

    @GetMapping("/orders")
    @PreAuthorize("hasAuthority('MFG.ORDER.VIEW')")
    List<Map<String, Object>> orders() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select o.id, o.order_number number, o.bom_id bomId, cast(o.order_date as char) date, b.name bom, p.name product, o.quantity, o.status,
                          o.material_cost materialCost, o.other_cost otherCost, o.conversion_cost conversionCost, (select x.cost from mfg_order_output x where x.order_id = o.id and x.role = 'MAIN') mainCost, o.quantity_made quantityMade, o.hours, coalesce(w.cost_per_hour, 0) ratePerHour, w.name workCentre, cast(o.completed_on as char) completedOn, cast(o.scheduled_start as char) scheduledStart, cast(o.scheduled_end as char) scheduledEnd
                        from mfg_order o join mfg_bom b on b.id = o.bom_id join product p on p.id = b.product_id left join mfg_work_centre w on w.id = o.work_centre_id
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
        for (Part part : jdbc.sql("select product_id, quantity, scrap_percent scrapPercent from mfg_bom_line where bom_id = ? order by product_id").param(o.bomId()).query(Part.class).list()) {
            // the allowance covers material lost in making: 5% means 105 for every 100 the recipe lists
            BigDecimal allowance = BigDecimal.ONE.add(part.scrapPercent().movePointLeft(2));
            BigDecimal needed = part.quantity().multiply(o.quantity()).multiply(allowance).divide(recipe.makes(), 4, RoundingMode.HALF_UP);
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
        BigDecimal extra = r.otherCost() == null ? BigDecimal.ZERO : r.otherCost();
        // Labour and overheads: the hours booked on the order at the work centre's cost for an hour
        BigDecimal conversion = jdbc.sql("select round(coalesce(o.hours, 0) * coalesce(w.cost_per_hour, 0), 2) from mfg_order o left join mfg_work_centre w on w.id = o.work_centre_id where o.id = ?")
                .param(id).query(BigDecimal.class).single();
        BigDecimal other = conversion.add(extra);
        BigDecimal made = r.quantityMade() == null ? o.quantity() : r.quantityMade();
        // What was made may differ from the plan: the whole cost is spread over the goods that came out
        Long journal = shareCost(id, o, made, materials, other, r);
        jdbc.sql("update mfg_order set status = 'COMPLETED', completed_on = ?, other_cost = ?, conversion_cost = ?, quantity_made = ?, journal_id = ? where id = ?")
                .params(Arrays.asList(r.date(), other, conversion, made, journal, id)).update();
        fieldValues.save("ORDER", id, r.fields());
        logs.audit("POST", "ProductionOrder", id, null, Map.of("materials", materials, "other", other, "made", made));
    }

    private record Planned(long productId, String role, BigDecimal quantity, BigDecimal unitValue, BigDecimal price, Integer shelfLifeDays) {
    }

    private record Share(long productId, String role, BigDecimal quantity, BigDecimal cost, Integer shelfLifeDays) {
    }

    /**
     * Receives every output into stock and posts the journal. With one output it takes the whole cost. With several, the
     * by-products are valued first (quantity times their fixed value, never more than the total) and the rest, the joint
     * cost, is shared between the main product and the co-products by quantity or by sales value, as the recipe says.
     */
    private Long shareCost(long id, Found o, BigDecimal made, BigDecimal materials, BigDecimal other, Complete r) {
        Recipe recipe = recipe(o);
        BigDecimal total = materials.add(other);
        var source = new StockService.Source("PRODUCTION", id, o.number(), r.date());
        List<Planned> extras = jdbc.sql("select o.product_id productId, o.role, o.quantity, o.unit_value unitValue, p.sales_price price, o.shelf_life_days shelfLifeDays from mfg_bom_output o join product p on p.id = o.product_id where o.bom_id = ? order by o.id")
                .param(o.bomId()).query(Planned.class).list();
        // a recipe without a shelf life holds null, which a single-row query refuses, so read it as a list
        Integer mainLife = jdbc.sql("select shelf_life_days from mfg_bom where id = ?").param(o.bomId()).query((rs, n) -> rs.getObject(1, Integer.class)).list().getFirst();
        List<Share> shares = new ArrayList<>();
        if (extras.isEmpty()) {
            shares.add(new Share(recipe.productId(), "MAIN", made, total, mainLife));
        } else {
            Map<Long, BigDecimal> actual = new HashMap<>();
            for (Made m : r.outputs() == null ? List.<Made>of() : r.outputs()) {
                actual.put(m.productId(), m.quantity());
            }
            // Unless told otherwise, an output scales with the order like the recipe does
            BigDecimal scale = o.quantity().divide(recipe.makes(), 8, RoundingMode.HALF_UP);
            String basis = jdbc.sql("select allocation from mfg_bom where id = ?").param(o.bomId()).query(String.class).single();
            BigDecimal mainPrice = jdbc.sql("select sales_price from product where id = ?").param(recipe.productId()).query(BigDecimal.class).single();
            List<Planned> lines = new ArrayList<>();
            lines.add(new Planned(recipe.productId(), "MAIN", made, BigDecimal.ZERO, mainPrice, mainLife));
            for (Planned x : extras) {
                lines.add(new Planned(x.productId(), x.role(), actual.getOrDefault(x.productId(), x.quantity().multiply(scale).setScale(4, RoundingMode.HALF_UP)), x.unitValue(), x.price(), x.shelfLifeDays()));
            }
            BigDecimal byValue = lines.stream().filter(x -> x.role().equals("BY")).map(x -> x.quantity().multiply(x.unitValue())).reduce(BigDecimal.ZERO, BigDecimal::add)
                    .setScale(2, RoundingMode.HALF_UP);
            BigDecimal credited = byValue.min(total);
            BigDecimal joint = total.subtract(credited);
            // By sales value, unless no product has a price: then by quantity
            Function<Planned, BigDecimal> byPrice = x -> x.quantity().multiply(x.price());
            boolean useValue = basis.equals("VALUE")
                    && lines.stream().filter(x -> !x.role().equals("BY")).map(byPrice).reduce(BigDecimal.ZERO, BigDecimal::add).signum() > 0;
            Function<Planned, BigDecimal> weight = useValue ? byPrice : Planned::quantity;
            BigDecimal weights = lines.stream().filter(x -> !x.role().equals("BY")).map(weight).reduce(BigDecimal.ZERO, BigDecimal::add);
            if (weights.signum() == 0) {
                throw ApiException.bad("Enter what was made: nothing came out to carry the cost");
            }
            BigDecimal given = BigDecimal.ZERO;
            Share main = null;
            List<Share> others = new ArrayList<>();
            for (Planned x : lines) {
                if (x.role().equals("BY")) {
                    BigDecimal value = byValue.signum() == 0 ? BigDecimal.ZERO : x.quantity().multiply(x.unitValue()).multiply(credited).divide(byValue, 2, RoundingMode.HALF_UP);
                    others.add(new Share(x.productId(), "BY", x.quantity(), value, x.shelfLifeDays()));
                    continue;
                }
                BigDecimal cost = joint.multiply(weight.apply(x)).divide(weights, 2, RoundingMode.HALF_UP);
                given = given.add(cost);
                Share share = new Share(x.productId(), x.role(), x.quantity(), cost, x.shelfLifeDays());
                if (x.role().equals("MAIN")) main = share; else others.add(share);
            }
            // A cent left over by rounding goes to the main product, so the parts always add up to the whole
            shares.add(new Share(main.productId(), "MAIN", main.quantity(), main.cost().add(joint.subtract(given)), main.shelfLifeDays()));
            shares.addAll(others);
            BigDecimal booked = shares.stream().map(Share::cost).reduce(BigDecimal.ZERO, BigDecimal::add);
            if (booked.compareTo(total) != 0) {
                throw ApiException.bad("The cost could not be shared exactly. Check the by-product values");
            }
        }
        for (Share x : shares) {
            if (x.quantity().signum() > 0) {
                // The batch is named after the order; goods that keep for a number of days get an expiry date
                stock.receive(o.branchId(), x.productId(), x.quantity(), x.cost(), source,
                        new StockService.Lot(o.number(), x.shelfLifeDays() == null || x.shelfLifeDays() == 0 ? null : r.date().plusDays(x.shelfLifeDays())));
            }
            jdbc.sql("insert into mfg_order_output (order_id, product_id, role, quantity, cost) values (?, ?, ?, ?, ?)")
                    .params(id, x.productId(), x.role(), x.quantity(), x.cost()).update();
        }
        return post(o, r.date(), "Production " + o.number(), new Side("INVENTORY", total, true),
                new Side("MFG_WIP", materials, false), new Side("MFG_ABSORBED", other, false));
    }

    /** Everything the shop floor needs to make the order: what to pick, how much, where, and when. */
    @GetMapping("/orders/{id}/card")
    @PreAuthorize("hasAuthority('MFG.ORDER.VIEW')")
    Map<String, Object> card(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        var header = jdbc.sql("""
                        select o.id, o.order_number number, cast(o.order_date as char) date, o.status, o.quantity, o.hours, br.name branch,
                          p.name product, b.name recipe, b.quantity makes, w.name workCentre, cast(o.scheduled_start as char) scheduledStart,
                          cast(o.scheduled_end as char) scheduledEnd, o.branch_id branchId
                        from mfg_order o join mfg_bom b on b.id = o.bom_id join product p on p.id = b.product_id join branch br on br.id = o.branch_id
                          left join mfg_work_centre w on w.id = o.work_centre_id
                        where o.id = :id and o.company_id = :company and o.tenant_id = :tenant and (:branch is null or o.branch_id = :branch)""")
                .param("id", id).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        var parts = jdbc.sql("""
                        select p.code, p.name product, coalesce(u.code, '') unit, l.scrap_percent scrapPercent,
                          round(l.quantity * o.quantity / b.quantity * (1 + l.scrap_percent / 100), 4) needed, coalesce(s.quantity, 0) inStock
                        from mfg_order o join mfg_bom b on b.id = o.bom_id join mfg_bom_line l on l.bom_id = b.id join product p on p.id = l.product_id
                          left join unit_of_measure u on u.id = p.unit_id left join stock_balance s on s.product_id = p.id and s.branch_id = o.branch_id
                        where o.id = ? order by p.name""").param(id).query().listOfRows();
        return Map.of("order", header, "parts", parts);
    }

    /** Orders finished in the period with what each cost and how much came out, plus work now in progress. */
    @GetMapping("/report")
    @PreAuthorize("hasAuthority('MFG.REPORT.VIEW')")
    Map<String, Object> report(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        if (to.isBefore(from) || from.plusYears(2).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to two years");
        }
        var done = jdbc.sql("""
                        select o.order_number number, cast(o.completed_on as char) date, p.name product, o.quantity planned, coalesce(o.quantity_made, o.quantity) made,
                          o.material_cost materials, o.conversion_cost labour, o.other_cost - o.conversion_cost extra, o.material_cost + o.other_cost total,
                          round(coalesce((select x.cost from mfg_order_output x where x.order_id = o.id and x.role = 'MAIN'), o.material_cost + o.other_cost) / coalesce(o.quantity_made, o.quantity), 4) unitCost
                        from mfg_order o join mfg_bom b on b.id = o.bom_id join product p on p.id = b.product_id
                        where o.company_id = :company and o.tenant_id = :tenant and o.status = 'COMPLETED' and o.completed_on between :from and :to
                          and (:branch is null or o.branch_id = :branch) order by o.completed_on, o.id""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to).query().listOfRows();
        var wip = jdbc.sql("""
                        select o.order_number number, cast(o.started_on as char) started, p.name product, o.quantity planned, o.material_cost materials
                        from mfg_order o join mfg_bom b on b.id = o.bom_id join product p on p.id = b.product_id
                        where o.company_id = :company and o.tenant_id = :tenant and o.status = 'IN_PROGRESS' and (:branch is null or o.branch_id = :branch) order by o.started_on""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows();
        var outputs = jdbc.sql("""
                        select o.order_number number, p.name product, x.role, x.quantity, x.cost, if(x.quantity = 0, 0, round(x.cost / x.quantity, 4)) unitCost
                        from mfg_order_output x join mfg_order o on o.id = x.order_id join product p on p.id = x.product_id
                        where o.company_id = :company and o.tenant_id = :tenant and o.status = 'COMPLETED' and o.completed_on between :from and :to
                          and (:branch is null or o.branch_id = :branch) and exists (select 1 from mfg_order_output y where y.order_id = o.id and y.role <> 'MAIN')
                        order by o.completed_on, o.id, x.id""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to).query().listOfRows();
        return Map.of("from", from, "to", to, "orders", done, "wip", wip, "outputs", outputs);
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
        for (Long product : java.util.stream.Stream.concat(java.util.stream.Stream.of(r.productId()), java.util.stream.Stream.concat(r.parts().stream().map(Part::productId),
                (r.outputs() == null ? List.<Output>of() : r.outputs()).stream().map(Output::productId))).toList()) {
            if (!seen.add(product)) {
                throw ApiException.bad("List each product once: a material cannot also be an output, and no output twice");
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
        jdbc.sql("update mfg_bom set work_centre_id = ?, hours = ?, allocation = ?, shelf_life_days = ?, standard_cost = ? where id = ?")
                .params(Arrays.asList(r.workCentreId(), r.hours() == null ? BigDecimal.ZERO : r.hours(), r.allocation() == null ? "QUANTITY" : r.allocation(), r.shelfLifeDays(), r.standardCost(), bom)).update();
        (r.outputs() == null ? List.<Output>of() : r.outputs()).forEach(x -> jdbc.sql("insert into mfg_bom_output (bom_id, product_id, role, quantity, unit_value, shelf_life_days) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(bom, x.productId(), x.role(), x.quantity(), x.unitValue() == null ? BigDecimal.ZERO : x.unitValue(), x.shelfLifeDays())).update());
        r.parts().forEach(p -> jdbc.sql("insert into mfg_bom_line (bom_id, product_id, quantity, scrap_percent) values (?, ?, ?, ?)")
                .params(bom, p.productId(), p.quantity(), p.scrapPercent() == null ? BigDecimal.ZERO : p.scrapPercent()).update());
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
