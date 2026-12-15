package com.telaccount.accounting.fleet;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Looking after the vehicles: the maintenance plan of each one (what must be done and how often, and what is due now), the tyres on it and how far they have
 * run, and the checks a driver makes before leaving. Services entered under Services & Repairs restart the plan for that kind of work by themselves.
 */
@RestController
@RequestMapping("/api/fleet")
@Transactional
class FleetCareController {
    static final int SOON_KM = 500;
    static final int SOON_DAYS = 14;

    record ScheduleRow(long id, long vehicleId, String vehicle, String kind, String kindName, String description, BigDecimal everyKm, Integer everyDays, BigDecimal lastKm, String lastOn,
                       BigDecimal nextKm, String nextOn, BigDecimal kmLeft, Long daysLeft, String state, boolean active) {
    }

    record ScheduleRequest(@NotNull Long vehicleId, @NotBlank @Size(max = 40) String kind, @Size(max = 150) String description, @Positive @Digits(integer = 8, fraction = 1) BigDecimal everyKm,
                           @Positive @Max(3650) Integer everyDays, @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal lastKm, LocalDate lastOn, Boolean active) {
    }

    record Copy(@NotNull Long fromVehicleId, @NotNull Long toVehicleId) {
    }

    record TyreRow(long id, long vehicleId, String vehicle, String position, String positionName, String serial, String brand, String size, BigDecimal cost, String currencyCode, String fittedOn,
                   BigDecimal fittedKm, String status, String removedOn, BigDecimal removedKm, String removalReason, BigDecimal kmRun) {
    }

    record TyreRequest(@NotNull Long vehicleId, @Size(max = 40) String position, @Size(max = 60) String serial, @Size(max = 60) String brand, @Size(max = 30) String size,
                       @PositiveOrZero @Digits(integer = 12, fraction = 2) BigDecimal cost, String currencyCode, @NotNull LocalDate fittedOn, @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal fittedKm,
                       @Pattern(regexp = "FITTED|REMOVED") String status, LocalDate removedOn, @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal removedKm, @Size(max = 120) String removalReason) {
    }

    record Check(@NotBlank @Size(max = 40) String code, @NotNull Boolean ok, @Size(max = 200) String note) {
    }

    record InspectionRequest(@NotNull Long vehicleId, Long driverId, @NotNull LocalDate inspectedOn, @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal odometer,
                             @Size(max = 500) String notes, @NotEmpty @Size(max = 60) List<@Valid Check> checks) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TransportLists lists;

