package com.telaccount.accounting.organisation.domain;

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

public class Company extends TenantEntity {
    private String code;
    private String name;
    @Column(columnDefinition = "char(3)")
    private String baseCurrency;
    private Long businessCategoryId;
    private String taxNumber;
    private String vatNumber;
    private String address;
    private String phone;
    private String email;
    private String website;
    private String tradingName;
    private String bpNumber;
    private String taxClearance;
    private java.time.LocalDate taxClearanceExpiry;
    private String tradeLicence;
    private boolean active = true;
}
