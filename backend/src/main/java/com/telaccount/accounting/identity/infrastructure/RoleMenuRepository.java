package com.telaccount.accounting.identity.infrastructure;

import com.telaccount.accounting.identity.domain.RoleMenu;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface RoleMenuRepository extends JpaRepository<RoleMenu, Long>, JpaSpecificationExecutor<RoleMenu> {
    List<RoleMenu> findByRoleId(Long roleId);

    @Modifying(flushAutomatically = true)
    @Query("delete from RoleMenu rm where rm.roleId = :roleId")
    void clear(Long roleId);
}
