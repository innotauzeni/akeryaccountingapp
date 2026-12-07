package com.telaccount.accounting.settings;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

interface SettingValueRepository extends JpaRepository<SettingValue, Long> {
    List<SettingValue> findByCompanyIdIn(List<Long> companyIds);

    Optional<SettingValue> findByCompanyIdAndBranchIdAndSettingKey(Long companyId, Long branchId, String settingKey);
}
