package com.telaccount.accounting.inventory;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.*;

/**
 * Machines and benches, and when each production order will be on them. An order takes the first free hours from the
 * date asked for, up to the work centre's hours a day.
 */
@RestController
@RequestMapping("/api/manufacturing")
@Transactional
class ScheduleController {
    record Centre(@NotBlank @Size(max = 100) String name, @NotNull @Positive @Max(24) BigDecimal hoursPerDay, boolean weekends, Boolean active,
                  @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal costPerHour) {
    }

    record Rate(@NotNull @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal costPerHour) {
    }

    record Reschedule(@NotNull LocalDate date) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    ScheduleController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping("/schedule")
    @PreAuthorize("hasAnyAuthority('MFG.SCHEDULE.VIEW', 'MFG.BOM.VIEW')")
    Map<String, Object> schedule(@RequestParam(required = false) LocalDate from) {
        RequestContext c = RequestContext.get();
        LocalDate start = from == null ? LocalDate.now() : from;
        List<Map<String, Object>> centres = jdbc.sql("select id, name, hours_per_day hoursPerDay, weekends, active, cost_per_hour costPerHour from mfg_work_centre where company_id = ? and tenant_id = ? order by name")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
        List<Map<String, Object>> orders = jdbc.sql("""
                        select o.id, o.order_number number, o.work_centre_id workCentreId, o.hours, cast(o.scheduled_start as char) start, cast(o.scheduled_end as char) end,
                          o.status, p.name product, o.quantity
                        from mfg_order o join mfg_bom b on b.id = o.bom_id join product p on p.id = b.product_id
                        where o.company_id = ? and o.tenant_id = ? and o.status in ('PLANNED', 'IN_PROGRESS') and o.work_centre_id is not null
                        order by o.scheduled_start, o.id""").params(c.companyId(), c.tenantId()).query().listOfRows();
        Map<Long, Map<LocalDate, BigDecimal>> load = new HashMap<>();
        centres.forEach(centre -> {
            long id = ((Number) centre.get("id")).longValue();
            load.put(id, load(id, 0));
        });
        List<Map<String, Object>> days = new ArrayList<>();
        for (int i = 0; i < 21; i++) {
            LocalDate day = start.plusDays(i);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("date", day.toString());
            load.forEach((id, byDay) -> row.put("c" + id, byDay.getOrDefault(day, BigDecimal.ZERO)));
            days.add(row);
        }
        return Map.of("centres", centres, "orders", orders, "days", days);
    }

    @PostMapping("/work-centres")
    @PreAuthorize("hasAuthority('MFG.SCHEDULE.EDIT')")
    void create(@Valid @RequestBody Centre r) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into mfg_work_centre (tenant_id, company_id, name, hours_per_day, weekends, cost_per_hour) values (?, ?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), r.name().trim(), r.hoursPerDay(), r.weekends(), r.costPerHour() == null ? BigDecimal.ZERO : r.costPerHour()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a work centre with that name");
        }
        logs.audit("CREATE", "WorkCentre", r.name(), null, r);
    }

    /** What an hour on this machine or line costs in labour and overheads. It applies to orders completed from now on. */
    @PutMapping("/work-centres/{id}/rate")
    @PreAuthorize("hasAuthority('MFG.SCHEDULE.EDIT')")
    void rate(@PathVariable long id, @Valid @RequestBody Rate r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update mfg_work_centre set cost_per_hour = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(r.costPerHour(), id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "WorkCentre", id, null, r);
    }

    @PostMapping("/orders/{id}/schedule")
    @PreAuthorize("hasAuthority('MFG.SCHEDULE.EDIT')")
    void reschedule(@PathVariable long id, @Valid @RequestBody Reschedule r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from mfg_order where id = ? and company_id = ? and tenant_id = ? and status in ('PLANNED', 'IN_PROGRESS')")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Only a planned or started order can be moved");
        }
        place(id, r.date());
    }

    /** Hours already booked on a work centre, day by day, spread the same way they were placed. */
    private Map<LocalDate, BigDecimal> load(long centre, long except) {
        record Booked(BigDecimal hours, LocalDate scheduledStart, BigDecimal hoursPerDay, boolean weekends) {
        }
        Map<LocalDate, BigDecimal> out = new HashMap<>();
        jdbc.sql("""
                        select o.hours, o.scheduled_start, w.hours_per_day, w.weekends from mfg_order o join mfg_work_centre w on w.id = o.work_centre_id
                        where o.work_centre_id = ? and o.id <> ? and o.status in ('PLANNED', 'IN_PROGRESS') and o.scheduled_start is not null
                        order by o.scheduled_start, o.id""")
                .params(centre, except).query(Booked.class).list()
                .forEach(b -> fill(out, b.scheduledStart(), b.hours(), b.hoursPerDay(), b.weekends()));
        return out;
    }

    /** Books the hours into free time from a date; returns the first and last day used. */
    private static LocalDate[] fill(Map<LocalDate, BigDecimal> load, LocalDate from, BigDecimal hours, BigDecimal perDay, boolean weekends) {
        BigDecimal left = hours;
        LocalDate first = null, last = from;
        for (LocalDate day = from; left.signum() > 0 && day.isBefore(from.plusYears(3)); day = day.plusDays(1)) {
            if (!weekends && (day.getDayOfWeek() == DayOfWeek.SATURDAY || day.getDayOfWeek() == DayOfWeek.SUNDAY)) {
                continue;
            }
            BigDecimal free = perDay.subtract(load.getOrDefault(day, BigDecimal.ZERO));
            if (free.signum() <= 0) {
                continue;
            }
            BigDecimal taken = free.min(left);
            load.merge(day, taken, BigDecimal::add);
            left = left.subtract(taken);
            first = first == null ? day : first;
            last = day;
        }
        return new LocalDate[]{first == null ? from : first, last};
    }

    /** Gives an order its dates. Does nothing for a recipe with no work centre. */
    void place(long order, LocalDate wanted) {
        record Order(Long workCentreId, BigDecimal hours) {
        }
        Order o = jdbc.sql("select work_centre_id, hours from mfg_order where id = ?").param(order).query(Order.class).single();
        if (o.workCentreId() == null || o.hours().signum() == 0) {
            return;
        }
        record Capacity(BigDecimal hoursPerDay, boolean weekends) {
        }
        Capacity w = jdbc.sql("select hours_per_day, weekends from mfg_work_centre where id = ? for update").param(o.workCentreId()).query(Capacity.class).single();
        LocalDate[] span = fill(load(o.workCentreId(), order), wanted, o.hours(), w.hoursPerDay(), w.weekends());
        jdbc.sql("update mfg_order set scheduled_start = ?, scheduled_end = ? where id = ?").params(span[0], span[1], order).update();
    }
}
