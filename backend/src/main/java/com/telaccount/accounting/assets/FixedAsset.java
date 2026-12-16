package com.telaccount.accounting.assets;

import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Getter
@Setter
public class FixedAsset extends TenantEntity {
    private Long companyId;
    private Long branchId;
    private String code;
    private String name;
    private String serialNumber;
    private LocalDate acquiredOn;
    @Column(precision = 19, scale = 4)
    private BigDecimal cost;
    @Column(precision = 19, scale = 4)
    private BigDecimal residualValue = BigDecimal.ZERO;
    private int usefulLifeMonths;
    @Column(precision = 19, scale = 4)
    private BigDecimal accumulated = BigDecimal.ZERO;
    private LocalDate depreciatedTo;
    private Long costCentreId;
    private Long accumulatedAccountId;
    private Long expenseAccountId;
    private boolean active = true;
    private LocalDate disposedOn;
    @Column(precision = 19, scale = 4)
    private BigDecimal disposalProceeds;
    private Long disposalJournalId;
}
