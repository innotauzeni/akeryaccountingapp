package com.telaccount.accounting.logistics;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/**
 * What a customer sees when they open the tracking link they were given: where the goods are headed, the stage they are at and the notes marked for them.
 * No sign-in; the long random code in the link is the key. The price, the customer's name and the internal notes are never shown, and a computer that keeps
 * trying codes that do not exist is slowed down.
 */
@RestController
@RequestMapping("/api/public/track")
class LogisticsTrackingController {
    private static final int MISSES_PER_HOUR = 30;
    private final JdbcClient jdbc;

    LogisticsTrackingController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/{token}")
    Map<String, Object> track(@PathVariable String token) {
        String ip = RequestContext.get().client().ip();
        ip = ip == null ? "unknown" : ip;
        if (jdbc.sql("select count(*) from throttle_event where kind = 'TRACK' and ip_address = ? and created_at > utc_timestamp(6) - interval 60 minute").param(ip).query(Long.class).single() >= MISSES_PER_HOUR) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many tracking numbers tried from this computer. Try again later");
        }
        Optional<Map<String, Object>> found = token.length() == 14 ? jdbc.sql("""
                select j.id, j.number, j.status, j.origin, j.destination, j.cargo, j.packages, cast(j.delivery_due as char) deliveryDue, cast(j.delivered_at as char) deliveredAt, j.received_by receivedBy, c.name carrier
                from logistics_job j join company c on c.id = j.company_id where j.tracking_token = ?""").param(token.toUpperCase(Locale.ROOT)).query().listOfRows().stream().findFirst() : Optional.empty();
        if (found.isEmpty()) {
            jdbc.sql("insert into throttle_event (kind, ip_address, created_at) values ('TRACK', ?, utc_timestamp(6))").param(ip).update();
            jdbc.sql("delete from throttle_event where created_at < utc_timestamp(6) - interval 1 day limit 100").update();
            throw ApiException.notFound();
        }
        Map<String, Object> out = new LinkedHashMap<>(found.get());
        out.put("events", jdbc.sql("select cast(event_at as char) at, status, location, note from logistics_event where job_id = ? and public_note order by event_at, id").param(out.remove("id")).query().listOfRows());
        return out;
    }
}
