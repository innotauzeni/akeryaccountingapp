package com.telaccount.accounting.platform.billing;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.*;

/**
 * An organisation's own view of its licence: the plan, the modules it may use and where each comes from, how many of its users and branches are in use, whether anything is
 * owed, and a way to ask the provider for more users, branches, a module or a different plan. It works even when the organisation is blocked, so it can see why.
 */
@RestController
@RequestMapping("/api/licence")
@Transactional
class LicenceController {
    record Ask(@NotBlank @Pattern(regexp = "USERS|BRANCHES|MODULE|PLAN|OTHER") String kind, @Size(max = 10) String moduleCode, @Positive @Max(1000) Integer quantity, Long planId, @Size(max = 300) String note) {
    }

    private final JdbcClient jdbc;
    private final Licence licence;
    private final LogService logs;

    LicenceController(JdbcClient jdbc, Licence licence, LogService logs) {
        this.jdbc = jdbc;
        this.licence = licence;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('SET.LICENCE.VIEW')")
    Map<String, Object> mine() {
        long tenant = RequestContext.get().tenantId();
        Licence.Entitlement e = licence.of(tenant);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("plan", e.plan());
        out.put("status", e.status() == null ? "ACTIVE" : e.status());
        out.put("trialEndsOn", e.trialEndsOn() == null ? null : e.trialEndsOn().toString());
        out.put("limited", e.limited());
        out.put("blockedReason", e.blockedReason());
        out.put("users", Map.of("used", licence.usersInUse(tenant), "cap", e.userCap() == null ? "" : e.userCap()));
        out.put("branches", Map.of("used", licence.branchesInUse(tenant), "cap", e.branchCap() == null ? "" : e.branchCap()));

        Set<String> planModules = new HashSet<>(), addonModules = new HashSet<>();
        jdbc.sql("select pm.module_code from billing_plan_module pm join tenant_subscription s on s.plan_id = pm.plan_id where s.tenant_id = ?").param(tenant).query(String.class).list().forEach(planModules::add);
        jdbc.sql("select b.module_code from tenant_subscription_addon a join billing_addon b on b.id = a.addon_id where a.tenant_id = ? and a.quantity > 0 and b.module_code is not null").param(tenant).query(String.class).list().forEach(addonModules::add);
        Map<String, BigDecimal> addonPrice = new HashMap<>();
        jdbc.sql("select module_code, monthly_price from billing_addon where active and module_code is not null").query().listOfRows().forEach(r -> addonPrice.put((String) r.get("module_code"), (BigDecimal) r.get("monthly_price")));
        List<Map<String, Object>> modules = new ArrayList<>();
        for (Map<String, Object> m : jdbc.sql("select code, name from system_module where not platform_only order by sort_order, name").query().listOfRows()) {
            String code = (String) m.get("code");
            if (Licence.CORE.contains(code)) {
                continue;
            }
            String how = e.modules() == null ? "INCLUDED" : addonModules.contains(code) && !planModules.contains(code) ? "ADDON" : e.modules().contains(code) ? "PLAN" : "NOT_LICENSED";
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("code", code);
            row.put("name", m.get("name"));
            row.put("how", how);
            row.put("addonPrice", addonPrice.get(code));
            modules.add(row);
        }
        out.put("modules", modules);
        out.put("owed", jdbc.sql("select coalesce(sum(amount - paid_amount), 0) owed, coalesce(sum(case when due_on < current_date() then amount - paid_amount else 0 end), 0) overdue from billing_invoice where tenant_id = ? and status = 'OPEN'")
                .param(tenant).query().singleRow());
        out.put("plans", jdbc.sql("select id, name, monthly_price monthlyPrice, included_users includedUsers, included_branches includedBranches, description, all_modules allModules from billing_plan where active and sort_order < 90 order by sort_order, monthly_price").query().listOfRows());
        out.put("contact", jdbc.sql("select contact_text from billing_default where id = 1").query(String.class).optional().orElse(null));
        out.put("requests", jdbc.sql("select id, kind, module_code moduleCode, quantity, note, status, cast(requested_at as char) requestedAt, decision_note decisionNote from licence_request where tenant_id = ? order by id desc limit 10").param(tenant).query().listOfRows());
        return out;
    }

    /** Asks the provider for more users or branches, a module or a different plan. The provider sees it on the licensing screen and answers. */
    @PostMapping("/requests")
    @PreAuthorize("hasAuthority('SET.LICENCE.CREATE')")
    void ask(@Valid @RequestBody Ask r) {
        RequestContext c = RequestContext.get();
        switch (r.kind()) {
            case "USERS", "BRANCHES" -> {
                if (r.quantity() == null) {
                    throw ApiException.bad("Say how many");
                }
            }
            case "MODULE" -> {
                if (r.moduleCode() == null || jdbc.sql("select count(*) from system_module where code = ? and not platform_only").param(r.moduleCode()).query(Long.class).single() == 0) {
                    throw ApiException.bad("Choose the module you want");
                }
            }
            case "PLAN" -> {
                if (r.planId() == null || jdbc.sql("select count(*) from billing_plan where id = ? and active").param(r.planId()).query(Long.class).single() == 0) {
                    throw ApiException.bad("Choose the plan you want");
                }
            }
            default -> {
            }
        }
        if (jdbc.sql("select count(*) from licence_request where tenant_id = ? and status = 'OPEN' and kind = ? and coalesce(module_code, '') = coalesce(?, '')").params(c.tenantId(), r.kind(), r.moduleCode()).query(Long.class).single() > 0) {
            throw ApiException.bad("You already have a request like this waiting for an answer");
        }
        jdbc.sql("insert into licence_request (tenant_id, kind, module_code, quantity, plan_id, note, status, requested_by, requested_at) values (?, ?, ?, ?, ?, ?, 'OPEN', ?, utc_timestamp(6))")
                .params(c.tenantId(), r.kind(), r.moduleCode(), r.quantity(), r.planId(), r.note(), c.actor()).update();
        logs.audit("REQUEST", "Licence", r.kind(), null, r);
    }
}
