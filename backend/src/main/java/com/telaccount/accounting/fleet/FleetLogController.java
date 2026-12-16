package com.telaccount.accounting.fleet;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.PostingService;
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
import java.time.LocalDate;
import java.util.*;

/**
 * What happens to a vehicle day to day: fuel fill-ups, services and repairs, insurance and licence papers, and incidents. Fuel and repairs can be posted to the
 * ledger as they are entered (money out of a bank, cash or payable account, into the fuel or repairs expense of that vehicle's cost centre); without a paying
 * account they are only recorded, for when the cost reaches the books through a supplier bill.
 */
@RestController
@RequestMapping("/api/fleet")
@Transactional
class FleetLogController {
    record FuelRow(long id, long vehicleId, String vehicle, Long driverId, String driver, String fillDate, BigDecimal litres, BigDecimal price, BigDecimal amount, String currencyCode,
                   BigDecimal odometer, boolean fullTank, String station, String reference, boolean posted, boolean onBill, BigDecimal distance, BigDecimal litresPer100) {
    }

    record FuelRequest(@NotNull Long vehicleId, Long driverId, @NotNull LocalDate fillDate, @NotNull @Positive @Digits(integer = 8, fraction = 2) BigDecimal litres,
                       @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal amount, @NotBlank String currencyCode, @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal odometer,
                       Boolean fullTank, @Size(max = 100) String station, @Size(max = 60) String reference, Long paidFromAccountId, Long supplierId, @Positive @Digits(integer = 8, fraction = 8) BigDecimal exchangeRate) {
    }

    record ServiceRow(long id, long vehicleId, String vehicle, String serviceDate, String kind, String kindName, String description, String supplier, BigDecimal labourCost, BigDecimal partsCost, BigDecimal cost,
                      String currencyCode, BigDecimal odometer, BigDecimal nextDueKm, String nextDueDate, String workOrder, boolean posted, boolean onBill) {
    }

    record ServiceRequest(@NotNull Long vehicleId, @NotNull LocalDate serviceDate, @NotBlank @Size(max = 40) String kind,
                          @NotBlank @Size(max = 250) String description, @Size(max = 120) String supplier, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal labourCost,
                          @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal partsCost, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal cost, @Size(max = 40) String workOrder,
                          @NotBlank String currencyCode, @NotNull @PositiveOrZero @Digits(integer = 10, fraction = 1) BigDecimal odometer, @Positive @Digits(integer = 10, fraction = 1) BigDecimal nextDueKm,
                          LocalDate nextDueDate, Long paidFromAccountId, Long supplierId, @Positive @Digits(integer = 8, fraction = 8) BigDecimal exchangeRate) {
    }

    record PostLater(Long paidFromAccountId, Long supplierId, @Positive @Digits(integer = 8, fraction = 8) BigDecimal exchangeRate) {
    }

    record DocumentRow(long id, long vehicleId, String vehicle, String kind, String kindName, String reference, String issuedOn, String expiresOn, BigDecimal cost, String notes, long daysLeft) {
    }

    record DocumentRequest(@NotNull Long vehicleId, @NotBlank @Size(max = 40) String kind, @Size(max = 80) String reference,
                           LocalDate issuedOn, @NotNull LocalDate expiresOn, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal cost, @Size(max = 300) String notes) {
    }

    record IncidentRow(long id, long vehicleId, String vehicle, Long driverId, String driver, String incidentDate, String kind, String kindName, String description, BigDecimal cost, String currencyCode,
                       String status, String resolution) {
    }

    record IncidentRequest(@NotNull Long vehicleId, Long driverId, @NotNull LocalDate incidentDate, @NotBlank @Size(max = 40) String kind,
                           @NotBlank @Size(max = 500) String description, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal cost, String currencyCode,
                           @Pattern(regexp = "OPEN|CLOSED") String status, @Size(max = 500) String resolution) {
    }

    private record Vehicle(long id, String code, String regNumber, long costCentreId, BigDecimal odometer, String status) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final JournalService journals;
    private final PostingService posting;
    private final EntityManager entities;
    private final TransportLists lists;
    private final CostPosting costs;

