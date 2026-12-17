package com.telaccount.accounting.platform.billing;

import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * What an organisation is licensed to use, worked out from its subscription: the modules (its plan's, plus any bought as add-ons), how many users and branches it may have,
 * and whether it may work at all (a trial that has ended, or a cancelled subscription, blocks it). An organisation with no subscription, or one the owner has left
 * "grandfathered", is not limited, which keeps everything working until the owner sets a plan. The accounting essentials (books, sales, purchases, stock, customers, reports)
 * and the screens that run the organisation (settings, users, audit) are in every plan.
 */
@Service
public class Licence {
    /** In every plan, whatever it is: the accounting essentials and the screens that run the organisation. */
    public static final Set<String> CORE = Set.of("FIN", "AR", "AP", "PRD", "CUS", "RPT", "ORG", "SEC", "LOG", "SET", "PLT");

    /** {@code modules} null means every module. {@code userCap} and {@code branchCap} null mean no limit. */
    public record Entitlement(boolean limited, String plan, String status, LocalDate trialEndsOn, Set<String> modules, Integer userCap, Integer branchCap, String blockedReason) {
        public boolean allows(String module) {
            return modules == null || CORE.contains(module) || modules.contains(module);
        }
    }

    private record Cached(Entitlement value, long until) {
    }

    private static final long TTL_MS = 15_000;
    private final Map<Long, Cached> cache = new ConcurrentHashMap<>();
    private final JdbcClient jdbc;

    Licence(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Entitlement of(long tenantId) {
        Cached c = cache.get(tenantId);
        if (c != null && c.until() > System.currentTimeMillis()) {
            return c.value();
        }
        Entitlement e = compute(tenantId);
        cache.put(tenantId, new Cached(e, System.currentTimeMillis() + TTL_MS));
        return e;
    }

    /** Forget what was worked out: call after a subscription, plan or add-on changes. */
    public void evict(Long tenantId) {
        if (tenantId == null) {
            cache.clear();
        } else {
            cache.remove(tenantId);
        }
    }

    private Entitlement compute(long tenantId) {
        Map<String, Object> s = jdbc.sql("""
                select s.status, s.plan_id, cast(s.trial_ends_on as char) trialEndsOn, s.grandfathered, p.name plan, p.all_modules, p.included_users, p.included_branches
                from tenant_subscription s left join billing_plan p on p.id = s.plan_id where s.tenant_id = ?""").param(tenantId).query().listOfRows().stream().findFirst().orElse(null);
        if (s == null) {
            return new Entitlement(false, null, null, null, null, null, null, null);
        }
        String status = (String) s.get("status");
        LocalDate trialEnds = s.get("trialEndsOn") == null ? null : LocalDate.parse((String) s.get("trialEndsOn"));
        String blocked = null;
        if ("TRIAL".equals(status) && trialEnds != null && trialEnds.isBefore(LocalDate.now())) {
            blocked = "Your free trial ended on " + trialEnds + ". Contact the provider to subscribe and carry on where you left off: your records are safe.";
        } else if ("CANCELLED".equals(status) || "SUSPENDED".equals(status)) {
            blocked = "This organisation's subscription is " + status.toLowerCase(Locale.ROOT) + ". Contact the provider to have it activated again.";
        }
        boolean limited = s.get("plan_id") != null && !flag(s.get("grandfathered"));
        if (!limited) {
            return new Entitlement(false, (String) s.get("plan"), status, trialEnds, null, null, null, blocked);
        }
        Set<String> modules = null;
        if (!flag(s.get("all_modules"))) {
            modules = new HashSet<>(CORE);
            long plan = ((Number) s.get("plan_id")).longValue();
            jdbc.sql("select module_code from billing_plan_module where plan_id = ?").param(plan).query(String.class).list().forEach(modules::add);
            jdbc.sql("select b.module_code from tenant_subscription_addon a join billing_addon b on b.id = a.addon_id where a.tenant_id = ? and a.quantity > 0 and b.module_code is not null")
                    .param(tenantId).query(String.class).list().forEach(modules::add);
        }
        int users = number(s.get("included_users")), branches = number(s.get("included_branches"));
        Integer userCap = users > 0 ? users + extra(tenantId, "USER") : null, branchCap = branches > 0 ? branches + extra(tenantId, "BRANCH") : null;
        return new Entitlement(true, (String) s.get("plan"), status, trialEnds, modules == null ? null : Set.copyOf(modules), userCap, branchCap, blocked);
    }

    private int extra(long tenantId, String addonCode) {
        return jdbc.sql("select coalesce(sum(a.quantity), 0) from tenant_subscription_addon a join billing_addon b on b.id = a.addon_id where a.tenant_id = ? and b.code = ?").params(tenantId, addonCode)
                .query(Integer.class).single();
    }

    /** Takes out the permissions of modules the organisation is not licensed for. */
    public Set<String> licensed(long tenantId, Set<String> granted, java.util.function.Function<String, String> moduleOfPermission) {
        Entitlement e = of(tenantId);
        Set<String> chosen = choices(tenantId);
        if (e.modules() == null && chosen.isEmpty()) {
            return granted;
        }
        Set<String> kept = new HashSet<>();
        for (String p : granted) {
            String module = moduleOfPermission.apply(p);
            // what the plan covers, and of that what the business asked for
            if (module == null || e.allows(module) && (chosen.isEmpty() || BusinessChoices.allows(chosen, module, p))) {
                kept.add(p);
            }
        }
        return kept;
    }

    /** What the organisation chose to use; empty means it was never asked, so everything shows. */
    public Set<String> choices(long tenantId) {
        return new HashSet<>(jdbc.sql("select choice from tenant_module where tenant_id = ?").param(tenantId).query(String.class).list());
    }

    public void choose(long tenantId, Collection<String> chosen) {
        jdbc.sql("delete from tenant_module where tenant_id = ?").param(tenantId).update();
        for (String c : new LinkedHashSet<>(chosen)) {
            if (!BusinessChoices.known(c)) {
                throw ApiException.bad("Unknown module " + c);
            }
            jdbc.sql("insert into tenant_module (tenant_id, choice) values (?, ?)").params(tenantId, c).update();
        }
        evict(tenantId);
    }

    /** Refuses a new (or reactivated) user when the plan's users are all in use. */
    public void requireUserRoom(long tenantId) {
        Entitlement e = of(tenantId);
        if (e.userCap() == null) {
            return;
        }
        long used = usersInUse(tenantId);
        if (used >= e.userCap()) {
            throw ApiException.bad("Your " + e.plan() + " plan allows " + e.userCap() + " users and all are in use. Switch off a user who has left, or ask for more users under My Licence");
        }
    }

    public void requireBranchRoom(long tenantId) {
        Entitlement e = of(tenantId);
        if (e.branchCap() == null) {
            return;
        }
        long used = branchesInUse(tenantId);
        if (used >= e.branchCap()) {
            throw ApiException.bad("Your " + e.plan() + " plan allows " + e.branchCap() + " branches and all are in use. Ask for more branches under My Licence");
        }
    }

    public long usersInUse(long tenantId) {
        return jdbc.sql("select count(*) from app_user where tenant_id = ? and active and not is_deleted and not system_owner").param(tenantId).query(Long.class).single();
    }

    public long branchesInUse(long tenantId) {
        return jdbc.sql("select count(*) from branch where tenant_id = ? and not is_deleted").param(tenantId).query(Long.class).single();
    }

    /** A new sign-up starts a free trial on the plan the owner chose for new sign-ups, if the owner chose one. */
    public void startTrial(long tenantId) {
        Map<String, Object> d = jdbc.sql("select default_plan_id, trial_days from billing_default where id = 1").query().listOfRows().stream().findFirst().orElse(null);
        if (d == null || d.get("default_plan_id") == null) {
            return;
        }
        jdbc.sql("insert ignore into tenant_subscription (tenant_id, plan_id, status, billing_cycle, trial_ends_on, updated_at) values (?, ?, 'TRIAL', 'MONTHLY', ?, utc_timestamp(6))")
                .params(tenantId, d.get("default_plan_id"), LocalDate.now().plusDays(((Number) d.get("trial_days")).longValue())).update();
        evict(tenantId);
    }

    private static boolean flag(Object o) {
        return o != null && (o instanceof Boolean b ? b : ((Number) o).intValue() != 0);
    }

    private static int number(Object o) {
        return o == null ? 0 : ((Number) o).intValue();
    }
}
