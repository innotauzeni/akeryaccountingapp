package com.telaccount.accounting.platform.approval;


import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface ApprovalStepRepository extends JpaRepository<ApprovalStep, Long>, JpaSpecificationExecutor<ApprovalStep> {
    List<ApprovalStep> findByRequestIdOrderByLevelNo(Long requestId);
}
