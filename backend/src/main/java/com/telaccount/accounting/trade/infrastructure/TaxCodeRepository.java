package com.telaccount.accounting.trade.infrastructure;

import com.telaccount.accounting.trade.domain.TaxCode;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface TaxCodeRepository extends JpaRepository<TaxCode, Long>, JpaSpecificationExecutor<TaxCode> {
    List<TaxCode> findByCompanyIdOrderByCode(Long companyId);
}
