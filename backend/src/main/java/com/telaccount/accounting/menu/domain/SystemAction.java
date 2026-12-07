package com.telaccount.accounting.menu.domain;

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

public class SystemAction extends BaseEntity {
    private String code;
    private String name;
    private String sentence;
    private int sortOrder;
}
