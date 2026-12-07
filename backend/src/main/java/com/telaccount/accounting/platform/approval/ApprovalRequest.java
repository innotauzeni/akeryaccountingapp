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

public class ApprovalRequest extends TenantEntity {
    private Long companyId;
    private Long branchId;
    private String documentType;
    private Long documentId;
    private String title;
    @Column(precision = 19, scale = 4)
    private BigDecimal amount;
    /** PENDING, APPROVED, REJECTED, CANCELLED */
    private String status = "PENDING";
    private int currentLevel = 1;
    private String ruleName;
    private Long submittedBy;
    private String submittedByName;
}
