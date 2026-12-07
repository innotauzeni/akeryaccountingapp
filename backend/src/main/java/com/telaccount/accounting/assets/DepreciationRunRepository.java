package com.telaccount.accounting.assets;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;

public interface DepreciationRunRepository extends JpaRepository<DepreciationRun, Long>, JpaSpecificationExecutor<DepreciationRun> {
    List<DepreciationRun> findByCompanyIdAndBranchIdOrderByIdDesc(Long companyId, Long branchId);
}
