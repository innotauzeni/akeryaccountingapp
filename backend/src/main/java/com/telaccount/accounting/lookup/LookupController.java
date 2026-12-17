package com.telaccount.accounting.lookup;

import com.telaccount.accounting.organisation.domain.Tenant;
import com.telaccount.accounting.organisation.infrastructure.TenantRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.settings.SettingService;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/** Choices the screens need, all read from the database. */
@RestController
class LookupController {
    record Choice(Object id, String name) {
    }

    record Lookups(List<Choice> currencies, List<Choice> categories, Map<String, String> branding,
                   List<com.telaccount.accounting.platform.billing.BusinessChoices.Choice> modules) {
    }

    private final CurrencyRepository currencies;
    private final BusinessCategoryRepository categories;
    private final TenantRepository tenants;
    private final SettingService settings;

    LookupController(CurrencyRepository currencies, BusinessCategoryRepository categories, TenantRepository tenants,
                     SettingService settings) {
        this.currencies = currencies;
        this.categories = categories;
        this.tenants = tenants;
        this.settings = settings;
    }

    /** Public because the sign-in and sign-up pages need it. */
    @GetMapping("/api/public/lookups")
    Lookups lookups() {
        // The login page wears the branding the system owner saved for the platform organisation.
        RequestContext.set(RequestContext.anonymous(
                tenants.findFirstByPlatformTrue().map(Tenant::getId).orElse(0L), RequestContext.get().client()));
        return new Lookups(
                currencies.findByActiveTrueOrderByCode().stream()
                        .map(c -> new Choice(c.getCode(), c.getCode() + " - " + c.getName())).toList(),
                categories.findByActiveTrueOrderByName().stream().map(c -> new Choice(c.getId(), c.getName())).toList(),
                settings.effective(null, null),
                com.telaccount.accounting.platform.billing.BusinessChoices.ALL);
    }
}
