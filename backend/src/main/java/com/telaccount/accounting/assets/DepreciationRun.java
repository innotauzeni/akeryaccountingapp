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
public class DepreciationRun extends TenantEntity {
    private Long companyId;
    private Long branchId;
    private LocalDate monthEnd;
    @Column(precision = 19, scale = 4)
    private BigDecimal total;
    private Long journalId;
    private String status = "POSTED";
}
