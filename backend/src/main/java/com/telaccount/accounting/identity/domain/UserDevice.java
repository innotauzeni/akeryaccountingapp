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
public class UserDevice {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long tenantId;
    private Long userId;
    private String deviceId;
    private String label;
    private String browser;
    private String os;
    private String deviceType;
    private Instant firstSeenAt = Instant.now();
    private Instant lastSeenAt = Instant.now();
}
