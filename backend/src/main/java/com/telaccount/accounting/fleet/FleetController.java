package com.telaccount.accounting.fleet;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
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
 * The vehicles and the people who drive them. Each vehicle gets a cost centre of its own when it is added, so fuel, repairs and, later, the income of the
 * jobs it does can be read from the ledger for that vehicle alone.
 */
@RestController
@RequestMapping("/api/fleet")
@Transactional
class FleetController {
    record VehicleRow(long id, String code, String regNumber, String make, String model, Integer yearMade, String vin, String vehicleType, String fuelType, BigDecimal tankLitres,
                      BigDecimal capacityKg, BigDecimal odometer, String status, Long driverId, String driver, String purchaseDate, BigDecimal purchaseCost, String notes, boolean active, long costCentreId) {
    }

    record VehicleRequest(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 30) String regNumber, @Size(max = 60) String make, @Size(max = 60) String model,
                          @Min(1950) @Max(2100) Integer yearMade, @Size(max = 40) String vin,
                          @NotBlank @Pattern(regexp = "TRUCK|VAN|CAR|BUS|BIKE|TRAILER|OTHER") String vehicleType, @NotBlank @Pattern(regexp = "DIESEL|PETROL|ELECTRIC|HYBRID|NONE") String fuelType,
                          @PositiveOrZero @Digits(integer = 6, fraction = 1) BigDecimal tankLitres, @PositiveOrZero @Digits(integer = 9, fraction = 1) BigDecimal capacityKg,
                          @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal odometer, @Pattern(regexp = "ACTIVE|IN_SERVICE|OUT_OF_SERVICE|SOLD") String status, Long driverId,
                          LocalDate purchaseDate, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal purchaseCost, @Size(max = 500) String notes, Boolean active) {
    }

    record DriverRow(long id, String name, String phone, String licenceNumber, String licenceClass, String licenceExpiry, String notes, boolean active, String vehicle) {
    }

    record DriverRequest(@NotBlank @Size(max = 150) String name, @Size(max = 40) String phone, @Size(max = 60) String licenceNumber, @Size(max = 30) String licenceClass,
                         LocalDate licenceExpiry, @Size(max = 500) String notes, Boolean active) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    FleetController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    // ---- vehicles

    @GetMapping("/vehicles")
    @PreAuthorize("hasAuthority('FLT.VEHICLE.VIEW')")
    PageResult<VehicleRow> vehicles(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<VehicleRow> rows = jdbc.sql("""
                select v.id, v.code, v.reg_number regNumber, v.make, v.model, v.year_made yearMade, v.vin, v.vehicle_type vehicleType, v.fuel_type fuelType, v.tank_litres tankLitres,
                  v.capacity_kg capacityKg, v.odometer, v.status, v.driver_id driverId, d.name driver, cast(v.purchase_date as char) purchaseDate, v.purchase_cost purchaseCost, v.notes, v.active,
                  v.cost_centre_id costCentreId
                from fleet_vehicle v left join fleet_driver d on d.id = v.driver_id
                where v.company_id = ? and v.tenant_id = ? order by v.code""").params(c.companyId(), c.tenantId()).query(VehicleRow.class).list();
        return Listing.inMemory(rows, params, r -> r.code() + " " + r.regNumber() + " " + nz(r.make()) + " " + nz(r.model()) + " " + nz(r.driver()));
    }

    @PostMapping("/vehicles")
    @PreAuthorize("hasAuthority('FLT.VEHICLE.CREATE')")
    void addVehicle(@Valid @RequestBody VehicleRequest r) {
        RequestContext c = RequestContext.get();
        driver(r.driverId());
        String code = r.code().trim().toUpperCase(Locale.ROOT);
        String centre = ("VEH-" + code);
        if (centre.length() > 20) {
            throw ApiException.bad("The vehicle code can be at most 16 characters");
        }
        try {
            jdbc.sql("insert into cost_centre (tenant_id, company_id, code, name) values (?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), centre, name(r.regNumber())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That vehicle code is already used");
        }
        long centreId = jdbc.sql("select id from cost_centre where company_id = ? and tenant_id = ? and code = ?").params(c.companyId(), c.tenantId(), centre).query(Long.class).single();
        try {
            jdbc.sql("""
                    insert into fleet_vehicle (tenant_id, company_id, branch_id, code, reg_number, make, model, year_made, vin, vehicle_type, fuel_type, tank_litres, capacity_kg, odometer, status,
                      driver_id, cost_centre_id, purchase_date, purchase_cost, notes, active, created_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), code, r.regNumber().trim().toUpperCase(Locale.ROOT), r.make(), r.model(), r.yearMade(), r.vin(), r.vehicleType(), r.fuelType(),
                            r.tankLitres(), r.capacityKg(), r.odometer() == null ? BigDecimal.ZERO : r.odometer(), r.status() == null ? "ACTIVE" : r.status(), r.driverId(), centreId,
                            r.purchaseDate(), r.purchaseCost(), r.notes(), !Boolean.FALSE.equals(r.active()))).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That code or registration number is already used by another vehicle");
        }
        logs.audit("CREATE", "FleetVehicle", code, null, r);
    }

    @PutMapping("/vehicles/{id}")
    @PreAuthorize("hasAuthority('FLT.VEHICLE.EDIT')")
    void updateVehicle(@PathVariable long id, @Valid @RequestBody VehicleRequest r) {
        RequestContext c = RequestContext.get();
        BigDecimal odometer = jdbc.sql("select odometer from fleet_vehicle where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query(BigDecimal.class).optional().orElseThrow(ApiException::notFound);
        driver(r.driverId());
        try {
            jdbc.sql("""
                    update fleet_vehicle set reg_number = ?, make = ?, model = ?, year_made = ?, vin = ?, vehicle_type = ?, fuel_type = ?, tank_litres = ?, capacity_kg = ?, odometer = ?, status = coalesce(?, status),
                      driver_id = ?, purchase_date = ?, purchase_cost = ?, notes = ?, active = ? where id = ?""")
                    .params(Arrays.asList(r.regNumber().trim().toUpperCase(Locale.ROOT), r.make(), r.model(), r.yearMade(), r.vin(), r.vehicleType(), r.fuelType(), r.tankLitres(), r.capacityKg(),
                            r.odometer() == null ? odometer : r.odometer(), r.status(), r.driverId(), r.purchaseDate(), r.purchaseCost(), r.notes(), !Boolean.FALSE.equals(r.active()), id)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That registration number is already used by another vehicle");
        }
        logs.audit("UPDATE", "FleetVehicle", id, null, r);
    }

    // ---- drivers

    @GetMapping("/drivers")
    @PreAuthorize("hasAuthority('FLT.DRIVER.VIEW')")
    PageResult<DriverRow> drivers(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<DriverRow> rows = jdbc.sql("""
                select d.id, d.name, d.phone, d.licence_number licenceNumber, d.licence_class licenceClass, cast(d.licence_expiry as char) licenceExpiry, d.notes, d.active,
                  (select group_concat(v.reg_number separator ', ') from fleet_vehicle v where v.driver_id = d.id) vehicle
                from fleet_driver d where d.company_id = ? and d.tenant_id = ? order by d.name""").params(c.companyId(), c.tenantId()).query(DriverRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + nz(r.phone()) + " " + nz(r.licenceNumber()) + " " + nz(r.vehicle()));
    }

    @PostMapping("/drivers")
    @PreAuthorize("hasAuthority('FLT.DRIVER.CREATE')")
    void addDriver(@Valid @RequestBody DriverRequest r) {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into fleet_driver (tenant_id, company_id, name, phone, licence_number, licence_class, licence_expiry, notes, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.phone(), r.licenceNumber(), r.licenceClass(), r.licenceExpiry(), r.notes(), !Boolean.FALSE.equals(r.active()))).update();
        logs.audit("CREATE", "FleetDriver", r.name(), null, r);
    }

    @PutMapping("/drivers/{id}")
    @PreAuthorize("hasAuthority('FLT.DRIVER.EDIT')")
    void updateDriver(@PathVariable long id, @Valid @RequestBody DriverRequest r) {
        RequestContext c = RequestContext.get();
        int n = jdbc.sql("update fleet_driver set name = ?, phone = ?, licence_number = ?, licence_class = ?, licence_expiry = ?, notes = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), r.phone(), r.licenceNumber(), r.licenceClass(), r.licenceExpiry(), r.notes(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "FleetDriver", id, null, r);
    }

    // ---- lists for the screens

    /** Choices for every fleet form: vehicles, drivers, currencies and the accounts a payment can come from. */
    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('FLT.VEHICLE.VIEW','FLT.FUEL.VIEW','FLT.SERVICE.VIEW','FLT.DOCUMENT.VIEW','FLT.INCIDENT.VIEW','FLT.DRIVER.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "vehicles", jdbc.sql("select id, concat(code, ' ', reg_number) name from fleet_vehicle where company_id = ? and tenant_id = ? and active order by code").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "drivers", jdbc.sql("select id, name from fleet_driver where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type in ('ASSET', 'LIABILITY') order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    private void driver(Long id) {
        if (id == null) {
            return;
        }
        RequestContext c = RequestContext.get();
        long n = jdbc.sql("select count(*) from fleet_driver where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single();
        if (n == 0) {
            throw ApiException.bad("Choose one of your drivers");
        }
    }

    private static String name(String reg) {
        String name = "Vehicle " + reg.trim();
        return name.substring(0, Math.min(100, name.length()));
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