    FleetLogController(JdbcClient jdbc, LogService logs, JournalService journals, PostingService posting, EntityManager entities, TransportLists lists, CostPosting costs) {
        this.lists = lists;
        this.costs = costs;
        this.jdbc = jdbc;
        this.logs = logs;
        this.journals = journals;
        this.posting = posting;
        this.entities = entities;
    }

    // ---- fuel

    @GetMapping("/fuel")
    @PreAuthorize("hasAuthority('FLT.FUEL.VIEW')")
    PageResult<FuelRow> fuel(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> all = jdbc.sql("""
                select f.id, f.vehicle_id vehicleId, concat(v.code, ' ', v.reg_number) vehicle, f.driver_id driverId, d.name driver, cast(f.fill_date as char) fillDate, f.litres, f.price, f.amount,
                  f.currency_code currencyCode, f.odometer, f.full_tank fullTank, f.station, f.reference, (f.journal_id is not null or f.document_id is not null) posted, f.document_id is not null onBill
                from fleet_fuel f join fleet_vehicle v on v.id = f.vehicle_id left join fleet_driver d on d.id = f.driver_id
                where f.company_id = ? and f.tenant_id = ? order by f.vehicle_id, f.fill_date, f.id""").params(c.companyId(), c.tenantId()).query().listOfRows();
        // distance and consumption: a full tank is compared with the fill-up before it
        List<FuelRow> rows = new ArrayList<>();
        Map<Object, BigDecimal> last = new HashMap<>();
        for (Map<String, Object> m : all) {
            BigDecimal odo = (BigDecimal) m.get("odometer"), litres = (BigDecimal) m.get("litres"), distance = null, per100 = null;
            BigDecimal before = last.get(m.get("vehicleId"));
            if (before != null && odo.compareTo(before) > 0) {
                distance = odo.subtract(before);
                if (Boolean.TRUE.equals(flag(m.get("fullTank")))) {
                    per100 = litres.multiply(BigDecimal.valueOf(100)).divide(distance, 1, RoundingMode.HALF_UP);
                }
            }
            last.put(m.get("vehicleId"), odo);
            rows.add(new FuelRow(((Number) m.get("id")).longValue(), ((Number) m.get("vehicleId")).longValue(), (String) m.get("vehicle"), m.get("driverId") == null ? null : ((Number) m.get("driverId")).longValue(),
                    (String) m.get("driver"), (String) m.get("fillDate"), litres, (BigDecimal) m.get("price"), (BigDecimal) m.get("amount"), (String) m.get("currencyCode"), odo,
                    Boolean.TRUE.equals(flag(m.get("fullTank"))), (String) m.get("station"), (String) m.get("reference"), Boolean.TRUE.equals(flag(m.get("posted"))), Boolean.TRUE.equals(flag(m.get("onBill"))), distance, per100));
        }
        rows.sort(Comparator.comparing(FuelRow::fillDate).thenComparing(FuelRow::id).reversed());
        return Listing.inMemory(rows, params, r -> r.vehicle() + " " + nz(r.driver()) + " " + nz(r.station()) + " " + nz(r.reference()));
    }

