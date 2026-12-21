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
import java.time.LocalDate;
import java.util.*;

/**
 * Livestock: animals kept one by one by their tag, or as a group (a flock of layers, a batch of broilers) with a count. Weighing, vaccination, treatment,
 * births and deaths are recorded as events; drugs and feed come out of stock at cost; selling makes the customer's invoice. What is due soon is listed.
 * The register is not valued in the books: purchases and the loss of an animal are not posted, only what is sold, what is spent and what is used.
 */
@RestController
@RequestMapping("/api/farm/livestock")
@Transactional
class FarmLivestockController {
    record Animal(@NotBlank @Size(max = 40) String tag, @NotBlank String speciesCode, @Size(max = 100) String breed, @Pattern(regexp = "MALE|FEMALE|MIXED") String sex, LocalDate bornOn,
                  @NotNull @Min(1) @Max(1000000) Integer quantity, Long fieldId, LocalDate acquiredOn, @Size(max = 150) String source, @Size(max = 300) String notes) {
    }

    record Event(@NotNull LocalDate date, @NotBlank String kindCode, @PositiveOrZero BigDecimal weightKg, @Min(0) Integer quantity, Long productId, @PositiveOrZero BigDecimal productQuantity,
                 LocalDate nextDue, @Size(max = 300) String notes, @Size(max = 40) String offspringTag, @Pattern(regexp = "MALE|FEMALE") String offspringSex) {
    }

    record Sale(@NotNull LocalDate date, @NotNull @Min(1) Integer quantity, @NotNull @Positive BigDecimal pricePerHead, @NotNull Long customerId, Long taxCodeId) {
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

