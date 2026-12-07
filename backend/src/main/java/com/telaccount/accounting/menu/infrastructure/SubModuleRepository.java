package com.telaccount.accounting.menu.infrastructure;

import com.telaccount.accounting.menu.domain.SubModule;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface SubModuleRepository extends JpaRepository<SubModule, Long>, JpaSpecificationExecutor<SubModule> {

}
