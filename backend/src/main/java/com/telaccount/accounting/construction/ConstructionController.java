package com.telaccount.accounting.construction;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.storage.StorageService;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.core.io.InputStreamResource;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ContentDisposition;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

/**
 * Construction jobs: a project with its cost centre, the priced bill of quantities, the programme, variations, the site diary
 * and drawings, and the figures that matter: what was budgeted, what has been spent (from the books) and what has been certified.
 */
@RestController
@RequestMapping("/api/construction")
@Transactional
class ConstructionController {
    record Job(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 150) String name, Long clientId, @Size(max = 40) String typeCode, @Size(max = 200) String site,
               @Size(max = 150) String manager, @Pattern(regexp = "PLANNED|ACTIVE|ON_HOLD|DONE|CANCELLED") String status, LocalDate startDate, LocalDate endDate,
               @PositiveOrZero BigDecimal contractValue, @PositiveOrZero @Max(50) BigDecimal retentionPct) {
    }

    record BoqItem(@Size(max = 100) String section, @NotBlank @Size(max = 250) String description, @Size(max = 20) String unit,
                   @NotNull @PositiveOrZero BigDecimal quantity, @NotNull @PositiveOrZero BigDecimal rate, @PositiveOrZero BigDecimal costRate,
                   @NotBlank @Pattern(regexp = "MATERIAL|LABOUR|PLANT|SUBCONTRACT|OTHER") String category) {
    }

    record TaskRow(@NotBlank @Size(max = 150) String name, @NotNull LocalDate startOn, @NotNull LocalDate endOn, @Min(0) @Max(100) Integer progress, @Size(max = 150) String responsible, @Size(max = 30) List<@NotNull Long> after) {
    }

    record Variation(@NotBlank @Size(max = 300) String description, @NotNull BigDecimal amount, @PositiveOrZero BigDecimal cost, Integer days) {
    }

    record Diary(@NotNull LocalDate entryDate, @Size(max = 100) String weather, @PositiveOrZero Integer workers, @NotBlank @Size(max = 1000) String workDone,
                 @Size(max = 500) String delays, @Size(max = 500) String safety, @Size(max = 300) String visitors) {
    }

    private final JdbcClient jdbc;
    private final TransportLists lists;
    private final StorageService storage;
    private final LogService logs;

    ConstructionController(JdbcClient jdbc, TransportLists lists, StorageService storage, LogService logs) {
        this.jdbc = jdbc;
        this.lists = lists;
        this.storage = storage;
        this.logs = logs;
    }

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('CON.PROJECT.VIEW', 'CON.SITE.VIEW', 'CON.CLAIM.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> types = lists.options("CON_PROJECT_TYPE");
        List<Map<String, Object>> trades = lists.options("CON_TRADE");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("types", types);
        out.put("trades", trades);
        out.put("clients", named("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name"));
        out.put("suppliers", named("select id, name from party where company_id = ? and tenant_id = ? and kind = 'SUPPLIER' and active and not is_deleted order by name"));
        out.put("products", named("select id, name from product where company_id = ? and tenant_id = ? and active and track_stock and not is_deleted order by name"));
        out.put("workers", jdbc.sql("select id, name, hour_rate hourRate from con_worker where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("accounts", named("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active and code like '11%' order by code"));
        out.put("taxes", named("select id, concat(code, ' ', rate, '%') name from tax_code where company_id = ? and tenant_id = ? and active order by code"));
        out.put("projects", jdbc.sql("select p.id, concat(p.code, ' ', p.name) name, p.status from project p join con_job j on j.project_id = p.id where p.company_id = ? and p.tenant_id = ? order by p.code")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        return out;
    }

    private List<Map<String, Object>> named(String sql) {
        RequestContext c = RequestContext.get();
        return jdbc.sql(sql).params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    // ---- the jobs and their figures

    @GetMapping
    @PreAuthorize("hasAuthority('CON.PROJECT.VIEW')")
    List<Map<String, Object>> jobs() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Long id : jdbc.sql("select p.id from project p join con_job j on j.project_id = p.id where p.company_id = ? and p.tenant_id = ? order by field(p.status, 'ACTIVE', 'PLANNED', 'ON_HOLD', 'DONE', 'CANCELLED'), p.code")
                .params(c.companyId(), c.tenantId()).query(Long.class).list()) {
            out.add(figures(id));
        }
        return out;
    }

    /** One job's header and money. Spending is what has reached the books against its cost centre. */
    Map<String, Object> figures(long id) {
        Map<String, Object> job = new LinkedHashMap<>(job(id));
        long centre = ((Number) job.get("costCentreId")).longValue();
        BigDecimal budget = one("select coalesce(sum(quantity * cost_rate), 0) from con_boq where project_id = ?", id)
                .add(one("select coalesce(sum(cost), 0) from con_variation where project_id = ? and status = 'APPROVED'", id));
        BigDecimal boq = one("select coalesce(sum(quantity * rate), 0) from con_boq where project_id = ?", id);
        BigDecimal variations = one("select coalesce(sum(amount), 0) from con_variation where project_id = ? and status = 'APPROVED'", id);
        BigDecimal contract = (BigDecimal) job.get("contractValue");
        if (contract.signum() == 0) {
            contract = boq;
        }
        BigDecimal spent = one("select coalesce(sum(l.base_debit - l.base_credit), 0) from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id "
                + "where l.cost_centre_id = ? and j.status in ('POSTED', 'REVERSED') and a.account_type = 'EXPENSE'", centre);
        BigDecimal certified = one("select coalesce(sum(this_claim), 0) from con_claim where project_id = ? and kind = 'PROGRESS'", id);
        BigDecimal workDone = one("select coalesce(sum(quantity * rate * percent_done / 100), 0) from con_boq where project_id = ?", id);
        BigDecimal progress = boq.signum() == 0 ? BigDecimal.ZERO : workDone.multiply(BigDecimal.valueOf(100)).divide(boq, 1, RoundingMode.HALF_UP);
        BigDecimal revised = contract.add(variations);
        job.put("boqValue", boq);
        job.put("variations", variations);
        job.put("revisedContract", revised);
        job.put("budget", budget);
        job.put("spent", spent);
        job.put("certified", certified);
        job.put("progress", progress);
        job.put("expectedMargin", revised.subtract(budget));
        // spending ahead of the work done is the first sign of trouble
        BigDecimal earnedBudget = budget.multiply(progress).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
        job.put("health", budget.signum() == 0 || spent.signum() == 0 ? "OK" : spent.compareTo(budget) > 0 ? "OVER" : spent.compareTo(earnedBudget.multiply(new BigDecimal("1.1"))) > 0 ? "WATCH" : "OK");
        LocalDate end = job.get("endDate") == null ? null : LocalDate.parse((String) job.get("endDate"));
        job.put("late", end != null && end.isBefore(LocalDate.now()) && "ACTIVE".equals(job.get("status")));
        return job;
    }

    private Map<String, Object> job(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select p.id, p.code, p.name, p.party_id clientId, cu.name client, p.cost_centre_id costCentreId, p.status, cast(p.start_date as char) startDate,
                          cast(p.end_date as char) endDate, p.contract_value contractValue, j.type_code typeCode, coalesce(l.name, j.type_code) type, j.site, j.manager,
                          j.retention_pct retentionPct, j.retention_held retentionHeld
                        from project p join con_job j on j.project_id = p.id left join party cu on cu.id = p.party_id
                          left join transport_list l on l.company_id = p.company_id and l.list_key = 'CON_PROJECT_TYPE' and l.code = j.type_code
                        where p.id = ? and p.company_id = ? and p.tenant_id = ?""").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst()
                .orElseThrow(ApiException::notFound);
    }

    private BigDecimal one(String sql, long id) {
        return jdbc.sql(sql).param(id).query(BigDecimal.class).single();
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('CON.PROJECT.VIEW')")
    Map<String, Object> detail(@PathVariable long id) {
        Map<String, Object> job = figures(id);
        long centre = ((Number) job.get("costCentreId")).longValue();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("job", job);
        out.put("boq", jdbc.sql("select id, section, description, unit, quantity, rate, cost_rate costRate, category, percent_done percentDone from con_boq where project_id = ? order by coalesce(section, ''), id").param(id).query().listOfRows());
        out.put("tasks", jdbc.sql("select id, name, cast(start_on as char) startOn, cast(end_on as char) endOn, progress, responsible from con_task where project_id = ? order by start_on, id").param(id).query().listOfRows());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> tasks = (List<Map<String, Object>>) out.get("tasks");
        Map<Long, Set<Long>> waits = links(id);
        Set<Long> tight = critical(id);
        tasks.forEach(t -> {
            long task = ((Number) t.get("id")).longValue();
            t.put("after", waits.getOrDefault(task, Set.of()));
            t.put("critical", tight.contains(task) && !waits.isEmpty());
        });
        out.put("variations", jdbc.sql("select id, number, description, amount, cost, days, status from con_variation where project_id = ? order by number").param(id).query().listOfRows());
        out.put("claims", jdbc.sql("""
                        select k.id, k.number, cast(k.claim_date as char) claimDate, k.kind, k.work_to_date workToDate, k.this_claim thisClaim, k.retention, k.invoice_id invoiceId, d.document_number invoice, d.status,
                          d.total - d.settled owing from con_claim k left join trade_document d on d.id = k.invoice_id where k.project_id = ? order by k.number""").param(id).query().listOfRows());
        out.put("issues", jdbc.sql("select id, kind, cast(issued_on as char) issuedOn, description, quantity, amount from con_issue where project_id = ? order by id desc").param(id).query().listOfRows());
        out.put("subs", jdbc.sql("select s.id, p.name supplier, s.scope, s.amount, s.retention_pct retentionPct, s.claimed, s.retention_held retentionHeld from con_sub s join party p on p.id = s.supplier_id where s.project_id = ? order by s.id").param(id).query().listOfRows());
        out.put("diary", jdbc.sql("select id, cast(entry_date as char) entryDate, weather, workers, work_done workDone, delays, safety, visitors, written_by writtenBy from con_diary where project_id = ? order by entry_date desc, id desc limit 100").param(id).query().listOfRows());
        out.put("files", jdbc.sql("select id, kind, file_name fileName, note from con_file where project_id = ? order by id").param(id).query().listOfRows());
        out.put("labour", jdbc.sql("select w.name, sum(t.hours) hours, sum(t.overtime) overtime, sum(t.cost) cost from con_time t join con_worker w on w.id = t.worker_id where t.project_id = ? and t.status = 'APPROVED' group by w.id, w.name order by w.name").param(id).query().listOfRows());
        // what was budgeted against what the books say was spent, by kind of cost
        Map<String, BigDecimal> budget = new HashMap<>(), actual = new HashMap<>();
        jdbc.sql("select category, sum(quantity * cost_rate) from con_boq where project_id = ? group by category").param(id).query((rs, n) -> budget.put(rs.getString(1), rs.getBigDecimal(2))).list();
        jdbc.sql("""
                        select case a.code when '5300' then 'LABOUR' when '5310' then 'MATERIAL' when '5320' then 'PLANT' when '5330' then 'SUBCONTRACT' else 'OTHER' end kind,
                          sum(l.base_debit - l.base_credit) from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id
                        where l.cost_centre_id = ? and j.status in ('POSTED', 'REVERSED') and a.account_type = 'EXPENSE' group by kind""")
                .param(centre).query((rs, n) -> actual.put(rs.getString(1), rs.getBigDecimal(2))).list();
        out.put("costs", List.of("MATERIAL", "LABOUR", "PLANT", "SUBCONTRACT", "OTHER").stream()
                .map(k -> Map.of("category", k, "budget", budget.getOrDefault(k, BigDecimal.ZERO), "actual", actual.getOrDefault(k, BigDecimal.ZERO))).toList());
        return out;
    }

    /** Every claim on every job: what has been certified, paid and is still owing. */
    @GetMapping("/claims")
    @PreAuthorize("hasAuthority('CON.CLAIM.VIEW')")
    List<Map<String, Object>> claims() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select k.id, p.id projectId, p.code, p.name, cu.name client, k.number, cast(k.claim_date as char) claimDate, k.kind, k.this_claim thisClaim, k.retention,
                          k.invoice_id invoiceId, d.document_number invoice, d.status, d.total, d.total - d.settled owing
                        from con_claim k join project p on p.id = k.project_id left join party cu on cu.id = p.party_id left join trade_document d on d.id = k.invoice_id
                        where p.company_id = ? and p.tenant_id = ? order by k.claim_date desc, k.id desc limit 500""").params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    // ---- creating and changing

    @PostMapping
    @PreAuthorize("hasAuthority('CON.PROJECT.CREATE')")
    Map<String, Object> create(@Valid @RequestBody Job r) {
        RequestContext c = RequestContext.get();
        check(r);
        String code = r.code().trim();
        try {
            jdbc.sql("insert into cost_centre (tenant_id, company_id, code, name) values (?, ?, ?, ?)").params(c.tenantId(), c.companyId(), code, cut(r.name(), 100)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That code is already used by a project or cost centre");
        }
        long centre = jdbc.sql("select id from cost_centre where company_id = ? and tenant_id = ? and code = ?").params(c.companyId(), c.tenantId(), code).query(Long.class).single();
        jdbc.sql("insert into project (tenant_id, company_id, code, name, party_id, cost_centre_id, status, start_date, end_date, contract_value, cost_budget) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), code, r.name().trim(), r.clientId(), centre, r.status() == null ? "PLANNED" : r.status(), r.startDate(), r.endDate(), zero(r.contractValue()))).update();
        long id = jdbc.sql("select id from project where company_id = ? and tenant_id = ? and code = ?").params(c.companyId(), c.tenantId(), code).query(Long.class).single();
        jdbc.sql("insert into con_job (project_id, tenant_id, company_id, type_code, site, manager, retention_pct, created_at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(id, c.tenantId(), c.companyId(), blank(r.typeCode()), r.site(), r.manager(), zero(r.retentionPct()))).update();
        logs.audit("CREATE", "ConstructionJob", code, null, r);
        return Map.of("id", id);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Job r) {
        job(id);
        check(r);
        jdbc.sql("update project set name = ?, party_id = ?, status = coalesce(?, status), start_date = ?, end_date = ?, contract_value = ? where id = ?")
                .params(Arrays.asList(r.name().trim(), r.clientId(), r.status(), r.startDate(), r.endDate(), zero(r.contractValue()), id)).update();
        jdbc.sql("update con_job set type_code = ?, site = ?, manager = ?, retention_pct = ? where project_id = ?")
                .params(Arrays.asList(blank(r.typeCode()), r.site(), r.manager(), zero(r.retentionPct()), id)).update();
        logs.audit("UPDATE", "ConstructionJob", id, null, r);
    }

    private void check(Job r) {
        RequestContext c = RequestContext.get();
        lists.require("CON_PROJECT_TYPE", r.typeCode());
        if (r.startDate() != null && r.endDate() != null && r.endDate().isBefore(r.startDate())) {
            throw ApiException.bad("The job cannot end before it starts");
        }
        if (r.clientId() != null && jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'").params(r.clientId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown client");
        }
    }

    @PostMapping("/{id}/boq")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    void addItem(@PathVariable long id, @Valid @RequestBody BoqItem r) {
        job(id);
        jdbc.sql("insert into con_boq (project_id, section, description, unit, quantity, rate, cost_rate, category) values (?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, blank(r.section()), r.description().trim(), r.unit(), r.quantity(), r.rate(), zero(r.costRate()), r.category())).update();
    }

    record Import(@NotEmpty @Size(max = 2000) List<@Valid @NotNull BoqItem> rows) {
    }

    /** Many items at once, read from a spreadsheet by the screen. All are added or none. */
    @PostMapping("/{id}/boq/import")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    Map<String, Object> importItems(@PathVariable long id, @Valid @RequestBody Import r) {
        job(id);
        r.rows().forEach(row -> addItem(id, row));
        logs.audit("IMPORT", "ConstructionBoq", id, null, Map.of("rows", r.rows().size()));
        return Map.of("added", r.rows().size());
    }

    @PostMapping("/{id}/boq/{item}/progress")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    void progress(@PathVariable long id, @PathVariable long item, @RequestParam @Min(0) @Max(100) BigDecimal percent) {
        job(id);
        if (percent.signum() < 0 || percent.compareTo(BigDecimal.valueOf(100)) > 0) {
            throw ApiException.bad("Progress is between 0 and 100");
        }
        jdbc.sql("update con_boq set percent_done = ? where id = ? and project_id = ?").params(percent, item, id).update();
    }

    @DeleteMapping("/{id}/boq/{item}")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    void deleteItem(@PathVariable long id, @PathVariable long item) {
        job(id);
        if (jdbc.sql("select count(*) from con_claim where project_id = ?").param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("Claims have been made: price changes go in as variations");
        }
        jdbc.sql("delete from con_boq where id = ? and project_id = ?").params(item, id).update();
    }

    @PostMapping("/{id}/tasks")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    void addTask(@PathVariable long id, @Valid @RequestBody TaskRow r) {
        job(id);
        if (r.endOn().isBefore(r.startOn())) {
            throw ApiException.bad("An activity cannot end before it starts");
        }
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("insert into con_task (project_id, name, start_on, end_on, progress, responsible) values (?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, r.name().trim(), r.startOn(), r.endOn(), r.progress() == null ? 0 : r.progress(), r.responsible())).update(key);
        link(id, key.getKey().longValue(), r.after());
        reschedule(id);
    }

    @PutMapping("/{id}/tasks/{task}")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    void editTask(@PathVariable long id, @PathVariable long task, @Valid @RequestBody TaskRow r) {
        job(id);
        if (r.endOn().isBefore(r.startOn())) {
            throw ApiException.bad("An activity cannot end before it starts");
        }
        if (jdbc.sql("update con_task set name = ?, start_on = ?, end_on = ?, progress = ?, responsible = ? where id = ? and project_id = ?")
                .params(Arrays.asList(r.name().trim(), r.startOn(), r.endOn(), r.progress() == null ? 0 : r.progress(), r.responsible(), task, id)).update() == 0) {
            throw ApiException.notFound();
        }
        link(id, task, r.after());
        reschedule(id);
    }

    /** Which activities must finish before this one starts. None given leaves the links as they were. */
    private void link(long project, long task, List<Long> after) {
        if (after == null) {
            return;
        }
        Map<Long, Set<Long>> links = links(project);
        links.put(task, new LinkedHashSet<>(after));
        Set<Long> known = new HashSet<>(jdbc.sql("select id from con_task where project_id = ?").param(project).query(Long.class).list());
        if (!known.containsAll(after)) {
            throw ApiException.bad("An activity can only follow others on the same job");
        }
        Deque<Long> next = new ArrayDeque<>(after);
        Set<Long> seen = new HashSet<>();
        while (!next.isEmpty()) {
            long t = next.pop();
            if (t == task) {
                throw ApiException.bad("That would make activities wait for each other");
            }
            if (seen.add(t)) {
                next.addAll(links.getOrDefault(t, Set.of()));
            }
        }
        jdbc.sql("delete from con_task_link where task_id = ?").param(task).update();
        for (Long a : links.get(task)) {
            jdbc.sql("insert into con_task_link (task_id, after_task_id) values (?, ?)").params(task, a).update();
        }
    }

    private Map<Long, Set<Long>> links(long project) {
        Map<Long, Set<Long>> links = new HashMap<>();
        jdbc.sql("select l.task_id, l.after_task_id from con_task_link l join con_task t on t.id = l.task_id where t.project_id = ?").param(project)
                .query((rs, n) -> links.computeIfAbsent(rs.getLong(1), k -> new LinkedHashSet<>()).add(rs.getLong(2))).list();
        return links;
    }

    private static final class Activity {
        long id;
        LocalDate start;
        LocalDate end;
        LocalDate latest;
    }

    private Map<Long, Activity> activities(long project) {
        Map<Long, Activity> all = new LinkedHashMap<>();
        jdbc.sql("select id, start_on, end_on from con_task where project_id = ?").param(project).query((rs, n) -> {
            Activity a = new Activity();
            a.id = rs.getLong(1);
            a.start = rs.getDate(2).toLocalDate();
            a.end = rs.getDate(3).toLocalDate();
            all.put(a.id, a);
            return a;
        }).list();
        return all;
    }

    /** Each activity after the ones it waits for. */
    private static List<Activity> inOrder(Map<Long, Activity> all, Map<Long, Set<Long>> links) {
        List<Activity> order = new ArrayList<>();
        Set<Long> placed = new HashSet<>();
        while (order.size() < all.size()) {
            int before = order.size();
            for (Activity a : all.values()) {
                if (!placed.contains(a.id) && placed.containsAll(links.getOrDefault(a.id, Set.of()))) {
                    order.add(a);
                    placed.add(a.id);
                }
            }
            if (order.size() == before) {
                break;
            }
        }
        return order;
    }

    /** Pushes activities later when what they wait for now finishes later; their length stays the same. */
    private void reschedule(long project) {
        Map<Long, Activity> all = activities(project);
        Map<Long, Set<Long>> links = links(project);
        for (Activity a : inOrder(all, links)) {
            LocalDate earliest = links.getOrDefault(a.id, Set.of()).stream().map(p -> all.get(p).end.plusDays(1)).max(LocalDate::compareTo).orElse(null);
            if (earliest != null && a.start.isBefore(earliest)) {
                long by = java.time.temporal.ChronoUnit.DAYS.between(a.start, earliest);
                a.start = a.start.plusDays(by);
                a.end = a.end.plusDays(by);
                jdbc.sql("update con_task set start_on = ?, end_on = ? where id = ?").params(a.start, a.end, a.id).update();
            }
        }
    }

    /** The activities that cannot slip a day without the whole programme finishing later. */
    private Set<Long> critical(long project) {
        Map<Long, Activity> all = activities(project);
        Map<Long, Set<Long>> links = links(project);
        LocalDate finish = all.values().stream().map(a -> a.end).max(LocalDate::compareTo).orElse(null);
        List<Activity> order = inOrder(all, links);
        Collections.reverse(order);
        all.values().forEach(a -> a.latest = finish);
        Set<Long> critical = new HashSet<>();
        for (Activity a : order) {
            if (!a.latest.isAfter(a.end)) {
                critical.add(a.id);
            }
            LocalDate latestStart = a.latest.minusDays(java.time.temporal.ChronoUnit.DAYS.between(a.start, a.end));
            for (Long p : links.getOrDefault(a.id, Set.of())) {
                Activity before = all.get(p);
                if (latestStart.minusDays(1).isBefore(before.latest)) {
                    before.latest = latestStart.minusDays(1);
                }
            }
        }
        return critical;
    }

    @PostMapping("/{id}/variations")
    @PreAuthorize("hasAuthority('CON.PROJECT.EDIT')")
    void addVariation(@PathVariable long id, @Valid @RequestBody Variation r) {
        job(id);
        int number = jdbc.sql("select coalesce(max(number), 0) + 1 from con_variation where project_id = ?").param(id).query(Integer.class).single();
        jdbc.sql("insert into con_variation (project_id, number, description, amount, cost, days, status) values (?, ?, ?, ?, ?, ?, 'PROPOSED')")
                .params(id, number, r.description().trim(), r.amount(), zero(r.cost()), r.days() == null ? 0 : r.days()).update();
    }

    @PostMapping("/{id}/variations/{variation}/{decision}")
    @PreAuthorize("hasAuthority('CON.CLAIM.CREATE')")
    void decide(@PathVariable long id, @PathVariable long variation, @PathVariable @Pattern(regexp = "approve|reject") String decision) {
        job(id);
        Map<String, Object> v = jdbc.sql("select days from con_variation where id = ? and project_id = ? and status = 'PROPOSED'").params(variation, id).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> ApiException.bad("Already decided"));
        boolean yes = decision.equals("approve");
        jdbc.sql("update con_variation set status = ?, decided_by = ? where id = ?").params(yes ? "APPROVED" : "REJECTED", RequestContext.get().actor(), variation).update();
        if (yes && ((Number) v.get("days")).intValue() != 0) {
            jdbc.sql("update project set end_date = date_add(end_date, interval ? day) where id = ? and end_date is not null").params(v.get("days"), id).update();
        }
        logs.audit(yes ? "APPROVE" : "REJECT", "Variation", variation, null, null);
    }

    @PostMapping("/{id}/diary")
    @PreAuthorize("hasAuthority('CON.SITE.CREATE')")
    void diary(@PathVariable long id, @Valid @RequestBody Diary r) {
        job(id);
        jdbc.sql("insert into con_diary (project_id, entry_date, weather, workers, work_done, delays, safety, visitors, written_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(id, r.entryDate(), r.weather(), r.workers(), r.workDone().trim(), r.delays(), r.safety(), r.visitors(), RequestContext.get().actor())).update();
    }

    // ---- drawings, permits and photos

    @PostMapping(value = "/{id}/files", consumes = "multipart/form-data")
    @PreAuthorize("hasAuthority('CON.SITE.CREATE')")
    void upload(@PathVariable long id, @RequestParam MultipartFile file, @RequestParam String kind, @RequestParam(required = false) String note) throws IOException {
        RequestContext c = RequestContext.get();
        job(id);
        if (!kind.matches("DRAWING|CONTRACT|PERMIT|PHOTO|OTHER")) {
            throw ApiException.bad("Say what the file is");
        }
        StorageService.Stored s = storage.save(file.getOriginalFilename(), file.getBytes(), "CONSTRUCT", "PROJECT", id);
        jdbc.sql("insert into con_file (tenant_id, company_id, project_id, kind, file_id, file_name, note, uploaded_by, uploaded_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), id, kind, s.id(), s.fileName(), note == null ? null : cut(note, 200), c.actor())).update();
    }

    @GetMapping("/files/{fileId}/download")
    @PreAuthorize("hasAuthority('CON.PROJECT.VIEW')")
    ResponseEntity<InputStreamResource> download(@PathVariable long fileId) {
        RequestContext c = RequestContext.get();
        long stored = jdbc.sql("select file_id from con_file where id = ? and company_id = ? and tenant_id = ?").params(fileId, c.companyId(), c.tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        StorageService.Download d = storage.openAny(stored);
        return ResponseEntity.ok().header("Content-Type", d.contentType()).header("Content-Length", String.valueOf(d.size()))
                .header("Content-Disposition", ContentDisposition.attachment().filename(d.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").body(new InputStreamResource(d.content()));
    }

    // ---- site workers

    record Worker(@NotBlank @Size(max = 150) String name, @Size(max = 40) String tradeCode, @Size(max = 40) String phone, @Size(max = 40) String idNumber,
                  @NotNull @PositiveOrZero BigDecimal hourRate, @PositiveOrZero BigDecimal overtimeRate, Boolean active,
                  Boolean deductStatutory, @Size(max = 40) String nssaNumber) {
    }

    @GetMapping("/workers")
    @PreAuthorize("hasAuthority('CON.WORKER.VIEW')")
    PageResult<Map<String, Object>> workers(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        lists.seed("CON_TRADE");
        return Listing.inMemory(jdbc.sql("""
                        select w.id, w.name, w.trade_code tradeCode, coalesce(l.name, w.trade_code) trade, w.phone, w.id_number idNumber, w.hour_rate hourRate, w.overtime_rate overtimeRate, w.active, w.deduct_statutory deductStatutory, w.nssa_number nssaNumber
                        from con_worker w left join transport_list l on l.company_id = w.company_id and l.list_key = 'CON_TRADE' and l.code = w.trade_code
                        where w.company_id = ? and w.tenant_id = ? order by w.name""").params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> r.get("name") + " " + r.get("trade"));
    }

    @GetMapping("/workers/options")
    @PreAuthorize("hasAuthority('CON.WORKER.VIEW')")
    Map<String, Object> workerOptions() {
        return Map.of("trades", lists.options("CON_TRADE"));
    }

    @PostMapping("/workers")
    @PreAuthorize("hasAuthority('CON.WORKER.CREATE')")
    void addWorker(@Valid @RequestBody Worker r) {
        RequestContext c = RequestContext.get();
        lists.require("CON_TRADE", r.tradeCode());
        jdbc.sql("insert into con_worker (tenant_id, company_id, name, trade_code, phone, id_number, hour_rate, overtime_rate, active, deduct_statutory, nssa_number) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), blank(r.tradeCode()), r.phone(), r.idNumber(), r.hourRate(),
                        r.overtimeRate() == null ? r.hourRate().multiply(new BigDecimal("1.5")) : r.overtimeRate(), !Boolean.FALSE.equals(r.active()), !Boolean.FALSE.equals(r.deductStatutory()), blank(r.nssaNumber()))).update();
    }

    @PutMapping("/workers/{id}")
    @PreAuthorize("hasAuthority('CON.WORKER.EDIT')")
    void editWorker(@PathVariable long id, @Valid @RequestBody Worker r) {
        RequestContext c = RequestContext.get();
        lists.require("CON_TRADE", r.tradeCode());
        if (jdbc.sql("update con_worker set name = ?, trade_code = ?, phone = ?, id_number = ?, hour_rate = ?, overtime_rate = ?, active = ?, deduct_statutory = ?, nssa_number = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), blank(r.tradeCode()), r.phone(), r.idNumber(), r.hourRate(),
                        r.overtimeRate() == null ? r.hourRate().multiply(new BigDecimal("1.5")) : r.overtimeRate(), !Boolean.FALSE.equals(r.active()), !Boolean.FALSE.equals(r.deductStatutory()), blank(r.nssaNumber()), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
    }

    private static BigDecimal zero(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String cut(String s, int max) {
        return s.length() > max ? s.substring(0, max) : s;
    }
}
