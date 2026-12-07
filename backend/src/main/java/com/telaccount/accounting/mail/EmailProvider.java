package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.domain.BaseEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.annotations.SQLRestriction;
import org.hibernate.type.SqlTypes;

/** Platform wide: configured by the system owner. */
@Entity
@Getter
@Setter
@SQLRestriction("is_deleted = false")
public class EmailProvider extends BaseEntity {
    private String name;
    private String providerType;
    private String fromAddress;
    private String fromName;
    @JdbcTypeCode(SqlTypes.JSON)
    private String settings;
    @Column(columnDefinition = "text")
    private String secretsCipher;
    private boolean defaultSender;
    private boolean active = true;
}
