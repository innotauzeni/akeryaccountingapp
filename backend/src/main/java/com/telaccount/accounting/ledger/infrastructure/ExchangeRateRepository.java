package com.telaccount.accounting.ledger.infrastructure;

import com.telaccount.accounting.ledger.domain.ExchangeRate;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface ExchangeRateRepository extends JpaRepository<ExchangeRate, Long>, JpaSpecificationExecutor<ExchangeRate> {
    Optional<ExchangeRate> findFirstByCompanyIdAndCurrencyCodeAndRateDateLessThanEqualOrderByRateDateDesc(
            Long companyId, String currencyCode, LocalDate date);
}
