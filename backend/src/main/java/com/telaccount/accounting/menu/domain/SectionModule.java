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

public class SectionModule extends BaseEntity {
    private String code;
    private String name;
    @Column(columnDefinition = "varchar(7)")
    private String color;
    private int sortOrder;
    private boolean active = true;
}
