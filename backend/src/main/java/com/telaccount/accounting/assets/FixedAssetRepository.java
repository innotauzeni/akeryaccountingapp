package com.telaccount.accounting.assets;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;

public interface FixedAssetRepository extends JpaRepository<FixedAsset, Long>, JpaSpecificationExecutor<FixedAsset> {
    List<FixedAsset> findByCompanyIdAndBranchIdAndActiveTrue(Long companyId, Long branchId);
}
