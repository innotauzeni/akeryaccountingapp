package com.telaccount.accounting.menu.infrastructure;

import com.telaccount.accounting.menu.domain.SectionModule;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface SectionModuleRepository extends JpaRepository<SectionModule, Long>, JpaSpecificationExecutor<SectionModule> {

}
