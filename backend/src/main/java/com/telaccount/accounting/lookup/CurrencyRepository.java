package com.telaccount.accounting.lookup;

import com.telaccount.accounting.lookup.Currency;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface CurrencyRepository extends JpaRepository<Currency, Long>, JpaSpecificationExecutor<Currency> {
    List<Currency> findByActiveTrueOrderByCode();
    boolean existsByCodeAndActiveTrue(String code);
}