    FleetCareController(JdbcClient jdbc, LogService logs, TransportLists lists) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.lists = lists;
    }

    // ---- the maintenance plan

    @GetMapping("/schedules")
    @PreAuthorize("hasAuthority('FLT.SCHEDULE.VIEW')")
    PageResult<ScheduleRow> schedules(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<ScheduleRow> rows = scheduleRows(c, null);
        String state = params.get("state");
        if (state != null && !state.isBlank()) {
            rows = rows.stream().filter(r -> r.state().equals(state)).toList();
        }
        return Listing.inMemory(rows, params, r -> r.vehicle() + " " + r.kindName() + " " + (r.description() == null ? "" : r.description()));
    }

    /** All the plan lines worked out against each vehicle's reading today: what is next and how far or how long away. */
    List<ScheduleRow> scheduleRows(RequestContext c, Long vehicleId) {
        List<Map<String, Object>> raw = jdbc.sql("""
                select s.id, s.vehicle_id, concat(v.code, ' ', v.reg_number) vehicle, s.kind, coalesce(k.name, s.kind) kind_name, s.description, s.every_km, s.every_days, s.last_km, s.last_on, s.active, v.odometer
                from fleet_schedule s join fleet_vehicle v on v.id = s.vehicle_id left join transport_list k on k.company_id = s.company_id and k.list_key = 'SERVICE_KIND' and k.code = s.kind
                where s.company_id = ? and s.tenant_id = ? and (? is null or s.vehicle_id = ?) order by v.code, k.name""").params(c.companyId(), c.tenantId(), vehicleId, vehicleId).query().listOfRows();
        List<ScheduleRow> out = new ArrayList<>();
        LocalDate today = LocalDate.now();
        for (Map<String, Object> m : raw) {
            BigDecimal everyKm = (BigDecimal) m.get("every_km"), lastKm = (BigDecimal) m.get("last_km"), odometer = (BigDecimal) m.get("odometer");
            Integer everyDays = m.get("every_days") == null ? null : ((Number) m.get("every_days")).intValue();
            LocalDate lastOn = m.get("last_on") == null ? null : ((java.sql.Date) m.get("last_on")).toLocalDate();
            BigDecimal nextKm = everyKm != null && lastKm != null ? lastKm.add(everyKm) : null, kmLeft = nextKm == null ? null : nextKm.subtract(odometer);
            LocalDate nextOn = everyDays != null && lastOn != null ? lastOn.plusDays(everyDays) : null;
            Long daysLeft = nextOn == null ? null : ChronoUnit.DAYS.between(today, nextOn);
            String state = state(kmLeft, daysLeft);
            out.add(new ScheduleRow(((Number) m.get("id")).longValue(), ((Number) m.get("vehicle_id")).longValue(), (String) m.get("vehicle"), (String) m.get("kind"), (String) m.get("kind_name"), (String) m.get("description"),
                    everyKm, everyDays, lastKm, lastOn == null ? null : lastOn.toString(), nextKm, nextOn == null ? null : nextOn.toString(), kmLeft, daysLeft, state, Boolean.TRUE.equals(flag(m.get("active")))));
        }
        return out;
    }

    /** OVERDUE when a limit has passed, DUE_SOON within 500 km or 14 days of it, NO_HISTORY when there is nothing yet to measure from. */
    static String state(BigDecimal kmLeft, Long daysLeft) {
        if (kmLeft == null && daysLeft == null) {
            return "NO_HISTORY";
        }
        if ((kmLeft != null && kmLeft.signum() < 0) || (daysLeft != null && daysLeft < 0)) {
            return "OVERDUE";
        }
        if ((kmLeft != null && kmLeft.compareTo(BigDecimal.valueOf(SOON_KM)) <= 0) || (daysLeft != null && daysLeft <= SOON_DAYS)) {
            return "DUE_SOON";
        }
        return "OK";
    }

    @PostMapping("/schedules")
    @PreAuthorize("hasAuthority('FLT.SCHEDULE.CREATE')")
    void addSchedule(@Valid @RequestBody ScheduleRequest r) {
        RequestContext c = RequestContext.get();
        checkSchedule(r);
        try {
            jdbc.sql("insert into fleet_schedule (tenant_id, company_id, vehicle_id, kind, description, every_km, every_days, last_km, last_on, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), r.vehicleId(), r.kind(), r.description(), r.everyKm(), r.everyDays(), r.lastKm(), r.lastOn(), !Boolean.FALSE.equals(r.active()))).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("This vehicle already has a plan line for that kind of work: edit it instead");
        }
        logs.audit("CREATE", "FleetSchedule", r.vehicleId(), null, r);
    }

    @PutMapping("/schedules/{id}")
    @PreAuthorize("hasAuthority('FLT.SCHEDULE.EDIT')")
    void updateSchedule(@PathVariable long id, @Valid @RequestBody ScheduleRequest r) {
        RequestContext c = RequestContext.get();
        checkSchedule(r);
        try {
            int n = jdbc.sql("update fleet_schedule set vehicle_id = ?, kind = ?, description = ?, every_km = ?, every_days = ?, last_km = ?, last_on = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(Arrays.asList(r.vehicleId(), r.kind(), r.description(), r.everyKm(), r.everyDays(), r.lastKm(), r.lastOn(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update();
            if (n == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("This vehicle already has a plan line for that kind of work");
        }
        logs.audit("UPDATE", "FleetSchedule", id, null, r);
    }

    @DeleteMapping("/schedules/{id}")
    @PreAuthorize("hasAuthority('FLT.SCHEDULE.DELETE')")
    void deleteSchedule(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("delete from fleet_schedule where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("DELETE", "FleetSchedule", id, null, null);
    }

    /** Gives another vehicle the same plan, starting from its own reading today (lines it already has are left alone). */
    @PostMapping("/schedules/copy")
    @PreAuthorize("hasAuthority('FLT.SCHEDULE.CREATE')")
    Map<String, Object> copy(@Valid @RequestBody Copy r) {
        RequestContext c = RequestContext.get();
        vehicle(r.fromVehicleId());
        vehicle(r.toVehicleId());
        if (r.fromVehicleId().equals(r.toVehicleId())) {
            throw ApiException.bad("Choose a different vehicle to copy to");
        }
        int n = jdbc.sql("""
                insert ignore into fleet_schedule (tenant_id, company_id, vehicle_id, kind, description, every_km, every_days, last_km, last_on, active, created_at)
                select tenant_id, company_id, ?, kind, description, every_km, every_days, null, null, true, utc_timestamp(6) from fleet_schedule where vehicle_id = ? and company_id = ? and tenant_id = ?""")
                .params(r.toVehicleId(), r.fromVehicleId(), c.companyId(), c.tenantId()).update();
        return Map.of("copied", n);
    }

    private void checkSchedule(ScheduleRequest r) {
        vehicle(r.vehicleId());
        lists.require("SERVICE_KIND", r.kind());
        if (r.everyKm() == null && r.everyDays() == null) {
            throw ApiException.bad("Say how often: every so many kilometres, every so many days, or both");
        }
    }

    // ---- tyres

    @GetMapping("/tyres")
    @PreAuthorize("hasAuthority('FLT.TYRE.VIEW')")
    PageResult<TyreRow> tyres(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<TyreRow> rows = jdbc.sql("""
                select t.id, t.vehicle_id vehicleId, concat(v.code, ' ', v.reg_number) vehicle, t.position, coalesce(p.name, t.position) positionName, t.serial, t.brand, t.size, t.cost, t.currency_code currencyCode,
                  cast(t.fitted_on as char) fittedOn, t.fitted_km fittedKm, t.status, cast(t.removed_on as char) removedOn, t.removed_km removedKm, t.removal_reason removalReason,
                  (case when t.status = 'REMOVED' then coalesce(t.removed_km, t.fitted_km) else v.odometer end) - t.fitted_km kmRun
                from fleet_tyre t join fleet_vehicle v on v.id = t.vehicle_id left join transport_list p on p.company_id = t.company_id and p.list_key = 'TYRE_POSITION' and p.code = t.position
                where t.company_id = ? and t.tenant_id = ? order by t.status, v.code, t.fitted_on desc""").params(c.companyId(), c.tenantId()).query(TyreRow.class).list();
        String status = params.get("status");
        if (status != null && !status.isBlank()) {
            rows = rows.stream().filter(r -> r.status().equals(status)).toList();
        }
        return Listing.inMemory(rows, params, r -> r.vehicle() + " " + (r.serial() == null ? "" : r.serial()) + " " + (r.brand() == null ? "" : r.brand()) + " " + (r.positionName() == null ? "" : r.positionName()));
    }

    @PostMapping("/tyres")
    @PreAuthorize("hasAuthority('FLT.TYRE.CREATE')")
    void addTyre(@Valid @RequestBody TyreRequest r) {
        RequestContext c = RequestContext.get();
        BigDecimal odometer = vehicle(r.vehicleId());
        lists.require("TYRE_POSITION", r.position());
        BigDecimal fittedKm = r.fittedKm() == null ? odometer : r.fittedKm();
        freePosition(r.vehicleId(), r.position(), 0);
        jdbc.sql("insert into fleet_tyre (tenant_id, company_id, vehicle_id, position, serial, brand, size, cost, currency_code, fitted_on, fitted_km, status, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'FITTED', utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.vehicleId(), r.position(), r.serial(), r.brand(), r.size(), r.cost(), r.currencyCode(), r.fittedOn(), fittedKm)).update();
        logs.audit("CREATE", "FleetTyre", r.vehicleId(), null, r);
    }

    @PutMapping("/tyres/{id}")
    @PreAuthorize("hasAuthority('FLT.TYRE.EDIT')")
    void updateTyre(@PathVariable long id, @Valid @RequestBody TyreRequest r) {
        RequestContext c = RequestContext.get();
        BigDecimal odometer = vehicle(r.vehicleId());
        lists.require("TYRE_POSITION", r.position());
        boolean removed = "REMOVED".equals(r.status());
        if (removed && r.removedOn() == null) {
            throw ApiException.bad("Say when the tyre was taken off");
        }
        if (removed && r.removedOn().isBefore(r.fittedOn())) {
            throw ApiException.bad("A tyre cannot come off before it was fitted");
        }
        if (!removed) {
            freePosition(r.vehicleId(), r.position(), id);
        }
        BigDecimal fittedKm = r.fittedKm() == null ? odometer : r.fittedKm();
        BigDecimal removedKm = removed ? (r.removedKm() == null ? odometer : r.removedKm()) : null;
        if (removed && removedKm.compareTo(fittedKm) < 0) {
            throw ApiException.bad("The tyre cannot come off at fewer kilometres than it went on at");
        }
        int n = jdbc.sql("""
                update fleet_tyre set vehicle_id = ?, position = ?, serial = ?, brand = ?, size = ?, cost = ?, currency_code = ?, fitted_on = ?, fitted_km = ?, status = ?, removed_on = ?, removed_km = ?, removal_reason = ?
                where id = ? and company_id = ? and tenant_id = ?""")
                .params(Arrays.asList(r.vehicleId(), r.position(), r.serial(), r.brand(), r.size(), r.cost(), r.currencyCode(), r.fittedOn(), fittedKm, removed ? "REMOVED" : "FITTED", removed ? r.removedOn() : null, removedKm,
                        removed ? r.removalReason() : null, id, c.companyId(), c.tenantId())).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "FleetTyre", id, null, r);
    }

    /** One tyre on a wheel position at a time (the spare and positions left empty are not checked). */
    private void freePosition(Long vehicleId, String position, long exceptId) {
        if (position == null || position.isBlank() || position.equals("SPARE")) {
            return;
        }
        long n = jdbc.sql("select count(*) from fleet_tyre where vehicle_id = ? and position = ? and status = 'FITTED' and id <> ?").params(vehicleId, position, exceptId).query(Long.class).single();
        if (n > 0) {
            throw ApiException.bad("There is already a tyre fitted on " + lists.name("TYRE_POSITION", position) + ": take it off first");
        }
    }

    // ---- inspections

    @GetMapping("/inspections")
    @PreAuthorize("hasAuthority('FLT.INSPECTION.VIEW')")
    PageResult<Map<String, Object>> inspections(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                select i.id, i.vehicle_id vehicleId, concat(v.code, ' ', v.reg_number) vehicle, d.name driver, cast(i.inspected_on as char) inspectedOn, i.odometer, i.result, i.notes, i.created_by createdBy,
                  (select count(*) from fleet_inspection_item x where x.inspection_id = i.id and not x.ok) failed,
                  (select group_concat(x.item_name separator ', ') from fleet_inspection_item x where x.inspection_id = i.id and not x.ok) failedItems
                from fleet_inspection i join fleet_vehicle v on v.id = i.vehicle_id left join fleet_driver d on d.id = i.driver_id
                where i.company_id = ? and i.tenant_id = ? order by i.inspected_on desc, i.id desc""").params(c.companyId(), c.tenantId()).query().listOfRows();
        String result = params.get("result");
        if (result != null && !result.isBlank()) {
            rows = rows.stream().filter(r -> result.equals(r.get("result"))).toList();
        }
        return Listing.inMemory(rows, params, r -> r.get("vehicle") + " " + r.get("driver") + " " + r.get("failedItems"));
    }

    @GetMapping("/inspections/{id}")
    @PreAuthorize("hasAuthority('FLT.INSPECTION.VIEW')")
    List<Map<String, Object>> inspection(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from fleet_inspection where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        return jdbc.sql("select item_code code, item_name name, ok, note from fleet_inspection_item where inspection_id = ? order by id").param(id).query().listOfRows();
    }

    /** A driver's check before leaving. The result is a pass only if every item is fine; each item that is not is kept with its note. */
    @PostMapping("/inspections")
    @PreAuthorize("hasAuthority('FLT.INSPECTION.CREATE')")
    Map<String, Object> inspect(@Valid @RequestBody InspectionRequest r) {
        RequestContext c = RequestContext.get();
        BigDecimal odometer = vehicle(r.vehicleId());
        if (r.driverId() != null && jdbc.sql("select count(*) from fleet_driver where id = ? and company_id = ? and tenant_id = ?").params(r.driverId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your drivers");
        }
        if (r.inspectedOn().isAfter(LocalDate.now().plusDays(1))) {
            throw ApiException.bad("The date cannot be in the future");
        }
        if (r.odometer() != null && r.odometer().compareTo(odometer) < 0) {
            throw ApiException.bad("The odometer reading is lower than the vehicle's last reading (" + odometer.stripTrailingZeros().toPlainString() + " km)");
        }
        boolean pass = r.checks().stream().allMatch(Check::ok);
        for (Check k : r.checks()) {
            if (!k.ok() && (k.note() == null || k.note().isBlank())) {
                throw ApiException.bad("Say what is wrong with \"" + lists.name("INSPECTION_ITEM", k.code()) + "\"");
            }
            lists.require("INSPECTION_ITEM", k.code());
        }
        jdbc.sql("insert into fleet_inspection (tenant_id, company_id, vehicle_id, driver_id, inspected_on, odometer, result, notes, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.vehicleId(), r.driverId(), r.inspectedOn(), r.odometer(), pass ? "PASS" : "FAIL", r.notes(), c.actor())).update();
        long id = jdbc.sql("select max(id) from fleet_inspection where vehicle_id = ? and company_id = ?").params(r.vehicleId(), c.companyId()).query(Long.class).single();
        for (Check k : r.checks()) {
            jdbc.sql("insert into fleet_inspection_item (inspection_id, item_code, item_name, ok, note) values (?, ?, ?, ?, ?)").params(id, k.code(), lists.name("INSPECTION_ITEM", k.code()), k.ok(), k.note()).update();
        }
        if (r.odometer() != null) {
            jdbc.sql("update fleet_vehicle set odometer = greatest(odometer, ?) where id = ?").params(r.odometer(), r.vehicleId()).update();
        }
        logs.audit("CREATE", "FleetInspection", id, null, Map.of("vehicle", r.vehicleId(), "result", pass ? "PASS" : "FAIL"));
        return Map.of("id", id, "result", pass ? "PASS" : "FAIL");
    }

    private BigDecimal vehicle(Long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select odometer from fleet_vehicle where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(BigDecimal.class).optional()
                .orElseThrow(() -> ApiException.bad("Choose one of your vehicles"));
    }

    private static Boolean flag(Object o) {
        return o == null ? null : o instanceof Boolean b ? b : ((Number) o).intValue() != 0;
    }
}
