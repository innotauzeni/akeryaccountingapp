package com.telaccount.accounting.carhire;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.setup.SystemAccounts;
import com.telaccount.accounting.storage.StorageService;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.TradeDocument;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.core.io.InputStreamResource;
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
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * What a serious rental desk needs around a booking: which cars are free, quotations turned into bookings, longer hires and
 * car swaps, the signed agreement, copies of documents and photos, blocked customers, fines that arrive later, seasonal and
 * corporate prices, and what each car earns against what it costs.
 */
@RestController
@RequestMapping("/api/car-hire")
@Transactional
class CarHirePlusController {
    static final String USUAL_TERMS = """
            1. The hirer and the named drivers only may drive the car, and each must hold a valid licence.
            2. The car is returned on the date and time shown, to the place shown, with the same fuel. Late return is charged per day.
            3. The hirer pays for fuel, tolls, parking and traffic fines incurred during the hire, plus an administration fee for fines.
            4. In case of accident or theft, the hirer reports to the police and to us at once, and pays up to the excess shown.
            5. The car may not be used off road, for racing, to carry goods or passengers for reward, or taken across a border without written permission.
            6. The deposit is returned after the car is checked, less anything owing.
            """;

    record Settings(@Size(max = 8000) String terms, @NotNull @PositiveOrZero BigDecimal excess, @NotNull @Min(16) @Max(80) Integer minAge) {
    }

    record PriceRule(@NotBlank @Size(max = 80) String name, Long customerId, @Size(max = 40) String category, Long vehicleId, LocalDate startsOn, LocalDate endsOn,
                     @NotNull @Positive BigDecimal daily, @PositiveOrZero BigDecimal weekly, Boolean active) {
    }

    record Extend(@NotNull LocalDateTime returnDue) {
    }

    record Swap(@NotNull Long vehicleId, @NotNull @PositiveOrZero Integer oldOdometer, @NotNull @PositiveOrZero Integer newOdometer, @NotBlank @Size(max = 200) String reason) {
    }

    record Sign(@NotBlank @Pattern(regexp = "OUT|IN") String moment, @NotBlank @Size(max = 150) String name,
                @NotBlank @Size(max = 200000) @Pattern(regexp = "data:image/png;base64,[A-Za-z0-9+/=]+") String image) {
    }

    record Block(@NotBlank @Size(max = 300) String reason) {
    }

    record Fine(@NotNull Long vehicleId, @NotBlank @Size(max = 40) String kind, @NotNull LocalDateTime happenedOn, @Size(max = 60) String reference,
                @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @PositiveOrZero BigDecimal adminFee) {
    }

    private final JdbcClient jdbc;
    private final CarHireController hire;
    private final StorageService storage;
    private final TradeService trade;
    private final PostingService posting;
    private final SystemAccounts accounts;
    private final TransportLists lists;
    private final EntityManager entities;
    private final LogService logs;

    CarHirePlusController(JdbcClient jdbc, CarHireController hire, StorageService storage, TradeService trade, PostingService posting,
                          SystemAccounts accounts, TransportLists lists, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.hire = hire;
        this.storage = storage;
        this.trade = trade;
        this.posting = posting;
        this.accounts = accounts;
        this.lists = lists;
        this.entities = entities;
        this.logs = logs;
    }

    // ---- which cars are free, and the calendar

