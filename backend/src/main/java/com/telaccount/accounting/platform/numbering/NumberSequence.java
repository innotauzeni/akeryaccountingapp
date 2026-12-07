package com.telaccount.accounting.platform.numbering;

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

public class NumberSequence extends TenantEntity {
    private Long companyId;
    private Long branchId = 0L;
    private String documentType;
    private String pattern;
    private String resetPeriod = "YEAR";
    private String assignOn = "SAVE";
    private long startNumber = 1;
}
