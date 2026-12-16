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
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * What the owner of the platform charges each organisation and what it costs to run, in USD: plans and add-ons, a subscription for each
 * organisation, invoices, payments, costs, and the figures that say whether the business pays: monthly recurring revenue, money owed,
 * profit and how many clients cover the costs. Only the system owner can use it.
 */
@RestController
@RequestMapping("/api/platform/billing")
@Transactional
class PlatformBillingController {
    private static final BigDecimal ZERO = BigDecimal.ZERO, HUNDRED = BigDecimal.valueOf(100);
    private static final Set<String> STATUSES = Set.of("TRIAL", "ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELLED");

    record PlanRequest(@NotBlank @Size(max = 30) String code, @NotBlank @Size(max = 80) String name, @NotNull @PositiveOrZero BigDecimal monthlyPrice,
                       @PositiveOrZero BigDecimal setupFee, @PositiveOrZero Integer includedUsers, @PositiveOrZero Integer includedBranches,
                       @Size(max = 300) String description, Boolean active, @PositiveOrZero BigDecimal includedStorageGb, @PositiveOrZero BigDecimal storagePricePerGb) {
    }

    record AddonRequest(@NotBlank @Size(max = 30) String code, @NotBlank @Size(max = 80) String name, @NotNull @PositiveOrZero BigDecimal monthlyPrice,
                        @Size(max = 300) String description, Boolean active) {
    }

    record AddonUse(@NotNull Long addonId, @NotNull @Positive @Max(1000) Integer quantity) {
    }

    record SubscriptionRequest(Long planId, @NotBlank String status, @Pattern(regexp = "MONTHLY|ANNUAL") String billingCycle, LocalDate startedOn, LocalDate trialEndsOn,
                               @PositiveOrZero BigDecimal priceOverride, @PositiveOrZero @Max(100) BigDecimal discountPercent, @Size(max = 300) String notes,
                               @Size(max = 30) List<@Valid @NotNull AddonUse> addons) {
    }

    record Generate(@NotBlank @Pattern(regexp = "\\d{4}-(0[1-9]|1[0-2])") String month, @Min(0) @Max(90) Integer dueDays) {
    }

    record NewInvoice(@NotNull Long tenantId, @NotBlank @Pattern(regexp = "SETUP|SUPPORT|OTHER") String kind, @NotBlank @Size(max = 200) String description,
                      @NotNull @Positive BigDecimal amount, LocalDate dueOn) {
    }

    record Pay(@NotNull LocalDate paidOn, @NotNull @Positive BigDecimal amount, @Size(max = 30) String method, @Size(max = 60) String reference) {
    }

    record Overdue(@NotNull @Min(0) @Max(365) Integer graceDays) {
    }

    record Cost(@NotBlank @Size(max = 30) String category, @NotBlank @Size(max = 150) String description, @NotNull @Positive BigDecimal amount,
                @NotNull LocalDate costDate, Boolean recurring, LocalDate endsOn) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final Licence licence;

