package com.telaccount.accounting.menu.infrastructure;

import com.telaccount.accounting.menu.domain.SystemModule;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface SystemModuleRepository extends JpaRepository<SystemModule, Long>, JpaSpecificationExecutor<SystemModule> {

}
