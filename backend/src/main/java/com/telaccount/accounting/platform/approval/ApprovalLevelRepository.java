package com.telaccount.accounting.platform.approval;


import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface ApprovalLevelRepository extends JpaRepository<ApprovalLevel, Long>, JpaSpecificationExecutor<ApprovalLevel> {
    List<ApprovalLevel> findByRuleIdOrderByLevelNo(Long ruleId);
    @Query(value = "select exists(select 1 from approval_level_approver a join approval_level l on l.id = a.level_id where l.approver_type = :type and a.approver_id = :id)", nativeQuery = true)
    long usesApprover(String type, Long id);

}
