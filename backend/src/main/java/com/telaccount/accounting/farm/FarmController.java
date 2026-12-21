package com.telaccount.accounting.farm;

import com.telaccount.accounting.inventory.StockService;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.setup.SystemAccounts;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.TradeDocument;
import com.telaccount.accounting.transport.TransportLists;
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
 * Crops by season. Each crop (a field planted with a crop in a season) has its own cost centre, so what was spent on seed, chemicals, fertiliser
 * and labour is known per crop and per hectare, and so is what was harvested. Inputs come out of stock at cost; labour and other cash costs are
 * paid from a bank or cash account; a harvest goes into stock at a value per unit. Chemicals carry a waiting period before harvest.
 */
@RestController
@RequestMapping("/api/farm")
@Transactional
class FarmController {
    record Crop(@NotBlank @Size(max = 20) String code, @NotBlank String cropCode, @Size(max = 100) String variety, @NotBlank @Size(max = 20) String season, Long fieldId,
                @NotNull @Positive BigDecimal areaHa, LocalDate plantedOn, LocalDate expectedHarvest, @PositiveOrZero BigDecimal expectedYield, @PositiveOrZero BigDecimal expectedPrice,
                @Size(max = 40) String unit, @Pattern(regexp = "PLANNED|GROWING|HARVESTED|CLOSED") String status, @PositiveOrZero BigDecimal budgetInputs,
                @PositiveOrZero BigDecimal budgetLabour, @PositiveOrZero BigDecimal budgetOther, @Size(max = 500) String notes, Long copyFromId) {
    }

    record Task(@NotNull LocalDate dueOn, @NotBlank String kindCode, @Size(max = 300) String note) {
    }

    record Done(LocalDate date) {
    }

    record Sale(@NotNull LocalDate date, @NotNull Long customerId, @NotNull Long productId, @NotNull @Positive BigDecimal quantity, @NotNull @Positive BigDecimal price, Long taxCodeId) {
    }

    record Activity(@NotNull LocalDate date, @NotBlank String kindCode, @Size(max = 300) String description, @NotBlank @Pattern(regexp = "INPUT|LABOUR|OTHER|NOTE") String category,
                    Long productId, @PositiveOrZero BigDecimal quantity, @PositiveOrZero BigDecimal amount, Long accountId, @PositiveOrZero @Max(365) Integer waitDays) {
    }

    record Harvest(@NotNull LocalDate date, @NotNull @Positive BigDecimal quantity, String gradeCode, @PositiveOrZero BigDecimal unitValue, Long productId,
                   @Size(max = 300) String notes, Boolean overrideWait) {
    }

    record Field(@NotBlank @Size(max = 100) String name, @NotNull @Positive BigDecimal areaHa, @Size(max = 200) String location, String tenureCode, @Size(max = 100) String soil,
                 @Size(max = 500) String notes, Boolean active) {
    }

    record Rain(@NotNull LocalDate rainDate, @NotNull @PositiveOrZero @Max(1000) BigDecimal mm, Long fieldId, @Size(max = 200) String notes) {
    }

    private final JdbcClient jdbc;
    private final TransportLists lists;
    private final StockService stock;
    private final TradeService trade;
    private final JournalService journals;
    private final PostingService posting;
    private final SystemAccounts accounts;
    private final EntityManager entities;
    private final LogService logs;

    FarmController(JdbcClient jdbc, TransportLists lists, StockService stock, TradeService trade, JournalService journals, PostingService posting, SystemAccounts accounts, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.lists = lists;
        this.stock = stock;
        this.trade = trade;
        this.journals = journals;
        this.posting = posting;
        this.accounts = accounts;
        this.entities = entities;
        this.logs = logs;
    }

