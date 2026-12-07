package com.telaccount.accounting.platform.logging;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

public interface PageVisitLogRepository extends JpaRepository<PageVisitLog, Long>, JpaSpecificationExecutor<PageVisitLog> {
}
