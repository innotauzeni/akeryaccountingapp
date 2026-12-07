package com.telaccount.accounting.mail;

import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity
@Getter
@Setter
public class EmailCampaign extends TenantEntity {
    private Long companyId;
    private String subject;
    @Column(columnDefinition = "text")
    private String body;
    private String audience;
    private int total;
    private int sent;
    private int failed;
    private String status;
    private String lastError;
}