    // ---- choices for the screens

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('AGR.CROP.VIEW','AGR.LIVESTOCK.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("crops", lists.options("AGR_CROP"));
        out.put("activities", lists.options("AGR_ACTIVITY"));
        out.put("grades", lists.options("AGR_GRADE"));
        out.put("units", lists.options("AGR_UNIT"));
        out.put("fields", jdbc.sql("select id, concat(name, ' (', area_ha, ' ha)') name, area_ha areaHa from agr_field where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("products", jdbc.sql("select id, name from product where company_id = ? and tenant_id = ? and active and track_stock and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("taxes", jdbc.sql("select id, name from tax_code where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active and (code like '11%' or code like '10%') order by code").params(c.companyId(), c.tenantId()).query().listOfRows());
        return out;
    }

    // ---- crops

    @GetMapping
    @PreAuthorize("hasAuthority('AGR.CROP.VIEW')")
    List<Map<String, Object>> crops(@RequestParam(required = false) String season) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Long id : jdbc.sql("select id from agr_crop where company_id = ? and tenant_id = ? " + (season == null || season.isBlank() ? "" : "and season = ? ")
                + "order by season desc, field(status, 'GROWING', 'PLANNED', 'HARVESTED', 'CLOSED'), code")
                .params(season == null || season.isBlank() ? new Object[] {c.companyId(), c.tenantId()} : new Object[] {c.companyId(), c.tenantId(), season}).query(Long.class).list()) {
            out.add(figures(id));
        }
        return out;
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('AGR.CROP.VIEW')")
    Map<String, Object> summary() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("hectares", num("select coalesce(sum(area_ha), 0) from agr_crop where company_id = ? and tenant_id = ? and status in ('PLANNED', 'GROWING')", c.companyId(), c.tenantId()));
        out.put("animals", num("select coalesce(sum(quantity), 0) from agr_animal where company_id = ? and tenant_id = ? and status = 'ACTIVE'", c.companyId(), c.tenantId()));
        out.put("rainSeason", num("select coalesce(sum(mm), 0) from agr_rain where company_id = ? and tenant_id = ? and rain_date >= ?", c.companyId(), c.tenantId(), seasonStart()));
        out.put("seasons", jdbc.sql("select distinct season from agr_crop where company_id = ? and tenant_id = ? order by season desc").params(c.companyId(), c.tenantId()).query(String.class).list());
        return out;
    }

    /** Rain counts from the start of the farming season: 1 October. */
    private static LocalDate seasonStart() {
        LocalDate today = LocalDate.now();
        return LocalDate.of(today.getMonthValue() >= 10 ? today.getYear() : today.getYear() - 1, 10, 1);
    }

    Map<String, Object> figures(long id) {
        Map<String, Object> crop = new LinkedHashMap<>(header(id));
        long centre = ((Number) crop.get("costCentreId")).longValue();
        BigDecimal area = (BigDecimal) crop.get("areaHa");
        Map<String, BigDecimal> spent = new HashMap<>();
        jdbc.sql("""
                        select case a.code when '5400' then 'INPUTS' when '5410' then 'LABOUR' else 'OTHER' end kind, sum(l.base_debit - l.base_credit)
                        from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id
                        where l.cost_centre_id = ? and j.status in ('POSTED', 'REVERSED') and a.account_type = 'EXPENSE' group by kind""")
                .param(centre).query((rs, n) -> spent.put(rs.getString(1), rs.getBigDecimal(2))).list();
        BigDecimal inputs = spent.getOrDefault("INPUTS", BigDecimal.ZERO), labour = spent.getOrDefault("LABOUR", BigDecimal.ZERO), other = spent.getOrDefault("OTHER", BigDecimal.ZERO);
        BigDecimal total = inputs.add(labour).add(other);
        BigDecimal budget = ((BigDecimal) crop.get("budgetInputs")).add((BigDecimal) crop.get("budgetLabour")).add((BigDecimal) crop.get("budgetOther"));
        BigDecimal harvested = num("select coalesce(sum(quantity), 0) from agr_harvest where crop_id = ?", id);
        BigDecimal harvestValue = num("select coalesce(sum(value), 0) from agr_harvest where crop_id = ?", id);
        BigDecimal expectedTotal = ((BigDecimal) crop.get("expectedYield")).multiply(area);
        BigDecimal expectedRevenue = expectedTotal.multiply((BigDecimal) crop.get("expectedPrice"));
        crop.put("spentInputs", inputs);
        crop.put("spentLabour", labour);
        crop.put("spentOther", other);
        crop.put("spent", total);
        crop.put("budget", budget);
        crop.put("sold", num("select coalesce(sum(l.base_credit - l.base_debit), 0) from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id "
                + "where l.cost_centre_id = ? and j.status in ('POSTED', 'REVERSED') and a.account_type = 'INCOME' and a.code <> '4170'", centre));
        crop.put("tasksOpen", num("select count(*) from agr_task where crop_id = ? and done_on is null", id));
        crop.put("tasksLate", num("select count(*) from agr_task where crop_id = ? and done_on is null and due_on < curdate()", id));
        crop.put("harvested", harvested);
        crop.put("harvestValue", harvestValue);
        crop.put("expectedTotal", expectedTotal);
        crop.put("expectedRevenue", expectedRevenue);
        crop.put("costPerHa", area.signum() == 0 ? BigDecimal.ZERO : total.divide(area, 2, RoundingMode.HALF_UP));
        crop.put("yieldPerHa", area.signum() == 0 ? BigDecimal.ZERO : harvested.divide(area, 3, RoundingMode.HALF_UP));
        crop.put("costPerUnit", harvested.signum() == 0 ? null : total.divide(harvested, 2, RoundingMode.HALF_UP));
        crop.put("forecastMargin", expectedRevenue.subtract(budget));
        crop.put("margin", harvestValue.subtract(total));
        LocalDate wait = jdbc.sql("select max(date_add(activity_date, interval wait_days day)) from agr_activity where crop_id = ? and wait_days > 0").param(id).query(LocalDate.class).optional().orElse(null);
        crop.put("waitUntil", wait != null && !wait.isBefore(LocalDate.now()) ? wait.toString() : null);
        crop.put("health", budget.signum() > 0 && total.compareTo(budget) > 0 ? "OVER" : budget.signum() > 0 && total.compareTo(budget.multiply(new BigDecimal("0.9"))) > 0 ? "WATCH" : "OK");
        return crop;
    }

