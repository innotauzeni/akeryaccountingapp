package com.telaccount.accounting.platform.approval;


import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface ApprovalActionRepository extends JpaRepository<ApprovalAction, Long>, JpaSpecificationExecutor<ApprovalAction> {
    List<ApprovalAction> findByRequestIdOrderById(Long requestId);
}
