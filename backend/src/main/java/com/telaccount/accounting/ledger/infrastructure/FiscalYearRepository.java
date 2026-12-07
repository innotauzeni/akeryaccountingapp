package com.telaccount.accounting.ledger.infrastructure;

import com.telaccount.accounting.ledger.domain.FiscalYear;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface FiscalYearRepository extends JpaRepository<FiscalYear, Long>, JpaSpecificationExecutor<FiscalYear> {
    List<FiscalYear> findByCompanyId(Long companyId);
}
