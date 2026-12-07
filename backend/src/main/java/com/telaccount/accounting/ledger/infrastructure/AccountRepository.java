package com.telaccount.accounting.ledger.infrastructure;

import com.telaccount.accounting.ledger.domain.Account;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface AccountRepository extends JpaRepository<Account, Long>, JpaSpecificationExecutor<Account> {
    List<Account> findByCompanyIdOrderByCode(Long companyId);
    boolean existsByParentId(Long parentId);
}
