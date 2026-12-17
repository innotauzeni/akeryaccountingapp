package com.telaccount.accounting.carhire;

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
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * Hiring cars out: a car (a Fleet vehicle) with its rates, a booking that cannot overlap another, the deposit held as money
 * owed back, the check-out and return readings, and the invoice worked out from them (days or weeks, extra kilometres,
 * missing fuel, extras and damage). Money is in the company's base currency.
 */
@RestController
@RequestMapping("/api/car-hire")
@Transactional
class CarHireController {
    record RateRequest(@NotNull Long vehicleId, @Size(max = 40) String category, @NotNull @Positive BigDecimal daily, @PositiveOrZero BigDecimal weekly,
                       @PositiveOrZero Integer freeKm, @PositiveOrZero BigDecimal extraKm, @PositiveOrZero BigDecimal fuelEighth,
                       @PositiveOrZero BigDecimal deposit, Boolean forHire) {
    }

    record Extra(@NotBlank @Size(max = 40) String code, @NotNull @Positive BigDecimal amount, boolean perDay) {
    }

    record BookingRequest(@NotNull Long vehicleId, @NotNull Long customerId, @NotBlank @Size(max = 150) String driverName, @NotBlank @Size(max = 40) String licenceNo,
                          @NotNull LocalDate licenceExpiry, @NotNull LocalDateTime pickupOn, @NotNull LocalDateTime returnDue,
                          @Size(max = 500) String notes, List<@Valid @NotNull Extra> extras, Boolean quote, @Size(max = 150) String pickupPlace,
                          @Size(max = 150) String returnPlace, @Size(max = 40) String idNumber, @Size(max = 40) String driverPhone, @Size(max = 150) String secondDriver) {
    }

    record CheckOut(@NotNull @PositiveOrZero Integer odometer, @NotNull @Min(0) @Max(8) Integer fuel) {
    }

    record CheckIn(@NotNull @PositiveOrZero Integer odometer, @NotNull @Min(0) @Max(8) Integer fuel, @NotNull LocalDateTime returnedOn,
                   @PositiveOrZero BigDecimal damageCharge, @Size(max = 500) String damageNotes, Long taxCodeId) {
    }

    record Money(@NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @NotNull Long accountId) {
    }

    private final JdbcClient jdbc;
    private final TradeService trade;
    private final PostingService posting;
    private final JournalService journals;
    private final SystemAccounts accounts;
    private final TransportLists lists;
    private final EntityManager entities;
    private final LogService logs;

    CarHireController(JdbcClient jdbc, TradeService trade, PostingService posting, JournalService journals, SystemAccounts accounts,
                      TransportLists lists, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.trade = trade;
        this.posting = posting;
        this.journals = journals;
        this.accounts = accounts;
        this.lists = lists;
        this.entities = entities;
        this.logs = logs;
    }

    // ---- cars and rates

    @GetMapping("/rates")
    @PreAuthorize("hasAuthority('CAR.RATE.VIEW')")
    PageResult<Map<String, Object>> rates(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select r.vehicle_id id, r.vehicle_id vehicleId, v.reg_number regNumber, concat(coalesce(v.make, ''), ' ', coalesce(v.model, '')) car, r.category,
                          r.daily, r.weekly, r.free_km freeKm, r.extra_km extraKm, r.fuel_eighth fuelEighth, r.deposit, r.for_hire forHire,
                          case when exists (select 1 from car_booking b where b.vehicle_id = r.vehicle_id and b.status = 'OUT') then 'Out'
                               when v.status <> 'ACTIVE' then v.status else 'In' end position
                        from car_rate r join fleet_vehicle v on v.id = r.vehicle_id where r.company_id = ? and r.tenant_id = ? order by v.reg_number""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
        return Listing.inMemory(rows, params, r -> r.get("regNumber") + " " + r.get("car") + " " + r.get("category"));
    }

