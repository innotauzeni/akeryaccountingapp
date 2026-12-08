package com.telaccount.accounting.fiscal;

import com.telaccount.accounting.platform.domain.TenantEntity;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Getter
@Setter

public class FiscalDevice extends TenantEntity {
    private Long companyId;
    private Long branchId;
    private String deviceId;
    @com.fasterxml.jackson.annotation.JsonIgnore
    private String tokenCipher;
    private boolean autoFiscalise;
    private boolean useOnPos = true;
    private boolean active = true;
}
