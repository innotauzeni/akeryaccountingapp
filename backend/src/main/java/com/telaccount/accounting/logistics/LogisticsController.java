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
import com.telaccount.accounting.transport.CostPosting;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.*;

/**
 * Transport jobs from booking to proof of delivery. A job is booked for a customer (priced from a rate card or by hand, with extra charges added as they arise),
 * may have several stops, and is sent out on a vehicle with a driver, alone or on a trip with other jobs, or handed to a hired-in carrier. The system refuses a vehicle
 * that is off the road, already out, over its load capacity, and a driver whose licence has expired. A job is followed with updates and closed with who received
 * the goods; a delivered job becomes a draft invoice for the freight and each extra charge, tagged with the vehicle's cost centre.
 */
@RestController
@RequestMapping("/api/logistics")
@Transactional
class LogisticsController {
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    record Row(long id, String number, String trackingToken, Long partyId, String customer, String customerReference, String origin, String destination, String cargo, String cargoType,
               String cargoTypeName, String serviceLevel, String serviceLevelName, String packageType, BigDecimal weightKg, BigDecimal volumeM3, Integer packages, BigDecimal declaredValue,
               String consigneeName, String consigneePhone, boolean crossBorder, String borderPost, String borderPostName, String customsReference, String pickupDate, String deliveryDue,
               Long vehicleId, String vehicle, Long driverId, String driver, Long tripId, String tripNumber, String status, BigDecimal price, BigDecimal extras, String currencyCode,
               BigDecimal distanceKm, String dispatchedAt, String deliveredAt, String receivedBy, String receiverIdNumber, String deliveryNote, String failureReason, Long carrierPartyId,
               String carrier, String carrierVehicle, String carrierDriver, BigDecimal carrierCost, Long rateId, Long taxCodeId, String carrierBill, String invoice, String notes, boolean late) {
    }

    record StopRequest(@NotBlank @Pattern(regexp = "PICKUP|DELIVERY") String kind, @NotBlank @Size(max = 200) String place, @Size(max = 120) String contact, @Size(max = 40) String phone, LocalDate plannedOn) {
    }

    record Request(@NotNull Long partyId, @Size(max = 80) String customerReference, @NotBlank @Size(max = 200) String origin, @NotBlank @Size(max = 200) String destination,
                   @NotBlank @Size(max = 250) String cargo, @Size(max = 40) String cargoType, @Size(max = 40) String serviceLevel, @Size(max = 40) String packageType,
                   @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal weightKg, @PositiveOrZero @Digits(integer = 8, fraction = 2) BigDecimal volumeM3, @Positive Integer packages,
                   @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal declaredValue, @Size(max = 120) String consigneeName, @Size(max = 40) String consigneePhone,
                   Boolean crossBorder, @Size(max = 40) String borderPost, @Size(max = 80) String customsReference, LocalDate pickupDate, LocalDate deliveryDue, Long vehicleId, Long driverId,
                   Long rateId, Long taxCodeId, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal price, String currencyCode, @Size(max = 500) String notes, @Size(max = 20) List<@Valid StopRequest> stops) {
    }

    record Dispatch(Long vehicleId, Long driverId, @Size(max = 150) String location, @Size(max = 300) String note) {
    }

    record Subcontract(@NotNull Long supplierId, @Size(max = 40) String vehicle, @Size(max = 100) String driver, @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal cost, @Size(max = 300) String note) {
    }

    record Update(@Size(max = 150) String location, @NotBlank @Size(max = 300) String note, Boolean publicNote) {
    }

    record Deliver(@NotBlank @Size(max = 120) String receivedBy, @Size(max = 40) String receiverIdNumber, @Size(max = 500) String note, @PositiveOrZero @Digits(integer = 8, fraction = 1) BigDecimal distanceKm,
                   @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal endOdometer, @Size(max = 150) String location) {
    }

    record Fail(@Size(max = 40) String reason, @NotBlank @Size(max = 300) String note) {
    }

    record Reason(@NotBlank @Size(max = 300) String note) {
    }

    record Reschedule(@NotNull LocalDate deliveryDue, @Size(max = 300) String note) {
    }

    record Charge(@NotBlank @Size(max = 40) String chargeType, @Size(max = 200) String description, @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal amount) {
    }

    record StopDone(@Size(max = 120) String receivedBy, @Size(max = 300) String note) {
    }

    record Quote(@NotNull Long rateId, @PositiveOrZero BigDecimal weightKg, @PositiveOrZero BigDecimal distanceKm) {
    }

    private record Vehicle(long id, String code, String regNumber, BigDecimal capacityKg, BigDecimal odometer, String status, boolean active, long costCentreId) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final NumberingService numbering;
    private final TradeService trade;
    private final PostingService posting;
    private final EntityManager entities;
    private final TransportLists lists;
    private final CostPosting costs;

