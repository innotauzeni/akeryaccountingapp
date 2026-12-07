package com.telaccount.accounting.organisation.infrastructure;

import com.telaccount.accounting.organisation.domain.Tenant;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface TenantRepository extends JpaRepository<Tenant, Long>, JpaSpecificationExecutor<Tenant> {
    Optional<Tenant> findFirstByPlatformTrue();
}
