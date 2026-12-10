package com.telaccount.accounting.platform.cluster;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.net.InetAddress;
import java.time.Duration;
import java.util.UUID;

/**
 * With several application servers on one database, a scheduled job (nightly backup, sending webhooks, clearing old rows)
 * must run on one of them, not on all. The first server to take the named lock runs the job; the others skip it. The lock
 * runs out by itself, so a server that dies while holding it does not stop the job for good. The database's clock is used,
 * so servers whose clocks differ cannot both think the lock is theirs.
 */
@Component
public class JobLock {
    private static final Logger log = LoggerFactory.getLogger(JobLock.class);

    private final JdbcClient jdbc;
    private final String owner;

    JobLock(JdbcClient jdbc) {
        this.jdbc = jdbc;
        String host;
        try {
            host = InetAddress.getLocalHost().getHostName();
        } catch (Exception e) {
            host = "server";
        }
        this.owner = host + "-" + UUID.randomUUID().toString().substring(0, 8);
    }

    /**
     * Runs the work if this server gets the lock. With release, the lock is given back when the work ends, so the next run
     * may start on any server at once (for jobs that repeat every few seconds). Without it, nobody runs the job again until
     * the lock runs out, which is what a job that must happen once a night or once an hour needs.
     */
    public boolean run(String name, Duration lease, boolean release, Runnable work) {
        if (!take(name, lease)) {
            return false;
        }
        try {
            work.run();
        } finally {
            if (release) {
                jdbc.sql("update job_lock set locked_until = utc_timestamp(6) where name = ? and owner = ?").params(name, owner).update();
            }
        }
        return true;
    }

    /**
     * True only when this call found the lock free or run out and took it. The server that already holds it does not get it
     * again until it runs out, so a job meant to run once a night cannot repeat on the same server.
     */
    private boolean take(String name, Duration lease) {
        try {
            long micros = lease.toNanos() / 1000;
            int took = jdbc.sql("update job_lock set owner = ?, locked_until = utc_timestamp(6) + interval ? microsecond where name = ? and locked_until < utc_timestamp(6)")
                    .params(owner, micros, name).update();
            if (took == 1) {
                return true;
            }
            // No row yet: the first server to insert it has the lock
            return jdbc.sql("insert ignore into job_lock (name, locked_until, owner) values (?, utc_timestamp(6) + interval ? microsecond, ?)")
                    .params(name, micros, owner).update() == 1;
        } catch (RuntimeException e) {
            log.warn("Could not take the lock for job {}: {}", name, e.getMessage());
            return false;
        }
    }
}
