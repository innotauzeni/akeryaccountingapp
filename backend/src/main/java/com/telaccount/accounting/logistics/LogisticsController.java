package com.telaccount.accounting.logistics;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.*;

/**
 * Transport jobs from booking to proof of delivery. A job is booked for a customer, dispatched on a vehicle with a driver (the system refuses a vehicle that is
 * already out, over its load capacity, off the road, or a driver whose licence has expired), followed with location updates, and closed with who received the
 * goods. A delivered job can be turned into a draft invoice for the freight, tagged with the vehicle's cost centre so the vehicle's income and costs sit together.
 */
@RestController
@RequestMapping("/api/logistics")
@Transactional
class LogisticsController {
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    record Row(long id, String number, String trackingToken, Long partyId, String customer, String customerReference, String origin, String destination, String cargo, BigDecimal weightKg,
               Integer packages, String pickupDate, String deliveryDue, Long vehicleId, String vehicle, Long driverId, String driver, String status, BigDecimal price, String currencyCode,
               BigDecimal distanceKm, String dispatchedAt, String deliveredAt, String receivedBy, String deliveryNote, String invoice, String notes, boolean late) {
    }

    record Request(@NotNull Long partyId, @Size(max = 80) String customerReference, @NotBlank @Size(max = 200) String origin, @NotBlank @Size(max = 200) String destination,
                   @NotBlank @Size(max = 250) String cargo, @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal weightKg, @Positive Integer packages, LocalDate pickupDate, LocalDate deliveryDue,
                   Long vehicleId, Long driverId, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal price, String currencyCode, @Size(max = 500) String notes) {
    }

    record Dispatch(Long vehicleId, Long driverId, @Size(max = 150) String location, @Size(max = 300) String note) {
    }

    record Update(@Size(max = 150) String location, @NotBlank @Size(max = 300) String note, Boolean publicNote) {
    }

    record Deliver(@NotBlank @Size(max = 120) String receivedBy, @Size(max = 500) String note, @PositiveOrZero @Digits(integer = 8, fraction = 1) BigDecimal distanceKm,
                   @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal endOdometer, @Size(max = 150) String location) {
    }

    record Reason(@NotBlank @Size(max = 300) String note) {
    }

    record Reschedule(@NotNull LocalDate deliveryDue, @Size(max = 300) String note) {
    }

    private record Vehicle(long id, String code, String regNumber, BigDecimal capacityKg, BigDecimal odometer, String status, boolean active, long costCentreId) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final NumberingService numbering;
    private final TradeService trade;
    private final PostingService posting;
    private final EntityManager entities;

