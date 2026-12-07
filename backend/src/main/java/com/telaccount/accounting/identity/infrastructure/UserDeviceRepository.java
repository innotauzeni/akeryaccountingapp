package com.telaccount.accounting.identity.infrastructure;

import com.telaccount.accounting.identity.domain.UserDevice;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.*;

public interface UserDeviceRepository extends JpaRepository<UserDevice, Long> {
    Optional<UserDevice> findByUserIdAndDeviceId(Long userId, String deviceId);
}
