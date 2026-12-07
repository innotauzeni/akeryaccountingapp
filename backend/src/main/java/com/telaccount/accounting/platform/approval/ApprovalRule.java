package com.telaccount.accounting.platform.approval;

import com.telaccount.accounting.platform.domain.BaseEntity;
import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.annotations.TenantId;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@Entity
@Getter
@Setter

public class ApprovalRule extends TenantEntity {
    private Long companyId;
    private Long branchId;
    private String name;
    private String documentType;
    @Column(precision = 19, scale = 4)
    private BigDecimal minAmount = BigDecimal.ZERO;
    @Column(precision = 19, scale = 4)
    private BigDecimal maxAmount;
    private int priority = 100;
    private String description;
    private boolean defaultRule;
    private boolean active = true;
}
