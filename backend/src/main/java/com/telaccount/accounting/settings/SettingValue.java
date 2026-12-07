package com.telaccount.accounting.settings;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.TenantId;

@Entity
@Table(name = "setting_value")
@Getter
@Setter
public class SettingValue {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @TenantId
    private Long tenantId;
    private Long companyId = 0L;
    private Long branchId = 0L;
    private String settingKey;
    @Column(columnDefinition = "mediumtext")
    private String settingValue;
}
