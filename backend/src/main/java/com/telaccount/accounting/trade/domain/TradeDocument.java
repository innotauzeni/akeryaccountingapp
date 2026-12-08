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
@SQLRestriction("is_deleted = false")
public class TradeDocument extends TenantEntity {
    private Long companyId;
    private Long branchId;
    private String documentType;
    private String documentNumber;
    private LocalDate documentDate;
    private LocalDate dueDate;
    private Long partyId;
    @Column(columnDefinition = "char(3)")
    private String currencyCode;
    @Column(precision = 19, scale = 10)
    private BigDecimal exchangeRate;
    private boolean taxInclusive;
    private String reference;
    private String notes;
    /** DRAFT, SUBMITTED, APPROVED, REJECTED, POSTED, CANCELLED */
    private String status = "DRAFT";
    @Column(precision = 19, scale = 4)
    private BigDecimal netTotal;
    @Column(precision = 19, scale = 4)
    private BigDecimal taxTotal;
    @Column(precision = 19, scale = 4)
    private BigDecimal total;
    @Column(precision = 19, scale = 4)
    private BigDecimal baseTotal;
    @Column(precision = 19, scale = 4)
    private BigDecimal settled = BigDecimal.ZERO;
    @Column(precision = 19, scale = 4)
    private BigDecimal baseSettled = BigDecimal.ZERO;
    private Long journalId;
    private Long originalDocumentId;
    /** Set on a bill raised from goods already received, which therefore does not move stock again. */
    private Long warehouseId;
    private Long goodsReceiptId;
    private Long stockJournalId;
    /** Set on an invoice raised from a delivery, whose stock has already left. */
    private Long deliveryNoteId;
    @Version
    private long version;
    @OneToMany(cascade = CascadeType.ALL, orphanRemoval = true)
    @JoinColumn(name = "document_id", nullable = false, updatable = false)
    @OrderBy("lineNo")
    private List<TradeLine> lines = new ArrayList<>();
}
