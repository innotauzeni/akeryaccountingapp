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

public class ApprovalLevel  {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @TenantId
    private Long tenantId;
    private Long ruleId;
    private int levelNo;
    private String name;
    /** ROLE or USER: what the approver ids refer to. */
    private String approverType = "ROLE";
    private boolean allowSelf;
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "approval_level_approver", joinColumns = @JoinColumn(name = "level_id"))
    @Column(name = "approver_id")
    private Set<Long> approverIds = new HashSet<>();
    private int requiredCount = 1;
}
