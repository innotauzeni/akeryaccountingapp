package com.telaccount.accounting.menu.infrastructure;

import com.telaccount.accounting.menu.domain.Permission;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface PermissionRepository extends JpaRepository<Permission, Long>, JpaSpecificationExecutor<Permission> {
    @Query("""
            select p from Permission p join fetch p.systemAction a join fetch p.subModule s
            join fetch s.module m join fetch m.section c
            where p.active and s.active and m.active and c.active
            order by c.sortOrder, m.sortOrder, s.sortOrder, a.sortOrder""")
    List<Permission> catalogue();
}
