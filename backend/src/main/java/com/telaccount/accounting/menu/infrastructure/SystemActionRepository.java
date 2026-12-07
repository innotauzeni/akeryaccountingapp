package com.telaccount.accounting.menu.infrastructure;

import com.telaccount.accounting.menu.domain.SystemAction;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SystemActionRepository extends JpaRepository<SystemAction, Long> {
}