    LogisticsController(JdbcClient jdbc, LogService logs, NumberingService numbering, TradeService trade, PostingService posting, EntityManager entities) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.numbering = numbering;
        this.trade = trade;
        this.posting = posting;
        this.entities = entities;
    }

    private static final String SELECT = """
            select j.id, j.number, j.tracking_token trackingToken, j.party_id partyId, p.name customer, j.customer_reference customerReference, j.origin, j.destination, j.cargo, j.weight_kg weightKg,
              j.packages, cast(j.pickup_date as char) pickupDate, cast(j.delivery_due as char) deliveryDue, j.vehicle_id vehicleId, concat(v.code, ' ', v.reg_number) vehicle, j.driver_id driverId, d.name driver,
              j.status, j.price, j.currency_code currencyCode, j.distance_km distanceKm, cast(j.dispatched_at as char) dispatchedAt, cast(j.delivered_at as char) deliveredAt, j.received_by receivedBy,
              j.delivery_note deliveryNote, t.document_number invoice, j.notes,
              (j.delivery_due is not null and ((j.status in ('BOOKED', 'DISPATCHED') and j.delivery_due < utc_date()) or (j.status = 'DELIVERED' and date(j.delivered_at) > j.delivery_due))) late
            from logistics_job j left join party p on p.id = j.party_id left join fleet_vehicle v on v.id = j.vehicle_id left join fleet_driver d on d.id = j.driver_id
            left join trade_document t on t.id = j.document_id
            where j.company_id = ? and j.tenant_id = ?""";

    // ---- choices

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('TRN.JOB.VIEW','TRN.OVERVIEW.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "vehicles", jdbc.sql("select id, concat(code, ' ', reg_number, if(capacity_kg is null, '', concat(' (', cast(capacity_kg as signed), ' kg)'))) name from fleet_vehicle where company_id = ? and tenant_id = ? and active and status = 'ACTIVE' order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "drivers", jdbc.sql("select id, name from fleet_driver where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "baseCurrency", jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single());
    }

    // ---- jobs

    @GetMapping("/jobs")
    @PreAuthorize("hasAuthority('TRN.JOB.VIEW')")
    PageResult<Row> jobs(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Row> rows = jdbc.sql(SELECT + " and (? is null or j.branch_id = ?) order by j.id desc").params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query(Row.class).list();
        String status = params.get("status");
        if (status != null && !status.isBlank()) {
            rows = rows.stream().filter(r -> r.status().equals(status)).toList();
        }
        return Listing.inMemory(rows, params, r -> r.number() + " " + nz(r.customer()) + " " + r.origin() + " " + r.destination() + " " + r.cargo() + " " + nz(r.vehicle()) + " " + nz(r.driver()) + " " + nz(r.customerReference()));
    }

    @GetMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('TRN.JOB.VIEW')")
    Map<String, Object> job(@PathVariable long id) {
        Row r = find(id);
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("job", r);
        out.put("events", jdbc.sql("select cast(event_at as char) at, status, location, note, public_note publicNote, created_by createdBy from logistics_event where job_id = ? order by event_at, id").param(id).query().listOfRows());
        out.put("company", jdbc.sql("select name from company where id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(String.class).optional().orElse(""));
        return out;
    }

    @PostMapping("/jobs")
    @PreAuthorize("hasAuthority('TRN.JOB.CREATE')")
    Map<String, Object> create(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        customer(r.partyId());
        check(r);
        String currency = currency(r.currencyCode());
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "SHIPMENT"), branch, LocalDate.now());
        String token = token();
        jdbc.sql("""
                insert into logistics_job (tenant_id, company_id, branch_id, number, tracking_token, party_id, customer_reference, origin, destination, cargo, weight_kg, packages, pickup_date, delivery_due,
                  vehicle_id, driver_id, status, price, currency_code, notes, created_by, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BOOKED', ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, token, r.partyId(), r.customerReference(), r.origin().trim(), r.destination().trim(), r.cargo().trim(), r.weightKg(), r.packages(),
                        r.pickupDate(), r.deliveryDue(), r.vehicleId(), r.driverId(), r.price(), currency, r.notes(), c.actor())).update();
        long id = jdbc.sql("select id from logistics_job where tracking_token = ?").param(token).query(Long.class).single();
        event(id, "BOOKED", r.origin().trim(), "Booked", true);
        logs.audit("CREATE", "TransportJob", number, null, r);
        return Map.of("id", id, "number", number, "trackingToken", token);
    }

    @PutMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('TRN.JOB.CREATE')")
    void update(@PathVariable long id, @Valid @RequestBody Request r) {
        Row j = find(id);
        if (j.status().equals("CANCELLED")) {
            throw ApiException.bad("A cancelled job cannot be changed");
        }
        if (j.status().equals("BOOKED")) {
            customer(r.partyId());
            check(r);
            jdbc.sql("""
                    update logistics_job set party_id = ?, customer_reference = ?, origin = ?, destination = ?, cargo = ?, weight_kg = ?, packages = ?, pickup_date = ?, delivery_due = ?, vehicle_id = ?, driver_id = ?,
                      price = ?, currency_code = ?, notes = ? where id = ?""")
                    .params(Arrays.asList(r.partyId(), r.customerReference(), r.origin().trim(), r.destination().trim(), r.cargo().trim(), r.weightKg(), r.packages(), r.pickupDate(), r.deliveryDue(), r.vehicleId(),
                            r.driverId(), r.price(), currency(r.currencyCode()), r.notes(), id)).update();
        } else {
            // once it is on the road only the price (until it is invoiced), the customer's reference and notes can change
            if (j.invoice() != null && r.price() != null && j.price() != null && r.price().compareTo(j.price()) != 0) {
                throw ApiException.bad("The job has been invoiced: change the price on the invoice");
            }
            jdbc.sql("update logistics_job set customer_reference = ?, price = ?, notes = ? where id = ?").params(r.customerReference(), j.invoice() == null ? r.price() : j.price(), r.notes(), id).update();
        }
        logs.audit("UPDATE", "TransportJob", j.number(), null, r);
    }

    /** Sends the job out on a vehicle and driver. */
    @PostMapping("/jobs/{id}/dispatch")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void dispatch(@PathVariable long id, @RequestBody(required = false) Dispatch r) {
        Row j = find(id);
        if (!j.status().equals("BOOKED")) {
            throw ApiException.bad("Only a booked job can be dispatched");
        }
        Long vehicleId = r != null && r.vehicleId() != null ? r.vehicleId() : j.vehicleId();
        Long driverId = r != null && r.driverId() != null ? r.driverId() : j.driverId();
        if (vehicleId == null || driverId == null) {
            throw ApiException.bad("Choose the vehicle and the driver to dispatch it on");
        }
        Vehicle v = vehicle(vehicleId);
        if (!v.active() || !"ACTIVE".equals(v.status())) {
            throw ApiException.bad("Vehicle " + v.regNumber() + " is not on the road (" + v.status().toLowerCase(Locale.ROOT).replace('_', ' ') + ")");
        }
        if (j.weightKg() != null && v.capacityKg() != null && j.weightKg().compareTo(v.capacityKg()) > 0) {
            throw ApiException.bad("The load of " + j.weightKg().stripTrailingZeros().toPlainString() + " kg is over the " + v.capacityKg().stripTrailingZeros().toPlainString() + " kg this vehicle can carry");
        }
        long out = jdbc.sql("select count(*) from logistics_job where vehicle_id = ? and status = 'DISPATCHED' and id <> ?").params(vehicleId, id).query(Long.class).single();
        if (out > 0) {
            throw ApiException.bad("Vehicle " + v.regNumber() + " is already out on another job");
        }
        RequestContext c = RequestContext.get();
        Map<String, Object> d = jdbc.sql("select name, active, cast(licence_expiry as char) licenceExpiry from fleet_driver where id = ? and company_id = ? and tenant_id = ?").params(driverId, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Choose one of your drivers"));
        if (!Boolean.TRUE.equals(flag(d.get("active")))) {
            throw ApiException.bad("That driver is not active");
        }
        if (d.get("licenceExpiry") != null && LocalDate.parse((String) d.get("licenceExpiry")).isBefore(LocalDate.now())) {
            throw ApiException.bad(d.get("name") + "'s driving licence has expired");
        }
        long driving = jdbc.sql("select count(*) from logistics_job where driver_id = ? and status = 'DISPATCHED' and id <> ?").params(driverId, id).query(Long.class).single();
        if (driving > 0) {
            throw ApiException.bad(d.get("name") + " is already out on another job");
        }
        jdbc.sql("update logistics_job set status = 'DISPATCHED', vehicle_id = ?, driver_id = ?, dispatched_at = utc_timestamp(6) where id = ?").params(vehicleId, driverId, id).update();
        event(id, "DISPATCHED", r == null || r.location() == null ? j.origin() : r.location(), r == null || r.note() == null ? "Left with " + v.regNumber() : r.note(), true);
        logs.audit("DISPATCH", "TransportJob", j.number(), null, r);
    }

    /** A note on the way: where the vehicle is, a delay. The customer sees it on the tracking page. */
    @PostMapping("/jobs/{id}/updates")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void note(@PathVariable long id, @Valid @RequestBody Update r) {
        Row j = find(id);
        if (!j.status().equals("DISPATCHED")) {
            throw ApiException.bad("Updates are for jobs that are on the road");
        }
        event(id, "DISPATCHED", r.location(), r.note().trim(), !Boolean.FALSE.equals(r.publicNote()));
    }

    /** Closes the job with who received the goods. The kilometres and the vehicle's reading are recorded when given. */
    @PostMapping("/jobs/{id}/deliver")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void deliver(@PathVariable long id, @Valid @RequestBody Deliver r) {
        Row j = find(id);
        if (!j.status().equals("DISPATCHED")) {
            throw ApiException.bad("Only a job on the road can be marked delivered");
        }
        if (r.endOdometer() != null) {
            Vehicle v = vehicle(j.vehicleId());
            if (r.endOdometer().compareTo(v.odometer()) < 0) {
                throw ApiException.bad("The odometer reading is lower than the vehicle's last reading (" + v.odometer().stripTrailingZeros().toPlainString() + " km)");
            }
            jdbc.sql("update fleet_vehicle set odometer = ? where id = ?").params(r.endOdometer(), v.id()).update();
        }
        jdbc.sql("update logistics_job set status = 'DELIVERED', delivered_at = utc_timestamp(6), received_by = ?, delivery_note = ?, distance_km = ? where id = ?")
                .params(r.receivedBy().trim(), r.note(), r.distanceKm(), id).update();
        event(id, "DELIVERED", r.location() == null ? j.destination() : r.location(), "Delivered, received by " + r.receivedBy().trim() + (r.note() == null ? "" : ". " + r.note()), true);
        logs.audit("DELIVER", "TransportJob", j.number(), null, r);
    }

    @PostMapping("/jobs/{id}/fail")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void fail(@PathVariable long id, @Valid @RequestBody Reason r) {
        Row j = find(id);
        if (!j.status().equals("DISPATCHED")) {
            throw ApiException.bad("Only a job on the road can be marked as not delivered");
        }
        jdbc.sql("update logistics_job set status = 'FAILED', delivery_note = ? where id = ?").params(r.note().trim(), id).update();
        event(id, "FAILED", null, "Not delivered: " + r.note().trim(), true);
        logs.audit("FAIL", "TransportJob", j.number(), null, r);
    }

    /** Puts a failed job back to booked with a new date, to be sent again. */
    @PostMapping("/jobs/{id}/reschedule")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void reschedule(@PathVariable long id, @Valid @RequestBody Reschedule r) {
        Row j = find(id);
        if (!j.status().equals("FAILED")) {
            throw ApiException.bad("Only a job that was not delivered can be rescheduled");
        }
        jdbc.sql("update logistics_job set status = 'BOOKED', delivery_due = ?, dispatched_at = null where id = ?").params(r.deliveryDue(), id).update();
        event(id, "BOOKED", null, "Rescheduled for " + r.deliveryDue() + (r.note() == null ? "" : ". " + r.note()), true);
    }

    @PostMapping("/jobs/{id}/cancel")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void cancel(@PathVariable long id, @Valid @RequestBody Reason r) {
        Row j = find(id);
        if (j.status().equals("DELIVERED") || j.status().equals("CANCELLED")) {
            throw ApiException.bad("A " + j.status().toLowerCase(Locale.ROOT) + " job cannot be cancelled");
        }
        jdbc.sql("update logistics_job set status = 'CANCELLED' where id = ?").param(id).update();
        event(id, "CANCELLED", null, r.note().trim(), true);
        logs.audit("CANCEL", "TransportJob", j.number(), null, r);
    }

    /** A draft sales invoice for the freight of a delivered job, with the line tagged to the vehicle's cost centre. */
    @PostMapping("/jobs/{id}/invoice")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT') and hasAuthority('AR.INVOICE.CREATE')")
    Map<String, Object> invoice(@PathVariable long id) {
        Row j = find(id);
        branch();
        if (!j.status().equals("DELIVERED")) {
            throw ApiException.bad("Invoice a job once it has been delivered");
        }
        if (jdbc.sql("select document_id from logistics_job where id = ?").param(id).query((rs, i) -> rs.getObject(1, Long.class)).list().getFirst() != null) {
            throw ApiException.bad("This job has already been invoiced");
        }
        if (j.price() == null || j.price().signum() <= 0) {
            throw ApiException.bad("Enter the price of the job first");
        }
        Long centre = j.vehicleId() == null ? null : vehicle(j.vehicleId()).costCentreId();
        String text = "Transport " + j.number() + ": " + j.origin() + " to " + j.destination() + ", " + j.cargo();
        var doc = trade.create(Kind.INVOICE, new TradeService.Draft(j.partyId(), LocalDate.now(), null, j.currencyCode(), null, false, nz(j.customerReference()).isBlank() ? j.number() : j.customerReference(), null, null,
                List.of(new TradeService.Line(null, posting.account("FREIGHT_INCOME"), text.length() > 250 ? text.substring(0, 250) : text, BigDecimal.ONE, j.price(), null, null, centre))));
        entities.flush();
        jdbc.sql("update logistics_job set document_id = ? where id = ?").params(doc.getId(), id).update();
        event(id, "DELIVERED", null, "Invoice raised", false);
        logs.audit("INVOICE", "TransportJob", j.number(), null, Map.of("invoice", doc.getId()));
        return Map.of("invoiceId", doc.getId());
    }

    // ---- overview and performance

    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('TRN.OVERVIEW.VIEW')")
    Map<String, Object> overview() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("counts", jdbc.sql("""
                select coalesce(sum(status = 'BOOKED'), 0) booked, coalesce(sum(status = 'DISPATCHED'), 0) onTheRoad, coalesce(sum(status = 'FAILED'), 0) failed,
                  coalesce(sum(status in ('BOOKED', 'DISPATCHED') and delivery_due < utc_date()), 0) late,
                  coalesce(sum(status = 'DELIVERED' and delivered_at >= utc_timestamp() - interval 30 day), 0) delivered30,
                  coalesce(sum(status = 'DELIVERED' and delivered_at >= utc_timestamp() - interval 30 day and delivery_due is not null and date(delivered_at) <= delivery_due), 0) onTime30,
                  coalesce(sum(status = 'DELIVERED' and delivered_at >= utc_timestamp() - interval 30 day and delivery_due is not null), 0) withDue30,
                  coalesce(sum(status = 'DELIVERED' and document_id is null), 0) toInvoice
                from logistics_job where company_id = ? and tenant_id = ?""").params(c.companyId(), c.tenantId()).query().singleRow());
        out.put("revenue30", jdbc.sql("select currency_code currency, sum(price) amount from logistics_job where company_id = ? and tenant_id = ? and status = 'DELIVERED' and delivered_at >= utc_timestamp() - interval 30 day group by currency_code")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("active", jdbc.sql(SELECT + " and j.status in ('BOOKED', 'DISPATCHED') order by j.delivery_due is null, j.delivery_due limit 15").params(c.companyId(), c.tenantId()).query(Row.class).list());
        return out;
    }

    /** Delivered jobs in a period, for each vehicle and each driver: jobs, on time, kilometres, income, and the fuel and repairs the vehicle cost in the same period. */
    @GetMapping("/reports/performance")
    @PreAuthorize("hasAuthority('TRN.OVERVIEW.VIEW')")
    Map<String, Object> performance(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        if (to.isBefore(from) || from.plusYears(5).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to five years, with the end after the start");
        }
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("vehicles", jdbc.sql("""
                select v.id, concat(v.code, ' ', v.reg_number) name, j.currency_code currency, count(*) jobs, sum(j.delivery_due is null or date(j.delivered_at) <= j.delivery_due) onTime,
                  coalesce(sum(j.distance_km), 0) km, coalesce(sum(j.price), 0) income,
                  (select coalesce(sum(f.amount), 0) from fleet_fuel f where f.vehicle_id = v.id and f.currency_code = j.currency_code and f.fill_date between :from and :to)
                  + (select coalesce(sum(s.cost), 0) from fleet_service s where s.vehicle_id = v.id and s.currency_code = j.currency_code and s.service_date between :from and :to) runningCost
                from logistics_job j join fleet_vehicle v on v.id = j.vehicle_id
                where j.company_id = :company and j.tenant_id = :tenant and j.status = 'DELIVERED' and date(j.delivered_at) between :from and :to group by v.id, v.code, v.reg_number, j.currency_code order by income desc""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows());
        out.put("drivers", jdbc.sql("""
                select d.id, d.name, count(*) jobs, sum(j.delivery_due is null or date(j.delivered_at) <= j.delivery_due) onTime, coalesce(sum(j.distance_km), 0) km
                from logistics_job j join fleet_driver d on d.id = j.driver_id
                where j.company_id = :company and j.tenant_id = :tenant and j.status = 'DELIVERED' and date(j.delivered_at) between :from and :to group by d.id, d.name order by jobs desc""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows());
        return out;
    }

    // ---- helpers

    private Row find(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql(SELECT + " and j.id = ?").params(c.companyId(), c.tenantId(), id).query(Row.class).optional().orElseThrow(ApiException::notFound);
    }

    private void event(long job, String status, String location, String note, boolean visible) {
        jdbc.sql("insert into logistics_event (job_id, event_at, status, location, note, public_note, created_by) values (?, utc_timestamp(6), ?, ?, ?, ?, ?)")
                .params(job, status, location, note, visible, RequestContext.get().actor()).update();
    }

    private Vehicle vehicle(Long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, code, reg_number regNumber, capacity_kg capacityKg, odometer, status, active, cost_centre_id costCentreId from fleet_vehicle where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Vehicle.class).optional().orElseThrow(() -> ApiException.bad("Choose one of your vehicles"));
    }

    private void customer(Long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your customers");
        }
    }

    private void check(Request r) {
        RequestContext c = RequestContext.get();
        if (r.vehicleId() != null) {
            vehicle(r.vehicleId());
        }
        if (r.driverId() != null && jdbc.sql("select count(*) from fleet_driver where id = ? and company_id = ? and tenant_id = ?").params(r.driverId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your drivers");
        }
        if (r.pickupDate() != null && r.deliveryDue() != null && r.deliveryDue().isBefore(r.pickupDate())) {
            throw ApiException.bad("The delivery cannot be due before the pickup");
        }
    }

    private String currency(String given) {
        RequestContext c = RequestContext.get();
        String base = jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single();
        String code = given == null || given.isBlank() ? base : given;
        if (jdbc.sql("select count(*) from currency where code = ? and active").param(code).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown currency " + code);
        }
        return code;
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }

    private static String token() {
        StringBuilder b = new StringBuilder(14);
        for (int i = 0; i < 14; i++) {
            b.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return b.toString();
    }

    private static Boolean flag(Object o) {
        return o == null ? null : o instanceof Boolean b ? b : ((Number) o).intValue() != 0;
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
