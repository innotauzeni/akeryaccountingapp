package com.telaccount.accounting.platform.domain;

import com.telaccount.accounting.platform.context.RequestContext;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** Identity, audit stamps and soft delete shared by every master entity. */
@MappedSuperclass
@Getter
@Setter
public abstract class BaseEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(columnDefinition = "char(36)", updatable = false)
    private String uuid = UUID.randomUUID().toString();
    @Column(updatable = false)
    private Instant createdAt;
    private Instant updatedAt;
    private Instant deletedAt;
    @Column(updatable = false)
    private String createdBy;
    private String updatedBy;
    private String deletedBy;
    @Column(name = "is_deleted")
    private boolean deleted;

    public void softDelete() {
        deleted = true;
        deletedAt = Instant.now();
        deletedBy = RequestContext.get().actor();
    }

    @PrePersist
    void created() {
        createdAt = Instant.now();
        createdBy = RequestContext.get().actor();
    }

    @PreUpdate
    void updated() {
        updatedAt = Instant.now();
        updatedBy = RequestContext.get().actor();
    }
}
