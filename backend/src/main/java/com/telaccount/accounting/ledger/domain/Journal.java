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
@SQLRestriction("is_deleted = false")
public class Journal extends TenantEntity {
    private Long companyId;
    private Long branchId;
    private String journalNumber;
    private LocalDate journalDate;
    @Column(columnDefinition = "char(3)")
    private String currencyCode;
    @Column(precision = 19, scale = 10)
    private BigDecimal exchangeRate;
    private String description;
    private String reference;
    /** DRAFT, SUBMITTED, APPROVED, REJECTED, POSTED, REVERSED */
    private String status = "DRAFT";
    private String source = "MANUAL";
    private Long reversalOfId;
    @Column(precision = 19, scale = 4)
    private BigDecimal total;
    @Column(precision = 19, scale = 4)
    private BigDecimal baseTotal;
    private Instant postedAt;
    private String postedBy;
    @Version
    private long version;
    @OneToMany(cascade = CascadeType.ALL, orphanRemoval = true)
    @JoinColumn(name = "journal_id", nullable = false, updatable = false)
    @OrderBy("lineNo")
    private List<JournalLine> lines = new ArrayList<>();
}
