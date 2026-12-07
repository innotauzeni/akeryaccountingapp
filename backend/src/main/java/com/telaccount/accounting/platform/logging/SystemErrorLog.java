package com.telaccount.accounting.platform.logging;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.TenantId;

import java.time.Instant;

@Entity
@Table(name = "system_error_log")
@Getter
@Setter
public class SystemErrorLog {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @TenantId
    private Long tenantId;
    private String correlationId;
    private String source;
    private String severity;
    private String message;
    @Column(columnDefinition = "text")
    private String stackTrace;
    private String endpoint;
    private Long userId;
    private String userEmail;
    private Long companyId;
    private Long branchId;
    private String status = "NEW";
    private String notes;
    private Instant createdAt = Instant.now();
}
