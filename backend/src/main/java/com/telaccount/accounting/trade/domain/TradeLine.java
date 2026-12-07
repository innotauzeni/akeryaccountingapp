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

public class TradeLine  {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @TenantId
    private Long tenantId;
    private int lineNo;
    private Long productId;
    private Long accountId;
    private String description;
    @Column(precision = 19, scale = 4)
    private BigDecimal quantity;
    @Column(precision = 19, scale = 4)
    private BigDecimal unitPrice;
    @Column(precision = 9, scale = 4)
    private BigDecimal discountPercent;
    private Long taxCodeId;
    @Column(precision = 19, scale = 4)
    private BigDecimal net;
    @Column(precision = 19, scale = 4)
    private BigDecimal tax;
    private Long costCentreId;
}
