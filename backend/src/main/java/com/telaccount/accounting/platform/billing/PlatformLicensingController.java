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

import java.util.*;

/**
 * The owner's licensing console: which modules each plan includes and which add-on unlocks which module, what new sign-ups get (a free trial on a chosen plan), every organisation's
 * use of its licence (users and branches against the limit, the trial that is ending), switching enforcement on for an organisation, and the requests organisations send for more.
 */
@RestController
@RequestMapping("/api/platform/licensing")
@Transactional
class PlatformLicensingController {
    record PlanModules(@NotNull Boolean allModules, @Size(max = 40) List<@NotBlank @Size(max = 10) String> modules) {
    }

    record AddonModule(@Size(max = 10) String moduleCode) {
    }

    record Enforce(@NotNull Boolean enforce) {
    }

    record Defaults(Long defaultPlanId, @NotNull @Min(0) @Max(365) Integer trialDays, @Size(max = 300) String contactText) {
    }

    record Decision(@Size(max = 300) String note) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final Licence licence;

    PlatformLicensingController(JdbcClient jdbc, LogService logs, Licence licence) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.licence = licence;
    }

    private static void owner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }

    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('PLT.LICENSING.VIEW')")
    Map<String, Object> overview(@RequestParam(required = false) Long tenantId) {
        owner();
        Map<String, Object> out = new LinkedHashMap<>();
        List<Map<String, Object>> modules = jdbc.sql("select code, name from system_module where not platform_only order by sort_order, name").query().listOfRows().stream().filter(m -> !Licence.CORE.contains((String) m.get("code"))).toList();
        out.put("modules", modules);
        Map<Long, List<String>> byPlan = new HashMap<>();
        jdbc.sql("select plan_id, module_code from billing_plan_module order by module_code").query().listOfRows().forEach(r -> byPlan.computeIfAbsent(((Number) r.get("plan_id")).longValue(), k -> new ArrayList<>()).add((String) r.get("module_code")));
        List<Map<String, Object>> plans = new ArrayList<>();
        for (Map<String, Object> p : jdbc.sql("select id, code, name, monthly_price monthlyPrice, included_users includedUsers, included_branches includedBranches, all_modules allModules, active from billing_plan order by sort_order, id").query().listOfRows()) {
            Map<String, Object> m = new LinkedHashMap<>(p);
            m.put("modules", byPlan.getOrDefault(((Number) p.get("id")).longValue(), List.of()));
            plans.add(m);
        }
        out.put("plans", plans);
        out.put("addons", jdbc.sql("select id, code, name, monthly_price monthlyPrice, module_code moduleCode, active from billing_addon order by module_code is null, module_code, id").query().listOfRows());
        out.put("defaults", jdbc.sql("select default_plan_id defaultPlanId, trial_days trialDays, contact_text contactText from billing_default where id = 1").query().singleRow());

        List<Map<String, Object>> clients = new ArrayList<>();
        for (Map<String, Object> t : jdbc.sql("""
                select t.id tenantId, t.name organisation, t.active enabled, s.plan_id planId, p.name plan, coalesce(s.status, 'NONE') status, cast(s.trial_ends_on as char) trialEndsOn,
                  datediff(s.trial_ends_on, current_date()) trialDaysLeft, coalesce(s.grandfathered, false) grandfathered,
                  (select coalesce(sum(i.amount - i.paid_amount), 0) from billing_invoice i where i.tenant_id = t.id and i.status = 'OPEN') owed,
                  (select count(*) from app_user u where u.tenant_id = t.id and u.active and not u.is_deleted and not u.system_owner) users,
                  (select count(*) from branch b where b.tenant_id = t.id and not b.is_deleted) branches,
                  (select count(*) from licence_request q where q.tenant_id = t.id and q.status = 'OPEN') openRequests, s.tenant_id hasSubscription
                from tenant t left join tenant_subscription s on s.tenant_id = t.id left join billing_plan p on p.id = s.plan_id
                where not t.platform and not t.is_deleted and (? is null or t.id = ?) order by t.name""").params(tenantId, tenantId).query().listOfRows()) {
            long id = ((Number) t.get("tenantId")).longValue();
            // only an organisation with a subscription has a licence to work out; the others are not limited
            Licence.Entitlement e = t.get("hasSubscription") == null ? new Licence.Entitlement(false, null, null, null, null, null, null, null) : licence.of(id);
            long users = ((Number) t.get("users")).longValue(), branches = ((Number) t.get("branches")).longValue();
            Map<String, Object> m = new LinkedHashMap<>(t);
            m.remove("hasSubscription");
            m.put("userCap", e.userCap());
            m.put("branchCap", e.branchCap());
            m.put("enforced", e.limited());
            m.put("modules", e.modules() == null ? null : e.modules().stream().filter(c -> !Licence.CORE.contains(c)).sorted().toList());
            m.put("atLimit", (e.userCap() != null && users >= e.userCap()) || (e.branchCap() != null && branches >= e.branchCap()));
            clients.add(m);
        }
        out.put("clients", clients);
        out.put("requests", requests("OPEN"));
        return out;
    }

    @PutMapping("/plans/{id}/modules")
    @PreAuthorize("hasAuthority('PLT.LICENSING.EDIT')")
    void planModules(@PathVariable long id, @Valid @RequestBody PlanModules r) {
        owner();
        if (jdbc.sql("select count(*) from billing_plan where id = ?").param(id).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        List<String> chosen = r.modules() == null ? List.of() : r.modules();
        for (String m : chosen) {
            if (jdbc.sql("select count(*) from system_module where code = ? and not platform_only").param(m).query(Long.class).single() == 0) {
                throw ApiException.bad("Unknown module " + m);
            }
        }
        jdbc.sql("update billing_plan set all_modules = ? where id = ?").params(r.allModules(), id).update();
        jdbc.sql("delete from billing_plan_module where plan_id = ?").param(id).update();
        for (String m : new LinkedHashSet<>(chosen)) {
            if (!Licence.CORE.contains(m)) {
                jdbc.sql("insert into billing_plan_module (plan_id, module_code) values (?, ?)").params(id, m).update();
            }
        }
        licence.evict(null);
        logs.audit("PLAN_MODULES", "BillingPlan", id, null, r);
    }

    @PutMapping("/addons/{id}/module")
    @PreAuthorize("hasAuthority('PLT.LICENSING.EDIT')")
    void addonModule(@PathVariable long id, @Valid @RequestBody AddonModule r) {
        owner();
        String code = r.moduleCode() == null || r.moduleCode().isBlank() ? null : r.moduleCode();
        if (code != null && jdbc.sql("select count(*) from system_module where code = ? and not platform_only").param(code).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown module " + code);
        }
        if (jdbc.sql("update billing_addon set module_code = ? where id = ?").params(code, id).update() == 0) {
            throw ApiException.notFound();
        }
        licence.evict(null);
    }

    /** Turns the limits on for an organisation (or off, to let it work unrestricted). Organisations that were already subscribed start off unrestricted. */
    @PutMapping("/clients/{tenantId}/enforcement")
    @PreAuthorize("hasAuthority('PLT.LICENSING.EDIT')")
    void enforcement(@PathVariable long tenantId, @Valid @RequestBody Enforce r) {
        owner();
        if (jdbc.sql("update tenant_subscription set grandfathered = ? where tenant_id = ?").params(!r.enforce(), tenantId).update() == 0) {
            throw ApiException.bad("The organisation has no subscription yet: give it a plan first");
        }
        licence.evict(tenantId);
        logs.audit("ENFORCEMENT", "Organisation", tenantId, null, r);
    }

    @PutMapping("/defaults")
    @PreAuthorize("hasAuthority('PLT.LICENSING.EDIT')")
    void defaults(@Valid @RequestBody Defaults r) {
        owner();
        if (r.defaultPlanId() != null && jdbc.sql("select count(*) from billing_plan where id = ? and active").param(r.defaultPlanId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown plan");
        }
        jdbc.sql("update billing_default set default_plan_id = ?, trial_days = ?, contact_text = ? where id = 1").params(r.defaultPlanId(), r.trialDays(), r.contactText()).update();
        logs.audit("DEFAULTS", "Licensing", 1, null, r);
    }

    record Choices(boolean everything, List<String> chosen) {
    }

    /** Which parts of the system one organisation sees: the owner switches more on here. */
    @GetMapping("/clients/{tenantId}/choices")
    @PreAuthorize("hasAuthority('PLT.LICENSING.VIEW')")
    Map<String, Object> choices(@PathVariable long tenantId) {
        owner();
        return Map.of("available", BusinessChoices.ALL, "chosen", licence.choices(tenantId));
    }

    @PutMapping("/clients/{tenantId}/choices")
    @PreAuthorize("hasAuthority('PLT.LICENSING.EDIT')")
    void choose(@PathVariable long tenantId, @RequestBody Choices r) {
        owner();
        if (jdbc.sql("select count(*) from tenant where id = ?").param(tenantId).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        if (!r.everything() && (r.chosen() == null || r.chosen().isEmpty())) {
            throw ApiException.bad("Choose at least one module, or give everything");
        }
        licence.choose(tenantId, r.everything() ? List.of() : r.chosen());
        logs.audit("MODULES", "Organisation", tenantId, null, r);
    }

    // ---- requests from organisations

    @GetMapping("/requests")
    @PreAuthorize("hasAuthority('PLT.LICENSING.VIEW')")
    List<Map<String, Object>> list(@RequestParam(defaultValue = "OPEN") String status) {
        owner();
        return requests(status);
    }

    private List<Map<String, Object>> requests(String status) {
        return jdbc.sql("""
                select r.id, r.tenant_id tenantId, t.name organisation, r.kind, r.module_code moduleCode, r.quantity, r.plan_id planId, p.name plan, r.note, r.status, cast(r.requested_at as char) requestedAt,
                  r.requested_by requestedBy, r.decision_note decisionNote
                from licence_request r join tenant t on t.id = r.tenant_id left join billing_plan p on p.id = r.plan_id where r.status = ? order by r.id desc limit 200""").param(status).query().listOfRows();
    }

    /** Applies the request: more users or branches (add-ons), the module's add-on, or the new plan. Prices follow the add-ons and the plan at the next billing. */
    @PostMapping("/requests/{id}/approve")
    @PreAuthorize("hasAuthority('PLT.LICENSING.EDIT')")
    void approve(@PathVariable long id, @RequestBody(required = false) Decision d) {
        owner();
        Map<String, Object> r = jdbc.sql("select tenant_id, kind, module_code, quantity, plan_id from licence_request where id = ? and status = 'OPEN'").param(id).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        long tenant = ((Number) r.get("tenant_id")).longValue();
        if (jdbc.sql("select count(*) from tenant_subscription where tenant_id = ?").param(tenant).query(Long.class).single() == 0) {
            throw ApiException.bad("Give the organisation a subscription first (Subscriptions and revenue)");
        }
        // a module the organisation did not choose at the start is switched on in its menu too
        if ("MODULE".equals(r.get("kind")) && !licence.choices(tenant).isEmpty()) {
            BusinessChoices.forModule((String) r.get("module_code")).ifPresent(choice -> {
                Set<String> more = licence.choices(tenant);
                more.add(choice);
                licence.choose(tenant, more);
            });
        }
        switch ((String) r.get("kind")) {
            case "USERS" -> addon(tenant, "USER", ((Number) r.get("quantity")).intValue(), false);
            case "BRANCHES" -> addon(tenant, "BRANCH", ((Number) r.get("quantity")).intValue(), false);
            case "MODULE" -> {
                Long addonId = jdbc.sql("select id from billing_addon where module_code = ? and active order by id limit 1").param(r.get("module_code")).query(Long.class).optional()
                        .orElseThrow(() -> ApiException.bad("No add-on is set up for that module: link an add-on to it first"));
                jdbc.sql("insert into tenant_subscription_addon (tenant_id, addon_id, quantity) values (?, ?, 1) on duplicate key update quantity = greatest(quantity, 1)").params(tenant, addonId).update();
            }
            case "PLAN" -> jdbc.sql("update tenant_subscription set plan_id = ?, updated_at = utc_timestamp(6) where tenant_id = ?").params(r.get("plan_id"), tenant).update();
            default -> {
            }
        }
        decide(id, "DONE", d);
        licence.evict(tenant);
    }

    @PostMapping("/requests/{id}/decline")
    @PreAuthorize("hasAuthority('PLT.LICENSING.EDIT')")
    void decline(@PathVariable long id, @RequestBody(required = false) Decision d) {
        owner();
        if (jdbc.sql("select count(*) from licence_request where id = ? and status = 'OPEN'").param(id).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        decide(id, "DECLINED", d);
    }

    private void decide(long id, String status, Decision d) {
        jdbc.sql("update licence_request set status = ?, decided_by = ?, decided_at = utc_timestamp(6), decision_note = ? where id = ?").params(status, RequestContext.get().actor(), d == null ? null : d.note(), id).update();
        logs.audit(status.equals("DONE") ? "APPROVE" : "DECLINE", "LicenceRequest", id, null, d);
    }

    private void addon(long tenant, String code, int quantity, boolean replace) {
        Long addonId = jdbc.sql("select id from billing_addon where code = ?").param(code).query(Long.class).optional().orElseThrow(() -> ApiException.bad("The " + code + " add-on is missing"));
        jdbc.sql("insert into tenant_subscription_addon (tenant_id, addon_id, quantity) values (?, ?, ?) on duplicate key update quantity = quantity + values(quantity)").params(tenant, addonId, quantity).update();
    }
}
