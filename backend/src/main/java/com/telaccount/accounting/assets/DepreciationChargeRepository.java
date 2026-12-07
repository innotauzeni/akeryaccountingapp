package com.telaccount.accounting.assets;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface DepreciationChargeRepository extends JpaRepository<DepreciationCharge, Long> {
    List<DepreciationCharge> findByRunId(Long runId);
}