    @GetMapping("/availability")
    @PreAuthorize("hasAuthority('CAR.BOOKING.VIEW')")
    List<Map<String, Object>> availability(@RequestParam LocalDateTime from, @RequestParam LocalDateTime to, @RequestParam(required = false) Long customerId) {
        if (!to.isAfter(from)) {
            throw ApiException.bad("The end must come after the start");
        }
        RequestContext c = RequestContext.get();
        long days = Math.max(1, (Duration.between(from, to).toMinutes() + 1439) / 1440);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> car : jdbc.sql("""
                        select r.vehicle_id vehicleId, v.reg_number regNumber, concat(coalesce(v.make, ''), ' ', coalesce(v.model, '')) car, r.category, r.daily, r.weekly, r.deposit
                        from car_rate r join fleet_vehicle v on v.id = r.vehicle_id
                        where r.company_id = ? and r.tenant_id = ? and r.for_hire and v.active and v.status = 'ACTIVE'
                          and not exists (select 1 from car_booking b where b.vehicle_id = r.vehicle_id and b.status in ('BOOKED', 'OUT') and b.pickup_on < ? and b.return_due > ?)
                        order by r.daily, v.reg_number""").params(c.companyId(), c.tenantId(), to, from).query().listOfRows()) {
            Map<String, Object> row = new LinkedHashMap<>(car);
            Map<String, Object> rule = hire.price(((Number) car.get("vehicleId")).longValue(), customerId, from.toLocalDate());
            if (rule != null) {
                row.put("daily", rule.get("daily"));
                row.put("weekly", rule.get("weekly"));
                row.put("rateName", rule.get("name"));
            }
            BigDecimal daily = (BigDecimal) row.get("daily"), weekly = (BigDecimal) row.get("weekly");
            BigDecimal estimate = daily.multiply(BigDecimal.valueOf(days));
            if (weekly != null && weekly.signum() > 0 && days >= 7) {
                estimate = estimate.min(weekly.multiply(BigDecimal.valueOf(days / 7)).add(daily.multiply(BigDecimal.valueOf(days % 7)).min(weekly)));
            }
            row.put("days", days);
            row.put("estimate", estimate);
            out.add(row);
        }
        return out;
    }

    @GetMapping("/calendar")
    @PreAuthorize("hasAuthority('CAR.BOOKING.VIEW')")
    Map<String, Object> calendar(@RequestParam LocalDate from, @RequestParam(defaultValue = "14") int days) {
        RequestContext c = RequestContext.get();
        LocalDate to = from.plusDays(Math.min(62, Math.max(7, days)));
        return Map.of("cars", jdbc.sql("""
                                select r.vehicle_id vehicleId, v.reg_number regNumber, concat(coalesce(v.make, ''), ' ', coalesce(v.model, '')) car, v.status
                                from car_rate r join fleet_vehicle v on v.id = r.vehicle_id where r.company_id = ? and r.tenant_id = ? and r.for_hire and v.active order by v.reg_number""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "bookings", jdbc.sql("""
                                select b.id, b.number, b.vehicle_id vehicleId, b.status, p.name customer, cast(date(b.pickup_on) as char) fromDay,
                                  cast(date(coalesce(b.returned_on, b.return_due)) as char) toDay
                                from car_booking b join party p on p.id = b.customer_id
                                where b.company_id = ? and b.tenant_id = ? and b.status in ('BOOKED', 'OUT', 'RETURNED') and b.pickup_on < ? and coalesce(b.returned_on, b.return_due) >= ?""")
                        .params(c.companyId(), c.tenantId(), to, from).query().listOfRows());
    }

    // ---- one booking

    /** Everything about a hire: for its screen and for the printed agreement. */
    @GetMapping("/{id}/detail")
    @PreAuthorize("hasAuthority('CAR.BOOKING.VIEW')")
    Map<String, Object> detail(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        hire.any(id);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("booking", jdbc.sql("""
                        select b.id, b.number, b.status, v.reg_number regNumber, concat(coalesce(v.make, ''), ' ', coalesce(v.model, '')) car, v.colour, p.name customer, p.phone customerPhone,
                          p.address customerAddress, b.driver_name driverName, b.driver_phone driverPhone, b.id_number idNumber, b.licence_no licenceNo, cast(b.licence_expiry as char) licenceExpiry,
                          b.second_driver secondDriver, date_format(b.pickup_on, '%Y-%m-%d %H:%i') pickupOn, date_format(b.return_due, '%Y-%m-%d %H:%i') returnDue,
                          date_format(b.returned_on, '%Y-%m-%d %H:%i') returnedOn, b.pickup_place pickupPlace, b.return_place returnPlace, b.daily, b.weekly, b.rate_name rateName,
                          b.free_km freeKm, b.extra_km extraKm, b.fuel_eighth fuelEighth, b.deposit_due depositDue, b.deposit_held depositHeld, b.excess, b.odo_out odoOut, b.fuel_out fuelOut,
                          b.odo_in odoIn, b.fuel_in fuelIn, b.notes, b.damage_notes damageNotes, cast(b.quote_until as char) quoteUntil, b.customer_id customerId, b.vehicle_id vehicleId
                        from car_booking b join fleet_vehicle v on v.id = b.vehicle_id join party p on p.id = b.customer_id where b.id = ?""").param(id).query().singleRow());
        out.put("company", jdbc.sql("select name, coalesce(address, '') address, coalesce(phone, '') phone, coalesce(email, '') email from company where id = ?").param(c.companyId()).query().singleRow());
        out.put("extras", jdbc.sql("select name, amount, per_day perDay from car_booking_extra where booking_id = ?").param(id).query().listOfRows());
        out.put("terms", settings().get("terms"));
        out.put("minAge", settings().get("minAge"));
        out.put("signatures", jdbc.sql("select moment, name, image, cast(at as char) at from car_signature where booking_id = ?").param(id).query().listOfRows());
        out.put("files", jdbc.sql("select id, kind, file_name fileName, note, uploaded_by uploadedBy from car_file where booking_id = ? order by id").param(id).query().listOfRows());
        out.put("events", jdbc.sql("select kind, detail, actor, cast(at as char) at from car_event where booking_id = ? order by id").param(id).query().listOfRows());
        out.put("fines", jdbc.sql("select id, kind, amount, admin_fee adminFee, status, cast(happened_on as char) happenedOn from car_fine where booking_id = ?").param(id).query().listOfRows());
        out.put("blocked", jdbc.sql("select reason from car_block where company_id = ? and customer_id = (select customer_id from car_booking where id = ?)")
                .params(c.companyId(), id).query(String.class).optional().orElse(null));
        return out;
    }

    @PostMapping("/{id}/confirm")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void confirm(@PathVariable long id) {
        Map<String, Object> b = hire.any(id);
        if (!"QUOTE".equals(b.get("status"))) {
            throw ApiException.bad("Only a quotation is confirmed");
        }
        long vehicle = ((Number) b.get("vehicle_id")).longValue();
        jdbc.sql("select vehicle_id from car_rate where vehicle_id = ? for update").param(vehicle).query(Long.class).list();
        hire.free(vehicle, when(b.get("pickup_on")), when(b.get("return_due")), id);
        jdbc.sql("update car_booking set status = 'BOOKED', quote_until = null where id = ?").param(id).update();
        hire.event(id, "CONFIRMED", null);
    }

    @PostMapping("/{id}/extend")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void extend(@PathVariable long id, @Valid @RequestBody Extend r) {
        Map<String, Object> b = hire.any(id);
        if (!List.of("BOOKED", "OUT").contains(b.get("status"))) {
            throw ApiException.bad("Only a booking or a car that is out can be changed");
        }
        if (!r.returnDue().isAfter(when(b.get("pickup_on")))) {
            throw ApiException.bad("The car must come back after it goes out");
        }
        if (LocalDate.parse(String.valueOf(b.get("licence_expiry"))).isBefore(r.returnDue().toLocalDate())) {
            throw ApiException.bad("The driver's licence expires before that date");
        }
        long vehicle = ((Number) b.get("vehicle_id")).longValue();
        jdbc.sql("select vehicle_id from car_rate where vehicle_id = ? for update").param(vehicle).query(Long.class).list();
        hire.free(vehicle, when(b.get("pickup_on")), r.returnDue(), id);
        jdbc.sql("update car_booking set return_due = ? where id = ?").params(r.returnDue(), id).update();
        hire.event(id, "EXTENDED", "Now due " + r.returnDue().toString().replace('T', ' '));
    }

    /** The car breaks down or must be changed: the hire carries on in another, and the kilometres add up. */
    @PostMapping("/{id}/swap")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void swap(@PathVariable long id, @Valid @RequestBody Swap r) {
        Map<String, Object> b = hire.any(id);
        if (!"OUT".equals(b.get("status"))) {
            throw ApiException.bad("Only a car that is out can be swapped");
        }
        long old = ((Number) b.get("vehicle_id")).longValue();
        if (old == r.vehicleId()) {
            throw ApiException.bad("Choose a different car");
        }
        int odoOut = ((Number) b.get("odo_out")).intValue();
        if (r.oldOdometer() < odoOut) {
            throw ApiException.bad("The first car's odometer read " + odoOut + " when it left");
        }
        jdbc.sql("select vehicle_id from car_rate where vehicle_id = ? for update").param(r.vehicleId()).query(Long.class).optional().orElseThrow(() -> ApiException.bad("That car has no hire rate"));
        hire.free(r.vehicleId(), LocalDateTime.now(), when(b.get("return_due")), id);
        String was = (String) hire.vehicle(old).get("reg_number"), now = (String) hire.vehicle(r.vehicleId()).get("reg_number");
        jdbc.sql("update car_booking set vehicle_id = ?, km_before = km_before + ?, odo_out = ? where id = ?").params(r.vehicleId(), r.oldOdometer() - odoOut, r.newOdometer(), id).update();
        jdbc.sql("update fleet_vehicle set odometer = greatest(coalesce(odometer, 0), ?) where id = ?").params(r.oldOdometer(), old).update();
        hire.event(id, "SWAPPED", was + " at " + r.oldOdometer() + " km for " + now + " at " + r.newOdometer() + " km: " + r.reason());
        logs.audit("SWAP", "CarBooking", id, null, r);
    }

    @PostMapping("/{id}/sign")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void sign(@PathVariable long id, @Valid @RequestBody Sign r) {
        hire.any(id);
        jdbc.sql("insert into car_signature (booking_id, moment, name, image, at) values (?, ?, ?, ?, utc_timestamp(6)) on duplicate key update name = values(name), image = values(image), at = values(at)")
                .params(id, r.moment(), r.name().trim(), r.image()).update();
        hire.event(id, "SIGNED", r.name().trim() + (r.moment().equals("OUT") ? " at hand-over" : " at return"));
    }

    // ---- documents and photos

    @PostMapping(value = "/{id}/files", consumes = "multipart/form-data")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void upload(@PathVariable long id, @RequestParam MultipartFile file, @RequestParam String kind, @RequestParam(required = false) String note) throws IOException {
        RequestContext c = RequestContext.get();
        hire.any(id);
        if (!kind.matches("ID|LICENCE|PHOTO_OUT|PHOTO_IN|OTHER")) {
            throw ApiException.bad("Say what the file is");
        }
        StorageService.Stored s = storage.save(file.getOriginalFilename(), file.getBytes(), "CARHIRE", "CAR_BOOKING", id);
        jdbc.sql("insert into car_file (tenant_id, company_id, booking_id, kind, file_id, file_name, note, uploaded_by, uploaded_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), id, kind, s.id(), s.fileName(), note == null || note.length() <= 200 ? note : note.substring(0, 200), c.actor())).update();
        hire.event(id, "FILE", kind.replace('_', ' ').toLowerCase() + ": " + s.fileName());
    }

    @GetMapping("/files/{fileId}/download")
    @PreAuthorize("hasAuthority('CAR.BOOKING.VIEW')")
    ResponseEntity<InputStreamResource> download(@PathVariable long fileId) {
        RequestContext c = RequestContext.get();
        long stored = jdbc.sql("select file_id from car_file where id = ? and company_id = ? and tenant_id = ?").params(fileId, c.companyId(), c.tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        StorageService.Download d = storage.openAny(stored);
        logs.audit("EXPORT", "CarHireFile", fileId, null, d.fileName());
        return ResponseEntity.ok().header("Content-Type", d.contentType()).header("Content-Length", String.valueOf(d.size()))
                .header("Content-Disposition", ContentDisposition.attachment().filename(d.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").body(new InputStreamResource(d.content()));
    }

    // ---- customers who may not hire

    @PostMapping("/customers/{customerId}/block")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void block(@PathVariable long customerId, @Valid @RequestBody Block r) {
        RequestContext c = RequestContext.get();
        customer(customerId);
        jdbc.sql("insert into car_block (company_id, customer_id, tenant_id, reason) values (?, ?, ?, ?) on duplicate key update reason = values(reason)")
                .params(c.companyId(), customerId, c.tenantId(), r.reason().trim()).update();
        logs.audit("BLOCK", "CarCustomer", customerId, null, r);
    }

    @DeleteMapping("/customers/{customerId}/block")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void unblock(@PathVariable long customerId) {
        jdbc.sql("delete from car_block where company_id = ? and customer_id = ?").params(RequestContext.get().companyId(), customerId).update();
        logs.audit("UNBLOCK", "CarCustomer", customerId, null, null);
    }

    // ---- fines that arrive after the hire

    @GetMapping("/fines")
    @PreAuthorize("hasAuthority('CAR.BOOKING.VIEW')")
    Map<String, Object> fines() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> kinds = lists.options("CAR_FINE_KIND");
        return Map.of("kinds", kinds, "items", jdbc.sql("""
                        select f.id, v.reg_number regNumber, f.kind, date_format(f.happened_on, '%Y-%m-%d %H:%i') happenedOn, f.reference, f.amount, f.admin_fee adminFee, f.status,
                          b.number booking, p.name customer
                        from car_fine f join fleet_vehicle v on v.id = f.vehicle_id left join car_booking b on b.id = f.booking_id left join party p on p.id = b.customer_id
                        where f.company_id = ? and f.tenant_id = ? order by f.id desc limit 200""").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    /** Records a fine and finds who had the car at that moment. */
    @PostMapping("/fines")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    Map<String, Object> addFine(@Valid @RequestBody Fine r) {
        RequestContext c = RequestContext.get();
        hire.vehicle(r.vehicleId());
        lists.require("CAR_FINE_KIND", r.kind());
        Long booking = jdbc.sql("""
                        select id from car_booking where company_id = ? and vehicle_id = ? and status in ('OUT', 'RETURNED') and pickup_on <= ? and coalesce(returned_on, greatest(return_due, now())) >= ?
                        order by pickup_on desc limit 1""").params(c.companyId(), r.vehicleId(), r.happenedOn(), r.happenedOn()).query(Long.class).optional().orElse(null);
        jdbc.sql("insert into car_fine (tenant_id, company_id, vehicle_id, booking_id, kind, happened_on, reference, amount, admin_fee, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.vehicleId(), booking, r.kind(), r.happenedOn(), r.reference(), r.amount(), r.adminFee() == null ? BigDecimal.ZERO : r.adminFee())).update();
        String who = booking == null ? null : jdbc.sql("select concat(b.number, ' ', p.name) from car_booking b join party p on p.id = b.customer_id where b.id = ?").param(booking).query(String.class).single();
        return Map.of("hirer", who == null ? "" : who);
    }

    @PostMapping("/fines/{id}/recharge")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    Map<String, Object> recharge(@PathVariable long id) {
        Map<String, Object> f = openFine(id);
        if (f.get("booking_id") == null) {
            throw ApiException.bad("Nobody had the car then, so there is nobody to charge");
        }
        Map<String, Object> b = hire.any(((Number) f.get("booking_id")).longValue());
        accounts.ensureFor("CAR_HIRE_INCOME");
        long income = posting.account("CAR_HIRE_INCOME");
        String name = lists.options("CAR_FINE_KIND").stream().filter(k -> k.get("id").equals(f.get("kind"))).map(k -> (String) k.get("name")).findFirst().orElse((String) f.get("kind"));
        List<TradeService.Line> lines = new ArrayList<>();
        lines.add(new TradeService.Line(null, income, name + " " + String.valueOf(f.get("happened_on")).replace('T', ' ') + " (" + b.get("number") + ")", BigDecimal.ONE, (BigDecimal) f.get("amount"), null, null));
        if (((BigDecimal) f.get("admin_fee")).signum() > 0) {
            lines.add(new TradeService.Line(null, income, "Administration fee", BigDecimal.ONE, (BigDecimal) f.get("admin_fee"), null, null));
        }
        LocalDate today = LocalDate.now();
        String base = jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(((Number) b.get("customer_id")).longValue(), today, today, base, null, false,
                (String) b.get("number"), "Charged after the hire", null, lines));
        entities.flush();
        jdbc.sql("update car_fine set status = 'RECHARGED', invoice_id = ? where id = ?").params(invoice.getId(), id).update();
        hire.event(((Number) f.get("booking_id")).longValue(), "FINE", name + " recharged");
        return Map.of("invoiceId", invoice.getId(), "total", invoice.getTotal());
    }

    @PostMapping("/fines/{id}/waive")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void waive(@PathVariable long id) {
        openFine(id);
        jdbc.sql("update car_fine set status = 'WAIVED' where id = ?").param(id).update();
        logs.audit("WAIVE", "CarFine", id, null, null);
    }

    // ---- what each car earns and costs

    @GetMapping("/report")
    @PreAuthorize("hasAuthority('CAR.BOOKING.VIEW')")
    List<Map<String, Object>> report(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        if (to.isBefore(from) || from.plusYears(2).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to two years");
        }
        long span = to.toEpochDay() - from.toEpochDay() + 1;
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> car : jdbc.sql("""
                        select r.vehicle_id vehicleId, v.reg_number regNumber, concat(coalesce(v.make, ''), ' ', coalesce(v.model, '')) car
                        from car_rate r join fleet_vehicle v on v.id = r.vehicle_id where r.company_id = ? and r.tenant_id = ? order by v.reg_number""")
                .params(c.companyId(), c.tenantId()).query().listOfRows()) {
            long vehicle = ((Number) car.get("vehicleId")).longValue();
            Map<String, Object> row = new LinkedHashMap<>(car);
            Map<String, Object> hired = jdbc.sql("""
                            select count(*) hires, coalesce(sum(greatest(0, datediff(least(date(coalesce(returned_on, return_due)), ?), greatest(date(pickup_on), ?)) + 1)), 0) days
                            from car_booking where company_id = ? and vehicle_id = ? and status in ('OUT', 'RETURNED') and date(pickup_on) <= ? and date(coalesce(returned_on, return_due)) >= ?""")
                    .params(to, from, c.companyId(), vehicle, to, from).query().singleRow();
            long days = Math.min(span, ((Number) hired.get("days")).longValue());
            BigDecimal income = jdbc.sql("""
                            select coalesce(sum(d.net_total), 0) from car_booking b join trade_document d on d.id = b.invoice_id
                            where b.company_id = ? and b.vehicle_id = ? and d.status = 'POSTED' and d.document_date between ? and ?""")
                    .params(c.companyId(), vehicle, from, to).query(BigDecimal.class).single();
            BigDecimal fuel = jdbc.sql("select coalesce(sum(amount), 0) from fleet_fuel where company_id = ? and vehicle_id = ? and fill_date between ? and ?")
                    .params(c.companyId(), vehicle, from, to).query(BigDecimal.class).single();
            BigDecimal repairs = jdbc.sql("select coalesce(sum(cost), 0) from fleet_service where company_id = ? and vehicle_id = ? and service_date between ? and ?")
                    .params(c.companyId(), vehicle, from, to).query(BigDecimal.class).single();
            row.put("hires", hired.get("hires"));
            row.put("daysHired", days);
            row.put("utilisation", BigDecimal.valueOf(days * 100.0 / span).setScale(1, RoundingMode.HALF_UP));
            row.put("income", income);
            row.put("fuel", fuel);
            row.put("repairs", repairs);
            row.put("profit", income.subtract(fuel).subtract(repairs));
            out.add(row);
        }
        return out;
    }

    // ---- settings and prices

    @GetMapping("/settings")
    @PreAuthorize("hasAnyAuthority('CAR.BOOKING.VIEW', 'CAR.RATE.VIEW')")
    Map<String, Object> settings() {
        Map<String, Object> s = jdbc.sql("select terms, excess, min_age minAge from car_setting where company_id = ? and tenant_id = ?")
                .params(RequestContext.get().companyId(), RequestContext.get().tenantId()).query().listOfRows().stream().findFirst().orElse(null);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("terms", s == null || s.get("terms") == null ? USUAL_TERMS : s.get("terms"));
        out.put("excess", s == null ? BigDecimal.ZERO : s.get("excess"));
        out.put("minAge", s == null ? 23 : s.get("minAge"));
        return out;
    }

    @PutMapping("/settings")
    @PreAuthorize("hasAuthority('CAR.RATE.EDIT')")
    void saveSettings(@Valid @RequestBody Settings r) {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into car_setting (company_id, tenant_id, terms, excess, min_age) values (?, ?, ?, ?, ?) on duplicate key update terms = values(terms), excess = values(excess), min_age = values(min_age)")
                .params(Arrays.asList(c.companyId(), c.tenantId(), r.terms() == null || r.terms().isBlank() ? null : r.terms(), r.excess(), r.minAge())).update();
        logs.audit("SAVE", "CarHireSettings", c.companyId(), null, Map.of("excess", r.excess()));
    }

    @GetMapping("/price-rules")
    @PreAuthorize("hasAuthority('CAR.PRICE.VIEW')")
    PageResult<Map<String, Object>> priceRules(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        return Listing.inMemory(jdbc.sql("""
                        select r.id, r.name, r.customer_id customerId, r.category, r.vehicle_id vehicleId, cast(r.starts_on as char) startsOn, cast(r.ends_on as char) endsOn, r.daily, r.weekly, r.active,
                          coalesce(p.name, 'Everyone') customer, coalesce(v.reg_number, r.category, 'All cars') appliesTo
                        from car_price_rule r left join party p on p.id = r.customer_id left join fleet_vehicle v on v.id = r.vehicle_id
                        where r.company_id = ? and r.tenant_id = ? order by r.name""").params(c.companyId(), c.tenantId()).query().listOfRows(), params,
                r -> r.get("name") + " " + r.get("customer") + " " + r.get("appliesTo"));
    }

    @GetMapping("/price-rules/options")
    @PreAuthorize("hasAuthority('CAR.PRICE.VIEW')")
    Map<String, Object> priceOptions() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> categories = lists.options("CAR_CATEGORY");
        return Map.of("categories", categories,
                "customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "vehicles", jdbc.sql("select r.vehicle_id id, v.reg_number name from car_rate r join fleet_vehicle v on v.id = r.vehicle_id where r.company_id = ? and r.tenant_id = ? order by v.reg_number").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PostMapping("/price-rules")
    @PreAuthorize("hasAuthority('CAR.PRICE.CREATE')")
    void addRule(@Valid @RequestBody PriceRule r) {
        saveRule(null, r);
    }

    @PutMapping("/price-rules/{id}")
    @PreAuthorize("hasAuthority('CAR.PRICE.EDIT')")
    void editRule(@PathVariable long id, @Valid @RequestBody PriceRule r) {
        saveRule(id, r);
    }

    private void saveRule(Long id, PriceRule r) {
        RequestContext c = RequestContext.get();
        if (r.startsOn() != null && r.endsOn() != null && r.endsOn().isBefore(r.startsOn())) {
            throw ApiException.bad("The season ends before it starts");
        }
        if (r.customerId() != null) {
            customer(r.customerId());
        }
        if (r.vehicleId() != null) {
            hire.vehicle(r.vehicleId());
        }
        lists.require("CAR_CATEGORY", r.category());
        List<Object> values = new ArrayList<>(Arrays.asList(r.name().trim(), r.customerId(), r.category() == null || r.category().isBlank() ? null : r.category(), r.vehicleId(),
                r.startsOn(), r.endsOn(), r.daily(), r.weekly(), !Boolean.FALSE.equals(r.active())));
        if (id == null) {
            values.add(c.tenantId());
            values.add(c.companyId());
            jdbc.sql("insert into car_price_rule (name, customer_id, category, vehicle_id, starts_on, ends_on, daily, weekly, active, tenant_id, company_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").params(values).update();
        } else {
            values.add(id);
            values.add(c.companyId());
            if (jdbc.sql("update car_price_rule set name = ?, customer_id = ?, category = ?, vehicle_id = ?, starts_on = ?, ends_on = ?, daily = ?, weekly = ?, active = ? where id = ? and company_id = ?").params(values).update() == 0) {
                throw ApiException.notFound();
            }
        }
        logs.audit("SAVE", "CarPriceRule", r.name(), null, r);
    }

    // ---- helpers

    private Map<String, Object> openFine(long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> f = jdbc.sql("select * from car_fine where id = ? and company_id = ? and tenant_id = ? for update").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (!"OPEN".equals(f.get("status"))) {
            throw ApiException.bad("Already dealt with");
        }
        return f;
    }

    private void customer(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown customer");
        }
    }

    private static LocalDateTime when(Object value) {
        return value instanceof LocalDateTime t ? t : ((java.sql.Timestamp) value).toLocalDateTime();
    }
}