    LogisticsController(JdbcClient jdbc, LogService logs, NumberingService numbering, TradeService trade, PostingService posting, EntityManager entities, TransportLists lists, CostPosting costs) {
        this.costs = costs;
        this.jdbc = jdbc;
        this.logs = logs;
        this.numbering = numbering;
        this.trade = trade;
        this.posting = posting;
        this.entities = entities;
        this.lists = lists;
    }

    static final String SELECT = """
            select j.id, j.number, j.tracking_token trackingToken, j.party_id partyId, p.name customer, j.customer_reference customerReference, j.origin, j.destination, j.cargo, j.cargo_type cargoType,
              coalesce(ct.name, j.cargo_type) cargoTypeName, j.service_level serviceLevel, coalesce(sl.name, j.service_level) serviceLevelName, j.package_type packageType, j.weight_kg weightKg, j.volume_m3 volumeM3,
              j.packages, j.declared_value declaredValue, j.consignee_name consigneeName, j.consignee_phone consigneePhone, j.cross_border crossBorder, j.border_post borderPost,
              coalesce(bp.name, j.border_post) borderPostName, j.customs_reference customsReference, cast(j.pickup_date as char) pickupDate, cast(j.delivery_due as char) deliveryDue, j.vehicle_id vehicleId,
              concat(v.code, ' ', v.reg_number) vehicle, j.driver_id driverId, d.name driver, j.trip_id tripId, tr.number tripNumber, j.status, j.price,
              (select coalesce(sum(x.amount), 0) from logistics_charge x where x.job_id = j.id) extras, j.currency_code currencyCode, j.distance_km distanceKm, cast(j.dispatched_at as char) dispatchedAt,
              cast(j.delivered_at as char) deliveredAt, j.received_by receivedBy, j.receiver_id_number receiverIdNumber, j.delivery_note deliveryNote, j.failure_reason failureReason,
              j.carrier_party_id carrierPartyId, cp.name carrier, j.carrier_vehicle carrierVehicle, j.carrier_driver carrierDriver, j.carrier_cost carrierCost, j.rate_id rateId, j.tax_code_id taxCodeId, cb.document_number carrierBill, t.document_number invoice, j.notes,
              (j.delivery_due is not null and ((j.status in ('BOOKED', 'DISPATCHED') and j.delivery_due < utc_date()) or (j.status = 'DELIVERED' and date(j.delivered_at) > j.delivery_due))) late
            from logistics_job j left join party p on p.id = j.party_id left join fleet_vehicle v on v.id = j.vehicle_id left join fleet_driver d on d.id = j.driver_id
            left join trade_document t on t.id = j.document_id left join trade_document cb on cb.id = j.carrier_document_id left join logistics_trip tr on tr.id = j.trip_id left join party cp on cp.id = j.carrier_party_id
            left join transport_list ct on ct.company_id = j.company_id and ct.list_key = 'CARGO_TYPE' and ct.code = j.cargo_type
            left join transport_list sl on sl.company_id = j.company_id and sl.list_key = 'SERVICE_LEVEL' and sl.code = j.service_level
            left join transport_list bp on bp.company_id = j.company_id and bp.list_key = 'BORDER_POST' and bp.code = j.border_post
            where j.company_id = ? and j.tenant_id = ?""";

