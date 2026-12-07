package com.telaccount.accounting.banking;

import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Getter
@Setter
public class BankReconciliation extends TenantEntity {
    private Long companyId;
    private Long accountId;
    private LocalDate statementDate;
    @Column(precision = 19, scale = 4)
    private BigDecimal statementBalance;
    /** COMPLETED or REOPENED */
    private String status = "COMPLETED";
}