    @PostMapping("/fuel")
    @PreAuthorize("hasAuthority('FLT.FUEL.CREATE')")
    void addFuel(@Valid @RequestBody FuelRequest r) {
        RequestContext c = RequestContext.get();
        Vehicle v = vehicle(r.vehicleId());
        driver(r.driverId());
        notFuture(r.fillDate());
        odometer(v, r.odometer());
        BigDecimal price = r.amount().divide(r.litres(), 4, RoundingMode.HALF_UP);
        CostPosting.Result res = costs.post("FLEET_FUEL", v.costCentreId(), new CostPosting.Source(r.paidFromAccountId(), r.supplierId(), r.exchangeRate()), r.amount(), r.currencyCode(), r.fillDate(),
                "Fuel " + v.code() + " " + v.regNumber() + ", " + r.litres().stripTrailingZeros().toPlainString() + " L", r.reference());
        jdbc.sql("""
                insert into fleet_fuel (tenant_id, company_id, vehicle_id, driver_id, fill_date, litres, price, amount, currency_code, odometer, full_tank, station, reference, journal_id, document_id, created_by, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), v.id(), r.driverId(), r.fillDate(), r.litres(), price, r.amount(), r.currencyCode(), r.odometer(), !Boolean.FALSE.equals(r.fullTank()),
                        r.station(), r.reference(), res.journalId(), res.documentId(), c.actor())).update();
        raiseOdometer(v, r.odometer());
        logs.audit("CREATE", "FleetFuel", v.code(), null, r);
    }

    @DeleteMapping("/fuel/{id}")
    @PreAuthorize("hasAuthority('FLT.FUEL.DELETE')")
    void deleteFuel(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> f = jdbc.sql("select journal_id, document_id from fleet_fuel where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (f.get("document_id") != null) {
            throw ApiException.bad("This fill-up is on a supplier bill: void or correct the bill instead of deleting it here");
        }
        takeBack(f.get("journal_id") == null ? null : ((Number) f.get("journal_id")).longValue());
        jdbc.sql("delete from fleet_fuel where id = ?").param(id).update();
        logs.audit("DELETE", "FleetFuel", id, null, null);
    }

    // ---- services and repairs

    @GetMapping("/services")
    @PreAuthorize("hasAuthority('FLT.SERVICE.VIEW')")
    PageResult<ServiceRow> services(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<ServiceRow> rows = jdbc.sql("""
                select s.id, s.vehicle_id vehicleId, concat(v.code, ' ', v.reg_number) vehicle, cast(s.service_date as char) serviceDate, s.kind, coalesce(k.name, s.kind) kindName, s.description, s.supplier,
                  s.labour_cost labourCost, s.parts_cost partsCost, s.cost, s.currency_code currencyCode, s.odometer, s.next_due_km nextDueKm, cast(s.next_due_date as char) nextDueDate, s.work_order workOrder,
                  (s.journal_id is not null or s.document_id is not null) posted, s.document_id is not null onBill
                from fleet_service s join fleet_vehicle v on v.id = s.vehicle_id left join transport_list k on k.company_id = s.company_id and k.list_key = 'SERVICE_KIND' and k.code = s.kind
                where s.company_id = ? and s.tenant_id = ? order by s.service_date desc, s.id desc""")
                .params(c.companyId(), c.tenantId()).query(ServiceRow.class).list();
        return Listing.inMemory(rows, params, r -> r.vehicle() + " " + r.description() + " " + nz(r.supplier()) + " " + r.kindName() + " " + nz(r.workOrder()));
    }

    @PostMapping("/services")
    @PreAuthorize("hasAuthority('FLT.SERVICE.CREATE')")
    void addService(@Valid @RequestBody ServiceRequest r) {
        RequestContext c = RequestContext.get();
        Vehicle v = vehicle(r.vehicleId());
        lists.require("SERVICE_KIND", r.kind());
        notFuture(r.serviceDate());
        odometer(v, r.odometer());
        if (r.nextDueKm() != null && r.nextDueKm().compareTo(r.odometer()) <= 0) {
            throw ApiException.bad("The next service has to be due at more kilometres than the vehicle has now (" + r.odometer().stripTrailingZeros().toPlainString() + ")");
        }
        if (r.nextDueDate() != null && !r.nextDueDate().isAfter(r.serviceDate())) {
            throw ApiException.bad("The next service date has to be after this one");
        }
        BigDecimal total = r.labourCost() != null || r.partsCost() != null ? zero(r.labourCost()).add(zero(r.partsCost())) : zero(r.cost());
        CostPosting.Result res = costs.post("FLEET_REPAIRS", v.costCentreId(), new CostPosting.Source(r.paidFromAccountId(), r.supplierId(), r.exchangeRate()), total, r.currencyCode(), r.serviceDate(),
                lists.name("SERVICE_KIND", r.kind()) + " " + v.code() + " " + v.regNumber() + ": " + r.description(), r.workOrder());
        jdbc.sql("""
                insert into fleet_service (tenant_id, company_id, vehicle_id, service_date, kind, description, supplier, labour_cost, parts_cost, cost, work_order, currency_code, odometer, next_due_km, next_due_date, journal_id, document_id, created_by, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), v.id(), r.serviceDate(), r.kind(), r.description().trim(), r.supplier(), r.labourCost(), r.partsCost(), total, r.workOrder(), r.currencyCode(), r.odometer(),
                        r.nextDueKm(), r.nextDueDate(), res.journalId(), res.documentId(), c.actor())).update();
        // the plan for this kind of work starts again from today's reading
        jdbc.sql("update fleet_schedule set last_km = ?, last_on = ? where vehicle_id = ? and kind = ? and (last_on is null or last_on <= ?)").params(r.odometer(), r.serviceDate(), v.id(), r.kind(), r.serviceDate()).update();
        raiseOdometer(v, r.odometer());
        logs.audit("CREATE", "FleetService", v.code(), null, r);
    }

    @DeleteMapping("/services/{id}")
    @PreAuthorize("hasAuthority('FLT.SERVICE.DELETE')")
    void deleteService(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> f = jdbc.sql("select journal_id, document_id from fleet_service where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (f.get("document_id") != null) {
            throw ApiException.bad("This work is on a supplier bill: void or correct the bill instead of deleting it here");
        }
        takeBack(f.get("journal_id") == null ? null : ((Number) f.get("journal_id")).longValue());
        jdbc.sql("delete from fleet_service where id = ?").param(id).update();
        logs.audit("DELETE", "FleetService", id, null, null);
    }

    /** Puts a fill-up that was only recorded into the books: paid from an account, or on a supplier's bill. */
    @PostMapping("/fuel/{id}/post")
    @PreAuthorize("hasAuthority('FLT.FUEL.CREATE')")
    void postFuel(@PathVariable long id, @Valid @RequestBody PostLater r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> f = jdbc.sql("select vehicle_id, fill_date, litres, amount, currency_code, reference, journal_id, document_id from fleet_fuel where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (f.get("journal_id") != null || f.get("document_id") != null) {
            throw ApiException.bad("This fill-up is in the books already");
        }
        Vehicle v = vehicle(((Number) f.get("vehicle_id")).longValue());
        CostPosting.Result res = costs.post("FLEET_FUEL", v.costCentreId(), new CostPosting.Source(r.paidFromAccountId(), r.supplierId(), r.exchangeRate()), (BigDecimal) f.get("amount"), (String) f.get("currency_code"),
                ((java.sql.Date) f.get("fill_date")).toLocalDate(), "Fuel " + v.code() + " " + v.regNumber() + ", " + ((BigDecimal) f.get("litres")).stripTrailingZeros().toPlainString() + " L", (String) f.get("reference"));
        if (!res.posted()) {
            throw ApiException.bad("Choose where the money came from, or the supplier who is owed");
        }
        jdbc.sql("update fleet_fuel set journal_id = ?, document_id = ? where id = ?").params(res.journalId(), res.documentId(), id).update();
        logs.audit("POST", "FleetFuel", id, null, r);
    }

    @PostMapping("/services/{id}/post")
    @PreAuthorize("hasAuthority('FLT.SERVICE.CREATE')")
    void postService(@PathVariable long id, @Valid @RequestBody PostLater r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> f = jdbc.sql("select vehicle_id, service_date, kind, description, cost, currency_code, work_order, journal_id, document_id from fleet_service where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        if (f.get("journal_id") != null || f.get("document_id") != null) {
            throw ApiException.bad("This work is in the books already");
        }
        if (((BigDecimal) f.get("cost")).signum() == 0) {
            throw ApiException.bad("It cost nothing: there is nothing to post");
        }
        Vehicle v = vehicle(((Number) f.get("vehicle_id")).longValue());
        CostPosting.Result res = costs.post("FLEET_REPAIRS", v.costCentreId(), new CostPosting.Source(r.paidFromAccountId(), r.supplierId(), r.exchangeRate()), (BigDecimal) f.get("cost"), (String) f.get("currency_code"),
                ((java.sql.Date) f.get("service_date")).toLocalDate(), lists.name("SERVICE_KIND", (String) f.get("kind")) + " " + v.code() + " " + v.regNumber() + ": " + f.get("description"), (String) f.get("work_order"));
        if (!res.posted()) {
            throw ApiException.bad("Choose where the money came from, or the supplier who is owed");
        }
        jdbc.sql("update fleet_service set journal_id = ?, document_id = ? where id = ?").params(res.journalId(), res.documentId(), id).update();
        logs.audit("POST", "FleetService", id, null, r);
    }

    // ---- insurance, licences and other papers

    @GetMapping("/documents")
    @PreAuthorize("hasAuthority('FLT.DOCUMENT.VIEW')")
    PageResult<DocumentRow> documents(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<DocumentRow> rows = jdbc.sql("""
                select d.id, d.vehicle_id vehicleId, concat(v.code, ' ', v.reg_number) vehicle, d.kind, coalesce(k.name, d.kind) kindName, d.reference, cast(d.issued_on as char) issuedOn, cast(d.expires_on as char) expiresOn, d.cost, d.notes,
                  datediff(d.expires_on, utc_date()) daysLeft
                from fleet_document d join fleet_vehicle v on v.id = d.vehicle_id left join transport_list k on k.company_id = d.company_id and k.list_key = 'DOCUMENT_KIND' and k.code = d.kind
                where d.company_id = ? and d.tenant_id = ? order by d.expires_on""")
                .params(c.companyId(), c.tenantId()).query(DocumentRow.class).list();
        return Listing.inMemory(rows, params, r -> r.vehicle() + " " + r.kindName() + " " + nz(r.reference()));
    }

    @PostMapping("/documents")
    @PreAuthorize("hasAuthority('FLT.DOCUMENT.CREATE')")
    void addDocument(@Valid @RequestBody DocumentRequest r) {
        RequestContext c = RequestContext.get();
        vehicle(r.vehicleId());
        lists.require("DOCUMENT_KIND", r.kind());
        check(r);
        jdbc.sql("insert into fleet_document (tenant_id, company_id, vehicle_id, kind, reference, issued_on, expires_on, cost, notes, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.vehicleId(), r.kind(), r.reference(), r.issuedOn(), r.expiresOn(), r.cost(), r.notes())).update();
        logs.audit("CREATE", "FleetDocument", r.vehicleId(), null, r);
    }

    @PutMapping("/documents/{id}")
    @PreAuthorize("hasAuthority('FLT.DOCUMENT.EDIT')")
    void updateDocument(@PathVariable long id, @Valid @RequestBody DocumentRequest r) {
        RequestContext c = RequestContext.get();
        vehicle(r.vehicleId());
        lists.require("DOCUMENT_KIND", r.kind());
        check(r);
        int n = jdbc.sql("update fleet_document set vehicle_id = ?, kind = ?, reference = ?, issued_on = ?, expires_on = ?, cost = ?, notes = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.vehicleId(), r.kind(), r.reference(), r.issuedOn(), r.expiresOn(), r.cost(), r.notes(), id, c.companyId(), c.tenantId())).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "FleetDocument", id, null, r);
    }

    @DeleteMapping("/documents/{id}")
    @PreAuthorize("hasAuthority('FLT.DOCUMENT.DELETE')")
    void deleteDocument(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("delete from fleet_document where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("DELETE", "FleetDocument", id, null, null);
    }

    // ---- incidents

    @GetMapping("/incidents")
    @PreAuthorize("hasAuthority('FLT.INCIDENT.VIEW')")
    PageResult<IncidentRow> incidents(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<IncidentRow> rows = jdbc.sql("""
                select i.id, i.vehicle_id vehicleId, concat(v.code, ' ', v.reg_number) vehicle, i.driver_id driverId, d.name driver, cast(i.incident_date as char) incidentDate, i.kind, coalesce(k.name, i.kind) kindName, i.description,
                  i.cost, i.currency_code currencyCode, i.status, i.resolution
                from fleet_incident i join fleet_vehicle v on v.id = i.vehicle_id left join fleet_driver d on d.id = i.driver_id left join transport_list k on k.company_id = i.company_id and k.list_key = 'INCIDENT_KIND' and k.code = i.kind
                where i.company_id = ? and i.tenant_id = ? order by i.incident_date desc, i.id desc""").params(c.companyId(), c.tenantId()).query(IncidentRow.class).list();
        return Listing.inMemory(rows, params, r -> r.vehicle() + " " + nz(r.driver()) + " " + r.kindName() + " " + r.description());
    }

    @PostMapping("/incidents")
    @PreAuthorize("hasAuthority('FLT.INCIDENT.CREATE')")
    void addIncident(@Valid @RequestBody IncidentRequest r) {
        RequestContext c = RequestContext.get();
        vehicle(r.vehicleId());
        driver(r.driverId());
        lists.require("INCIDENT_KIND", r.kind());
        notFuture(r.incidentDate());
        jdbc.sql("insert into fleet_incident (tenant_id, company_id, vehicle_id, driver_id, incident_date, kind, description, cost, currency_code, status, resolution, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.vehicleId(), r.driverId(), r.incidentDate(), r.kind(), r.description().trim(), r.cost(), r.currencyCode(), r.status() == null ? "OPEN" : r.status(), r.resolution())).update();
        logs.audit("CREATE", "FleetIncident", r.vehicleId(), null, r);
    }

    @PutMapping("/incidents/{id}")
    @PreAuthorize("hasAuthority('FLT.INCIDENT.EDIT')")
    void updateIncident(@PathVariable long id, @Valid @RequestBody IncidentRequest r) {
        RequestContext c = RequestContext.get();
        vehicle(r.vehicleId());
        driver(r.driverId());
        lists.require("INCIDENT_KIND", r.kind());
        int n = jdbc.sql("update fleet_incident set vehicle_id = ?, driver_id = ?, incident_date = ?, kind = ?, description = ?, cost = ?, currency_code = ?, status = coalesce(?, status), resolution = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.vehicleId(), r.driverId(), r.incidentDate(), r.kind(), r.description().trim(), r.cost(), r.currencyCode(), r.status(), r.resolution(), id, c.companyId(), c.tenantId())).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "FleetIncident", id, null, r);
    }

    // ---- shared

    private void check(DocumentRequest r) {
        if (r.issuedOn() != null && r.expiresOn().isBefore(r.issuedOn())) {
            throw ApiException.bad("The paper cannot expire before it was issued");
        }
    }

    private Vehicle vehicle(Long id) {
        RequestContext c = RequestContext.get();
        Vehicle v = jdbc.sql("select id, code, reg_number regNumber, cost_centre_id costCentreId, odometer, status from fleet_vehicle where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Vehicle.class).optional().orElseThrow(() -> ApiException.bad("Choose one of your vehicles"));
        return v;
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

    private static void notFuture(LocalDate date) {
        if (date.isAfter(LocalDate.now().plusDays(1))) {
            throw ApiException.bad("The date cannot be in the future");
        }
    }

    private static void odometer(Vehicle v, BigDecimal reading) {
        if (reading.compareTo(v.odometer()) < 0) {
            throw ApiException.bad("The odometer reading is lower than the vehicle's last reading (" + v.odometer().stripTrailingZeros().toPlainString() + " km)");
        }
    }

    private void raiseOdometer(Vehicle v, BigDecimal reading) {
        jdbc.sql("update fleet_vehicle set odometer = greatest(odometer, ?) where id = ?").params(reading, v.id()).update();
    }

    /** Money out of the chosen account into the vehicle's fuel or repairs expense, tagged with the vehicle's cost centre. */
    private Long post(String key, Vehicle v, long paidFrom, BigDecimal amount, String currency, BigDecimal given, LocalDate date, String text, String number) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        String base = jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single();
        BigDecimal rate = BigDecimal.ONE;
        if (!currency.equals(base)) {
            rate = given != null ? given : jdbc.sql("select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ? and rate_date <= ? and not is_deleted order by rate_date desc limit 1")
                    .params(c.companyId(), c.tenantId(), currency, date).query(BigDecimal.class).optional().orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + date + ": enter one"));
        }
        long paying = jdbc.sql("select id from account where id = ? and company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type in ('ASSET', 'LIABILITY')")
                .params(paidFrom, c.companyId(), c.tenantId()).query(Long.class).optional().orElseThrow(() -> ApiException.bad("Choose the bank, cash or payable account the money comes from"));
        BigDecimal inBase = amount.multiply(rate).setScale(posting.decimals(base), RoundingMode.HALF_UP);
        Long journal = journals.postSystem("FLEET", c.branchId(), date, currency, rate, text, number, List.of(
                new SystemLine(posting.account(key), text, amount, BigDecimal.ZERO, inBase, BigDecimal.ZERO, v.costCentreId()),
                new SystemLine(paying, text, BigDecimal.ZERO, amount, BigDecimal.ZERO, inBase))).getId();
        entities.flush();
        return journal;
    }

    private void takeBack(Long journal) {
        if (journal != null) {
            journals.reverseSystem(journal, LocalDate.now());
        }
    }

    private static BigDecimal zero(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    private static Boolean flag(Object o) {
        return o == null ? null : o instanceof Boolean b ? b : ((Number) o).intValue() != 0;
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
