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
public class UserBranchAccess extends TenantEntity {
    private Long userId;
    private Long companyId;
    /** null = every branch of the company */
    private Long branchId;
    private Long roleId;
}
