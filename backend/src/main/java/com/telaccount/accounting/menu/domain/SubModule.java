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

public class SubModule extends BaseEntity {
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "module_id")
    private SystemModule module;
    private String code;
    private String name;
    private String route;
    private String groupName;
    private String icon;
    private String description;
    private int sortOrder;
    private boolean active = true;
}
