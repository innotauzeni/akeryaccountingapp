package com.telaccount.accounting.ledger.domain;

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

public class JournalLine  {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @TenantId
    private Long tenantId;
    private int lineNo;
    private Long accountId;
    private String description;
    @Column(precision = 19, scale = 4)
    private BigDecimal debit;
    @Column(precision = 19, scale = 4)
    private BigDecimal credit;
    @Column(precision = 19, scale = 4)
    private BigDecimal baseDebit;
    @Column(precision = 19, scale = 4)
    private BigDecimal baseCredit;
    private Long reconciliationId;
    private Long costCentreId;
}
