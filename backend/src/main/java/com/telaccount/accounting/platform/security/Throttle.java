package com.telaccount.accounting.platform.security;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Limits what one computer may do, whichever accounts it aims at. (Each account also locks itself after a few wrong
 * passwords.) Behind a proxy, set server.forward-headers-strategy so the real address is seen.
 */
@Service
public class Throttle {
    private final JdbcClient jdbc;
    private final int failedPer15Minutes;
    private final int signupsPerHour;

    Throttle(JdbcClient jdbc, @Value("${app.throttle.failed-logins:30}") int failedPer15Minutes,
             @Value("${app.throttle.signups-per-hour:5}") int signupsPerHour) {
        this.jdbc = jdbc;
        this.failedPer15Minutes = failedPer15Minutes;
        this.signupsPerHour = signupsPerHour;
    }

    public void checkSignIn() {
        check("LOGIN", failedPer15Minutes, 15, "Too many failed sign-ins from this computer. Try again in a few minutes");
    }

    /** Kept even though the sign-in itself fails and rolls back. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void failedSignIn() {
        record("LOGIN");
    }

    public void checkSignup() {
        check("SIGNUP", signupsPerHour, 60, "Too many organisations have been created from this computer. Try again later");
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void signedUp() {
        record("SIGNUP");
    }

    /** Suggestions on the sign-up page are asked for by people with no account yet, so they are limited by address. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void suggestion() {
        check("SUGGEST", 10, 60, "Too many suggestions from this computer. Tick the boxes yourself, or try again later");
        record("SUGGEST");
    }

    private void check(String kind, int limit, int minutes, String message) {
        if (jdbc.sql("select count(*) from throttle_event where kind = ? and ip_address = ? and created_at > utc_timestamp(6) - interval ? minute")
                .params(kind, ip(), minutes).query(Long.class).single() >= limit) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, message);
        }
    }

    private void record(String kind) {
        jdbc.sql("insert into throttle_event (kind, ip_address, created_at) values (?, ?, utc_timestamp(6))").params(kind, ip()).update();
        jdbc.sql("delete from throttle_event where created_at < utc_timestamp(6) - interval 1 day limit 100").update();
    }

    private static String ip() {
        String ip = RequestContext.get().client().ip();
        return ip == null ? "unknown" : ip;
    }
}
