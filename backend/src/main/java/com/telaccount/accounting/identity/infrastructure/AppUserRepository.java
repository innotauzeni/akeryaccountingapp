package com.telaccount.accounting.identity.infrastructure;

import com.telaccount.accounting.identity.domain.AppUser;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface AppUserRepository extends JpaRepository<AppUser, Long>, JpaSpecificationExecutor<AppUser> {
    Optional<AppUser> findByEmail(String email);
    Optional<AppUser> findByUsername(String username);
    Optional<AppUser> findByIdAndTenantId(Long id, Long tenantId);
    boolean existsBySystemOwnerTrue();
}
