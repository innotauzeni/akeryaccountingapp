package com.telaccount.accounting.identity.infrastructure;

import com.telaccount.accounting.identity.domain.UserSession;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface UserSessionRepository extends JpaRepository<UserSession, Long>, JpaSpecificationExecutor<UserSession> {
    Optional<UserSession> findByRefreshHash(String refreshHash);
    List<UserSession> findByUserIdAndRevokedFalse(Long userId);
    List<UserSession> findByTenantIdAndRevokedFalseAndExpiresAtAfterOrderByLastSeenAtDesc(Long tenantId, java.time.Instant now);
}
