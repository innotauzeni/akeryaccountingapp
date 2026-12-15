package com.telaccount.accounting.fleet;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/** The fleet at a glance: what needs attention, what it cost, and how each vehicle is doing. */
@RestController
@RequestMapping("/api/fleet")
@Transactional(readOnly = true)
class FleetInsightController {
    private static final int SOON_DAYS = 30;
    private static final int SERVICE_DAYS = 14;
    private static final int SERVICE_KM = 500;

    private final JdbcClient jdbc;

    FleetInsightController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Counts, what needs attention (papers and licences about to expire, services due, open incidents) and the cost of the last 30 days. */
    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('FLT.OVERVIEW.VIEW')")
    Map<String, Object> overview() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("vehicles", jdbc.sql("""
                select count(*) total, coalesce(sum(status = 'ACTIVE' and active), 0) active, coalesce(sum(status = 'IN_SERVICE'), 0) inService, coalesce(sum(status = 'OUT_OF_SERVICE'), 0) outOfService
                from fleet_vehicle where company_id = ? and tenant_id = ? and status <> 'SOLD'""").params(c.companyId(), c.tenantId()).query().singleRow());
        out.put("drivers", jdbc.sql("select count(*) from fleet_driver where company_id = ? and tenant_id = ? and active").params(c.companyId(), c.tenantId()).query(Long.class).single());

