package com.telaccount.accounting.trade.infrastructure;

import com.telaccount.accounting.trade.domain.Payment;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.*;

import java.util.*;

public interface PaymentRepository extends JpaRepository<Payment, Long>, JpaSpecificationExecutor<Payment> {

}
