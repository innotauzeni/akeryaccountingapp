package com.telaccount.accounting.platform.cluster;

import org.aspectj.lang.annotation.AfterReturning;
import org.aspectj.lang.annotation.Aspect;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cache.CacheManager;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The application remembers some things in memory (what each role may do, the menus). When one server changes them, the
 * others must forget too. Every change that clears the memory also moves a counter in the database, after it has been saved;
 * each server looks at the counter every few seconds and clears its own memory when it has moved. So a role change reaches
 * every server within about five seconds.
 */
@Aspect
@Component
public class CacheSync {
    private static final Logger log = LoggerFactory.getLogger(CacheSync.class);

    private final JdbcClient jdbc;
    private final CacheManager caches;
    private final TransactionTemplate fresh;
    private volatile long seen = -1;

    CacheSync(JdbcClient jdbc, CacheManager caches, PlatformTransactionManager transactions) {
        this.jdbc = jdbc;
        this.caches = caches;
        this.fresh = new TransactionTemplate(transactions);
        this.fresh.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /** After any method that clears a cache has finished, tell the other servers once the change is really saved. */
    @AfterReturning("@annotation(org.springframework.cache.annotation.CacheEvict)")
    void changed() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    bump();
                }
            });
        } else {
            bump();
        }
    }

    void bump() {
        try {
            fresh.executeWithoutResult(s -> jdbc.sql("update cache_epoch set epoch = epoch + 1 where id = 1").update());
        } catch (RuntimeException e) {
            log.warn("Could not tell the other servers to forget: {}", e.getMessage());
        }
    }

    @Scheduled(fixedDelay = 4000, initialDelay = 4000)
    void look() {
        long now = jdbc.sql("select epoch from cache_epoch where id = 1").query(Long.class).single();
        if (seen >= 0 && now != seen) {
            caches.getCacheNames().forEach(name -> {
                var cache = caches.getCache(name);
                if (cache != null) {
                    cache.clear();
                }
            });
            log.info("Another server changed roles or menus: cleared what this one remembered");
        }
        seen = now;
    }
}