    // ---- choices

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('TRN.JOB.VIEW','TRN.OVERVIEW.VIEW','TRN.TRIP.VIEW','TRN.RATE.VIEW','TRN.EXPENSE.VIEW','TRN.CLAIM.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cargoTypes", lists.options("CARGO_TYPE"));
        out.put("serviceLevels", lists.options("SERVICE_LEVEL"));
        out.put("packageTypes", lists.options("PACKAGE_TYPE"));
        out.put("chargeTypes", lists.options("CHARGE_TYPE"));
        out.put("expenseTypes", lists.options("EXPENSE_TYPE"));
        out.put("failureReasons", lists.options("FAILURE_REASON"));
        out.put("claimKinds", lists.options("CLAIM_KIND"));
        out.put("borderPosts", lists.options("BORDER_POST"));
        out.put("customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("suppliers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'SUPPLIER' and active and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("vehicles", jdbc.sql("select id, concat(code, ' ', reg_number, if(capacity_kg is null, '', concat(' (', cast(capacity_kg as signed), ' kg)'))) name from fleet_vehicle where company_id = ? and tenant_id = ? and active and status = 'ACTIVE' order by code")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("allVehicles", jdbc.sql("select id, concat(code, ' ', reg_number) name from fleet_vehicle where company_id = ? and tenant_id = ? and active order by code").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("drivers", jdbc.sql("select id, name from fleet_driver where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("rates", jdbc.sql("select id, concat(name, ' (', currency_code, ' ', rate, ' per ', lower(basis), ')') name from logistics_rate where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("trips", jdbc.sql("select id, number name from logistics_trip where company_id = ? and tenant_id = ? and status in ('PLANNED', 'ON_ROAD') order by id desc").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("jobs", jdbc.sql("select id, concat(number, ' ', origin, ' to ', destination) name from logistics_job where company_id = ? and tenant_id = ? order by id desc limit 300").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("taxes", jdbc.sql("select id, concat(code, ' ', name) name from tax_code where company_id = ? and tenant_id = ? and active order by code").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows());
        out.put("baseCurrency", jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single());
        return out;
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
        return Listing.inMemory(rows, params, r -> r.number() + " " + nz(r.customer()) + " " + r.origin() + " " + r.destination() + " " + r.cargo() + " " + nz(r.vehicle()) + " " + nz(r.driver()) + " "
                + nz(r.customerReference()) + " " + nz(r.tripNumber()) + " " + nz(r.carrier()));
    }

    @GetMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('TRN.JOB.VIEW')")
    Map<String, Object> job(@PathVariable long id) {
        Row r = find(id);
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("job", r);
        out.put("events", jdbc.sql("select cast(event_at as char) at, status, location, note, public_note publicNote, created_by createdBy from logistics_event where job_id = ? order by event_at, id").param(id).query().listOfRows());
        out.put("charges", jdbc.sql("select x.id, x.charge_type chargeType, coalesce(l.name, x.charge_type) chargeName, x.description, x.amount from logistics_charge x left join transport_list l on l.company_id = ? and l.list_key = 'CHARGE_TYPE' and l.code = x.charge_type where x.job_id = ? order by x.id")
                .params(c.companyId(), id).query().listOfRows());
        out.put("stops", jdbc.sql("select id, seq, kind, place, contact, phone, cast(planned_on as char) plannedOn, status, cast(done_at as char) doneAt, received_by receivedBy, note from logistics_stop where job_id = ? order by seq").param(id).query().listOfRows());
        out.put("claims", jdbc.sql("select id, claim_kind kind, amount, currency_code currencyCode, status, note from logistics_claim where job_id = ? order by id").param(id).query().listOfRows());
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
                insert into logistics_job (tenant_id, company_id, branch_id, number, tracking_token, party_id, customer_reference, origin, destination, cargo, cargo_type, service_level, package_type, weight_kg, volume_m3,
                  packages, declared_value, consignee_name, consignee_phone, cross_border, border_post, customs_reference, pickup_date, delivery_due, vehicle_id, driver_id, rate_id, tax_code_id, status, price, currency_code, notes,
                  created_by, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BOOKED', ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, token, r.partyId(), r.customerReference(), r.origin().trim(), r.destination().trim(), r.cargo().trim(), blank(r.cargoType()),
                        blank(r.serviceLevel()), blank(r.packageType()), r.weightKg(), r.volumeM3(), r.packages(), r.declaredValue(), r.consigneeName(), r.consigneePhone(), Boolean.TRUE.equals(r.crossBorder()),
                        Boolean.TRUE.equals(r.crossBorder()) ? blank(r.borderPost()) : null, Boolean.TRUE.equals(r.crossBorder()) ? r.customsReference() : null, r.pickupDate(), r.deliveryDue(), r.vehicleId(),
                        r.driverId(), r.rateId(), taxCode(r), r.price(), currency, r.notes(), c.actor())).update();
        long id = jdbc.sql("select id from logistics_job where tracking_token = ?").param(token).query(Long.class).single();
        event(id, "BOOKED", r.origin().trim(), "Booked", true);
        if (r.stops() != null) {
            for (StopRequest s : r.stops()) {
                addStop(id, s);
            }
        }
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
                    update logistics_job set party_id = ?, customer_reference = ?, origin = ?, destination = ?, cargo = ?, cargo_type = ?, service_level = ?, package_type = ?, weight_kg = ?, volume_m3 = ?, packages = ?,
                      declared_value = ?, consignee_name = ?, consignee_phone = ?, cross_border = ?, border_post = ?, customs_reference = ?, pickup_date = ?, delivery_due = ?, vehicle_id = ?, driver_id = ?, rate_id = ?, tax_code_id = ?,
                      price = ?, currency_code = ?, notes = ? where id = ?""")
                    .params(Arrays.asList(r.partyId(), r.customerReference(), r.origin().trim(), r.destination().trim(), r.cargo().trim(), blank(r.cargoType()), blank(r.serviceLevel()), blank(r.packageType()), r.weightKg(),
                            r.volumeM3(), r.packages(), r.declaredValue(), r.consigneeName(), r.consigneePhone(), Boolean.TRUE.equals(r.crossBorder()), Boolean.TRUE.equals(r.crossBorder()) ? blank(r.borderPost()) : null,
                            Boolean.TRUE.equals(r.crossBorder()) ? r.customsReference() : null, r.pickupDate(), r.deliveryDue(), r.vehicleId(), r.driverId(), r.rateId(), taxCode(r), r.price(), currency(r.currencyCode()), r.notes(), id)).update();
        } else {
            // once it is on the road only the price (until it is invoiced), the customer's reference, the customs reference and notes can change
            if (j.invoice() != null && r.price() != null && j.price() != null && r.price().compareTo(j.price()) != 0) {
                throw ApiException.bad("The job has been invoiced: change the price on the invoice");
            }
            jdbc.sql("update logistics_job set customer_reference = ?, price = ?, customs_reference = coalesce(?, customs_reference), notes = ? where id = ?")
                    .params(r.customerReference(), j.invoice() == null ? r.price() : j.price(), blank(r.customsReference()), r.notes(), id).update();
        }
        logs.audit("UPDATE", "TransportJob", j.number(), null, r);
    }

    // ---- price: quotes and extra charges

    /** What a rate card makes of a load: per trip, per kilometre, per tonne or per kilogram, never less than the minimum charge. */
    @PostMapping("/quote")
    @PreAuthorize("hasAuthority('TRN.JOB.VIEW')")
    Map<String, Object> quote(@Valid @RequestBody Quote q) {
        RequestContext c = RequestContext.get();
        Map<String, Object> r = jdbc.sql("select name, basis, rate, min_charge, currency_code, distance_km from logistics_rate where id = ? and company_id = ? and tenant_id = ?").params(q.rateId(), c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Choose one of your rate cards"));
        String basis = (String) r.get("basis");
        BigDecimal rate = (BigDecimal) r.get("rate"), amount;
        BigDecimal km = q.distanceKm() != null ? q.distanceKm() : (BigDecimal) r.get("distance_km");
        switch (basis) {
            case "KM" -> {
                if (km == null) {
                    throw ApiException.bad("Enter the distance: this rate is charged per kilometre");
                }
                amount = rate.multiply(km);
            }
            case "TONNE" -> {
                if (q.weightKg() == null) {
                    throw ApiException.bad("Enter the weight: this rate is charged per tonne");
                }
                amount = rate.multiply(q.weightKg()).divide(BigDecimal.valueOf(1000), 4, RoundingMode.HALF_UP);
            }
            case "KG" -> {
                if (q.weightKg() == null) {
                    throw ApiException.bad("Enter the weight: this rate is charged per kilogram");
                }
                amount = rate.multiply(q.weightKg());
            }
            default -> amount = rate;
        }
        String currency = (String) r.get("currency_code");
        amount = amount.setScale(posting.decimals(currency), RoundingMode.HALF_UP);
        BigDecimal min = (BigDecimal) r.get("min_charge");
        boolean minimum = min != null && amount.compareTo(min) < 0;
        if (minimum) {
            amount = min;
        }
        return Map.of("price", amount, "currencyCode", currency, "basis", basis, "minimumApplied", minimum, "rate", r.get("name"));
    }

    @PostMapping("/jobs/{id}/charges")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void addCharge(@PathVariable long id, @Valid @RequestBody Charge r) {
        Row j = find(id);
        open(j);
        lists.require("CHARGE_TYPE", r.chargeType());
        jdbc.sql("insert into logistics_charge (job_id, charge_type, description, amount, created_by, created_at) values (?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(id, r.chargeType(), r.description(), r.amount(), RequestContext.get().actor()).update();
        event(id, j.status(), null, lists.name("CHARGE_TYPE", r.chargeType()) + " added: " + j.currencyCode() + " " + r.amount().stripTrailingZeros().toPlainString(), false);
        logs.audit("CHARGE", "TransportJob", j.number(), null, r);
    }

    @DeleteMapping("/jobs/{id}/charges/{chargeId}")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void removeCharge(@PathVariable long id, @PathVariable long chargeId) {
        Row j = find(id);
        open(j);
        if (jdbc.sql("delete from logistics_charge where id = ? and job_id = ?").params(chargeId, id).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UNCHARGE", "TransportJob", j.number(), null, chargeId);
    }

    /** Charges can change until the job is invoiced or closed. */
    private static void open(Row j) {
        if (j.invoice() != null || j.status().equals("CANCELLED")) {
            throw ApiException.bad(j.invoice() != null ? "The job has been invoiced: add the charge on the invoice" : "A cancelled job cannot be changed");
        }
    }

    // ---- stops

    @PostMapping("/jobs/{id}/stops")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void stop(@PathVariable long id, @Valid @RequestBody StopRequest r) {
        Row j = find(id);
        if (j.status().equals("DELIVERED") || j.status().equals("CANCELLED")) {
            throw ApiException.bad("Stops cannot be added to a " + j.status().toLowerCase(Locale.ROOT) + " job");
        }
        addStop(id, r);
    }

    @PostMapping("/jobs/{id}/stops/{stopId}/done")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void stopDone(@PathVariable long id, @PathVariable long stopId, @RequestBody(required = false) StopDone r) {
        Row j = find(id);
        Map<String, Object> s = stopOf(id, stopId);
        if (!j.status().equals("DISPATCHED")) {
            throw ApiException.bad("Stops are completed while the job is on the road");
        }
        if (!"PENDING".equals(s.get("status"))) {
            throw ApiException.bad("That stop is already " + ((String) s.get("status")).toLowerCase(Locale.ROOT));
        }
        jdbc.sql("update logistics_stop set status = 'DONE', done_at = utc_timestamp(6), received_by = ?, note = ? where id = ?").params(r == null ? null : r.receivedBy(), r == null ? null : r.note(), stopId).update();
        String verb = "PICKUP".equals(s.get("kind")) ? "Collected at " : "Delivered at ";
        event(id, "DISPATCHED", (String) s.get("place"), verb + s.get("place") + (r != null && r.receivedBy() != null ? ", received by " + r.receivedBy() : ""), true);
    }

    @PostMapping("/jobs/{id}/stops/{stopId}/skip")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void stopSkip(@PathVariable long id, @PathVariable long stopId, @Valid @RequestBody Reason r) {
        find(id);
        Map<String, Object> s = stopOf(id, stopId);
        if (!"PENDING".equals(s.get("status"))) {
            throw ApiException.bad("That stop is already " + ((String) s.get("status")).toLowerCase(Locale.ROOT));
        }
        jdbc.sql("update logistics_stop set status = 'SKIPPED', done_at = utc_timestamp(6), note = ? where id = ?").params(r.note().trim(), stopId).update();
        event(id, "DISPATCHED", (String) s.get("place"), "Stop skipped: " + r.note().trim(), true);
    }

    private void addStop(long job, StopRequest s) {
        int seq = jdbc.sql("select coalesce(max(seq), 0) + 1 from logistics_stop where job_id = ?").param(job).query(Integer.class).single();
        jdbc.sql("insert into logistics_stop (job_id, seq, kind, place, contact, phone, planned_on) values (?, ?, ?, ?, ?, ?, ?)").params(job, seq, s.kind(), s.place().trim(), s.contact(), s.phone(), s.plannedOn()).update();
    }

    private Map<String, Object> stopOf(long job, long stop) {
        return jdbc.sql("select id, kind, place, status from logistics_stop where id = ? and job_id = ?").params(stop, job).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    // ---- sending it out

    /** Sends the job out alone on a vehicle and driver. A job planned on a trip goes when its trip is started. */
    @PostMapping("/jobs/{id}/dispatch")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void dispatch(@PathVariable long id, @RequestBody(required = false) Dispatch r) {
        Row j = find(id);
        if (!j.status().equals("BOOKED")) {
            throw ApiException.bad("Only a booked job can be dispatched");
        }
        if (j.tripId() != null) {
            throw ApiException.bad("This job is planned on trip " + j.tripNumber() + ": start the trip to send it out, or take the job off the trip first");
        }
        Long vehicleId = r != null && r.vehicleId() != null ? r.vehicleId() : j.vehicleId();
        Long driverId = r != null && r.driverId() != null ? r.driverId() : j.driverId();
        if (vehicleId == null || driverId == null) {
            throw ApiException.bad("Choose the vehicle and the driver to dispatch it on");
        }
        Vehicle v = vehicle(vehicleId);
        TripRules.vehicleReady(jdbc, v.active(), v.status(), v.regNumber());
        if (j.weightKg() != null && v.capacityKg() != null && j.weightKg().compareTo(v.capacityKg()) > 0) {
            throw ApiException.bad("The load of " + j.weightKg().stripTrailingZeros().toPlainString() + " kg is over the " + v.capacityKg().stripTrailingZeros().toPlainString() + " kg this vehicle can carry");
        }
        TripRules.driverReady(jdbc, driverId);
        TripRules.free(jdbc, vehicleId, driverId, 0, v.regNumber());
        jdbc.sql("update logistics_job set status = 'DISPATCHED', vehicle_id = ?, driver_id = ?, dispatched_at = utc_timestamp(6) where id = ?").params(vehicleId, driverId, id).update();
        event(id, "DISPATCHED", r == null || r.location() == null ? j.origin() : r.location(), r == null || r.note() == null ? "Left with " + v.regNumber() : r.note(), true);
        logs.audit("DISPATCH", "TransportJob", j.number(), null, r);
    }

    /** Hands the job to a hired-in carrier: no vehicle of ours, the cost is recorded so the margin shows. */
    @PostMapping("/jobs/{id}/subcontract")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void subcontract(@PathVariable long id, @Valid @RequestBody Subcontract r) {
        Row j = find(id);
        if (!j.status().equals("BOOKED") || j.tripId() != null) {
            throw ApiException.bad("Only a booked job that is not on a trip can be given to another carrier");
        }
        RequestContext c = RequestContext.get();
        String name = jdbc.sql("select name from party where id = ? and company_id = ? and tenant_id = ? and kind = 'SUPPLIER' and active and not is_deleted").params(r.supplierId(), c.companyId(), c.tenantId())
                .query(String.class).optional().orElseThrow(() -> ApiException.bad("Choose the carrier from your suppliers"));
        jdbc.sql("update logistics_job set status = 'DISPATCHED', vehicle_id = null, driver_id = null, carrier_party_id = ?, carrier_vehicle = ?, carrier_driver = ?, carrier_cost = ?, dispatched_at = utc_timestamp(6) where id = ?")
                .params(r.supplierId(), r.vehicle(), r.driver(), r.cost(), id).update();
        event(id, "DISPATCHED", j.origin(), "Handed to " + name + (r.vehicle() == null ? "" : ", vehicle " + r.vehicle()) + (r.note() == null ? "" : ". " + r.note()), true);
        logs.audit("SUBCONTRACT", "TransportJob", j.number(), null, r);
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
        long pending = jdbc.sql("select count(*) from logistics_stop where job_id = ? and status = 'PENDING'").param(id).query(Long.class).single();
        if (pending > 0) {
            throw ApiException.bad(pending + " stop(s) are still to do: complete or skip them first");
        }
        if (r.endOdometer() != null && j.vehicleId() != null) {
            Vehicle v = vehicle(j.vehicleId());
            if (r.endOdometer().compareTo(v.odometer()) < 0) {
                throw ApiException.bad("The odometer reading is lower than the vehicle's last reading (" + v.odometer().stripTrailingZeros().toPlainString() + " km)");
            }
            jdbc.sql("update fleet_vehicle set odometer = ? where id = ?").params(r.endOdometer(), v.id()).update();
        }
        jdbc.sql("update logistics_job set status = 'DELIVERED', delivered_at = utc_timestamp(6), received_by = ?, receiver_id_number = ?, delivery_note = ?, distance_km = ? where id = ?")
                .params(r.receivedBy().trim(), r.receiverIdNumber(), r.note(), r.distanceKm(), id).update();
        event(id, "DELIVERED", r.location() == null ? j.destination() : r.location(), "Delivered, received by " + r.receivedBy().trim() + (r.note() == null ? "" : ". " + r.note()), true);
        logs.audit("DELIVER", "TransportJob", j.number(), null, r);
    }

    @PostMapping("/jobs/{id}/fail")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void fail(@PathVariable long id, @Valid @RequestBody Fail r) {
        Row j = find(id);
        if (!j.status().equals("DISPATCHED")) {
            throw ApiException.bad("Only a job on the road can be marked as not delivered");
        }
        lists.require("FAILURE_REASON", blank(r.reason()));
        jdbc.sql("update logistics_job set status = 'FAILED', delivery_note = ?, failure_reason = ? where id = ?").params(r.note().trim(), blank(r.reason()), id).update();
        event(id, "FAILED", null, "Not delivered" + (blank(r.reason()) == null ? "" : " (" + lists.name("FAILURE_REASON", r.reason()) + ")") + ": " + r.note().trim(), true);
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
        jdbc.sql("update logistics_job set status = 'BOOKED', delivery_due = ?, dispatched_at = null, trip_id = null, carrier_party_id = null, carrier_vehicle = null, carrier_driver = null, carrier_cost = null where id = ?")
                .params(r.deliveryDue(), id).update();
        jdbc.sql("update logistics_stop set status = 'PENDING', done_at = null where job_id = ? and status <> 'DONE'").param(id).update();
        event(id, "BOOKED", null, "Rescheduled for " + r.deliveryDue() + (r.note() == null ? "" : ". " + r.note()), true);
    }

    @PostMapping("/jobs/{id}/cancel")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT')")
    void cancel(@PathVariable long id, @Valid @RequestBody Reason r) {
        Row j = find(id);
        if (j.status().equals("DELIVERED") || j.status().equals("CANCELLED")) {
            throw ApiException.bad("A " + j.status().toLowerCase(Locale.ROOT) + " job cannot be cancelled");
        }
        jdbc.sql("update logistics_job set status = 'CANCELLED', trip_id = null where id = ?").param(id).update();
        event(id, "CANCELLED", null, r.note().trim(), true);
        logs.audit("CANCEL", "TransportJob", j.number(), null, r);
    }

    /** A draft sales invoice for the freight of a delivered job and each extra charge, with the lines tagged to the vehicle's cost centre. */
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
        long account = posting.account("FREIGHT_INCOME");
        String text = "Transport " + j.number() + ": " + j.origin() + " to " + j.destination() + ", " + j.cargo();
        List<TradeService.Line> lines = new ArrayList<>();
        lines.add(new TradeService.Line(null, account, text.length() > 250 ? text.substring(0, 250) : text, BigDecimal.ONE, j.price(), null, j.taxCodeId(), centre));
        for (Map<String, Object> x : jdbc.sql("select x.charge_type, x.description, x.amount from logistics_charge x where x.job_id = ? order by x.id").param(id).query().listOfRows()) {
            String what = lists.name("CHARGE_TYPE", (String) x.get("charge_type")) + (x.get("description") == null ? "" : ": " + x.get("description"));
            lines.add(new TradeService.Line(null, account, what.length() > 250 ? what.substring(0, 250) : what, BigDecimal.ONE, (BigDecimal) x.get("amount"), null, j.taxCodeId(), centre));
        }
        var doc = trade.create(Kind.INVOICE, new TradeService.Draft(j.partyId(), LocalDate.now(), null, j.currencyCode(), null, false, nz(j.customerReference()).isBlank() ? j.number() : j.customerReference(), null, null, lines));
        entities.flush();
        jdbc.sql("update logistics_job set document_id = ? where id = ?").params(doc.getId(), id).update();
        event(id, "DELIVERED", null, "Invoice raised", false);
        logs.audit("INVOICE", "TransportJob", j.number(), null, Map.of("invoice", doc.getId()));
        return Map.of("invoiceId", doc.getId());
    }

    /** The hired-in carrier's charge as a draft supplier bill, so what you owe them is in the accounts and the margin on the job is real. */
    @PostMapping("/jobs/{id}/carrier-bill")
    @PreAuthorize("hasAuthority('TRN.JOB.EDIT') and hasAuthority('AP.BILL.CREATE')")
    Map<String, Object> carrierBill(@PathVariable long id) {
        Row j = find(id);
        branch();
        if (j.carrierPartyId() == null || j.carrierCost() == null) {
            throw ApiException.bad("This job was not given to another carrier");
        }
        if (j.carrierBill() != null) {
            throw ApiException.bad("The carrier's bill has been raised already");
        }
        CostPosting.Result res = costs.post("LOGISTICS_SUBCONTRACT", null, new CostPosting.Source(null, j.carrierPartyId(), null), j.carrierCost(), j.currencyCode(), LocalDate.now(),
                "Subcontracted haulage " + j.number() + ": " + j.origin() + " to " + j.destination() + (j.carrierVehicle() == null ? "" : ", " + j.carrierVehicle()), j.number());
        jdbc.sql("update logistics_job set carrier_document_id = ? where id = ?").params(res.documentId(), id).update();
        event(id, j.status(), null, "Carrier's bill raised", false);
        logs.audit("CARRIER_BILL", "TransportJob", j.number(), null, Map.of("bill", res.documentId()));
        return Map.of("billId", res.documentId());
    }

    private Long taxCode(Request r) {
        RequestContext c = RequestContext.get();
        Long tax = r.taxCodeId();
        if (tax == null && r.rateId() != null) {
            tax = jdbc.sql("select tax_code_id from logistics_rate where id = ? and company_id = ? and tenant_id = ?").params(r.rateId(), c.companyId(), c.tenantId()).query((rs, i) -> rs.getObject(1, Long.class)).optional().orElse(null);
        }
        if (tax != null && jdbc.sql("select count(*) from tax_code where id = ? and company_id = ? and tenant_id = ? and active").params(tax, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your tax codes");
        }
        return tax;
    }

    // ---- overview, board and performance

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
        out.put("revenue30", jdbc.sql("""
                select currency_code currency, sum(price + (select coalesce(sum(x.amount), 0) from logistics_charge x where x.job_id = logistics_job.id)) amount, sum(coalesce(carrier_cost, 0)) carrierCost
                from logistics_job where company_id = ? and tenant_id = ? and status = 'DELIVERED' and delivered_at >= utc_timestamp() - interval 30 day group by currency_code""")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("active", jdbc.sql(SELECT + " and j.status in ('BOOKED', 'DISPATCHED') order by j.delivery_due is null, j.delivery_due limit 15").params(c.companyId(), c.tenantId()).query(Row.class).list());
        out.put("openClaims", jdbc.sql("select count(*) from logistics_claim where company_id = ? and tenant_id = ? and status = 'OPEN'").params(c.companyId(), c.tenantId()).query(Long.class).single());
        return out;
    }

    /** The planning board: each vehicle, whether it is free, out or off the road and what it is doing, and the jobs still waiting for a vehicle. */
    @GetMapping("/board")
    @PreAuthorize("hasAuthority('TRN.OVERVIEW.VIEW')")
    Map<String, Object> board() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("vehicles", jdbc.sql("""
                select v.id, concat(v.code, ' ', v.reg_number) name, v.capacity_kg capacityKg,
                  case when not v.active or v.status <> 'ACTIVE' then 'OFF_ROAD' when exists (select 1 from logistics_job j where j.vehicle_id = v.id and j.status = 'DISPATCHED') then 'ON_ROAD' else 'AVAILABLE' end state,
                  (select group_concat(distinct j.destination separator ', ') from logistics_job j where j.vehicle_id = v.id and j.status = 'DISPATCHED') goingTo,
                  (select group_concat(j.number separator ', ') from logistics_job j where j.vehicle_id = v.id and j.status = 'DISPATCHED') jobs,
                  (select d.name from fleet_driver d where d.id = (select j.driver_id from logistics_job j where j.vehicle_id = v.id and j.status = 'DISPATCHED' limit 1)) driver,
                  (select coalesce(sum(j.weight_kg), 0) from logistics_job j where j.vehicle_id = v.id and j.status = 'DISPATCHED') loadKg,
                  (select count(*) from logistics_trip t where t.vehicle_id = v.id and t.status = 'PLANNED') plannedTrips
                from fleet_vehicle v where v.company_id = ? and v.tenant_id = ? and v.status <> 'SOLD' order by v.code""").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("waiting", jdbc.sql(SELECT + " and j.status = 'BOOKED' and j.trip_id is null order by j.delivery_due is null, j.delivery_due limit 30").params(c.companyId(), c.tenantId()).query(Row.class).list());
        return out;
    }

    /** Delivered jobs in a period, for each vehicle and each driver: jobs, on time, kilometres, income, and the fuel and repairs the vehicle cost in the same period; and hired-in work with its margin. */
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
                  coalesce(sum(j.distance_km), 0) km, coalesce(sum(j.price + (select coalesce(sum(x.amount), 0) from logistics_charge x where x.job_id = j.id)), 0) income,
                  (select coalesce(sum(f.amount), 0) from fleet_fuel f where f.vehicle_id = v.id and f.currency_code = j.currency_code and f.fill_date between :from and :to)
                  + (select coalesce(sum(s.cost), 0) from fleet_service s where s.vehicle_id = v.id and s.currency_code = j.currency_code and s.service_date between :from and :to)
                  + (select coalesce(sum(e.amount), 0) from logistics_expense e where e.vehicle_id = v.id and e.currency_code = j.currency_code and e.spent_on between :from and :to) runningCost
                from logistics_job j join fleet_vehicle v on v.id = j.vehicle_id
                where j.company_id = :company and j.tenant_id = :tenant and j.status = 'DELIVERED' and date(j.delivered_at) between :from and :to group by v.id, v.code, v.reg_number, j.currency_code order by income desc""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows());
        out.put("drivers", jdbc.sql("""
                select d.id, d.name, count(*) jobs, sum(j.delivery_due is null or date(j.delivered_at) <= j.delivery_due) onTime, coalesce(sum(j.distance_km), 0) km
                from logistics_job j join fleet_driver d on d.id = j.driver_id
                where j.company_id = :company and j.tenant_id = :tenant and j.status = 'DELIVERED' and date(j.delivered_at) between :from and :to group by d.id, d.name order by jobs desc""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows());
        out.put("carriers", jdbc.sql("""
                select p.id, p.name, j.currency_code currency, count(*) jobs, coalesce(sum(j.price + (select coalesce(sum(x.amount), 0) from logistics_charge x where x.job_id = j.id)), 0) income, coalesce(sum(j.carrier_cost), 0) cost
                from logistics_job j join party p on p.id = j.carrier_party_id
                where j.company_id = :company and j.tenant_id = :tenant and j.status = 'DELIVERED' and date(j.delivered_at) between :from and :to group by p.id, p.name, j.currency_code order by income desc""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows());
        out.put("customers", jdbc.sql("""
                select p.id, p.name, j.currency_code currency, count(*) jobs, coalesce(sum(j.price + (select coalesce(sum(x.amount), 0) from logistics_charge x where x.job_id = j.id)), 0) income
                from logistics_job j join party p on p.id = j.party_id
                where j.company_id = :company and j.tenant_id = :tenant and j.status = 'DELIVERED' and date(j.delivered_at) between :from and :to group by p.id, p.name, j.currency_code order by income desc limit 15""")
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
        if (r.rateId() != null && jdbc.sql("select count(*) from logistics_rate where id = ? and company_id = ? and tenant_id = ?").params(r.rateId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your rate cards");
        }
        if (r.pickupDate() != null && r.deliveryDue() != null && r.deliveryDue().isBefore(r.pickupDate())) {
            throw ApiException.bad("The delivery cannot be due before the pickup");
        }
        lists.require("CARGO_TYPE", blank(r.cargoType()));
        lists.require("SERVICE_LEVEL", blank(r.serviceLevel()));
        lists.require("PACKAGE_TYPE", blank(r.packageType()));
        if (Boolean.TRUE.equals(r.crossBorder())) {
            lists.require("BORDER_POST", blank(r.borderPost()));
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

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
