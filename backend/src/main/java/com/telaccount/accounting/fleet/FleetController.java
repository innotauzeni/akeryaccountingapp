package com.telaccount.accounting.fleet;

import com.telaccount.accounting.assets.AssetService;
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
import java.util.*;

/**
 * The vehicles and the people who drive them. Each vehicle gets a cost centre of its own when it is added, so fuel, repairs and, later, the income of the
 * jobs it does can be read from the ledger for that vehicle alone. Types, fuels, ownership and licence classes come from the company's own lists.
 */
@RestController
@RequestMapping("/api/fleet")
@Transactional
class FleetController {
    record VehicleRow(long id, String code, String regNumber, String make, String model, Integer yearMade, String vin, String vehicleType, String vehicleTypeName, String fuelType, String fuelTypeName,
                      String ownership, String ownershipName, String colour, String engineNumber, String gpsDevice, Integer tyreCount, BigDecimal tankLitres, BigDecimal capacityKg, BigDecimal odometer,
                      String status, Long driverId, String driver, String purchaseDate, BigDecimal purchaseCost, String notes, boolean active, long costCentreId, Long assetId) {
    }

    record VehicleRequest(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 30) String regNumber, @Size(max = 60) String make, @Size(max = 60) String model,
                          @Min(1950) @Max(2100) Integer yearMade, @Size(max = 40) String vin, @NotBlank @Size(max = 40) String vehicleType, @NotBlank @Size(max = 40) String fuelType,
                          @Size(max = 20) String ownership, @Size(max = 30) String colour, @Size(max = 40) String engineNumber, @Size(max = 60) String gpsDevice, @PositiveOrZero @Max(60) Integer tyreCount,
                          @PositiveOrZero @Digits(integer = 6, fraction = 1) BigDecimal tankLitres, @PositiveOrZero @Digits(integer = 9, fraction = 1) BigDecimal capacityKg,
                          @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal odometer, @Pattern(regexp = "ACTIVE|IN_SERVICE|OUT_OF_SERVICE|SOLD") String status, Long driverId,
                          LocalDate purchaseDate, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal purchaseCost, @Size(max = 500) String notes, Boolean active) {
    }

    record AsAsset(@NotNull Long accumulatedAccountId, @NotNull Long expenseAccountId, @NotNull @Min(1) @Max(1200) Integer usefulLifeMonths, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal residualValue,
                   LocalDate acquiredOn, @Positive @Digits(integer = 14, fraction = 2) BigDecimal cost) {
    }

    record DriverRow(long id, String name, String phone, String licenceNumber, String licenceClass, String licenceClassName, String licenceExpiry, String notes, boolean active, String vehicle) {
    }

    record DriverRequest(@NotBlank @Size(max = 150) String name, @Size(max = 40) String phone, @Size(max = 60) String licenceNumber, @Size(max = 40) String licenceClass,
                         LocalDate licenceExpiry, @Size(max = 500) String notes, Boolean active) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TransportLists lists;
    private final AssetService assets;

    FleetController(JdbcClient jdbc, LogService logs, TransportLists lists, AssetService assets) {
        this.assets = assets;
        this.jdbc = jdbc;
        this.logs = logs;
        this.lists = lists;
    }

    // ---- vehicles

    @GetMapping("/vehicles")
    @PreAuthorize("hasAuthority('FLT.VEHICLE.VIEW')")
    PageResult<VehicleRow> vehicles(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<VehicleRow> rows = jdbc.sql("""
                select v.id, v.code, v.reg_number regNumber, v.make, v.model, v.year_made yearMade, v.vin, v.vehicle_type vehicleType, coalesce(t.name, v.vehicle_type) vehicleTypeName,
                  v.fuel_type fuelType, coalesce(f.name, v.fuel_type) fuelTypeName, v.ownership, coalesce(o.name, v.ownership) ownershipName, v.colour, v.engine_number engineNumber, v.gps_device gpsDevice,
                  v.tyre_count tyreCount, v.tank_litres tankLitres, v.capacity_kg capacityKg, v.odometer, v.status, v.driver_id driverId, d.name driver, cast(v.purchase_date as char) purchaseDate,
                  v.purchase_cost purchaseCost, v.notes, v.active, v.cost_centre_id costCentreId, v.asset_id assetId
                from fleet_vehicle v left join fleet_driver d on d.id = v.driver_id
                left join transport_list t on t.company_id = v.company_id and t.list_key = 'VEHICLE_TYPE' and t.code = v.vehicle_type
                left join transport_list f on f.company_id = v.company_id and f.list_key = 'FUEL_TYPE' and f.code = v.fuel_type
                left join transport_list o on o.company_id = v.company_id and o.list_key = 'OWNERSHIP' and o.code = v.ownership
                where v.company_id = ? and v.tenant_id = ? order by v.code""").params(c.companyId(), c.tenantId()).query(VehicleRow.class).list();
        String status = params.get("status"), type = params.get("vehicleType");
        return Listing.inMemory(rows.stream().filter(r -> (status == null || status.isBlank() || r.status().equals(status)) && (type == null || type.isBlank() || r.vehicleType().equals(type))).toList(), params,
                r -> r.code() + " " + r.regNumber() + " " + nz(r.make()) + " " + nz(r.model()) + " " + nz(r.driver()));
    }

    @PostMapping("/vehicles")
    @PreAuthorize("hasAuthority('FLT.VEHICLE.CREATE')")
    void addVehicle(@Valid @RequestBody VehicleRequest r) {
        RequestContext c = RequestContext.get();
        driver(r.driverId());
        choices(r);
        String code = r.code().trim().toUpperCase(Locale.ROOT);
        String centre = ("VEH-" + code);
        if (centre.length() > 20) {
            throw ApiException.bad("The vehicle code can be at most 16 characters");
        }
        try {
            jdbc.sql("insert into cost_centre (tenant_id, company_id, code, name) values (?, ?, ?, ?)").params(c.tenantId(), c.companyId(), centre, name(r.regNumber())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That vehicle code is already used");
        }
        long centreId = jdbc.sql("select id from cost_centre where company_id = ? and tenant_id = ? and code = ?").params(c.companyId(), c.tenantId(), centre).query(Long.class).single();
        try {
            jdbc.sql("""
                    insert into fleet_vehicle (tenant_id, company_id, branch_id, code, reg_number, make, model, year_made, vin, vehicle_type, fuel_type, ownership, colour, engine_number, gps_device, tyre_count,
                      tank_litres, capacity_kg, odometer, status, driver_id, cost_centre_id, purchase_date, purchase_cost, notes, active, created_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), code, r.regNumber().trim().toUpperCase(Locale.ROOT), r.make(), r.model(), r.yearMade(), r.vin(), r.vehicleType(), r.fuelType(),
                            r.ownership() == null || r.ownership().isBlank() ? "OWNED" : r.ownership(), r.colour(), r.engineNumber(), r.gpsDevice(), r.tyreCount(), r.tankLitres(), r.capacityKg(),
                            r.odometer() == null ? BigDecimal.ZERO : r.odometer(), r.status() == null ? "ACTIVE" : r.status(), r.driverId(), centreId, r.purchaseDate(), r.purchaseCost(), r.notes(),
                            !Boolean.FALSE.equals(r.active()))).update();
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
        choices(r);
        try {
            jdbc.sql("""
                    update fleet_vehicle set reg_number = ?, make = ?, model = ?, year_made = ?, vin = ?, vehicle_type = ?, fuel_type = ?, ownership = coalesce(?, ownership), colour = ?, engine_number = ?,
                      gps_device = ?, tyre_count = ?, tank_litres = ?, capacity_kg = ?, odometer = ?, status = coalesce(?, status), driver_id = ?, purchase_date = ?, purchase_cost = ?, notes = ?, active = ?
                    where id = ?""")
                    .params(Arrays.asList(r.regNumber().trim().toUpperCase(Locale.ROOT), r.make(), r.model(), r.yearMade(), r.vin(), r.vehicleType(), r.fuelType(), blank(r.ownership()), r.colour(), r.engineNumber(),
                            r.gpsDevice(), r.tyreCount(), r.tankLitres(), r.capacityKg(), r.odometer() == null ? odometer : r.odometer(), r.status(), r.driverId(), r.purchaseDate(), r.purchaseCost(), r.notes(),
                            !Boolean.FALSE.equals(r.active()), id)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That registration number is already used by another vehicle");
        }
        logs.audit("UPDATE", "FleetVehicle", id, null, r);
    }

    /** Puts the vehicle on the fixed asset register, so it is depreciated each month, with the depreciation charged to this vehicle's own cost centre. */
    @PostMapping("/vehicles/{id}/asset")
    @PreAuthorize("hasAuthority('FLT.VEHICLE.EDIT') and hasAuthority('FAS.ASSET.CREATE')")
    void registerAsset(@PathVariable long id, @Valid @RequestBody AsAsset r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> v = jdbc.sql("select code, reg_number, make, model, vin, purchase_date, purchase_cost, cost_centre_id, asset_id from fleet_vehicle where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (v.get("asset_id") != null) {
            throw ApiException.bad("This vehicle is on the asset register already");
        }
        BigDecimal cost = r.cost() != null ? r.cost() : (BigDecimal) v.get("purchase_cost");
        LocalDate acquired = r.acquiredOn() != null ? r.acquiredOn() : v.get("purchase_date") == null ? null : ((java.sql.Date) v.get("purchase_date")).toLocalDate();
        if (cost == null || cost.signum() <= 0 || acquired == null) {
            throw ApiException.bad("Give the cost and the date it was bought: they are not on the vehicle's record");
        }
        String code = "VEH-" + v.get("code");
        assets.save(null, new AssetService.AssetData(code, (v.get("make") == null ? "" : v.get("make") + " ") + (v.get("model") == null ? "" : v.get("model") + " ") + v.get("reg_number"), (String) v.get("vin"), acquired, cost,
                r.residualValue() == null ? BigDecimal.ZERO : r.residualValue(), r.usefulLifeMonths(), r.accumulatedAccountId(), r.expenseAccountId(), true));
        long asset = jdbc.sql("select id from fixed_asset where company_id = ? and code = ?").params(c.companyId(), code).query(Long.class).single();
        jdbc.sql("update fixed_asset set cost_centre_id = ? where id = ?").params(v.get("cost_centre_id"), asset).update();
        jdbc.sql("update fleet_vehicle set asset_id = ? where id = ?").params(asset, id).update();
        logs.audit("ASSET", "FleetVehicle", id, null, r);
    }

    // ---- drivers

    @GetMapping("/drivers")
    @PreAuthorize("hasAuthority('FLT.DRIVER.VIEW')")
    PageResult<DriverRow> drivers(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<DriverRow> rows = jdbc.sql("""
                select d.id, d.name, d.phone, d.licence_number licenceNumber, d.licence_class licenceClass, coalesce(l.name, d.licence_class) licenceClassName, cast(d.licence_expiry as char) licenceExpiry, d.notes, d.active,
                  (select group_concat(v.reg_number separator ', ') from fleet_vehicle v where v.driver_id = d.id) vehicle
                from fleet_driver d left join transport_list l on l.company_id = d.company_id and l.list_key = 'LICENCE_CLASS' and l.code = d.licence_class
                where d.company_id = ? and d.tenant_id = ? order by d.name""").params(c.companyId(), c.tenantId()).query(DriverRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + nz(r.phone()) + " " + nz(r.licenceNumber()) + " " + nz(r.vehicle()));
    }

    @PostMapping("/drivers")
    @PreAuthorize("hasAuthority('FLT.DRIVER.CREATE')")
    void addDriver(@Valid @RequestBody DriverRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("LICENCE_CLASS", blank(r.licenceClass()));
        jdbc.sql("insert into fleet_driver (tenant_id, company_id, name, phone, licence_number, licence_class, licence_expiry, notes, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), r.phone(), r.licenceNumber(), blank(r.licenceClass()), r.licenceExpiry(), r.notes(), !Boolean.FALSE.equals(r.active()))).update();
        logs.audit("CREATE", "FleetDriver", r.name(), null, r);
    }

    @PutMapping("/drivers/{id}")
    @PreAuthorize("hasAuthority('FLT.DRIVER.EDIT')")
    void updateDriver(@PathVariable long id, @Valid @RequestBody DriverRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("LICENCE_CLASS", blank(r.licenceClass()));
        int n = jdbc.sql("update fleet_driver set name = ?, phone = ?, licence_number = ?, licence_class = ?, licence_expiry = ?, notes = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), r.phone(), r.licenceNumber(), blank(r.licenceClass()), r.licenceExpiry(), r.notes(), !Boolean.FALSE.equals(r.active()), id, c.companyId(), c.tenantId())).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "FleetDriver", id, null, r);
    }

    // ---- lists for the screens

    /** Choices for every fleet form: vehicles, drivers, currencies, the accounts a payment can come from and the company's own lists. */
    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('FLT.VEHICLE.VIEW','FLT.FUEL.VIEW','FLT.SERVICE.VIEW','FLT.DOCUMENT.VIEW','FLT.INCIDENT.VIEW','FLT.DRIVER.VIEW','FLT.SCHEDULE.VIEW','FLT.TYRE.VIEW','FLT.INSPECTION.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("vehicleTypes", lists.options("VEHICLE_TYPE"));
        out.put("fuelTypes", lists.options("FUEL_TYPE"));
        out.put("ownerships", lists.options("OWNERSHIP"));
        out.put("serviceKinds", lists.options("SERVICE_KIND"));
        out.put("documentKinds", lists.options("DOCUMENT_KIND"));
        out.put("incidentKinds", lists.options("INCIDENT_KIND"));
        out.put("licenceClasses", lists.options("LICENCE_CLASS"));
        out.put("tyrePositions", lists.options("TYRE_POSITION"));
        out.put("inspectionItems", lists.options("INSPECTION_ITEM"));
        out.put("vehicles", jdbc.sql("select id, concat(code, ' ', reg_number) name from fleet_vehicle where company_id = ? and tenant_id = ? and active order by code").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("drivers", jdbc.sql("select id, name from fleet_driver where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows());
        out.put("expenseAccounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type = 'EXPENSE' order by code").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("assetAccounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type = 'ASSET' order by code").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("suppliers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'SUPPLIER' and active and not is_deleted order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type in ('ASSET', 'LIABILITY') order by code")
                .params(c.companyId(), c.tenantId()).query().listOfRows());
        return out;
    }

    private void choices(VehicleRequest r) {
        lists.require("VEHICLE_TYPE", r.vehicleType());
        lists.require("FUEL_TYPE", r.fuelType());
        lists.require("OWNERSHIP", blank(r.ownership()));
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

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    private static String name(String reg) {
        String name = "Vehicle " + reg.trim();
        return name.substring(0, Math.min(100, name.length()));
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
