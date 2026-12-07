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
@SQLRestriction("is_deleted = false")
public class Role extends TenantEntity {
    private String name;
    /** null = usable in every company of the organisation */
    private Long companyId;
    private String description;
    /** A system role (Super Admin) always holds every permission a subscriber can have. */
    private boolean systemRole;
}