        List<Map<String, Object>> alerts = new ArrayList<>();
        // papers: only the newest of each kind for a vehicle counts, so a renewed insurance clears the warning
        for (Map<String, Object> d : jdbc.sql("""
                select concat(v.code, ' ', v.reg_number) vehicle, coalesce(k.name, d.kind) kind, cast(d.expires_on as char) due, datediff(d.expires_on, utc_date()) days
                from fleet_document d join fleet_vehicle v on v.id = d.vehicle_id left join transport_list k on k.company_id = d.company_id and k.list_key = 'DOCUMENT_KIND' and k.code = d.kind
                where d.company_id = ? and d.tenant_id = ? and v.active and v.status <> 'SOLD' and d.expires_on <= utc_date() + interval ? day
                  and d.expires_on = (select max(x.expires_on) from fleet_document x where x.vehicle_id = d.vehicle_id and x.kind = d.kind) order by d.expires_on""")
                .params(c.companyId(), c.tenantId(), SOON_DAYS).query().listOfRows()) {
            long days = ((Number) d.get("days")).longValue();
            alerts.add(alert(days < 0 ? "red" : "amber", "PAPER", (String) d.get("vehicle"), d.get("kind") + (days < 0 ? " expired " + (-days) + " days ago" : days == 0 ? " expires today" : " expires in " + days + " days"), (String) d.get("due")));
        }
        for (Map<String, Object> d : jdbc.sql("""
                select name, cast(licence_expiry as char) due, datediff(licence_expiry, utc_date()) days from fleet_driver
                where company_id = ? and tenant_id = ? and active and licence_expiry is not null and licence_expiry <= utc_date() + interval ? day order by licence_expiry""")
                .params(c.companyId(), c.tenantId(), SOON_DAYS).query().listOfRows()) {
            long days = ((Number) d.get("days")).longValue();
            alerts.add(alert(days < 0 ? "red" : "amber", "LICENCE", (String) d.get("name"), "Driving licence " + (days < 0 ? "expired " + (-days) + " days ago" : "expires in " + days + " days"), (String) d.get("due")));
        }
        // services: the newest service that said when the next one is due
        for (Map<String, Object> s : jdbc.sql("""
                select concat(v.code, ' ', v.reg_number) vehicle, v.odometer, s.next_due_km nextKm, cast(s.next_due_date as char) nextDate, datediff(s.next_due_date, utc_date()) days
                from fleet_service s join fleet_vehicle v on v.id = s.vehicle_id
                where s.company_id = ? and s.tenant_id = ? and v.active and v.status <> 'SOLD' and (s.next_due_km is not null or s.next_due_date is not null)
                  and not exists (select 1 from fleet_schedule p where p.vehicle_id = s.vehicle_id and p.active)
                  and s.id = (select x.id from fleet_service x where x.vehicle_id = s.vehicle_id and (x.next_due_km is not null or x.next_due_date is not null) order by x.service_date desc, x.id desc limit 1)""")
                .params(c.companyId(), c.tenantId()).query().listOfRows()) {
            BigDecimal odometer = (BigDecimal) s.get("odometer"), nextKm = (BigDecimal) s.get("nextKm");
            Number days = (Number) s.get("days");
            boolean kmDue = nextKm != null && odometer.add(BigDecimal.valueOf(SERVICE_KM)).compareTo(nextKm) >= 0;
            boolean dateDue = days != null && days.longValue() <= SERVICE_DAYS;
            if (kmDue || dateDue) {
                boolean over = (nextKm != null && odometer.compareTo(nextKm) >= 0) || (days != null && days.longValue() < 0);
                String text = kmDue ? (over ? "Service overdue: " + odometer.stripTrailingZeros().toPlainString() + " km, due at " + nextKm.stripTrailingZeros().toPlainString()
                        : "Service due at " + nextKm.stripTrailingZeros().toPlainString() + " km (now " + odometer.stripTrailingZeros().toPlainString() + ")") : "Service due " + s.get("nextDate");
                alerts.add(alert(over ? "red" : "amber", "SERVICE", (String) s.get("vehicle"), text, (String) s.get("nextDate")));
            }
        }
        // the maintenance plan: every line that is due soon or overdue
        for (Map<String, Object> p : jdbc.sql("""
                select concat(v.code, ' ', v.reg_number) vehicle, coalesce(k.name, s.kind) kind, v.odometer, s.every_km, s.every_days, s.last_km, s.last_on
                from fleet_schedule s join fleet_vehicle v on v.id = s.vehicle_id left join transport_list k on k.company_id = s.company_id and k.list_key = 'SERVICE_KIND' and k.code = s.kind
                where s.company_id = ? and s.tenant_id = ? and s.active and v.active and v.status <> 'SOLD'""").params(c.companyId(), c.tenantId()).query().listOfRows()) {
            BigDecimal every = (BigDecimal) p.get("every_km"), last = (BigDecimal) p.get("last_km"), odometer = (BigDecimal) p.get("odometer");
            BigDecimal kmLeft = every != null && last != null ? last.add(every).subtract(odometer) : null;
            Long daysLeft = p.get("every_days") != null && p.get("last_on") != null
                    ? java.time.temporal.ChronoUnit.DAYS.between(LocalDate.now(), ((java.sql.Date) p.get("last_on")).toLocalDate().plusDays(((Number) p.get("every_days")).longValue())) : null;
            String state = FleetCareController.state(kmLeft, daysLeft);
            if (state.equals("OVERDUE") || state.equals("DUE_SOON")) {
                String how = (kmLeft != null && (daysLeft == null || kmLeft.signum() < 0 || kmLeft.compareTo(BigDecimal.valueOf(FleetCareController.SOON_KM)) <= 0))
                        ? (kmLeft.signum() < 0 ? "overdue by " + kmLeft.negate().stripTrailingZeros().toPlainString() + " km" : "due in " + kmLeft.stripTrailingZeros().toPlainString() + " km")
                        : (daysLeft < 0 ? "overdue by " + (-daysLeft) + " days" : "due in " + daysLeft + " days");
                alerts.add(alert(state.equals("OVERDUE") ? "red" : "amber", "SERVICE", (String) p.get("vehicle"), p.get("kind") + " " + how, null));
            }
        }
        // a vehicle whose latest check before a trip failed
        for (Map<String, Object> i : jdbc.sql("""
                select concat(v.code, ' ', v.reg_number) vehicle, cast(i.inspected_on as char) day,
                  (select group_concat(x.item_name separator ', ') from fleet_inspection_item x where x.inspection_id = i.id and not x.ok) items
                from fleet_inspection i join fleet_vehicle v on v.id = i.vehicle_id
                where i.company_id = ? and i.tenant_id = ? and i.result = 'FAIL' and v.active and v.status <> 'SOLD'
                  and i.id = (select y.id from fleet_inspection y where y.vehicle_id = i.vehicle_id order by y.inspected_on desc, y.id desc limit 1)""").params(c.companyId(), c.tenantId()).query().listOfRows()) {
            alerts.add(alert("red", "INSPECTION", (String) i.get("vehicle"), "Failed its check on " + i.get("day") + ": " + i.get("items"), (String) i.get("day")));
        }
        // fuel use well above what the vehicle usually burns
        Map<Object, List<BigDecimal[]>> byVehicle = new LinkedHashMap<>();
        Map<Object, String> names = new HashMap<>();
        for (Map<String, Object> f : jdbc.sql("""
                select f.vehicle_id id, concat(v.code, ' ', v.reg_number) vehicle, f.odometer, f.litres, f.full_tank full from fleet_fuel f join fleet_vehicle v on v.id = f.vehicle_id
                where f.company_id = ? and f.tenant_id = ? and f.fill_date >= utc_date() - interval 180 day order by f.vehicle_id, f.fill_date, f.id""").params(c.companyId(), c.tenantId()).query().listOfRows()) {
            names.put(f.get("id"), (String) f.get("vehicle"));
            byVehicle.computeIfAbsent(f.get("id"), k -> new ArrayList<>()).add(new BigDecimal[]{(BigDecimal) f.get("odometer"), (BigDecimal) f.get("litres"),
                    Boolean.TRUE.equals(f.get("full")) || (f.get("full") instanceof Number n && n.intValue() != 0) ? BigDecimal.ONE : BigDecimal.ZERO});
        }
        for (var e : byVehicle.entrySet()) {
            List<BigDecimal> use = new ArrayList<>();
            List<BigDecimal[]> fills = e.getValue();
            for (int k = 1; k < fills.size(); k++) {
                BigDecimal km = fills.get(k)[0].subtract(fills.get(k - 1)[0]);
                if (km.signum() > 0 && fills.get(k)[2].signum() > 0) {
                    use.add(fills.get(k)[1].multiply(BigDecimal.valueOf(100)).divide(km, 1, RoundingMode.HALF_UP));
                }
            }
            if (use.size() >= 4) {
                BigDecimal latest = use.getLast(), usual = use.subList(0, use.size() - 1).stream().reduce(BigDecimal.ZERO, BigDecimal::add).divide(BigDecimal.valueOf(use.size() - 1), 1, RoundingMode.HALF_UP);
                if (latest.compareTo(usual.multiply(new BigDecimal("1.25"))) > 0) {
                    alerts.add(alert("amber", "FUEL", names.get(e.getKey()), "Fuel use jumped to " + latest + " L/100 km (usually " + usual + "): check for leaks, a different route or fuel theft", null));
                }
            }
        }
        alerts.sort(Comparator.comparing((Map<String, Object> a) -> "red".equals(a.get("tone")) ? 0 : 1));
        out.put("alerts", alerts);
        out.put("openIncidents", jdbc.sql("select count(*) from fleet_incident where company_id = ? and tenant_id = ? and status = 'OPEN'").params(c.companyId(), c.tenantId()).query(Long.class).single());
        out.put("last30", jdbc.sql("""
                select cur currency, sum(fuel) fuel, sum(repairs) repairs, sum(litres) litres from (
                  select currency_code cur, amount fuel, 0 repairs, litres from fleet_fuel where company_id = ? and tenant_id = ? and fill_date >= utc_date() - interval 30 day
                  union all select currency_code, 0, cost, 0 from fleet_service where company_id = ? and tenant_id = ? and service_date >= utc_date() - interval 30 day) x group by cur order by cur""")
                .params(c.companyId(), c.tenantId(), c.companyId(), c.tenantId()).query().listOfRows());
        return out;
    }

    /** One vehicle in full: its details, totals, what the ledger says it earned and cost, and its latest records. */
    @GetMapping("/vehicles/{id}/summary")
    @PreAuthorize("hasAuthority('FLT.VEHICLE.VIEW')")
    Map<String, Object> summary(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> v = jdbc.sql("""
                select v.id, v.code, v.reg_number regNumber, concat_ws(' ', v.make, v.model, v.year_made) description, v.vehicle_type vehicleType, v.fuel_type fuelType, v.odometer, v.status,
                  d.name driver, v.cost_centre_id costCentreId
                from fleet_vehicle v left join fleet_driver d on d.id = v.driver_id where v.id = ? and v.company_id = ? and v.tenant_id = ?""")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        Map<String, Object> out = new LinkedHashMap<>(v);
        out.put("totals", jdbc.sql("""
                select cur currency, sum(fuel) fuel, sum(litres) litres, sum(repairs) repairs from (
                  select currency_code cur, amount fuel, litres, 0 repairs from fleet_fuel where vehicle_id = ?
                  union all select currency_code, 0, 0, cost from fleet_service where vehicle_id = ?) x group by cur""").params(id, id).query().listOfRows());
        out.put("ledger", jdbc.sql("""
                select coalesce(sum(case when a.account_type = 'INCOME' then l.base_credit - l.base_debit else 0 end), 0) income,
                       coalesce(sum(case when a.account_type = 'EXPENSE' then l.base_debit - l.base_credit else 0 end), 0) cost
                from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id
                where l.cost_centre_id = ? and j.status in ('POSTED', 'REVERSED')""").param(v.get("costCentreId")).query().singleRow());
        out.put("fuel", jdbc.sql("select cast(fill_date as char) date, litres, amount, currency_code currencyCode, odometer, station from fleet_fuel where vehicle_id = ? order by fill_date desc, id desc limit 10").param(id).query().listOfRows());
        out.put("services", jdbc.sql("select cast(service_date as char) date, kind, description, cost, currency_code currencyCode, odometer from fleet_service where vehicle_id = ? order by service_date desc, id desc limit 10").param(id).query().listOfRows());
        out.put("documents", jdbc.sql("select kind, reference, cast(expires_on as char) expiresOn, datediff(expires_on, utc_date()) daysLeft from fleet_document d where vehicle_id = ? and expires_on = (select max(x.expires_on) from fleet_document x where x.vehicle_id = d.vehicle_id and x.kind = d.kind) order by expires_on").param(id).query().listOfRows());
        return out;
    }

    /** For a period: fuel, litres, repairs and incident costs of each vehicle, the distance covered, cost for each kilometre, and litres for each 100 km. */
    @GetMapping("/reports/costs")
    @PreAuthorize("hasAuthority('FLT.VEHICLE.VIEW')")
    List<Map<String, Object>> costs(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        if (to.isBefore(from) || from.plusYears(5).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to five years, with the end after the start");
        }
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> r : jdbc.sql("""
                select v.id, concat(v.code, ' ', v.reg_number) vehicle, x.cur currency, sum(x.fuel) fuel, sum(x.litres) litres, sum(x.repairs) repairs, sum(x.incidents) incidents,
                  max(x.odo) - min(x.odo) distance
                from fleet_vehicle v join (
                  select vehicle_id, currency_code cur, amount fuel, litres, 0 repairs, 0 incidents, odometer odo from fleet_fuel where fill_date between :from and :to
                  union all select vehicle_id, currency_code, 0, 0, cost, 0, odometer from fleet_service where service_date between :from and :to
                  union all select vehicle_id, currency_code, 0, 0, 0, coalesce(cost, 0), null from fleet_incident where incident_date between :from and :to and currency_code is not null) x on x.vehicle_id = v.id
                where v.company_id = :company and v.tenant_id = :tenant group by v.id, v.code, v.reg_number, x.cur order by v.code""")
                .param("from", from).param("to", to).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows()) {
            Map<String, Object> m = new LinkedHashMap<>(r);
            BigDecimal distance = r.get("distance") == null ? BigDecimal.ZERO : (BigDecimal) r.get("distance");
            BigDecimal spend = ((BigDecimal) r.get("fuel")).add((BigDecimal) r.get("repairs"));
            m.put("distance", distance);
            m.put("total", spend.add((BigDecimal) r.get("incidents")));
            m.put("costPerKm", distance.signum() > 0 ? spend.divide(distance, 3, RoundingMode.HALF_UP) : null);
            m.put("litresPer100", distance.signum() > 0 ? ((BigDecimal) r.get("litres")).multiply(BigDecimal.valueOf(100)).divide(distance, 1, RoundingMode.HALF_UP) : null);
            rows.add(m);
        }
        return rows;
    }

    private static Map<String, Object> alert(String tone, String kind, String subject, String text, String due) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("tone", tone);
        m.put("kind", kind);
        m.put("subject", subject);
        m.put("text", text);
        m.put("due", due);
        return m;
    }

    private static String label(String kind) {
        return switch (kind) {
            case "INSURANCE" -> "Insurance";
            case "LICENCE" -> "Vehicle licence";
            case "ROADWORTHY" -> "Roadworthy certificate";
            case "PERMIT" -> "Permit";
            case "TAX" -> "Road tax";
            default -> "Paper";
        };
    }
}
