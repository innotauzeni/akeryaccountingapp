package com.telaccount.accounting.platform.numbering;


import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.time.LocalDate;
import java.util.*;

public interface NumberSequenceRepository extends JpaRepository<NumberSequence, Long>, JpaSpecificationExecutor<NumberSequence> {
    Optional<NumberSequence> findByCompanyIdAndBranchIdAndDocumentType(Long companyId, Long branchId, String documentType);
}
