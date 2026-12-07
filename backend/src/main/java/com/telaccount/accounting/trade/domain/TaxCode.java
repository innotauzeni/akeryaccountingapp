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

public class TaxCode extends TenantEntity {
    private Long companyId;
    private String code;
    private String name;
    @Column(precision = 9, scale = 4)
    private BigDecimal rate;
    private Long outputAccountId;
    private Long inputAccountId;
    /** The tax identifier of the fiscal device, for fiscalisation. */
    private Integer fiscalTaxId;
    private boolean active = true;
}
