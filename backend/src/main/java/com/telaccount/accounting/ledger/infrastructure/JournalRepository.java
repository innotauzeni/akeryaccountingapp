package com.telaccount.accounting.ledger.infrastructure;

import com.telaccount.accounting.ledger.domain.Journal;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface JournalRepository extends JpaRepository<Journal, Long>, JpaSpecificationExecutor<Journal> {
    boolean existsByReversalOfId(Long journalId);
}
