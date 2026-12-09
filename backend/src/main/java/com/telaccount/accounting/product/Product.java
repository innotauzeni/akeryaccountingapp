package com.telaccount.accounting.product;

import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Getter
@Setter

public class Product extends TenantEntity {
    private Long companyId;
    private String code;
    private String name;
    private String description;
    private String productType = "GOODS";
    private Long categoryId;
    private Long unitId;
    private String barcode;
    private String hsCode;
    private String countryOfOrigin;
    @Column(precision = 19, scale = 4)
    private BigDecimal salesPrice = BigDecimal.ZERO;
    @Column(precision = 19, scale = 4)
    private BigDecimal purchasePrice = BigDecimal.ZERO;
    private Long taxCodeId;
    private Long salesAccountId;
    private Long purchaseAccountId;
    private boolean trackStock;
    /** Stock of this product is also kept per batch, with an expiry date. */
    private boolean trackBatches;
    @Column(precision = 19, scale = 4)
    private BigDecimal reorderLevel;
    private boolean active = true;
}
