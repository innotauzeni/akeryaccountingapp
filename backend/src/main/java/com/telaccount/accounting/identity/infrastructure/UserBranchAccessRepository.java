package com.telaccount.accounting.identity.infrastructure;

import com.telaccount.accounting.identity.domain.UserBranchAccess;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface UserBranchAccessRepository extends JpaRepository<UserBranchAccess, Long>, JpaSpecificationExecutor<UserBranchAccess> {
    List<UserBranchAccess> findByUserId(Long userId);
    List<UserBranchAccess> findByCompanyId(Long companyId);
    boolean existsByRoleId(Long roleId);
    List<UserBranchAccess> findByRoleId(Long roleId);
}
