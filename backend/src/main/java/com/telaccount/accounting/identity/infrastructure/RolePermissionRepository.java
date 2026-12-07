package com.telaccount.accounting.identity.infrastructure;

import com.telaccount.accounting.identity.domain.RolePermission;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface RolePermissionRepository extends JpaRepository<RolePermission, Long>, JpaSpecificationExecutor<RolePermission> {
    /** Menu permission gates action permission: both must be assigned. */
    @Query("""
            select p.name from RolePermission rp join rp.permission p, RoleMenu rm
            where rp.roleId = :roleId and rm.roleId = rp.roleId and rm.systemModuleId = p.subModule.module.id""")
    List<String> grantedNames(Long roleId);

    @Modifying(flushAutomatically = true)
    @Query("delete from RolePermission rp where rp.roleId = :roleId")
    void clear(Long roleId);
}
