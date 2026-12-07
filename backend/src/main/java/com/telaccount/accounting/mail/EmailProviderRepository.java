package com.telaccount.accounting.mail;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface EmailProviderRepository extends JpaRepository<EmailProvider, Long> {
    List<EmailProvider> findAllByOrderByName();

    Optional<EmailProvider> findFirstByDefaultSenderTrueAndActiveTrue();
}
