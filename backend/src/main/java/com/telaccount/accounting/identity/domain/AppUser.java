package com.telaccount.accounting.identity.domain;

import com.telaccount.accounting.platform.domain.BaseEntity;
import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.SQLRestriction;

import java.time.Instant;

@Entity
@Getter
@Setter
/* Not tenant filtered: sign-in must find a user before the tenant is known. Always check tenantId. */
public class AppUser extends BaseEntity {
    private Long tenantId;
    private String email;
    private String username;
    private String fullName;
    private String passwordHash;
    private boolean active = true;
    private boolean systemOwner;
    private String theme = "light";
    private int failedLogins;
    private Instant lockedUntil;
    private Instant lastLoginAt;
}
