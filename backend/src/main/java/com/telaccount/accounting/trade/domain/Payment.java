package com.telaccount.accounting.trade.domain;

import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.annotations.TenantId;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

@Entity
@Getter
@Setter

public class Payment extends TenantEntity {
    private Long companyId;
    private Long branchId;
    /** RECEIPT or PAYMENT */
    private String kind;
    private String paymentNumber;
    private LocalDate paymentDate;
    private Long partyId;
    private Long bankAccountId;
    @Column(columnDefinition = "char(3)")
    private String currencyCode;
    @Column(precision = 19, scale = 10)
    private BigDecimal exchangeRate;
    @Column(precision = 19, scale = 4)
    private BigDecimal amount;
    private String reference;
    private String status = "POSTED";
    private Long journalId;
    @OneToMany(cascade = CascadeType.ALL, orphanRemoval = true)
    @JoinColumn(name = "payment_id", nullable = false, updatable = false)
    private List<PaymentAllocation> allocations = new ArrayList<>();
}
