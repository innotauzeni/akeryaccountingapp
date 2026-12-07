package com.telaccount.accounting.banking;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;

public interface BankReconciliationRepository extends JpaRepository<BankReconciliation, Long>, JpaSpecificationExecutor<BankReconciliation> {
    List<BankReconciliation> findByCompanyIdAndAccountIdOrderByIdDesc(Long companyId, Long accountId);
}
