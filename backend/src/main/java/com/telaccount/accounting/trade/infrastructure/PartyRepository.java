package com.telaccount.accounting.trade.infrastructure;

import com.telaccount.accounting.trade.domain.Party;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface PartyRepository extends JpaRepository<Party, Long>, JpaSpecificationExecutor<Party> {
    List<Party> findByCompanyIdAndKindOrderByName(Long companyId, String kind);
}
