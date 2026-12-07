package com.telaccount.accounting.platform.logging;

import com.telaccount.accounting.platform.context.RequestContext;
import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Immutable
@Table(name = "audit_log")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class AuditLog extends ClientLog {
    private Long companyId;
    private Long branchId;
    private String action;
    private String entity;
    private String entityId;
    @JdbcTypeCode(SqlTypes.JSON)
    private String oldValue;
    @JdbcTypeCode(SqlTypes.JSON)
    private String newValue;

    AuditLog(RequestContext c, String action, String entity, String entityId, String oldValue, String newValue) {
        stamp(c);
        this.companyId = c.companyId();
        this.branchId = c.branchId();
        this.action = action;
        this.entity = entity;
        this.entityId = entityId;
        this.oldValue = oldValue;
        this.newValue = newValue;
    }
}
