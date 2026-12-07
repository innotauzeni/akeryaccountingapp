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

public class UnitOfMeasure extends TenantEntity {
    private Long companyId;
    private String code;
    private String name;
    private boolean active = true;
}
