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

public class FiscalYear extends TenantEntity {
    private Long companyId;
    private String name;
    private LocalDate startDate;
    private LocalDate endDate;
}
