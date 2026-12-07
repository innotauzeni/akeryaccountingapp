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

public class SystemModule extends BaseEntity {
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "section_id")
    private SectionModule section;
    private String code;
    private String name;
    private String icon;
    private String description;
    private int sortOrder;
    private boolean active = true;
    private boolean platformOnly;
}
