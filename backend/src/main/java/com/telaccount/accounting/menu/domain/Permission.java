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

public class Permission extends BaseEntity {
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "sub_module_id")
    private SubModule subModule;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "system_action_id")
    private SystemAction systemAction;
    private String name;
    private String displayName;
    private String module;
    private boolean active = true;
}