    private Map<String, Object> header(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select k.id, k.code, k.cost_centre_id costCentreId, k.field_id fieldId, f.name field, k.crop_code cropCode, coalesce(l.name, k.crop_code) crop, k.variety, k.season,
                          k.area_ha areaHa, cast(k.planted_on as char) plantedOn, cast(k.expected_harvest as char) expectedHarvest, k.expected_yield expectedYield, k.expected_price expectedPrice,
                          k.unit, k.status, k.budget_inputs budgetInputs, k.budget_labour budgetLabour, k.budget_other budgetOther, k.notes
                        from agr_crop k left join agr_field f on f.id = k.field_id
                          left join transport_list l on l.company_id = k.company_id and l.list_key = 'AGR_CROP' and l.code = k.crop_code
                        where k.id = ? and k.company_id = ? and k.tenant_id = ?""").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('AGR.CROP.VIEW')")
    Map<String, Object> one(@PathVariable long id) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("crop", figures(id));
        out.put("activities", jdbc.sql("""
                        select a.id, cast(a.activity_date as char) activityDate, a.kind_code kindCode, coalesce(l.name, a.kind_code) kind, a.description, a.category, p.name product, a.quantity, a.amount, a.wait_days waitDays
                        from agr_activity a left join product p on p.id = a.product_id
                          left join transport_list l on l.company_id = ? and l.list_key = 'AGR_ACTIVITY' and l.code = a.kind_code
                        where a.crop_id = ? order by a.activity_date desc, a.id desc""").params(RequestContext.get().companyId(), id).query().listOfRows());
        out.put("harvests", jdbc.sql("select h.id, cast(h.harvest_date as char) harvestDate, h.quantity, h.grade_code grade, h.unit_value unitValue, h.value, p.name product, h.notes from agr_harvest h left join product p on p.id = h.product_id where h.crop_id = ? order by h.harvest_date desc, h.id desc").param(id).query().listOfRows());
        out.put("tasks", jdbc.sql("""
                        select t.id, cast(t.due_on as char) dueOn, t.kind_code kindCode, coalesce(l.name, t.kind_code) kind, t.note, cast(t.done_on as char) doneOn, t.done_by doneBy
                        from agr_task t left join transport_list l on l.company_id = ? and l.list_key = 'AGR_ACTIVITY' and l.code = t.kind_code
                        where t.crop_id = ? order by (t.done_on is not null), t.due_on, t.id""").params(RequestContext.get().companyId(), id).query().listOfRows());
        return out;
    }

    @PostMapping
    @PreAuthorize("hasAuthority('AGR.CROP.CREATE')")
    Map<String, Object> create(@Valid @RequestBody Crop r) {
        RequestContext c = RequestContext.get();
        lists.require("AGR_CROP", r.cropCode());
        String code = r.code().trim();
        try {
            jdbc.sql("insert into cost_centre (tenant_id, company_id, code, name) values (?, ?, ?, ?)").params(c.tenantId(), c.companyId(), code, cut(code + " " + r.cropCode() + " " + r.season(), 100)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That code is already used by a crop, project or cost centre");
        }
        long centre = jdbc.sql("select id from cost_centre where company_id = ? and tenant_id = ? and code = ?").params(c.companyId(), c.tenantId(), code).query(Long.class).single();
        if (r.fieldId() != null) {
            field(r.fieldId());
        }
        jdbc.sql("""
                        insert into agr_crop (tenant_id, company_id, code, cost_centre_id, field_id, crop_code, variety, season, area_ha, planted_on, expected_harvest, expected_yield, expected_price,
                          unit, status, budget_inputs, budget_labour, budget_other, notes) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), code, centre, r.fieldId(), r.cropCode(), blank(r.variety()), r.season().trim(), r.areaHa(), r.plantedOn(), r.expectedHarvest(), zero(r.expectedYield()),
                        zero(r.expectedPrice()), r.unit() == null || r.unit().isBlank() ? "kg" : r.unit(), r.status() == null ? "PLANNED" : r.status(), zero(r.budgetInputs()), zero(r.budgetLabour()),
                        zero(r.budgetOther()), blank(r.notes()))).update();
        long id = jdbc.sql("select id from agr_crop where company_id = ? and code = ?").params(c.companyId(), code).query(Long.class).single();
        if (r.copyFromId() != null) {
            copyPlan(r.copyFromId(), id, r.plantedOn());
        }
        logs.audit("CREATE", "FarmCrop", code, null, r);
        return Map.of("id", id);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('AGR.CROP.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Crop r) {
        RequestContext c = RequestContext.get();
        header(id);
        lists.require("AGR_CROP", r.cropCode());
        jdbc.sql("""
                        update agr_crop set field_id = ?, crop_code = ?, variety = ?, season = ?, area_ha = ?, planted_on = ?, expected_harvest = ?, expected_yield = ?, expected_price = ?, unit = ?, status = ?,
                          budget_inputs = ?, budget_labour = ?, budget_other = ?, notes = ? where id = ? and company_id = ? and tenant_id = ?""")
                .params(Arrays.asList(r.fieldId(), r.cropCode(), blank(r.variety()), r.season().trim(), r.areaHa(), r.plantedOn(), r.expectedHarvest(), zero(r.expectedYield()), zero(r.expectedPrice()),
                        r.unit() == null || r.unit().isBlank() ? "kg" : r.unit(), r.status() == null ? "PLANNED" : r.status(), zero(r.budgetInputs()), zero(r.budgetLabour()), zero(r.budgetOther()), blank(r.notes()),
                        id, c.companyId(), c.tenantId())).update();
        logs.audit("UPDATE", "FarmCrop", id, null, r);
    }

    /** A new season starts from an old one: its budget, expected yield and price when none were given, and its planned work moved to the new planting date. */
    private void copyPlan(long from, long to, LocalDate plantedOn) {
        Map<String, Object> old = header(from);
        jdbc.sql("""
                        update agr_crop set expected_yield = if(expected_yield = 0, ?, expected_yield), expected_price = if(expected_price = 0, ?, expected_price),
                          budget_inputs = if(budget_inputs + budget_labour + budget_other = 0, ?, budget_inputs), budget_labour = if(budget_inputs + budget_labour + budget_other = 0, ?, budget_labour),
                          budget_other = if(budget_inputs + budget_labour + budget_other = 0, ?, budget_other) where id = ?""")
                .params(old.get("expectedYield"), old.get("expectedPrice"), old.get("budgetInputs"), old.get("budgetLabour"), old.get("budgetOther"), to).update();
        String oldPlanted = (String) old.get("plantedOn");
        if (plantedOn == null || oldPlanted == null) {
            return;
        }
        long shift = java.time.temporal.ChronoUnit.DAYS.between(LocalDate.parse(oldPlanted), plantedOn);
        jdbc.sql("insert into agr_task (crop_id, due_on, kind_code, note) select ?, date_add(due_on, interval ? day), kind_code, note from agr_task where crop_id = ?").params(to, shift, from).update();
    }

    // ---- planned work

    @PostMapping("/{id}/tasks")
    @PreAuthorize("hasAuthority('AGR.CROP.EDIT')")
    void addTask(@PathVariable long id, @Valid @RequestBody Task r) {
        header(id);
        lists.require("AGR_ACTIVITY", r.kindCode());
        jdbc.sql("insert into agr_task (crop_id, due_on, kind_code, note) values (?, ?, ?, ?)").params(id, r.dueOn(), r.kindCode(), blank(r.note())).update();
    }

    @PostMapping("/tasks/{task}/done")
    @PreAuthorize("hasAuthority('AGR.CROP.EDIT')")
    void done(@PathVariable long task, @RequestBody(required = false) Done r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update agr_task t join agr_crop k on k.id = t.crop_id set t.done_on = ?, t.done_by = ? where t.id = ? and k.company_id = ? and k.tenant_id = ? and t.done_on is null")
                .params(r == null || r.date() == null ? LocalDate.now() : r.date(), c.actor(), task, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
    }

    @DeleteMapping("/tasks/{task}")
    @PreAuthorize("hasAuthority('AGR.CROP.EDIT')")
    void removeTask(@PathVariable long task) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("delete t from agr_task t join agr_crop k on k.id = t.crop_id where t.id = ? and k.company_id = ? and k.tenant_id = ? and t.done_on is null").params(task, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
    }

    /** Work that is late or due in the next two weeks, across all crops. */
    @GetMapping("/tasks/coming")
    @PreAuthorize("hasAuthority('AGR.CROP.VIEW')")
    List<Map<String, Object>> coming() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select t.id, k.id cropId, k.code, coalesce(l.name, t.kind_code) kind, t.note, cast(t.due_on as char) dueOn, datediff(t.due_on, curdate()) days
                        from agr_task t join agr_crop k on k.id = t.crop_id left join transport_list l on l.company_id = k.company_id and l.list_key = 'AGR_ACTIVITY' and l.code = t.kind_code
                        where k.company_id = ? and k.tenant_id = ? and t.done_on is null and k.status in ('PLANNED', 'GROWING') and t.due_on <= curdate() + interval 14 day order by t.due_on limit 100""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    /** Selling from stock against this crop: the customer's draft invoice, with the crop as its cost centre so income and cost belong to it. */
    @PostMapping("/{id}/sell")
    @PreAuthorize("hasAuthority('AGR.CROP.EDIT')")
    Map<String, Object> sell(@PathVariable long id, @Valid @RequestBody Sale r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> crop = header(id);
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'").params(r.customerId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a customer");
        }
        String name = jdbc.sql("select name from product where id = ? and company_id = ? and tenant_id = ?").params(r.productId(), c.companyId(), c.tenantId()).query(String.class).optional().orElseThrow(() -> ApiException.bad("Choose the product"));
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(r.customerId(), r.date(), null, baseCurrency(), null, false, String.valueOf(crop.get("code")), "Sale of " + crop.get("code"), null,
                List.of(new TradeService.Line(r.productId(), null, name, r.quantity(), r.price(), null, r.taxCodeId(), ((Number) crop.get("costCentreId")).longValue()))));
        entities.flush();
        logs.audit("SELL", "FarmCrop", id, null, r);
        return Map.of("invoiceId", invoice.getId());
    }

    // ---- what was done

    @PostMapping("/{id}/activities")
    @PreAuthorize("hasAuthority('AGR.CROP.EDIT')")
    Map<String, Object> addActivity(@PathVariable long id, @Valid @RequestBody Activity r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> crop = header(id);
        lists.require("AGR_ACTIVITY", r.kindCode());
        long centre = ((Number) crop.get("costCentreId")).longValue();
        BigDecimal amount = zero(r.amount()), qty = zero(r.quantity());
        Long journal = null;
        String text = r.kindCode() + " on " + crop.get("code") + (r.description() == null || r.description().isBlank() ? "" : ": " + r.description().trim());
        text = cut(text, 250);
        if (r.category().equals("INPUT")) {
            if (r.productId() == null || qty.signum() <= 0) {
                throw ApiException.bad("Choose the product from stock and the quantity used");
            }
            long branch = branch();
            var source = new StockService.Source("FARM_INPUT", id, String.valueOf(crop.get("code")), r.date());
            amount = stock.issue(branch, r.productId(), qty, source).abs();
            if (amount.signum() > 0) {
                journal = post(branch, r.date(), text, "AGR_INPUTS", "INVENTORY", amount, centre, null);
            }
        } else if (r.category().equals("LABOUR") || r.category().equals("OTHER")) {
            if (amount.signum() <= 0 || r.accountId() == null) {
                throw ApiException.bad("Give the amount and the bank or cash account it was paid from");
            }
            moneyAccount(r.accountId());
            journal = post(branch(), r.date(), text, r.category().equals("LABOUR") ? "AGR_LABOUR" : "AGR_OTHER", null, amount, centre, r.accountId());
        }
        jdbc.sql("insert into agr_activity (crop_id, activity_date, kind_code, description, category, product_id, quantity, amount, wait_days, journal_id, created_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, r.date(), r.kindCode(), blank(r.description()), r.category(), r.productId(), qty, amount, r.waitDays() == null ? 0 : r.waitDays(), journal, c.actor())).update();
        if (((String) crop.get("status")).equals("PLANNED") && !r.category().equals("NOTE")) {
            jdbc.sql("update agr_crop set status = 'GROWING' where id = ?").param(id).update();
        }
        return Map.of("amount", amount);
    }

    @PostMapping("/{id}/harvests")
    @PreAuthorize("hasAuthority('AGR.CROP.EDIT')")
    Map<String, Object> addHarvest(@PathVariable long id, @Valid @RequestBody Harvest r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> crop = header(id);
        String wait = jdbc.sql("select cast(max(date_add(activity_date, interval wait_days day)) as char) from agr_activity where crop_id = ? and wait_days > 0").param(id).query(String.class).optional().orElse(null);
        if (wait != null && LocalDate.parse(wait).isAfter(r.date()) && !Boolean.TRUE.equals(r.overrideWait())) {
            throw ApiException.bad("A chemical on this crop has a waiting period until " + wait + ". Harvesting before then is unsafe to sell or eat. Change the date, or confirm to record it anyway");
        }
        if (r.gradeCode() != null && !r.gradeCode().isBlank()) {
            lists.require("AGR_GRADE", r.gradeCode());
        }
        BigDecimal unitValue = r.unitValue() != null ? r.unitValue() : (BigDecimal) crop.get("expectedPrice");
        BigDecimal value = r.quantity().multiply(unitValue).setScale(2, RoundingMode.HALF_UP);
        long centre = ((Number) crop.get("costCentreId")).longValue();
        Long journal = null;
        if (r.productId() != null) {
            long branch = branch();
            var source = new StockService.Source("FARM_HARVEST", id, String.valueOf(crop.get("code")), r.date());
            stock.receive(branch, r.productId(), r.quantity(), value, source, new StockService.Lot(crop.get("code") + "-" + r.date(), null));
            if (value.signum() > 0) {
                journal = post(branch, r.date(), "Harvest of " + crop.get("code") + ": " + r.quantity().stripTrailingZeros().toPlainString() + " " + crop.get("unit"), "INVENTORY", "AGR_HARVEST", value, null, null, centre);
            }
        }
        jdbc.sql("insert into agr_harvest (crop_id, harvest_date, quantity, grade_code, unit_value, value, product_id, journal_id, notes, created_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, r.date(), r.quantity(), blank(r.gradeCode()), unitValue, value, r.productId(), journal, blank(r.notes()), c.actor())).update();
        jdbc.sql("update agr_crop set status = 'HARVESTED' where id = ? and status in ('PLANNED', 'GROWING')").param(id).update();
        return Map.of("value", value);
    }

    // ---- fields and rainfall (plain lists)

    @GetMapping("/fields")
    @PreAuthorize("hasAuthority('AGR.FIELD.VIEW')")
    PageResult<Map<String, Object>> fields(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        lists.seed("AGR_TENURE");
        return Listing.inMemory(jdbc.sql("""
                        select f.id, f.name, f.area_ha areaHa, f.location, f.tenure_code tenureCode, coalesce(l.name, f.tenure_code) tenure, f.soil, f.notes, f.active,
                          (select count(*) from agr_crop k where k.field_id = f.id and k.status in ('PLANNED', 'GROWING')) crops
                        from agr_field f left join transport_list l on l.company_id = f.company_id and l.list_key = 'AGR_TENURE' and l.code = f.tenure_code
                        where f.company_id = ? and f.tenant_id = ? order by f.name""").params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> r.get("name") + " " + r.get("location") + " " + r.get("tenure"));
    }

    @GetMapping("/fields/options")
    @PreAuthorize("hasAuthority('AGR.FIELD.VIEW')")
    Map<String, Object> fieldOptions() {
        return Map.of("tenures", lists.options("AGR_TENURE"));
    }

    @PostMapping("/fields")
    @PreAuthorize("hasAuthority('AGR.FIELD.CREATE')")
    void addField(@Valid @RequestBody Field r) {
        RequestContext c = RequestContext.get();
        lists.require("AGR_TENURE", r.tenureCode());
        try {
            jdbc.sql("insert into agr_field (tenant_id, company_id, name, area_ha, location, tenure_code, soil, notes, active) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.areaHa(), blank(r.location()), blank(r.tenureCode()), blank(r.soil()), blank(r.notes()), !Boolean.FALSE.equals(r.active()))).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a field with that name");
        }
    }

    @PutMapping("/fields/{id}")
    @PreAuthorize("hasAuthority('AGR.FIELD.EDIT')")
    void editField(@PathVariable long id, @Valid @RequestBody Field r) {
        RequestContext c = RequestContext.get();
        lists.require("AGR_TENURE", r.tenureCode());
        if (jdbc.sql("update agr_field set name = ?, area_ha = ?, location = ?, tenure_code = ?, soil = ?, notes = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), r.areaHa(), blank(r.location()), blank(r.tenureCode()), blank(r.soil()), blank(r.notes()), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
    }

    @GetMapping("/rain")
    @PreAuthorize("hasAuthority('AGR.RAIN.VIEW')")
    PageResult<Map<String, Object>> rain(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        return Listing.inMemory(jdbc.sql("""
                        select r.id, cast(r.rain_date as char) rainDate, r.mm, r.field_id fieldId, coalesce(f.name, 'Whole farm') field, r.notes
                        from agr_rain r left join agr_field f on f.id = r.field_id where r.company_id = ? and r.tenant_id = ? order by r.rain_date desc, r.id desc""")
                .params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> r.get("rainDate") + " " + r.get("field") + " " + r.get("notes"));
    }

    @GetMapping("/rain/options")
    @PreAuthorize("hasAuthority('AGR.RAIN.VIEW')")
    Map<String, Object> rainOptions() {
        RequestContext c = RequestContext.get();
        return Map.of("fields", jdbc.sql("select id, name from agr_field where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PostMapping("/rain")
    @PreAuthorize("hasAuthority('AGR.RAIN.CREATE')")
    void addRain(@Valid @RequestBody Rain r) {
        RequestContext c = RequestContext.get();
        if (r.fieldId() != null) {
            field(r.fieldId());
        }
        jdbc.sql("insert into agr_rain (tenant_id, company_id, rain_date, mm, field_id, notes) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.rainDate(), r.mm(), r.fieldId(), blank(r.notes()))).update();
    }

    @PutMapping("/rain/{id}")
    @PreAuthorize("hasAuthority('AGR.RAIN.EDIT')")
    void editRain(@PathVariable long id, @Valid @RequestBody Rain r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update agr_rain set rain_date = ?, mm = ?, field_id = ?, notes = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.rainDate(), r.mm(), r.fieldId(), blank(r.notes()), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
    }

    // ---- helpers

    private void field(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from agr_field where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown field");
        }
    }

    /** Debit the first key (or the bank account) and credit the second (or the bank account), the cost centre on the expense side. */
    private long post(long branch, LocalDate date, String text, String debitKey, String creditKey, BigDecimal amount, Long debitCentre, Long bank) {
        return post(branch, date, text, debitKey, creditKey, amount, debitCentre, bank, null);
    }

    private long post(long branch, LocalDate date, String text, String debitKey, String creditKey, BigDecimal amount, Long debitCentre, Long bank, Long creditCentre) {
        BigDecimal none = BigDecimal.ZERO;
        accounts.ensureFor(debitKey);
        long debit = posting.account(debitKey);
        long credit;
        if (creditKey != null) {
            accounts.ensureFor(creditKey);
            credit = posting.account(creditKey);
        } else {
            credit = bank;
        }
        long journal = journals.postSystem("CASH", branch, date, baseCurrency(), BigDecimal.ONE, text, "Farm", List.of(
                new SystemLine(debit, text, amount, none, amount, none, debitCentre), new SystemLine(credit, text, none, amount, none, amount, creditCentre))).getId();
        entities.flush();
        return journal;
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
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active").params(account, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the bank or cash account");
        }
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }

    private BigDecimal num(String sql, Object... params) {
        return jdbc.sql(sql).params(params).query(BigDecimal.class).single();
    }

    private static BigDecimal zero(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String cut(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }
}
