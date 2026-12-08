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

public class Branch extends TenantEntity {
    private Long companyId;
    private String code;
    private String name;
    private boolean headOffice;
    private String address;
    private String tradingName;
    private String phone;
    private String altPhone;
    private String email;
    private String altEmail;
    private boolean active = true;
}
