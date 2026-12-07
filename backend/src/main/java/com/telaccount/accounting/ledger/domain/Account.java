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

public class Account extends TenantEntity {
    private Long companyId;
    private String code;
    private String name;
    private String accountType;
    private Long parentId;
    private boolean postable = true;
    private Long categoryId;
    private String description;
    private boolean locked;
    @Column(columnDefinition = "char(3)")
    private String currencyCode;
    private boolean active = true;
}
