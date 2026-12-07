package com.telaccount.accounting.platform.approval;


import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface ApprovalRequestRepository extends JpaRepository<ApprovalRequest, Long>, JpaSpecificationExecutor<ApprovalRequest> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from ApprovalRequest r where r.id = :id")
    Optional<ApprovalRequest> lock(Long id);
    List<ApprovalRequest> findByCompanyIdAndStatusOrderById(Long companyId, String status);
    List<ApprovalRequest> findByDocumentTypeAndDocumentIdOrderById(String documentType, Long documentId);
}