    PlatformBillingController(JdbcClient jdbc, LogService logs, Licence licence) {
        this.licence = licence;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    private static void owner() {
        if (!RequestContext.get().owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
    }

    // ---- plans and add-ons

    @GetMapping("/plans")
    @PreAuthorize("hasAuthority('PLT.BILLING.VIEW')")
    Map<String, Object> plans() {
        owner();
        return Map.of("plans", jdbc.sql("select id, code, name, monthly_price monthlyPrice, setup_fee setupFee, included_users includedUsers, included_branches includedBranches, included_storage_gb includedStorageGb, storage_price_per_gb storagePricePerGb, description, active from billing_plan order by sort_order, id").query().listOfRows(),
                "addons", jdbc.sql("select id, code, name, monthly_price monthlyPrice, description, active from billing_addon order by id").query().listOfRows());
    }

    @PostMapping("/plans")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void createPlan(@Valid @RequestBody PlanRequest r) {
        owner();
        try {
            jdbc.sql("insert into billing_plan (code, name, monthly_price, setup_fee, included_users, included_branches, description, active, sort_order, included_storage_gb, storage_price_per_gb) values (?, ?, ?, ?, ?, ?, ?, ?, 99, ?, ?)")
                    .params(Arrays.asList(r.code().toUpperCase(Locale.ROOT), r.name(), r.monthlyPrice(), r.setupFee() == null ? ZERO : r.setupFee(), r.includedUsers() == null ? 0 : r.includedUsers(),
                            r.includedBranches() == null ? 0 : r.includedBranches(), r.description(), !Boolean.FALSE.equals(r.active()),
                            r.includedStorageGb() == null ? BigDecimal.ONE : r.includedStorageGb(), r.storagePricePerGb() == null ? new BigDecimal("0.50") : r.storagePricePerGb())).update();
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw ApiException.bad("There is already a plan with that code");
        }
        logs.audit("CREATE", "BillingPlan", r.code(), null, r);
    }

    @PutMapping("/plans/{id}")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void updatePlan(@PathVariable long id, @Valid @RequestBody PlanRequest r) {
        owner();
        if (jdbc.sql("update billing_plan set name = ?, monthly_price = ?, setup_fee = ?, included_users = ?, included_branches = ?, description = ?, active = ?, included_storage_gb = coalesce(?, included_storage_gb), storage_price_per_gb = coalesce(?, storage_price_per_gb) where id = ?")
                .params(Arrays.asList(r.name(), r.monthlyPrice(), r.setupFee() == null ? ZERO : r.setupFee(), r.includedUsers() == null ? 0 : r.includedUsers(),
                        r.includedBranches() == null ? 0 : r.includedBranches(), r.description(), !Boolean.FALSE.equals(r.active()), r.includedStorageGb(), r.storagePricePerGb(), id)).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "BillingPlan", id, null, r);
    }

    @PostMapping("/addons")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void createAddon(@Valid @RequestBody AddonRequest r) {
        owner();
        try {
            jdbc.sql("insert into billing_addon (code, name, monthly_price, description, active) values (?, ?, ?, ?, ?)")
                    .params(r.code().toUpperCase(Locale.ROOT), r.name(), r.monthlyPrice(), r.description(), !Boolean.FALSE.equals(r.active())).update();
        } catch (org.springframework.dao.DuplicateKeyException e) {
            throw ApiException.bad("There is already an add-on with that code");
        }
    }

    @PutMapping("/addons/{id}")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void updateAddon(@PathVariable long id, @Valid @RequestBody AddonRequest r) {
        owner();
        if (jdbc.sql("update billing_addon set name = ?, monthly_price = ?, description = ?, active = ? where id = ?")
                .params(r.name(), r.monthlyPrice(), r.description(), !Boolean.FALSE.equals(r.active()), id).update() == 0) {
            throw ApiException.notFound();
        }
    }

    // ---- subscriptions

    /** Every organisation with what it pays each month. */
    private List<Map<String, Object>> clients() {
        List<Map<String, Object>> rows = jdbc.sql("""
                        select t.id tenantId, t.name organisation, t.active enabled, s.plan_id planId, p.name plan, coalesce(s.status, 'TRIAL') status, coalesce(s.billing_cycle, 'MONTHLY') billingCycle,
                          cast(s.started_on as char) startedOn, cast(s.trial_ends_on as char) trialEndsOn, cast(s.cancelled_on as char) cancelledOn, s.price_override priceOverride,
                          coalesce(s.discount_percent, 0) discountPercent, s.notes, coalesce(p.monthly_price, 0) planPrice, s.tenant_id hasSubscription,
                          (select count(*) from app_user u where u.tenant_id = t.id and u.active and not u.is_deleted and not u.system_owner) users,
                          (select count(*) from branch b where b.tenant_id = t.id and not b.is_deleted) branches,
                          (select cast(max(u.last_login_at) as char) from app_user u where u.tenant_id = t.id and not u.system_owner) lastActivity,
                          (select coalesce(sum(i.amount - i.paid_amount), 0) from billing_invoice i where i.tenant_id = t.id and i.status = 'OPEN') owed
                        from tenant t left join tenant_subscription s on s.tenant_id = t.id left join billing_plan p on p.id = s.plan_id
                        where not t.platform and not t.is_deleted order by t.name""").query().listOfRows();
        Map<Long, List<Map<String, Object>>> addons = new HashMap<>();
        jdbc.sql("select a.tenant_id tenantId, a.addon_id addonId, b.name, b.monthly_price price, a.quantity from tenant_subscription_addon a join billing_addon b on b.id = a.addon_id").query().listOfRows()
                .forEach(r -> addons.computeIfAbsent(((Number) r.get("tenantId")).longValue(), k -> new ArrayList<>()).add(r));
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<>(r);
            List<Map<String, Object>> mine = addons.getOrDefault(((Number) r.get("tenantId")).longValue(), List.of());
            BigDecimal gross = r.get("priceOverride") != null ? (BigDecimal) r.get("priceOverride")
                    : mine.stream().map(a -> ((BigDecimal) a.get("price")).multiply(BigDecimal.valueOf(((Number) a.get("quantity")).longValue()))).reduce((BigDecimal) r.get("planPrice"), BigDecimal::add);
            BigDecimal net = gross.multiply(HUNDRED.subtract((BigDecimal) r.get("discountPercent"))).divide(HUNDRED, 2, RoundingMode.HALF_UP);
            m.put("addons", mine);
            m.put("monthly", net);
            m.put("subscribed", r.get("hasSubscription") != null);
            m.remove("hasSubscription");
            out.add(m);
        }
        return out;
    }

    @GetMapping("/subscriptions")
    @PreAuthorize("hasAuthority('PLT.BILLING.VIEW')")
    List<Map<String, Object>> subscriptions() {
        owner();
        return clients();
    }

    @PutMapping("/subscriptions/{tenantId}")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void subscribe(@PathVariable long tenantId, @Valid @RequestBody SubscriptionRequest r) {
        owner();
        if (!STATUSES.contains(r.status())) {
            throw ApiException.bad("Unknown status");
        }
        if (jdbc.sql("select count(*) from tenant where id = ? and not platform").param(tenantId).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        if (r.planId() != null && jdbc.sql("select count(*) from billing_plan where id = ?").param(r.planId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown plan");
        }
        LocalDate started = r.startedOn() != null ? r.startedOn() : (r.status().equals("ACTIVE") ? LocalDate.now() : null);
        jdbc.sql("""
                        insert into tenant_subscription (tenant_id, plan_id, status, billing_cycle, started_on, trial_ends_on, cancelled_on, price_override, discount_percent, notes, updated_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))
                        on duplicate key update plan_id = values(plan_id), status = values(status), billing_cycle = values(billing_cycle), started_on = coalesce(tenant_subscription.started_on, values(started_on)),
                          trial_ends_on = values(trial_ends_on), cancelled_on = values(cancelled_on), price_override = values(price_override), discount_percent = values(discount_percent),
                          notes = values(notes), updated_at = values(updated_at)""")
                .params(Arrays.asList(tenantId, r.planId(), r.status(), r.billingCycle() == null ? "MONTHLY" : r.billingCycle(), started, r.trialEndsOn(),
                        r.status().equals("CANCELLED") ? LocalDate.now() : null, r.priceOverride(), r.discountPercent() == null ? ZERO : r.discountPercent(), r.notes())).update();
        if (r.startedOn() != null) {
            jdbc.sql("update tenant_subscription set started_on = ? where tenant_id = ?").params(r.startedOn(), tenantId).update();
        }
        jdbc.sql("delete from tenant_subscription_addon where tenant_id = ?").param(tenantId).update();
        for (AddonUse a : r.addons() == null ? List.<AddonUse>of() : r.addons()) {
            jdbc.sql("insert into tenant_subscription_addon (tenant_id, addon_id, quantity) values (?, ?, ?)").params(tenantId, a.addonId(), a.quantity()).update();
        }
        // a suspended or cancelled organisation cannot sign in
        jdbc.sql("update tenant set active = ? where id = ?").params(!(r.status().equals("SUSPENDED") || r.status().equals("CANCELLED")), tenantId).update();
        licence.evict(tenantId);
        logs.audit("SUBSCRIBE", "Organisation", tenantId, null, r);
    }

    // ---- invoices and payments

    /** One subscription invoice for every active organisation that has none for that month. Annual subscriptions are billed once, in the month they started. */
    @PostMapping("/invoices/generate")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    Map<String, Object> generate(@Valid @RequestBody Generate r) {
        owner();
        YearMonth month = YearMonth.parse(r.month());
        LocalDate today = LocalDate.now();
        int due = r.dueDays() == null ? 14 : r.dueDays();
        int made = 0;
        BigDecimal total = ZERO;
        for (Map<String, Object> c : clients()) {
            String status = (String) c.get("status");
            if (!(status.equals("ACTIVE") || status.equals("PAST_DUE")) || c.get("startedOn") == null) {
                continue;
            }
            long tenant = ((Number) c.get("tenantId")).longValue();
            YearMonth start = YearMonth.from(LocalDate.parse((String) c.get("startedOn")));
            boolean annual = c.get("billingCycle").equals("ANNUAL");
            if (month.isBefore(start) || annual && month.getMonthValue() != start.getMonthValue()) {
                continue;
            }
            BigDecimal monthly = (BigDecimal) c.get("monthly");
            if (monthly.signum() <= 0 || jdbc.sql("select count(*) from billing_invoice where tenant_id = ? and kind = 'SUBSCRIPTION' and period = ? and status <> 'VOID'").params(tenant, r.month()).query(Long.class).single() > 0) {
                continue;
            }
            BigDecimal amount = annual ? monthly.multiply(BigDecimal.valueOf(12)) : monthly;
            insertInvoice(tenant, "SUBSCRIPTION", r.month(), (annual ? "Annual subscription from " : "Subscription for ") + month + (c.get("plan") == null ? "" : " (" + c.get("plan") + ")"), amount, today, today.plusDays(due));
            made++;
            total = total.add(amount);
        }
        // Space used beyond what the plan includes is billed on its own invoice, once a month.
        int storageInvoices = 0;
        List<Map<String, Object>> heavy = jdbc.sql("""
                        select s.tenant_id tenantId, p.included_storage_gb includedGb, p.storage_price_per_gb pricePerGb, coalesce(u.bytes, 0) bytes
                        from tenant_subscription s join billing_plan p on p.id = s.plan_id join tenant t on t.id = s.tenant_id
                        left join (select tenant_id, sum(size_bytes) bytes from stored_file where deleted_at is null group by tenant_id) u on u.tenant_id = s.tenant_id
                        where s.status in ('ACTIVE', 'PAST_DUE') and not t.platform""").query().listOfRows();
        for (Map<String, Object> h : heavy) {
            long tenant = ((Number) h.get("tenantId")).longValue();
            BigDecimal usedGb = BigDecimal.valueOf(((Number) h.get("bytes")).longValue()).divide(BigDecimal.valueOf(1L << 30), 8, java.math.RoundingMode.HALF_UP);
            BigDecimal over = usedGb.subtract((BigDecimal) h.get("includedGb")).max(ZERO).setScale(1, java.math.RoundingMode.UP);
            BigDecimal amount = over.multiply((BigDecimal) h.get("pricePerGb")).setScale(2, java.math.RoundingMode.HALF_UP);
            if (amount.signum() <= 0 || jdbc.sql("select count(*) from billing_invoice where tenant_id = ? and kind = 'STORAGE' and period = ? and status <> 'VOID'").params(tenant, r.month()).query(Long.class).single() > 0) {
                continue;
            }
            insertInvoice(tenant, "STORAGE", r.month(), "Extra file storage for " + month + ": " + usedGb.setScale(1, java.math.RoundingMode.HALF_UP) + " GB used, " + ((BigDecimal) h.get("includedGb")).stripTrailingZeros().toPlainString() + " GB included, " + over.toPlainString() + " GB extra at " + ((BigDecimal) h.get("pricePerGb")).stripTrailingZeros().toPlainString() + " a GB", amount, today, today.plusDays(due));
            storageInvoices++;
            total = total.add(amount);
        }
        logs.audit("GENERATE", "BillingInvoice", r.month(), null, r);
        return Map.of("invoices", made, "storageInvoices", storageInvoices, "total", total);
    }

    @PostMapping("/invoices")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    Map<String, Object> invoice(@Valid @RequestBody NewInvoice r) {
        owner();
        if (jdbc.sql("select count(*) from tenant where id = ? and not platform").param(r.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        LocalDate today = LocalDate.now();
        long id = insertInvoice(r.tenantId(), r.kind(), null, r.description(), r.amount(), today, r.dueOn() == null ? today.plusDays(14) : r.dueOn());
        return Map.of("id", id);
    }

    private long insertInvoice(long tenant, String kind, String period, String description, BigDecimal amount, LocalDate issued, LocalDate due) {
        jdbc.sql("insert into billing_invoice (tenant_id, kind, period, description, amount, issued_on, due_on, created_at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(tenant, kind, period, description, amount, issued, due)).update();
        long id = jdbc.sql("select max(id) from billing_invoice where tenant_id = ?").param(tenant).query(Long.class).single();
        jdbc.sql("update billing_invoice set number = ? where id = ?").params("AK-" + issued.getYear() + String.format("%02d", issued.getMonthValue()) + "-" + String.format("%05d", id), id).update();
        return id;
    }

    @GetMapping("/invoices")
    @PreAuthorize("hasAuthority('PLT.BILLING.VIEW')")
    List<Map<String, Object>> invoices(@RequestParam(required = false) String status, @RequestParam(required = false) Long tenantId) {
        owner();
        return jdbc.sql("""
                        select i.id, i.number, t.id tenantId, t.name organisation, i.kind, i.period, i.description, i.amount, i.paid_amount paidAmount, i.amount - i.paid_amount balance, i.status,
                          cast(i.issued_on as char) issuedOn, cast(i.due_on as char) dueOn, cast(i.paid_on as char) paidOn, i.method, i.reference,
                          (i.status = 'OPEN' and i.due_on < current_date()) overdue
                        from billing_invoice i join tenant t on t.id = i.tenant_id
                        where (? is null or i.status = ?) and (? is null or i.tenant_id = ?) order by i.id desc limit 500""")
                .params(status, status, tenantId, tenantId).query().listOfRows();
    }

    @PostMapping("/invoices/{id}/pay")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void pay(@PathVariable long id, @Valid @RequestBody Pay r) {
        owner();
        record Inv(String status, BigDecimal amount, BigDecimal paid, long tenantId) {
        }
        Inv i = jdbc.sql("select status, amount, paid_amount paid, tenant_id tenantId from billing_invoice where id = ? for update").param(id).query(Inv.class).optional().orElseThrow(ApiException::notFound);
        if (!i.status().equals("OPEN")) {
            throw ApiException.bad("That invoice is not open");
        }
        BigDecimal paid = i.paid().add(r.amount());
        if (paid.compareTo(i.amount()) > 0) {
            throw ApiException.bad("Only " + i.amount().subtract(i.paid()) + " is still owed on it");
        }
        jdbc.sql("update billing_invoice set paid_amount = ?, paid_on = ?, method = ?, reference = ?, status = ? where id = ?")
                .params(paid, r.paidOn(), r.method(), r.reference(), paid.compareTo(i.amount()) == 0 ? "PAID" : "OPEN", id).update();
        // an organisation that has caught up is no longer past due
        if (jdbc.sql("select count(*) from billing_invoice where tenant_id = ? and status = 'OPEN' and due_on < current_date()").param(i.tenantId()).query(Long.class).single() == 0) {
            jdbc.sql("update tenant_subscription set status = 'ACTIVE' where tenant_id = ? and status = 'PAST_DUE'").param(i.tenantId()).update();
        }
        logs.audit("PAY", "BillingInvoice", id, null, r);
    }

    @PostMapping("/invoices/{id}/void")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void voidInvoice(@PathVariable long id) {
        owner();
        if (jdbc.sql("update billing_invoice set status = 'VOID' where id = ? and status = 'OPEN' and paid_amount = 0").param(id).update() == 0) {
            throw ApiException.bad("Only an open invoice with no payment can be voided");
        }
        logs.audit("VOID", "BillingInvoice", id, null, null);
    }

    /** Marks organisations past due, and suspends those more than the grace days behind. Suspended organisations cannot sign in until the owner reopens them. */
    @PostMapping("/subscriptions/suspend-overdue")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    Map<String, Object> suspendOverdue(@Valid @RequestBody Overdue r) {
        owner();
        List<Map<String, Object>> late = jdbc.sql("""
                        select t.id tenantId, t.name organisation, max(datediff(current_date(), i.due_on)) days
                        from billing_invoice i join tenant t on t.id = i.tenant_id join tenant_subscription s on s.tenant_id = t.id
                        where i.status = 'OPEN' and i.due_on < current_date() and s.status in ('ACTIVE', 'PAST_DUE') group by t.id, t.name""").query().listOfRows();
        List<String> suspended = new ArrayList<>();
        for (Map<String, Object> l : late) {
            long tenant = ((Number) l.get("tenantId")).longValue();
            if (((Number) l.get("days")).intValue() > r.graceDays()) {
                jdbc.sql("update tenant_subscription set status = 'SUSPENDED' where tenant_id = ?").param(tenant).update();
                jdbc.sql("update tenant set active = false where id = ?").param(tenant).update();
                suspended.add((String) l.get("organisation"));
            } else {
                jdbc.sql("update tenant_subscription set status = 'PAST_DUE' where tenant_id = ? and status = 'ACTIVE'").param(tenant).update();
            }
        }
        logs.audit("SUSPEND_OVERDUE", "Organisation", null, null, r);
        return Map.of("late", late.size(), "suspended", suspended);
    }

    // ---- costs

    @GetMapping("/costs")
    @PreAuthorize("hasAuthority('PLT.BILLING.VIEW')")
    List<Map<String, Object>> costs() {
        owner();
        return jdbc.sql("select id, category, description, amount, cast(cost_date as char) costDate, recurring, cast(ends_on as char) endsOn from platform_cost order by cost_date desc, id desc limit 300").query().listOfRows();
    }

    @PostMapping("/costs")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void addCost(@Valid @RequestBody Cost r) {
        owner();
        jdbc.sql("insert into platform_cost (category, description, amount, cost_date, recurring, ends_on) values (?, ?, ?, ?, ?, ?)")
                .params(r.category(), r.description(), r.amount(), r.costDate(), Boolean.TRUE.equals(r.recurring()), r.endsOn()).update();
    }

    @DeleteMapping("/costs/{id}")
    @PreAuthorize("hasAuthority('PLT.BILLING.EDIT')")
    void deleteCost(@PathVariable long id) {
        owner();
        jdbc.sql("delete from platform_cost where id = ?").param(id).update();
    }

    // ---- the picture

    /** Monthly recurring revenue, what was billed and collected, what is owed, what it costs and whether the business pays. */
    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('PLT.BILLING.VIEW')")
    Map<String, Object> overview(@RequestParam(required = false) String month) {
        owner();
        YearMonth m = month == null || month.isBlank() ? YearMonth.now() : YearMonth.parse(month);
        LocalDate from = m.atDay(1), to = m.atEndOfMonth();
        List<Map<String, Object>> clients = clients();
        List<Map<String, Object>> paying = clients.stream().filter(c -> c.get("status").equals("ACTIVE") || c.get("status").equals("PAST_DUE")).toList();
        BigDecimal mrr = paying.stream().map(c -> (BigDecimal) c.get("monthly")).reduce(ZERO, BigDecimal::add);
        Map<String, Long> byStatus = new TreeMap<>();
        clients.forEach(c -> byStatus.merge((String) c.get("status"), 1L, Long::sum));
        Map<String, BigDecimal> byPlan = new TreeMap<>();
        paying.forEach(c -> byPlan.merge(c.get("plan") == null ? "No plan" : (String) c.get("plan"), (BigDecimal) c.get("monthly"), BigDecimal::add));
        BigDecimal billed = jdbc.sql("select coalesce(sum(amount), 0) from billing_invoice where issued_on between ? and ? and status <> 'VOID'").params(from, to).query(BigDecimal.class).single();
        BigDecimal collected = jdbc.sql("select coalesce(sum(paid_amount), 0) from billing_invoice where paid_on between ? and ?").params(from, to).query(BigDecimal.class).single();
        BigDecimal owed = jdbc.sql("select coalesce(sum(amount - paid_amount), 0) from billing_invoice where status = 'OPEN'").query(BigDecimal.class).single();
        BigDecimal overdue = jdbc.sql("select coalesce(sum(amount - paid_amount), 0) from billing_invoice where status = 'OPEN' and due_on < current_date()").query(BigDecimal.class).single();
        BigDecimal costs = jdbc.sql("""
                        select coalesce(sum(amount), 0) from platform_cost
                        where (not recurring and cost_date between ? and ?) or (recurring and cost_date <= ? and (ends_on is null or ends_on >= ?))""").params(from, to, to, from).query(BigDecimal.class).single();
        long newClients = clients.stream().filter(c -> c.get("startedOn") != null && YearMonth.from(LocalDate.parse((String) c.get("startedOn"))).equals(m) && !c.get("status").equals("TRIAL")).count();
        long lost = clients.stream().filter(c -> c.get("cancelledOn") != null && YearMonth.from(LocalDate.parse((String) c.get("cancelledOn"))).equals(m)).count();
        BigDecimal average = paying.isEmpty() ? ZERO : mrr.divide(BigDecimal.valueOf(paying.size()), 2, RoundingMode.HALF_UP);
        Long breakEven = average.signum() > 0 ? costs.divide(average, 0, RoundingMode.CEILING).longValue() : null;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("month", m.toString());
        out.put("mrr", mrr);
        out.put("arr", mrr.multiply(BigDecimal.valueOf(12)));
        out.put("payingClients", paying.size());
        out.put("averagePerClient", average);
        out.put("byStatus", byStatus);
        out.put("byPlan", byPlan);
        out.put("newClients", newClients);
        out.put("lostClients", lost);
        out.put("billed", billed);
        out.put("collected", collected);
        out.put("owed", owed);
        out.put("overdue", overdue);
        out.put("costs", costs);
        out.put("profitExpected", mrr.subtract(costs));
        out.put("profitCash", collected.subtract(costs));
        out.put("breakEvenClients", breakEven);
        out.put("clients", clients);
        return out;
    }
}
