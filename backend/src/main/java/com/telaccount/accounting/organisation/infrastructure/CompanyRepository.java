package com.telaccount.accounting.organisation.infrastructure;

import com.telaccount.accounting.organisation.domain.Company;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface CompanyRepository extends JpaRepository<Company, Long>, JpaSpecificationExecutor<Company> {
    List<Company> findAllByOrderByName();
}