    @GetMapping("/rates/options")
    @PreAuthorize("hasAuthority('CAR.RATE.VIEW')")
    Map<String, Object> rateOptions() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> categories = lists.options("CAR_CATEGORY");
        return Map.of("categories", categories, "vehicles", jdbc.sql("select id, concat(reg_number, ' ', coalesce(make, ''), ' ', coalesce(model, '')) name from fleet_vehicle "
                + "where company_id = ? and tenant_id = ? and active order by reg_number").params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PostMapping("/rates")
    @PreAuthorize("hasAuthority('CAR.RATE.CREATE')")
    void addRate(@Valid @RequestBody RateRequest r) {
        saveRate(r);
    }

    @PutMapping("/rates/{id}")
    @PreAuthorize("hasAuthority('CAR.RATE.EDIT')")
    void editRate(@PathVariable long id, @Valid @RequestBody RateRequest r) {
        saveRate(new RateRequest(id, r.category(), r.daily(), r.weekly(), r.freeKm(), r.extraKm(), r.fuelEighth(), r.deposit(), r.forHire()));
    }

    private void saveRate(RateRequest r) {
        RequestContext c = RequestContext.get();
        vehicle(r.vehicleId());
        lists.require("CAR_CATEGORY", r.category());
        jdbc.sql("""
                        insert into car_rate (vehicle_id, tenant_id, company_id, category, daily, weekly, free_km, extra_km, fuel_eighth, deposit, for_hire)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        on duplicate key update category = values(category), daily = values(daily), weekly = values(weekly), free_km = values(free_km),
                          extra_km = values(extra_km), fuel_eighth = values(fuel_eighth), deposit = values(deposit), for_hire = values(for_hire)""")
                .params(Arrays.asList(r.vehicleId(), c.tenantId(), c.companyId(), r.category() == null || r.category().isBlank() ? null : r.category(), r.daily(), r.weekly(),
                        r.freeKm() == null ? 0 : r.freeKm(), zero(r.extraKm()), zero(r.fuelEighth()), zero(r.deposit()), !Boolean.FALSE.equals(r.forHire()))).update();
        logs.audit("SAVE", "CarRate", r.vehicleId(), null, r);
    }

    // ---- bookings

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('CAR.BOOKING.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> extras = lists.options("CAR_EXTRA");
        return Map.of("extras", extras,
                "cars", jdbc.sql("""
                        select r.vehicle_id id, concat(v.reg_number, ' ', coalesce(v.make, ''), ' ', coalesce(v.model, '')) name, r.daily, r.weekly, r.deposit, v.odometer
                        from car_rate r join fleet_vehicle v on v.id = r.vehicle_id where r.company_id = ? and r.tenant_id = ? and r.for_hire and v.active and v.status = 'ACTIVE'
                        order by v.reg_number""").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active and code like '1%' order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "taxes", jdbc.sql("select id, concat(code, ' ', rate, '%') name from tax_code where company_id = ? and tenant_id = ? and active order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @GetMapping
    @PreAuthorize("hasAuthority('CAR.BOOKING.VIEW')")
    List<Map<String, Object>> bookings(@RequestParam(defaultValue = "") String status) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select b.id, b.number, b.status, v.reg_number regNumber, concat(coalesce(v.make, ''), ' ', coalesce(v.model, '')) car, p.name customer, b.driver_name driverName,
                          date_format(b.pickup_on, '%Y-%m-%d %H:%i') pickupOn, date_format(b.return_due, '%Y-%m-%d %H:%i') returnDue,
                          date_format(b.returned_on, '%Y-%m-%d %H:%i') returnedOn, b.daily, b.weekly, b.vehicle_id vehicleId, b.customer_id customerId, b.rate_name rateName, b.deposit_due depositDue, b.deposit_held depositHeld, b.odo_out odoOut,
                          b.status = 'OUT' and b.return_due < now() overdue, b.invoice_id invoiceId, d.document_number invoiceNumber, d.status invoiceStatus,
                          d.total invoiceTotal, d.total - d.settled invoiceOwing
                        from car_booking b join fleet_vehicle v on v.id = b.vehicle_id join party p on p.id = b.customer_id left join trade_document d on d.id = b.invoice_id
                        where b.company_id = ? and b.tenant_id = ? and (? = '' or b.status = ?)
                        order by field(b.status, 'OUT', 'BOOKED', 'QUOTE', 'RETURNED', 'CANCELLED'), b.pickup_on desc limit 300""")
                .params(c.companyId(), c.tenantId(), status, status).query().listOfRows();
    }

    @PostMapping
    @PreAuthorize("hasAuthority('CAR.BOOKING.CREATE')")
    Map<String, Object> book(@Valid @RequestBody BookingRequest r) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first");
        }
        if (!r.returnDue().isAfter(r.pickupOn())) {
            throw ApiException.bad("The car must come back after it goes out");
        }
        if (r.licenceExpiry().isBefore(r.returnDue().toLocalDate())) {
            throw ApiException.bad("The driver's licence expires before the car is due back");
        }
        // Locking the car stops two people booking it for the same days at once.
        Map<String, Object> rate = jdbc.sql("select daily, weekly, free_km, extra_km, fuel_eighth, deposit, for_hire from car_rate where vehicle_id = ? and company_id = ? and tenant_id = ? for update")
                .params(r.vehicleId(), c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("That car has no hire rate"));
        if (!flag(rate.get("for_hire"))) {
            throw ApiException.bad("That car is not for hire");
        }
        boolean quote = Boolean.TRUE.equals(r.quote());
        if (!quote) {
            free(r.vehicleId(), r.pickupOn(), r.returnDue(), 0);
        }
        jdbc.sql("select reason from car_block where company_id = ? and customer_id = ?").params(c.companyId(), r.customerId()).query(String.class).optional().ifPresent(reason -> {
            throw ApiException.bad("This customer is blocked: " + reason);
        });
        // a corporate price for this customer beats a seasonal price, which beats the car's usual one
        Map<String, Object> rule = price(r.vehicleId(), r.customerId(), r.pickupOn().toLocalDate());
        if (rule != null) {
            rate.put("daily", rule.get("daily"));
            rate.put("weekly", rule.get("weekly"));
        }
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'").params(r.customerId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the customer");
        }
        String number = "CH-%05d".formatted(jdbc.sql("select count(*) + 1 from car_booking where company_id = ?").param(c.companyId()).query(Long.class).single());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into car_booking (tenant_id, company_id, branch_id, number, vehicle_id, customer_id, driver_name, licence_no, licence_expiry, pickup_on, return_due, status,
                          daily, weekly, free_km, extra_km, fuel_eighth, deposit_due, notes, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), number, r.vehicleId(), r.customerId(), r.driverName().trim(), r.licenceNo().trim(), r.licenceExpiry(),
                        r.pickupOn(), r.returnDue(), quote ? "QUOTE" : "BOOKED", rate.get("daily"), rate.get("weekly"), rate.get("free_km"), rate.get("extra_km"), rate.get("fuel_eighth"), rate.get("deposit"),
                        r.notes(), c.actor())).update(key);
        long id = key.getKey().longValue();
        BigDecimal excess = jdbc.sql("select excess from car_setting where company_id = ?").param(c.companyId()).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO);
        jdbc.sql("update car_booking set quote_until = ?, pickup_place = ?, return_place = ?, id_number = ?, driver_phone = ?, second_driver = ?, excess = ?, rate_name = ? where id = ?")
                .params(Arrays.asList(quote ? LocalDate.now().plusDays(7) : null, r.pickupPlace(), r.returnPlace(), r.idNumber(), r.driverPhone(), r.secondDriver(), excess, rule == null ? null : rule.get("name"), id)).update();
        event(id, quote ? "QUOTE" : "BOOKED", null);
        for (Extra x : r.extras() == null ? List.<Extra>of() : r.extras()) {
            lists.require("CAR_EXTRA", x.code());
            String name = jdbc.sql("select name from transport_list where company_id = ? and list_key = 'CAR_EXTRA' and code = ?").params(c.companyId(), x.code()).query(String.class).single();
            jdbc.sql("insert into car_booking_extra (booking_id, code, name, amount, per_day) values (?, ?, ?, ?, ?)").params(id, x.code(), name, x.amount(), x.perDay()).update();
        }
        logs.audit("CREATE", "CarBooking", id, null, r);
        return Map.of("id", id, "number", number);
    }

    @PostMapping("/{id}/cancel")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void cancel(@PathVariable long id) {
        Map<String, Object> b = any(id);
        if (!List.of("BOOKED", "QUOTE").contains(b.get("status"))) {
            throw ApiException.bad("Only a quotation or a booking that has not started can be cancelled");
        }
        if (((BigDecimal) b.get("deposit_held")).signum() > 0) {
            throw ApiException.bad("Refund the deposit first");
        }
        jdbc.sql("update car_booking set status = 'CANCELLED' where id = ?").param(id).update();
        logs.audit("CANCEL", "CarBooking", id, null, null);
    }

    @PostMapping("/{id}/check-out")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void checkOut(@PathVariable long id, @Valid @RequestBody CheckOut r) {
        Map<String, Object> b = booking(id, "BOOKED");
        long vehicle = ((Number) b.get("vehicle_id")).longValue();
        if (jdbc.sql("select count(*) from car_booking where vehicle_id = ? and status = 'OUT'").param(vehicle).query(Long.class).single() > 0) {
            throw ApiException.bad("That car has not come back from its last hire");
        }
        if (((BigDecimal) b.get("deposit_held")).compareTo((BigDecimal) b.get("deposit_due")) < 0) {
            throw ApiException.bad("Take the deposit of " + money((BigDecimal) b.get("deposit_due")) + " before the car leaves");
        }
        jdbc.sql("update car_booking set status = 'OUT', odo_out = ?, fuel_out = ? where id = ?").params(r.odometer(), r.fuel(), id).update();
        event(id, "HANDOVER", "Odometer " + r.odometer() + ", fuel " + r.fuel() + "/8");
        logs.audit("CHECK_OUT", "CarBooking", id, null, r);
    }

    /** The car is back: the charges are worked out and put on a draft invoice for someone to check and post. */
    @PostMapping("/{id}/check-in")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    Map<String, Object> checkIn(@PathVariable long id, @Valid @RequestBody CheckIn r) {
        Map<String, Object> b = booking(id, "OUT");
        LocalDateTime pickup = when(b.get("pickup_on"));
        int odoOut = ((Number) b.get("odo_out")).intValue();
        if (r.odometer() < odoOut) {
            throw ApiException.bad("The odometer read " + odoOut + " when the car left");
        }
        if (!r.returnedOn().isAfter(pickup)) {
            throw ApiException.bad("The car cannot come back before it left");
        }
        // every started 24 hours is a day
        long days = Math.max(1, (Duration.between(pickup, r.returnedOn()).toMinutes() + 24 * 60 - 1) / (24 * 60));
        BigDecimal daily = (BigDecimal) b.get("daily"), weekly = (BigDecimal) b.get("weekly");
        BigDecimal vehicleCost = BigDecimal.valueOf(days).multiply(daily);
        String period = days + (days == 1 ? " day" : " days");
        if (weekly != null && weekly.signum() > 0 && days >= 7) {
            BigDecimal byWeek = weekly.multiply(BigDecimal.valueOf(days / 7)).add(daily.multiply(BigDecimal.valueOf(days % 7)).min(weekly));
            vehicleCost = vehicleCost.min(byWeek);
        }
        accounts.ensureFor("CAR_HIRE_INCOME");
        long income = posting.account("CAR_HIRE_INCOME");
        Map<String, Object> car = vehicle(((Number) b.get("vehicle_id")).longValue());
        Long centre = car.get("cost_centre_id") == null ? null : ((Number) car.get("cost_centre_id")).longValue();
        List<TradeService.Line> lines = new ArrayList<>();
        lines.add(line(income, "Hire of " + car.get("reg_number") + ", " + period + " (" + b.get("number") + ")", BigDecimal.ONE, vehicleCost, r.taxCodeId(), centre));
        long over = ((Number) b.get("km_before")).longValue() + r.odometer() - odoOut - days * ((Number) b.get("free_km")).longValue();
        BigDecimal extraKm = (BigDecimal) b.get("extra_km");
        if (((Number) b.get("free_km")).intValue() > 0 && over > 0 && extraKm.signum() > 0) {
            lines.add(line(income, "Extra kilometres", BigDecimal.valueOf(over), extraKm, r.taxCodeId(), centre));
        }
        int missing = ((Number) b.get("fuel_out")).intValue() - r.fuel();
        BigDecimal eighth = (BigDecimal) b.get("fuel_eighth");
        if (missing > 0 && eighth.signum() > 0) {
            lines.add(line(income, "Fuel not returned (eighths of a tank)", BigDecimal.valueOf(missing), eighth, r.taxCodeId(), centre));
        }
        for (Map<String, Object> x : jdbc.sql("select name, amount, per_day from car_booking_extra where booking_id = ?").param(id).query().listOfRows()) {
            lines.add(line(income, (String) x.get("name"), flag(x.get("per_day")) ? BigDecimal.valueOf(days) : BigDecimal.ONE, (BigDecimal) x.get("amount"), r.taxCodeId(), centre));
        }
        if (r.damageCharge() != null && r.damageCharge().signum() > 0) {
            lines.add(line(income, "Damage: " + (r.damageNotes() == null || r.damageNotes().isBlank() ? "see the return record" : r.damageNotes().trim()), BigDecimal.ONE, r.damageCharge(), r.taxCodeId(), centre));
        }
        LocalDate today = LocalDate.now();
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(((Number) b.get("customer_id")).longValue(), today, today, baseCurrency(), null, false,
                (String) b.get("number"), "Car hire " + b.get("number"), null, lines));
        entities.flush();
        jdbc.sql("update car_booking set status = 'RETURNED', returned_on = ?, odo_in = ?, fuel_in = ?, damage_notes = ?, invoice_id = ? where id = ?")
                .params(Arrays.asList(r.returnedOn(), r.odometer(), r.fuel(), r.damageNotes(), invoice.getId(), id)).update();
        event(id, "RETURNED", "Odometer " + r.odometer() + ", fuel " + r.fuel() + "/8");
        jdbc.sql("update fleet_vehicle set odometer = greatest(coalesce(odometer, 0), ?) where id = ?").params(r.odometer(), b.get("vehicle_id")).update();
        logs.audit("CHECK_IN", "CarBooking", id, null, r);
        return Map.of("invoiceId", invoice.getId(), "total", invoice.getTotal(), "days", days);
    }

    // ---- the deposit: money held, given back, or used to pay the invoice

    @PostMapping("/{id}/deposit")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void takeDeposit(@PathVariable long id, @Valid @RequestBody Money r) {
        Map<String, Object> b = any(id);
        if (!List.of("BOOKED", "OUT").contains(b.get("status"))) {
            throw ApiException.bad("Deposits are taken on confirmed bookings and cars that are out");
        }
        depositJournal(b, r.accountId(), r.amount(), true);
        jdbc.sql("update car_booking set deposit_held = deposit_held + ? where id = ?").params(r.amount(), id).update();
        logs.audit("DEPOSIT", "CarBooking", id, null, r);
    }

    @PostMapping("/{id}/refund")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    void refund(@PathVariable long id, @Valid @RequestBody Money r) {
        Map<String, Object> b = any(id);
        if (r.amount().compareTo((BigDecimal) b.get("deposit_held")) > 0) {
            throw ApiException.bad("Only " + money((BigDecimal) b.get("deposit_held")) + " is held");
        }
        if ("OUT".equals(b.get("status"))) {
            throw ApiException.bad("The car is still out: keep the deposit until it is back");
        }
        depositJournal(b, r.accountId(), r.amount(), false);
        jdbc.sql("update car_booking set deposit_held = deposit_held - ? where id = ?").params(r.amount(), id).update();
        logs.audit("REFUND", "CarBooking", id, null, r);
    }

    /** Pays as much of the posted invoice as the deposit covers. */
    @PostMapping("/{id}/apply-deposit")
    @PreAuthorize("hasAuthority('CAR.BOOKING.EDIT')")
    Map<String, Object> apply(@PathVariable long id) {
        Map<String, Object> b = booking(id, "RETURNED");
        TradeDocument invoice = entities.find(TradeDocument.class, ((Number) b.get("invoice_id")).longValue());
        if (!invoice.getStatus().equals("POSTED")) {
            throw ApiException.bad("Post the invoice first (Sales > Invoices)");
        }
        BigDecimal amount = ((BigDecimal) b.get("deposit_held")).min(invoice.getTotal().subtract(invoice.getSettled()));
        if (amount.signum() <= 0) {
            throw ApiException.bad("There is no deposit to use, or nothing owing on the invoice");
        }
        accounts.ensureFor("CAR_DEPOSITS");
        String text = "Deposit used on " + invoice.getDocumentNumber() + " (" + b.get("number") + ")";
        BigDecimal none = BigDecimal.ZERO;
        journals.postSystem("AR", invoice.getBranchId(), LocalDate.now(), invoice.getCurrencyCode(), BigDecimal.ONE, text, (String) b.get("number"), List.of(
                new SystemLine(posting.account("CAR_DEPOSITS"), text, amount, none, amount, none),
                new SystemLine(posting.account("AR_CONTROL"), text, none, amount, none, amount)));
        invoice.setSettled(invoice.getSettled().add(amount));
        invoice.setBaseSettled(invoice.getBaseSettled().add(amount));
        entities.flush();
        jdbc.sql("update car_booking set deposit_held = deposit_held - ? where id = ?").params(amount, id).update();
        logs.audit("APPLY_DEPOSIT", "CarBooking", id, null, amount);
        return Map.of("applied", amount);
    }

    private void depositJournal(Map<String, Object> b, long account, BigDecimal amount, boolean received) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active")
                .params(account, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the cash or bank account");
        }
        accounts.ensureFor("CAR_DEPOSITS");
        long held = posting.account("CAR_DEPOSITS");
        String text = (received ? "Deposit taken, " : "Deposit returned, ") + b.get("number");
        BigDecimal none = BigDecimal.ZERO;
        journals.postSystem("CASH", ((Number) b.get("branch_id")).longValue(), LocalDate.now(), baseCurrency(), BigDecimal.ONE, text, (String) b.get("number"), List.of(
                new SystemLine(received ? account : held, text, amount, none, amount, none),
                new SystemLine(received ? held : account, text, none, amount, none, amount)));
    }

    // ---- helpers

    /** Refuses a car that another booking holds for any of the time. */
    void free(long vehicle, LocalDateTime from, LocalDateTime to, long except) {
        jdbc.sql("select number from car_booking where vehicle_id = ? and status in ('BOOKED', 'OUT') and id <> ? and pickup_on < ? and return_due > ? limit 1")
                .params(vehicle, except, to, from).query(String.class).optional().ifPresent(other -> {
                    throw ApiException.bad("That car is already booked for some of those days (" + other + ")");
                });
    }

    Map<String, Object> price(long vehicle, Long customer, LocalDate day) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select p.name, p.daily, p.weekly from car_price_rule p join car_rate r on r.vehicle_id = ?
                        where p.company_id = ? and p.tenant_id = ? and p.active and (p.customer_id is null or p.customer_id = ?) and (p.vehicle_id is null or p.vehicle_id = r.vehicle_id)
                          and (p.category is null or p.category = r.category) and (p.starts_on is null or p.starts_on <= ?) and (p.ends_on is null or p.ends_on >= ?)
                        order by (p.customer_id is not null) desc, (p.vehicle_id is not null) desc, (p.category is not null) desc, p.id desc limit 1""")
                .params(Arrays.asList(vehicle, c.companyId(), c.tenantId(), customer, day, day)).query().listOfRows().stream().findFirst().orElse(null);
    }

    void event(long booking, String kind, String detail) {
        jdbc.sql("insert into car_event (booking_id, kind, detail, actor, at) values (?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(booking, kind, detail == null ? null : detail.length() > 300 ? detail.substring(0, 300) : detail, RequestContext.get().actor())).update();
    }

    Map<String, Object> any(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select * from car_booking where id = ? and company_id = ? and tenant_id = ? for update").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private Map<String, Object> booking(long id, String status) {
        Map<String, Object> b = any(id);
        if (!status.equals(b.get("status"))) {
            throw ApiException.bad("The booking is " + String.valueOf(b.get("status")).toLowerCase() + ", so that cannot be done");
        }
        return b;
    }

    Map<String, Object> vehicle(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, reg_number, cost_centre_id from fleet_vehicle where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Unknown vehicle"));
    }

    private static TradeService.Line line(long account, String text, BigDecimal quantity, BigDecimal price, Long taxCode, Long centre) {
        return new TradeService.Line(null, account, text.length() > 250 ? text.substring(0, 250) : text, quantity, price, null, taxCode, centre);
    }

    private static LocalDateTime when(Object value) {
        return value instanceof LocalDateTime t ? t : ((java.sql.Timestamp) value).toLocalDateTime();
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }

    private static boolean flag(Object o) {
        return o instanceof Boolean b ? b : o != null && ((Number) o).intValue() != 0;
    }

    private static String money(BigDecimal amount) {
        return amount.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }

    private static BigDecimal zero(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value;
    }
}
