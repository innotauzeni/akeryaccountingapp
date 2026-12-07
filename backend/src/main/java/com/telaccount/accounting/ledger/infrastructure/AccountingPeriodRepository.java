package com.telaccount.accounting.ledger.infrastructure;

import com.telaccount.accounting.ledger.domain.AccountingPeriod;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface AccountingPeriodRepository extends JpaRepository<AccountingPeriod, Long>, JpaSpecificationExecutor<AccountingPeriod> {
    @Lock(LockModeType.PESSIMISTIC_READ)
    Optional<AccountingPeriod> findFirstByCompanyIdAndStartDateLessThanEqualAndEndDateGreaterThanEqual(
            Long companyId, LocalDate start, LocalDate end);
}
