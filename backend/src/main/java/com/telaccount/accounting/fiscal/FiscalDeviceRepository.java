package com.telaccount.accounting.fiscal;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

public interface FiscalDeviceRepository extends JpaRepository<FiscalDevice, Long>, JpaSpecificationExecutor<FiscalDevice> {
}
