package com.telaccount.accounting.cash;

import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Getter
@Setter

public class CashDocument extends TenantEntity {
    private Long companyId;
    private Long branchId;
    private String kind;
    private String documentNumber;
    private LocalDate documentDate;
    private Long accountId;
    private Long toAccountId;
    @Column(columnDefinition = "char(3)")
    private String currencyCode;
    @Column(precision = 19, scale = 10)
    private BigDecimal exchangeRate;
    private String payee;
    private String reference;
    private String description;
    @Column(precision = 19, scale = 4)
    private BigDecimal total;
    private String status = "POSTED";
    private Long journalId;
}
