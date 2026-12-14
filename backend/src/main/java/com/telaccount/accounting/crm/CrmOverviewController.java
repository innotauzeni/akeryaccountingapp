package com.telaccount.accounting.crm;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** The sales picture on one page. The numbers are worked out in {@link CrmOverview}. */
@RestController
@RequestMapping("/api/crm")
@Transactional(readOnly = true)
class CrmOverviewController {
    private final CrmOverview overview;

    CrmOverviewController(CrmOverview overview) {
        this.overview = overview;
    }

    @GetMapping("/overview")
    @PreAuthorize("hasAnyAuthority('CRM.OVERVIEW.VIEW', 'CRM.PIPELINE.VIEW')")
    Map<String, Object> overview() {
        return overview.build();
    }
}
