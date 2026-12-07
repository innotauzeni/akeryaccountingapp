package com.telaccount.accounting.assets;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.TenantId;

import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Getter
@Setter
public class DepreciationCharge {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @TenantId
    private Long tenantId;
    private Long runId;
    private Long assetId;
    @Column(precision = 19, scale = 4)
    private BigDecimal amount;
    private LocalDate previousTo;
}
