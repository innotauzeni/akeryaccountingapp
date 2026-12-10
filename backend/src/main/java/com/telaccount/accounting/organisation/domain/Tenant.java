package com.telaccount.accounting.organisation.domain;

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

public class Tenant extends BaseEntity {
    private String name;
    @Column(columnDefinition = "char(2)")
    private String countryCode = "ZW";
    private boolean active = true;
    /** The system owner's own organisation. */
    private boolean platform;
    /** Everyone must sign in with a code from an authenticator app (or through the company's single sign-on). */
    private boolean requireMfa;
}
