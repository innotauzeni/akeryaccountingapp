package com.telaccount.accounting.platform.web;

import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.stereotype.Component;

import java.util.concurrent.ThreadLocalRandom;

/**
 * With many people working at once, the database now and then picks one of two requests that block each other and rolls it
 * back (a deadlock, or a lock wait that ran out). Nothing was saved, so the request is simply run again, up to three times,
 * before the person ever sees an error. This wraps every request that changes data, outside its transaction.
 */
@Aspect
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
class DeadlockRetry {
    private static final Logger log = LoggerFactory.getLogger(DeadlockRetry.class);
    private static final int TRIES = 3;

    @Around("@within(org.springframework.web.bind.annotation.RestController) && (@annotation(org.springframework.web.bind.annotation.PostMapping)"
            + " || @annotation(org.springframework.web.bind.annotation.PutMapping) || @annotation(org.springframework.web.bind.annotation.DeleteMapping))")
    Object retry(ProceedingJoinPoint call) throws Throwable {
        for (int attempt = 1; ; attempt++) {
            try {
                return call.proceed();
            } catch (Throwable e) {
                if (attempt >= TRIES || !lost(e)) {
                    throw e;
                }
                log.warn("Request lost a database lock fight ({}), running it again, try {}", call.getSignature().toShortString(), attempt + 1);
                Thread.sleep(ThreadLocalRandom.current().nextLong(15, 60) * attempt);
            }
        }
    }

    private static boolean lost(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause() == t ? null : t.getCause()) {
            if (t instanceof PessimisticLockingFailureException) {
                return true;
            }
        }
        return false;
    }
}
