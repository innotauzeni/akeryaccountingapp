package com.telaccount.accounting.platform.domain;

import jakarta.persistence.MappedSuperclass;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.TenantId;

@MappedSuperclass
@Getter
@Setter
public abstract class TenantEntity extends BaseEntity {
    @TenantId
    private Long tenantId;
}
