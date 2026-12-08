package com.telaccount.accounting.platform.logging;

import com.telaccount.accounting.platform.context.RequestContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.UUID;

@Service
public class LogService {
    private static final Logger log = LoggerFactory.getLogger(LogService.class);
    private final AuditLogRepository audits;
    private final SystemErrorLogRepository errors;
    private final ObjectMapper json;

    LogService(AuditLogRepository audits, SystemErrorLogRepository errors, ObjectMapper json) {
        this.audits = audits;
        this.errors = errors;
        this.json = json;
    }

    /** Joins the caller's transaction: a change and its audit row succeed or fail together. */
    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.context.ApplicationEventPublisher events;

    public void audit(String action, String entity, Object entityId, Object oldValue, Object newValue) {
        audits.save(new AuditLog(RequestContext.get(), action, entity, String.valueOf(entityId),
                toJson(oldValue), toJson(newValue)));
        RequestContext c = RequestContext.get();
        events.publishEvent(new AuditRecorded(c.tenantId(), c.companyId(), c.branchId(), action, entity, String.valueOf(entityId)));
    }

    public String serverError(Throwable e, String endpoint) {
        StringWriter stack = new StringWriter();
        e.printStackTrace(new PrintWriter(stack));
        return error("SERVER", "ERROR", String.valueOf(e), stack.toString(), endpoint);
    }

    public String error(String source, String severity, String message, String stack, String endpoint) {
        RequestContext c = RequestContext.get();
        SystemErrorLog row = new SystemErrorLog();
        row.setCorrelationId(UUID.randomUUID().toString());
        row.setSource(source);
        row.setSeverity(severity);
        row.setMessage(cut(message == null ? "Unknown error" : message, 1000));
        row.setStackTrace(cut(stack, 15000));
        row.setEndpoint(cut(endpoint, 250));
        row.setUserId(c.userId());
        row.setUserEmail(c.actor());
        row.setCompanyId(c.companyId());
        row.setBranchId(c.branchId());
        try {
            errors.save(row);
        } catch (RuntimeException failure) {
            log.error("Could not store error log {}", row.getCorrelationId(), failure);
        }
        return row.getCorrelationId();
    }

    private String toJson(Object value) {
        return value == null ? null : json.writeValueAsString(value);
    }

    private static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
