package com.telaccount.accounting.platform.logging;

import com.telaccount.accounting.platform.context.RequestContext;
import jakarta.persistence.*;
import lombok.Getter;
import org.hibernate.annotations.TenantId;

import java.math.BigDecimal;
import java.time.Instant;

/** Columns shared by every activity log; filled from the current request. */
@MappedSuperclass
@Getter
public abstract class ClientLog {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @TenantId
    private Long tenantId;
    private Long userId;
    private String userEmail;
    private String ipAddress;
    private String deviceId;
    private String userAgent;
    private Long sessionId;
    private BigDecimal latitude;
    private BigDecimal longitude;
    private Instant createdAt = Instant.now();

    protected void sessionId(Long id) {
        sessionId = id;
    }

    protected void stamp(RequestContext c) {
        userId = c.userId();
        userEmail = c.actor();
        sessionId = c.sessionId();
        ipAddress = c.client().ip();
        deviceId = c.client().deviceId();
        userAgent = c.client().userAgent();
        latitude = c.client().latitude();
        longitude = c.client().longitude();
    }
}