    FarmLivestockController(JdbcClient jdbc, TransportLists lists, StockService stock, TradeService trade, JournalService journals, PostingService posting, SystemAccounts accounts,
                            EntityManager entities, LogService logs) {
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

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('AGR.LIVESTOCK.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("species", lists.options("AGR_SPECIES"));
        out.put("events", lists.options("AGR_ANIMAL_EVENT"));
        out.put("fields", jdbc.sql("select id, name from agr_field where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("products", jdbc.sql("select id, name from product where company_id = ? and tenant_id = ? and active and track_stock and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("taxes", jdbc.sql("select id, name from tax_code where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        return out;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('AGR.LIVESTOCK.VIEW')")
    PageResult<Map<String, Object>> list(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        lists.seed("AGR_SPECIES");
        List<Map<String, Object>> rows = jdbc.sql("""
                        select a.id, a.tag, a.species_code speciesCode, coalesce(l.name, a.species_code) species, a.breed, a.sex, cast(a.born_on as char) bornOn, a.quantity, a.status,
                          f.name field, a.source,
                          (select e.weight_kg from agr_animal_event e where e.animal_id = a.id and e.weight_kg is not null order by e.event_date desc, e.id desc limit 1) weightKg,
                          (select cast(min(e.next_due) as char) from agr_animal_event e where e.animal_id = a.id and e.next_due is not null and e.next_due >= curdate() - interval 365 day
                             and not exists (select 1 from agr_animal_event d where d.animal_id = e.animal_id and d.kind_code = e.kind_code and d.event_date >= e.next_due)) nextDue
                        from agr_animal a left join agr_field f on f.id = a.field_id
                          left join transport_list l on l.company_id = a.company_id and l.list_key = 'AGR_SPECIES' and l.code = a.species_code
                        where a.company_id = ? and a.tenant_id = ? order by field(a.status, 'ACTIVE', 'SOLD', 'DIED'), a.species_code, a.tag""").params(c.companyId(), c.tenantId()).query().listOfRows();
        String status = params.get("status"), species = params.get("species");
        rows = rows.stream().filter(r -> (status == null || status.isBlank() || r.get("status").equals(status)) && (species == null || species.isBlank() || r.get("speciesCode").equals(species))).toList();
        return Listing.inMemory(rows, params, r -> r.get("tag") + " " + r.get("species") + " " + r.get("breed") + " " + r.get("field"));
    }

    @GetMapping("/summary")
    @PreAuthorize("hasAuthority('AGR.LIVESTOCK.VIEW')")
    Map<String, Object> summary() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("bySpecies", jdbc.sql("""
                        select coalesce(l.name, a.species_code) species, sum(a.quantity) animals, count(*) records from agr_animal a
                          left join transport_list l on l.company_id = a.company_id and l.list_key = 'AGR_SPECIES' and l.code = a.species_code
                        where a.company_id = ? and a.tenant_id = ? and a.status = 'ACTIVE' group by species order by species""").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("due", jdbc.sql("""
                        select e.id, a.id animalId, a.tag, coalesce(k.name, e.kind_code) what, cast(e.next_due as char) dueOn, datediff(e.next_due, curdate()) days
                        from agr_animal_event e join agr_animal a on a.id = e.animal_id
                          left join transport_list k on k.company_id = a.company_id and k.list_key = 'AGR_ANIMAL_EVENT' and k.code = e.kind_code
                        where a.company_id = ? and a.tenant_id = ? and a.status = 'ACTIVE' and e.next_due is not null and e.next_due <= curdate() + interval 30 day
                          and not exists (select 1 from agr_animal_event d where d.animal_id = e.animal_id and d.kind_code = e.kind_code and d.event_date >= e.next_due)
                        order by e.next_due limit 100""").params(c.companyId(), c.tenantId()).query().listOfRows());
        return out;
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('AGR.LIVESTOCK.VIEW')")
    Map<String, Object> one(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>(animal(id));
        out.put("dam", out.get("damId") == null ? null : jdbc.sql("select tag from agr_animal where id = ?").param(out.get("damId")).query(String.class).optional().orElse(null));
        out.put("offspring", jdbc.sql("select id, tag, sex, cast(born_on as char) bornOn, status from agr_animal where dam_id = ? order by born_on desc, id desc").param(id).query().listOfRows());
        out.put("performance", performance(id, ((Number) out.get("quantity")).intValue()));
        out.put("events", jdbc.sql("""
                        select e.id, cast(e.event_date as char) eventDate, e.kind_code kindCode, coalesce(l.name, e.kind_code) kind, e.weight_kg weightKg, e.quantity, p.name product, e.amount,
                          cast(e.next_due as char) nextDue, e.notes from agr_animal_event e left join product p on p.id = e.product_id
                          left join transport_list l on l.company_id = ? and l.list_key = 'AGR_ANIMAL_EVENT' and l.code = e.kind_code
                        where e.animal_id = ? order by e.event_date desc, e.id desc""").params(c.companyId(), id).query().listOfRows());
        return out;
    }

    /** How the record is doing: losses, growth, and what it produces. Worked out only from the events recorded. */
    private Map<String, Object> performance(long id, int now) {
        Map<String, Object> p = new LinkedHashMap<>();
        long deaths = count("select coalesce(sum(quantity), 0) from agr_animal_event where animal_id = ? and kind_code = 'DEATH'", id);
        long sold = count("select coalesce(sum(quantity), 0) from agr_animal_event where animal_id = ? and kind_code = 'SOLD'", id);
        long births = count("select coalesce(sum(quantity), 0) from agr_animal_event where animal_id = ? and kind_code = 'BIRTH'", id);
        long start = Math.max(now + deaths + sold - births, 1);
        p.put("deaths", deaths);
        p.put("mortalityPct", BigDecimal.valueOf(deaths * 100.0 / start).setScale(1, java.math.RoundingMode.HALF_UP));
        List<Map<String, Object>> weights = jdbc.sql("select cast(event_date as char) d, weight_kg w from agr_animal_event where animal_id = ? and weight_kg is not null order by event_date, id").param(id).query().listOfRows();
        if (weights.size() >= 2) {
            Map<String, Object> first = weights.getFirst(), last = weights.getLast();
            long days = java.time.temporal.ChronoUnit.DAYS.between(LocalDate.parse((String) first.get("d")), LocalDate.parse((String) last.get("d")));
            BigDecimal gain = ((BigDecimal) last.get("w")).subtract((BigDecimal) first.get("w"));
            p.put("gainKg", gain);
            p.put("dailyGainG", days <= 0 ? null : gain.multiply(BigDecimal.valueOf(1000)).divide(BigDecimal.valueOf(days), 0, java.math.RoundingMode.HALF_UP));
        }
        long eggs = count("select coalesce(sum(quantity), 0) from agr_animal_event where animal_id = ? and kind_code = 'EGGS' and event_date > curdate() - interval 7 day", id);
        if (eggs > 0 && now > 0) {
            p.put("layingRatePct", BigDecimal.valueOf(eggs * 100.0 / (7.0 * now)).setScale(1, java.math.RoundingMode.HALF_UP));
        }
        p.put("milk30", count("select coalesce(sum(quantity), 0) from agr_animal_event where animal_id = ? and kind_code = 'MILK' and event_date > curdate() - interval 30 day", id));
        p.put("healthAndFeedCost", jdbc.sql("select coalesce(sum(amount), 0) from agr_animal_event where animal_id = ? and kind_code <> 'SOLD' and journal_id is not null").param(id).query(BigDecimal.class).single());
        return p;
    }

    private long count(String sql, long id) {
        return jdbc.sql(sql).param(id).query(Long.class).single();
    }

    private Map<String, Object> animal(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select a.id, a.tag, a.species_code speciesCode, coalesce(l.name, a.species_code) species, a.breed, a.sex, cast(a.born_on as char) bornOn, a.quantity, a.field_id fieldId, a.status,
                          cast(a.acquired_on as char) acquiredOn, a.source, a.notes, a.dam_id damId from agr_animal a
                          left join transport_list l on l.company_id = a.company_id and l.list_key = 'AGR_SPECIES' and l.code = a.species_code
                        where a.id = ? and a.company_id = ? and a.tenant_id = ?""").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    @PostMapping
    @PreAuthorize("hasAuthority('AGR.LIVESTOCK.CREATE')")
    Map<String, Object> add(@Valid @RequestBody Animal r) {
        RequestContext c = RequestContext.get();
        lists.require("AGR_SPECIES", r.speciesCode());
        try {
            jdbc.sql("insert into agr_animal (tenant_id, company_id, tag, species_code, breed, sex, born_on, quantity, field_id, acquired_on, source, notes) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.tag().trim(), r.speciesCode(), blank(r.breed()), blank(r.sex()), r.bornOn(), r.quantity(), r.fieldId(), r.acquiredOn(), blank(r.source()), blank(r.notes()))).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That tag or group name is already used");
        }
        long id = jdbc.sql("select id from agr_animal where company_id = ? and tag = ?").params(c.companyId(), r.tag().trim()).query(Long.class).single();
        logs.audit("CREATE", "FarmAnimal", r.tag(), null, r);
        return Map.of("id", id);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('AGR.LIVESTOCK.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Animal r) {
        RequestContext c = RequestContext.get();
        animal(id);
        lists.require("AGR_SPECIES", r.speciesCode());
        try {
            jdbc.sql("update agr_animal set tag = ?, species_code = ?, breed = ?, sex = ?, born_on = ?, quantity = ?, field_id = ?, acquired_on = ?, source = ?, notes = ? where id = ? and company_id = ?")
                    .params(Arrays.asList(r.tag().trim(), r.speciesCode(), blank(r.breed()), blank(r.sex()), r.bornOn(), r.quantity(), r.fieldId(), r.acquiredOn(), blank(r.source()), blank(r.notes()), id, c.companyId())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That tag or group name is already used");
        }
    }

    /** Births add to a group and deaths take away from it; a drug or feed from stock is charged to the livestock cost centre. */
    @PostMapping("/{id}/events")
    @PreAuthorize("hasAuthority('AGR.LIVESTOCK.EDIT')")
    Map<String, Object> event(@PathVariable long id, @Valid @RequestBody Event r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> animal = animal(id);
        lists.require("AGR_ANIMAL_EVENT", r.kindCode());
        int now = ((Number) animal.get("quantity")).intValue();
        int count = r.quantity() == null ? 0 : r.quantity();
        if (r.kindCode().equals("DEATH")) {
            count = count == 0 ? 1 : count;
            if (count > now) {
                throw ApiException.bad("There are only " + now + " in this record");
            }
        }
        BigDecimal cost = BigDecimal.ZERO;
        Long journal = null;
        if (r.productId() != null) {
            BigDecimal qty = r.productQuantity() == null ? BigDecimal.ZERO : r.productQuantity();
            if (qty.signum() <= 0) {
                throw ApiException.bad("Give the quantity used from stock");
            }
            long branch = branch();
            cost = stock.issue(branch, r.productId(), qty, new StockService.Source("FARM_LIVESTOCK", id, String.valueOf(animal.get("tag")), r.date())).abs();
            if (cost.signum() > 0) {
                accounts.ensureFor("AGR_LIVESTOCK_COST");
                long centre = livestockCentre();
                String text = cut(r.kindCode() + ", " + animal.get("tag"), 250);
                BigDecimal none = BigDecimal.ZERO;
                journal = journals.postSystem("CASH", branch, r.date(), baseCurrency(), BigDecimal.ONE, text, "Farm", List.of(
                        new SystemLine(posting.account("AGR_LIVESTOCK_COST"), text, cost, none, cost, none, centre), new SystemLine(posting.account("INVENTORY"), text, none, cost, none, cost))).getId();
                entities.flush();
            }
        }
        jdbc.sql("insert into agr_animal_event (animal_id, event_date, kind_code, weight_kg, quantity, product_id, product_qty, amount, next_due, notes, journal_id, created_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, r.date(), r.kindCode(), r.weightKg(), count, r.productId(), r.productId() == null ? null : r.productQuantity(), cost, r.nextDue(), blank(r.notes()), journal, c.actor())).update();
        if (r.kindCode().equals("BIRTH") && r.offspringTag() != null && !r.offspringTag().isBlank() && now == 1) {
            // one animal gave birth to one that gets its own record
            try {
                jdbc.sql("insert into agr_animal (tenant_id, company_id, tag, species_code, breed, sex, born_on, quantity, field_id, dam_id, source) select tenant_id, company_id, ?, species_code, breed, ?, ?, 1, field_id, id, 'Born on the farm' from agr_animal where id = ?")
                        .params(r.offspringTag().trim(), blank(r.offspringSex()), r.date(), id).update();
            } catch (DuplicateKeyException e) {
                throw ApiException.bad("That tag is already used");
            }
        } else if (r.kindCode().equals("BIRTH") && count > 0) {
            jdbc.sql("update agr_animal set quantity = quantity + ? where id = ?").params(count, id).update();
        } else if (r.kindCode().equals("DEATH")) {
            jdbc.sql("update agr_animal set quantity = quantity - ?, status = if(quantity - ? <= 0, 'DIED', status) where id = ?").params(count, count, id).update();
        }
        return Map.of("cost", cost);
    }

    /** Selling some or all: the customer's draft invoice, and the record is reduced. */
    @PostMapping("/{id}/sell")
    @PreAuthorize("hasAuthority('AGR.LIVESTOCK.EDIT')")
    Map<String, Object> sell(@PathVariable long id, @Valid @RequestBody Sale r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> animal = animal(id);
        int now = ((Number) animal.get("quantity")).intValue();
        if (!animal.get("status").equals("ACTIVE") || r.quantity() > now) {
            throw ApiException.bad("There are only " + now + " to sell in this record");
        }
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'").params(r.customerId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a customer");
        }
        accounts.ensureFor("AGR_LIVESTOCK_INCOME");
        String text = r.quantity() + " × " + animal.get("species") + " (" + animal.get("tag") + ")";
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(r.customerId(), r.date(), null, baseCurrency(), null, false, String.valueOf(animal.get("tag")), "Sale of livestock", null,
                List.of(new TradeService.Line(null, posting.account("AGR_LIVESTOCK_INCOME"), text, BigDecimal.valueOf(r.quantity()), r.pricePerHead(), null, r.taxCodeId(), livestockCentre()))));
        entities.flush();
        jdbc.sql("insert into agr_animal_event (animal_id, event_date, kind_code, quantity, amount, notes, created_by) values (?, ?, 'SOLD', ?, ?, ?, ?)")
                .params(id, r.date(), r.quantity(), r.pricePerHead().multiply(BigDecimal.valueOf(r.quantity())), "Invoice " + invoice.getDocumentNumber(), c.actor()).update();
        jdbc.sql("update agr_animal set quantity = quantity - ?, status = if(quantity - ? <= 0, 'SOLD', status) where id = ?").params(r.quantity(), r.quantity(), id).update();
        logs.audit("SELL", "FarmAnimal", id, null, r);
        return Map.of("invoiceId", invoice.getId());
    }

    private long livestockCentre() {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert ignore into cost_centre (tenant_id, company_id, code, name) values (?, ?, 'LIVESTOCK', 'Livestock')").params(c.tenantId(), c.companyId()).update();
        return jdbc.sql("select id from cost_centre where company_id = ? and tenant_id = ? and code = 'LIVESTOCK'").params(c.companyId(), c.tenantId()).query(Long.class).single();
    }

    private long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first");
        }
        return branch;
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String cut(String s, int n) {
        return s.length() > n ? s.substring(0, n) : s;
    }
}
