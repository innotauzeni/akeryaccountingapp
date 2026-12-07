package com.telaccount.accounting.mail;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface EmailCampaignRepository extends JpaRepository<EmailCampaign, Long> {
    List<EmailCampaign> findTop100ByCompanyIdOrderByIdDesc(Long companyId);
}
