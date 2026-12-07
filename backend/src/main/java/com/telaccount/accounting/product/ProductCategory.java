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

public class ProductCategory extends TenantEntity {
    private Long companyId;
    private String name;
    private String description;
    private Long parentId;
    private boolean active = true;
}
