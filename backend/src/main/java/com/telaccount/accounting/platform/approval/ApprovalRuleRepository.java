package com.telaccount.accounting.platform.approval;


import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface ApprovalRuleRepository extends JpaRepository<ApprovalRule, Long>, JpaSpecificationExecutor<ApprovalRule> {
    List<ApprovalRule> findByDocumentTypeAndActiveTrue(String documentType);
}
