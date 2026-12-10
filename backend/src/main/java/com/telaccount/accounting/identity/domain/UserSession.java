package com.telaccount.accounting.identity.domain;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.TenantId;

import java.time.Instant;
import java.util.*;

@Entity
@Getter
@Setter
public class UserSession {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long tenantId;
    private Long userId;
    @Column(columnDefinition = "char(64)")
    private String refreshHash;
    private String deviceId;
    private String ipAddress;
    private String userAgent;
    private Instant createdAt = Instant.now();
    private Instant lastSeenAt = Instant.now();
    private Instant expiresAt;
    private boolean revoked;
    private Long impersonatorId;
    /** Signed in through the company's single sign-on. */
    private boolean viaSso;
}
