package com.telaccount.accounting.identity.infrastructure;

import com.telaccount.accounting.identity.domain.Role;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface RoleRepository extends JpaRepository<Role, Long>, JpaSpecificationExecutor<Role> {
    List<Role> findAllByOrderByName();
}
