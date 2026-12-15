package com.telaccount.accounting.logistics;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * A trip is one run of a vehicle and driver that carries several jobs (a groupage load, a delivery round, a long haul with drops on the way). Jobs are planned on the
 * trip while it is only planned; starting it checks the vehicle, the driver and the total load once and sends every job out; it is completed when each job has been
 * delivered or has failed. The driver's advance and the trip's expenses give the settlement: what the driver still owes or is owed.
 */
@RestController
@RequestMapping("/api/logistics/trips")
@Transactional
class LogisticsTripController {
    record Request(@NotNull Long vehicleId, @NotNull Long driverId, LocalDate plannedStart, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal advanceAmount, String advanceCurrency,
                   @Size(max = 300) String notes, @Size(max = 30) List<Long> jobIds) {
    }

    record JobRef(@NotNull Long jobId) {
    }

    record Start(@PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal startOdometer) {
    }

    record Complete(@PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal endOdometer, @Size(max = 300) String note) {
    }

    record Reason(@NotBlank @Size(max = 300) String note) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final NumberingService numbering;

    LogisticsTripController(JdbcClient jdbc, LogService logs, NumberingService numbering) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.numbering = numbering;
    }

    private static final String SELECT = """
            select t.id, t.number, t.vehicle_id vehicleId, concat(v.code, ' ', v.reg_number) vehicle, v.capacity_kg capacityKg, t.driver_id driverId, d.name driver, t.status, cast(t.planned_start as char) plannedStart,
              cast(t.started_at as char) startedAt, cast(t.ended_at as char) endedAt, t.start_odometer startOdometer, t.end_odometer endOdometer, t.end_odometer - t.start_odometer distance,
              t.advance_amount advanceAmount, t.advance_currency advanceCurrency, t.notes,
              (select count(*) from logistics_job j where j.trip_id = t.id) jobs,
              (select coalesce(sum(j.weight_kg), 0) from logistics_job j where j.trip_id = t.id and j.status <> 'CANCELLED') loadKg,
              (select coalesce(sum(e.amount), 0) from logistics_expense e where e.trip_id = t.id and e.currency_code = t.advance_currency) expenses
            from logistics_trip t join fleet_vehicle v on v.id = t.vehicle_id join fleet_driver d on d.id = t.driver_id
            where t.company_id = ? and t.tenant_id = ?""";

    @GetMapping
    @PreAuthorize("hasAuthority('TRN.TRIP.VIEW')")
    PageResult<Map<String, Object>> trips(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql(SELECT + " and (? is null or t.branch_id = ?) order by t.id desc").params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query().listOfRows();
        String status = params.get("status");
        if (status != null && !status.isBlank()) {
            rows = rows.stream().filter(r -> status.equals(r.get("status"))).toList();
        }
        return Listing.inMemory(rows, params, r -> r.get("number") + " " + r.get("vehicle") + " " + r.get("driver"));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('TRN.TRIP.VIEW')")
    Map<String, Object> trip(@PathVariable long id) {
        Map<String, Object> t = find(id);
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("trip", t);
        out.put("jobs", jdbc.sql(LogisticsController.SELECT + " and j.trip_id = ? order by j.id").params(c.companyId(), c.tenantId(), id).query().listOfRows());
        out.put("expenses", jdbc.sql("select e.id, cast(e.spent_on as char) spentOn, coalesce(l.name, e.expense_type) expenseType, e.amount, e.currency_code currencyCode, e.note from logistics_expense e "
                + "left join transport_list l on l.company_id = e.company_id and l.list_key = 'EXPENSE_TYPE' and l.code = e.expense_type where e.trip_id = ? order by e.spent_on, e.id").param(id).query().listOfRows());
        out.put("expenseTotals", jdbc.sql("select currency_code currency, sum(amount) amount from logistics_expense where trip_id = ? group by currency_code").param(id).query().listOfRows());
        out.put("income", jdbc.sql("select currency_code currency, sum(price + (select coalesce(sum(x.amount), 0) from logistics_charge x where x.job_id = logistics_job.id)) amount from logistics_job where trip_id = ? and status <> 'CANCELLED' group by currency_code")
                .param(id).query().listOfRows());
        BigDecimal advance = (BigDecimal) t.get("advanceAmount");
        String cur = (String) t.get("advanceCurrency");
        if (advance != null && cur != null) {
            BigDecimal spent = jdbc.sql("select coalesce(sum(amount), 0) from logistics_expense where trip_id = ? and currency_code = ?").params(id, cur).query(BigDecimal.class).single();
            out.put("settlement", Map.of("currency", cur, "advance", advance, "spent", spent, "balance", advance.subtract(spent)));
        }
        return out;
    }

    @PostMapping
    @PreAuthorize("hasAuthority('TRN.TRIP.CREATE')")
    Map<String, Object> create(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        vehicle(r.vehicleId());
        TripRules.driverReady(jdbc, r.driverId());
        if (r.advanceAmount() != null && r.advanceAmount().signum() > 0 && (r.advanceCurrency() == null || r.advanceCurrency().isBlank())) {
            throw ApiException.bad("Say which currency the advance is in");
        }
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "TRIP"), branch, LocalDate.now());
        jdbc.sql("insert into logistics_trip (tenant_id, company_id, branch_id, number, vehicle_id, driver_id, status, planned_start, advance_amount, advance_currency, notes, created_by, created_at) values (?, ?, ?, ?, ?, ?, 'PLANNED', ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, r.vehicleId(), r.driverId(), r.plannedStart(), r.advanceAmount(), r.advanceCurrency() == null || r.advanceCurrency().isBlank() ? null : r.advanceCurrency(), r.notes(), c.actor())).update();
        long id = jdbc.sql("select id from logistics_trip where company_id = ? and number = ?").params(c.companyId(), number).query(Long.class).single();
        if (r.jobIds() != null) {
            for (Long job : r.jobIds()) {
                plan(id, job);
            }
        }
        logs.audit("CREATE", "TransportTrip", number, null, r);
        return Map.of("id", id, "number", number);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('TRN.TRIP.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Request r) {
        Map<String, Object> t = find(id);
        if (!"PLANNED".equals(t.get("status"))) {
            throw ApiException.bad("Only a planned trip can be changed");
        }
        vehicle(r.vehicleId());
        TripRules.driverReady(jdbc, r.driverId());
        jdbc.sql("update logistics_trip set vehicle_id = ?, driver_id = ?, planned_start = ?, advance_amount = ?, advance_currency = ?, notes = ? where id = ?")
                .params(r.vehicleId(), r.driverId(), r.plannedStart(), r.advanceAmount(), r.advanceCurrency() == null || r.advanceCurrency().isBlank() ? null : r.advanceCurrency(), r.notes(), id).update();
        logs.audit("UPDATE", "TransportTrip", t.get("number"), null, r);
    }

    @PostMapping("/{id}/jobs")
    @PreAuthorize("hasAuthority('TRN.TRIP.EDIT')")
    void addJob(@PathVariable long id, @Valid @RequestBody JobRef r) {
        Map<String, Object> t = find(id);
        if (!"PLANNED".equals(t.get("status"))) {
            throw ApiException.bad("Jobs can only be added to a planned trip");
        }
        plan(id, r.jobId());
    }

    @DeleteMapping("/{id}/jobs/{jobId}")
    @PreAuthorize("hasAuthority('TRN.TRIP.EDIT')")
    void removeJob(@PathVariable long id, @PathVariable long jobId) {
        Map<String, Object> t = find(id);
        if (!"PLANNED".equals(t.get("status"))) {
            throw ApiException.bad("Jobs can only be taken off a planned trip");
        }
        if (jdbc.sql("update logistics_job set trip_id = null where id = ? and trip_id = ? and status = 'BOOKED'").params(jobId, id).update() == 0) {
            throw ApiException.notFound();
        }
    }

    /** Sends the trip out: checks the vehicle, driver and total load once, and puts every job on the road. */
    @PostMapping("/{id}/start")
    @PreAuthorize("hasAuthority('TRN.TRIP.EDIT')")
    void start(@PathVariable long id, @RequestBody(required = false) Start r) {
        Map<String, Object> t = find(id);
        if (!"PLANNED".equals(t.get("status"))) {
            throw ApiException.bad("Only a planned trip can be started");
        }
        long vehicleId = ((Number) t.get("vehicleId")).longValue(), driverId = ((Number) t.get("driverId")).longValue();
        Map<String, Object> v = jdbc.sql("select reg_number, capacity_kg, odometer, status, active from fleet_vehicle where id = ?").param(vehicleId).query().listOfRows().getFirst();
        String reg = (String) v.get("reg_number");
        boolean active = v.get("active") instanceof Boolean b ? b : ((Number) v.get("active")).intValue() != 0;
        TripRules.vehicleReady(jdbc, active, (String) v.get("status"), reg);
        TripRules.driverReady(jdbc, driverId);
        TripRules.free(jdbc, vehicleId, driverId, id, reg);
        List<Map<String, Object>> jobs = jdbc.sql("select id, number, weight_kg, origin from logistics_job where trip_id = ? and status = 'BOOKED'").param(id).query().listOfRows();
        if (jobs.isEmpty()) {
            throw ApiException.bad("Plan at least one job on the trip first");
        }
        BigDecimal load = jobs.stream().map(j -> (BigDecimal) j.get("weight_kg")).filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add), capacity = (BigDecimal) v.get("capacity_kg");
        if (capacity != null && load.compareTo(capacity) > 0) {
            throw ApiException.bad("The jobs weigh " + load.stripTrailingZeros().toPlainString() + " kg together, over the " + capacity.stripTrailingZeros().toPlainString() + " kg this vehicle can carry");
        }
        BigDecimal odometer = (BigDecimal) v.get("odometer"), startOdo = r != null && r.startOdometer() != null ? r.startOdometer() : odometer;
        if (startOdo.compareTo(odometer) < 0) {
            throw ApiException.bad("The odometer reading is lower than the vehicle's last reading (" + odometer.stripTrailingZeros().toPlainString() + " km)");
        }
        jdbc.sql("update logistics_trip set status = 'ON_ROAD', started_at = utc_timestamp(6), start_odometer = ? where id = ?").params(startOdo, id).update();
        jdbc.sql("update fleet_vehicle set odometer = greatest(odometer, ?) where id = ?").params(startOdo, vehicleId).update();
        for (Map<String, Object> j : jobs) {
            jdbc.sql("update logistics_job set status = 'DISPATCHED', vehicle_id = ?, driver_id = ?, dispatched_at = utc_timestamp(6) where id = ?").params(vehicleId, driverId, ((Number) j.get("id")).longValue()).update();
            jdbc.sql("insert into logistics_event (job_id, event_at, status, location, note, public_note, created_by) values (?, utc_timestamp(6), 'DISPATCHED', ?, ?, true, ?)")
                    .params(((Number) j.get("id")).longValue(), j.get("origin"), "Left on trip " + t.get("number") + " with " + reg, RequestContext.get().actor()).update();
        }
        logs.audit("START", "TransportTrip", t.get("number"), null, r);
    }

    /** Closes the trip once every job on it has been delivered, has failed or was cancelled. */
    @PostMapping("/{id}/complete")
    @PreAuthorize("hasAuthority('TRN.TRIP.EDIT')")
    void complete(@PathVariable long id, @RequestBody(required = false) @Valid Complete r) {
        Map<String, Object> t = find(id);
        if (!"ON_ROAD".equals(t.get("status"))) {
            throw ApiException.bad("Only a trip on the road can be completed");
        }
        long out = jdbc.sql("select count(*) from logistics_job where trip_id = ? and status = 'DISPATCHED'").param(id).query(Long.class).single();
        if (out > 0) {
            throw ApiException.bad(out + " job(s) on this trip are still on the road: deliver them or mark them as not delivered first");
        }
        BigDecimal start = (BigDecimal) t.get("startOdometer"), end = r != null && r.endOdometer() != null ? r.endOdometer() : null;
        if (end != null && start != null && end.compareTo(start) < 0) {
            throw ApiException.bad("The odometer at the end cannot be lower than at the start (" + start.stripTrailingZeros().toPlainString() + " km)");
        }
        jdbc.sql("update logistics_trip set status = 'COMPLETED', ended_at = utc_timestamp(6), end_odometer = ?, notes = coalesce(?, notes) where id = ?").params(end, r == null ? null : r.note(), id).update();
        if (end != null) {
            jdbc.sql("update fleet_vehicle set odometer = greatest(odometer, ?) where id = ?").params(end, ((Number) t.get("vehicleId")).longValue()).update();
        }
        logs.audit("COMPLETE", "TransportTrip", t.get("number"), null, r);
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAuthority('TRN.TRIP.EDIT')")
    void cancel(@PathVariable long id, @Valid @RequestBody Reason r) {
        Map<String, Object> t = find(id);
        if (!"PLANNED".equals(t.get("status"))) {
            throw ApiException.bad("Only a planned trip can be cancelled: a trip on the road is completed instead");
        }
        jdbc.sql("update logistics_job set trip_id = null where trip_id = ? and status = 'BOOKED'").param(id).update();
        jdbc.sql("update logistics_trip set status = 'CANCELLED', notes = concat(coalesce(notes, ''), ' Cancelled: ', ?) where id = ?").params(r.note().trim(), id).update();
        logs.audit("CANCEL", "TransportTrip", t.get("number"), null, r);
    }

    // ---- helpers

    private void plan(long trip, long jobId) {
        RequestContext c = RequestContext.get();
        Map<String, Object> j = jdbc.sql("select number, status, trip_id, carrier_party_id from logistics_job where id = ? and company_id = ? and tenant_id = ?").params(jobId, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Choose one of your jobs"));
        if (!"BOOKED".equals(j.get("status")) || j.get("trip_id") != null || j.get("carrier_party_id") != null) {
            throw ApiException.bad("Job " + j.get("number") + " cannot be planned on a trip: it has to be booked, not on another trip, and not given to another carrier");
        }
        jdbc.sql("update logistics_job set trip_id = ? where id = ?").params(trip, jobId).update();
    }

    private Map<String, Object> find(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql(SELECT + " and t.id = ?").params(c.companyId(), c.tenantId(), id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private void vehicle(Long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from fleet_vehicle where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your vehicles");
        }
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
