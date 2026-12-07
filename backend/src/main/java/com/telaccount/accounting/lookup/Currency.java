package com.telaccount.accounting.lookup;

import com.telaccount.accounting.platform.domain.BaseEntity;
import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.SQLRestriction;

import java.time.Instant;

@Entity
@Getter
@Setter

public class Currency extends BaseEntity {
    @Column(columnDefinition = "char(3)")
    private String code;
    private String name;
    private String symbol;
    private int decimalPlaces = 2;
    private boolean active = true;
}
