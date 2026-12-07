package com.telaccount.accounting.organisation.infrastructure;

import com.telaccount.accounting.organisation.domain.Branch;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface BranchRepository extends JpaRepository<Branch, Long>, JpaSpecificationExecutor<Branch> {
    List<Branch> findByCompanyIdOrderByName(Long companyId);
}
