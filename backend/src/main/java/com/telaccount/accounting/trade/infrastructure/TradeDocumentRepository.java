package com.telaccount.accounting.trade.infrastructure;

import com.telaccount.accounting.trade.domain.TradeDocument;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface TradeDocumentRepository extends JpaRepository<TradeDocument, Long>, JpaSpecificationExecutor<TradeDocument> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select d from TradeDocument d where d.id = :id")
    Optional<TradeDocument> lock(Long id);
}
