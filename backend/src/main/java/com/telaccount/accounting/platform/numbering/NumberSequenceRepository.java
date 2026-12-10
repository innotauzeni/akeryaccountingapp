package com.telaccount.accounting.platform.numbering;


import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface NumberSequenceRepository extends JpaRepository<NumberSequence, Long>, JpaSpecificationExecutor<NumberSequence> {
    Optional<NumberSequence> findByCompanyIdAndBranchIdAndDocumentType(Long companyId, Long branchId, String documentType);

    /**
     * A locking read, which sees the latest committed row. A plain read in a transaction that began earlier cannot see a row
     * another request has just created, and would wrongly report it missing.
     */
    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("select s from NumberSequence s where s.companyId = :companyId and s.branchId = :branchId and s.documentType = :documentType")
    Optional<NumberSequence> findLatest(@org.springframework.data.repository.query.Param("companyId") Long companyId,
                                        @org.springframework.data.repository.query.Param("branchId") Long branchId,
                                        @org.springframework.data.repository.query.Param("documentType") String documentType);
}
