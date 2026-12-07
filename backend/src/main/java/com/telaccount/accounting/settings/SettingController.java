package com.telaccount.accounting.settings;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/settings")
class SettingController {
    private final SettingService settings;

    SettingController(SettingService settings) {
        this.settings = settings;
    }

    record View(List<SettingService.Definition> definitions, Map<String, String> values,
                Map<String, Map<String, String>> stored) {
    }

    @GetMapping
    @PreAuthorize("hasAuthority('SET.GENERAL.VIEW')")
    View view() {
        RequestContext c = RequestContext.get();
        long company = c.companyId() == null ? 0 : c.companyId();
        Map<String, Map<String, String>> stored = new java.util.LinkedHashMap<>();
        stored.put("ORGANISATION", settings.storedAt(0, 0));
        stored.put("COMPANY", settings.storedAt(company, 0));
        stored.put("BRANCH", c.branchId() == null ? Map.of() : settings.storedAt(company, c.branchId()));
        return new View(settings.definitions(), settings.effective(c.companyId(), c.branchId()), stored);
    }

    @PutMapping("/{scope}")
    @PreAuthorize("hasAuthority('SET.GENERAL.EDIT')")
    void save(@PathVariable String scope, @RequestBody Map<String, String> changes) {
        RequestContext c = RequestContext.get();
        if (!scope.equals("BRANCH") && !c.companyWide()) {
            throw ApiException.forbidden("This needs access to all branches of the company");
        }
        switch (scope) {
            case "ORGANISATION" -> settings.save(0, 0, changes);
            case "COMPANY" -> settings.save(c.companyId(), 0, changes);
            case "BRANCH" -> {
                if (c.branchId() == null) {
                    throw ApiException.bad("Select a branch first");
                }
                settings.save(c.companyId(), c.branchId(), changes);
            }
            default -> throw ApiException.bad("Unknown scope");
        }
    }
}
