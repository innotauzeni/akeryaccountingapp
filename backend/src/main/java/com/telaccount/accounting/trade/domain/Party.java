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

public class Party extends TenantEntity {
    private Long companyId;
    /** CUSTOMER or SUPPLIER */
    private String kind;
    private String code;
    private String name;
    private String tin;
    private String vatNumber;
    private String email;
    private String phone;
    private String address;
    private String customerType = "Business";
    private String tradingAs;
    private String contactName;
    private String contactTitle;
    private String city;
    private String state;
    private String postalCode;
    private String country;
    private String registrationNumber;
    private String website;
    private String industry;
    private String bpNumber;
    private int paymentTermsDays = 30;
    @Column(precision = 19, scale = 4)
    private BigDecimal creditLimit;
    @Column(columnDefinition = "char(3)")
    private String currencyCode;
    private boolean active = true;
}
