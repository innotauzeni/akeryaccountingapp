package com.telaccount.accounting.cash;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

public interface CashDocumentRepository extends JpaRepository<CashDocument, Long>, JpaSpecificationExecutor<CashDocument> {
}
