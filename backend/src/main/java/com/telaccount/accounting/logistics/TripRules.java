package com.telaccount.accounting.logistics;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.time.LocalDate;
import java.util.Map;

/** The rules for sending a vehicle and a driver out, shared by a single job and by a trip. */
final class TripRules {
    private TripRules() {
    }

    static void vehicleReady(JdbcClient jdbc, boolean active, String status, String reg) {
        if (!active || !"ACTIVE".equals(status)) {
            throw ApiException.bad("Vehicle " + reg + " is not on the road (" + status.toLowerCase(java.util.Locale.ROOT).replace('_', ' ') + ")");
        }
    }

    /** The driver must be one of ours, active, with a licence that has not expired. */
    static void driverReady(JdbcClient jdbc, long driverId) {
        RequestContext c = RequestContext.get();
        Map<String, Object> d = jdbc.sql("select name, active, cast(licence_expiry as char) licenceExpiry from fleet_driver where id = ? and company_id = ? and tenant_id = ?").params(driverId, c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Choose one of your drivers"));
        boolean active = d.get("active") instanceof Boolean b ? b : ((Number) d.get("active")).intValue() != 0;
        if (!active) {
            throw ApiException.bad("That driver is not active");
        }
        if (d.get("licenceExpiry") != null && LocalDate.parse((String) d.get("licenceExpiry")).isBefore(LocalDate.now())) {
            throw ApiException.bad(d.get("name") + "'s driving licence has expired");
        }
    }

    /** Neither the vehicle nor the driver may be out already on a job or a trip other than {@code exceptTrip}. */
    static void free(JdbcClient jdbc, long vehicleId, long driverId, long exceptTrip, String reg) {
        long outV = jdbc.sql("select count(*) from logistics_job where vehicle_id = ? and status = 'DISPATCHED' and (trip_id is null or trip_id <> ?)").params(vehicleId, exceptTrip).query(Long.class).single()
                + jdbc.sql("select count(*) from logistics_trip where vehicle_id = ? and status = 'ON_ROAD' and id <> ?").params(vehicleId, exceptTrip).query(Long.class).single();
        if (outV > 0) {
            throw ApiException.bad("Vehicle " + reg + " is already out on another job or trip");
        }
        long outD = jdbc.sql("select count(*) from logistics_job where driver_id = ? and status = 'DISPATCHED' and (trip_id is null or trip_id <> ?)").params(driverId, exceptTrip).query(Long.class).single()
                + jdbc.sql("select count(*) from logistics_trip where driver_id = ? and status = 'ON_ROAD' and id <> ?").params(driverId, exceptTrip).query(Long.class).single();
        if (outD > 0) {
            String name = jdbc.sql("select name from fleet_driver where id = ?").param(driverId).query(String.class).single();
            throw ApiException.bad(name + " is already out on another job or trip");
        }
    }
}
