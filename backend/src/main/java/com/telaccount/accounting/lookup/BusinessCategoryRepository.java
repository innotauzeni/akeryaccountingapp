package com.telaccount.accounting.lookup;

import com.telaccount.accounting.lookup.BusinessCategory;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface BusinessCategoryRepository extends JpaRepository<BusinessCategory, Long>, JpaSpecificationExecutor<BusinessCategory> {
    List<BusinessCategory> findByActiveTrueOrderByName();
}
