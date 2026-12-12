package com.telaccount.accounting.lending;

import com.telaccount.accounting.banking.BankAccounts;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.lending.LoanAccountController.Application;
import com.telaccount.accounting.lending.LoanAccountController.Position;
import com.telaccount.accounting.lending.LoanAccountController.Repay;
import com.telaccount.accounting.lending.LoanAccountController.Row;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Lending across many branches: where every loan stands (kept as a snapshot so the reports stay quick however many loans there are),
 * portfolio at risk by branch, officer and product, collections follow-up, provisioning, write-offs and recoveries, and repayments in bulk.
 */
@RestController
@RequestMapping("/api/lending")
@Transactional
class LoanRiskController {
    static final List<String> BUCKETS = List.of("CURRENT", "1-30", "31-60", "61-90", "90+");
    private static final Map<String, BigDecimal> DEFAULT_RATES = Map.of("CURRENT", new BigDecimal("1"), "1-30", new BigDecimal("5"),
            "31-60", new BigDecimal("25"), "61-90", new BigDecimal("50"), "90+", new BigDecimal("100"));
    private static final BigDecimal ZERO = BigDecimal.ZERO;
    private static final String TYPE = "LOAN_APPLICATION";

    record Group(Long id, String name, long loans, BigDecimal principal, BigDecimal arrears, BigDecimal par1, BigDecimal par30, BigDecimal par60,
                 BigDecimal par90) {
    }

    record Bucket(String bucket, long loans, BigDecimal principal, BigDecimal arrears, BigDecimal rate, BigDecimal provision) {
    }

    record LoanLine(long id, String number, String client, String phone, String branch, String officer, String product, String currencyCode,
                    BigDecimal principal, BigDecimal arrears, int days, String bucket, String lastNote, String promiseDate, long followUps, boolean restructured) {
    }

    record Page<T>(List<T> items, long total, int page, int size) {
    }

    record Rate(@NotBlank String bucket, @NotNull @PositiveOrZero @Max(100) BigDecimal rate) {
    }

    record Rates(@NotEmpty @Size(max = 10) List<@Valid @NotNull Rate> rates) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    record FollowUp(@NotBlank @Size(max = 500) String note, LocalDate promiseDate, @PositiveOrZero BigDecimal promiseAmount) {
    }

    record Officer(@NotNull Long officerId) {
    }

    record WriteOff(@NotNull LocalDate date, @Size(max = 250) String note, @Positive @Digits(integer = 12, fraction = 4) BigDecimal amount) {
    }

    record Recovery(@NotNull Long accountId, @NotNull LocalDate date, @NotNull @Positive BigDecimal amount, @Size(max = 60) String reference) {
    }

    record BulkRow(@NotBlank @Size(max = 60) String loanNumber, @NotNull @Positive BigDecimal amount, @Size(max = 60) String reference) {
    }

    record Bulk(@NotNull Long accountId, @NotNull LocalDate date, @NotEmpty @Size(max = 500) List<@Valid @NotNull BulkRow> rows) {
    }

    private final JdbcClient jdbc;
    private final com.telaccount.accounting.platform.cluster.JobLock jobs;
    private final LoanAccountController accounts;
    private final LoanLimits limits;
    private final Lending lending;
    private final JournalService journals;
    private final PostingService posting;
    private final BankAccounts banks;
    private final LogService logs;
    private final EntityManager entities;

    LoanRiskController(JdbcClient jdbc, com.telaccount.accounting.platform.cluster.JobLock jobs, LoanAccountController accounts, LoanLimits limits, Lending lending, JournalService journals, PostingService posting,
                       BankAccounts banks, LogService logs, EntityManager entities) {
        this.jdbc = jdbc;
        this.jobs = jobs;
        this.accounts = accounts;
        this.limits = limits;
        this.lending = lending;
        this.journals = journals;
        this.posting = posting;
        this.banks = banks;
        this.logs = logs;
        this.entities = entities;
    }

    static String bucket(int days) {
        return days <= 0 ? "CURRENT" : days <= 30 ? "1-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+";
    }

    // ---- the snapshot

    /** Works out where every disbursed loan of the company stands today, whichever branch holds it, and keeps it for the reports. */
    int refresh() {
        RequestContext c = RequestContext.get();
        LocalDate today = LocalDate.now();
        LoanMath.Calendar calendar = lending.calendar();
        List<Application> loans = accounts.inStatus("DISBURSED");
        Map<Long, List<Row>> schedules = accounts.schedules();
        Map<Long, Long> officers = new HashMap<>();
        jdbc.sql("select id, officer_id from loan_application where company_id = ? and tenant_id = ? and status = 'DISBURSED' and officer_id is not null")
                .params(c.companyId(), c.tenantId()).query((rs, i) -> officers.put(rs.getLong(1), rs.getLong(2))).list();
        int[] policy = limits.restructure();
        Map<Long, LocalDate> rescheduled = new HashMap<>();
        jdbc.sql("select application_id, max(rescheduled_on) from loan_reschedule where tenant_id = ? and not undone group by application_id").params(c.tenantId())
                .query((rs, i) -> rescheduled.put(rs.getLong(1), rs.getObject(2, LocalDate.class))).list();
        jdbc.sql("delete from loan_snapshot where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).update();
        for (int from = 0; from < loans.size(); from += 400) {
            List<Application> part = loans.subList(from, Math.min(loans.size(), from + 400));
            StringBuilder sql = new StringBuilder("""
                    insert into loan_snapshot (application_id, tenant_id, company_id, branch_id, officer_id, product_id, as_of, principal, interest, penalty,
                      arrears, base_principal, base_arrears, days_in_arrears, bucket, restructured) values """);
            List<Object> values = new ArrayList<>();
            for (Application a : part) {
                Position p = accounts.position(a, schedules.getOrDefault(a.id(), List.of()), today, calendar);
                BigDecimal rate = a.exchangeRate() == null ? BigDecimal.ONE : a.exchangeRate();
                LocalDate when = rescheduled.get(a.id());
                boolean graded = when != null && policy[0] > 0 && when.plusDays(policy[1]).isAfter(today);
                int days = graded ? Math.max(p.daysInArrears(), policy[0]) : p.daysInArrears();
                sql.append(values.isEmpty() ? "" : ",").append("(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
                values.addAll(Arrays.asList(a.id(), c.tenantId(), c.companyId(), a.branchId(), officers.get(a.id()), a.productId(), today, p.principal(),
                        p.interest(), p.penalty(), p.arrears(), a.baseOutstanding(), accounts.base(p.arrears(), rate), days, bucket(days), graded));
            }
            jdbc.sql(sql.toString()).params(values).update();
        }
        return loans.size();
    }

    /** Every night, bring the snapshot of every company that lends up to date, so the first person in the morning does not wait. One server does it. */
    @org.springframework.scheduling.annotation.Scheduled(cron = "${app.lending.snapshot-cron:0 30 1 * * *}")
    void nightly() {
        jobs.run("lending-snapshot", java.time.Duration.ofMinutes(50), false, () -> {
            record Who(long tenant, long company) {
            }
            List<Who> companies = jdbc.sql("select distinct tenant_id, company_id from loan_application where status = 'DISBURSED'")
                    .query((rs, i) -> new Who(rs.getLong(1), rs.getLong(2))).list();
            for (Who w : companies) {
                try {
                    RequestContext.set(new RequestContext(w.tenant(), null, "system", null, w.company(), null, true, Set.of(),
                            RequestContext.Client.NONE, false, false, null));
                    refresh();
                } catch (RuntimeException e) {
                    org.slf4j.LoggerFactory.getLogger(LoanRiskController.class).warn("Loan snapshot for company {} failed: {}", w.company(), e.getMessage());
                } finally {
                    RequestContext.clear();
                }
            }
        });
    }

    @PostMapping("/risk/refresh")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Map<String, Object> refreshNow() {
        return Map.of("loans", refresh(), "asOf", LocalDate.now());
    }

    /** Refreshes when the snapshot is missing or from an earlier day. */
    private LocalDate fresh() {
        RequestContext c = RequestContext.get();
        LocalDate asOf = jdbc.sql("select max(as_of) from loan_snapshot where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId())
                .query((rs, i) -> rs.getObject(1, LocalDate.class)).list().stream().filter(Objects::nonNull).findFirst().orElse(null);
        boolean loans = jdbc.sql("select count(*) from loan_application where company_id = ? and tenant_id = ? and status = 'DISBURSED'")
                .params(c.companyId(), c.tenantId()).query(Long.class).single() > 0;
        if (loans && (asOf == null || asOf.isBefore(LocalDate.now()))) {
            refresh();
            return LocalDate.now();
        }
        return asOf == null ? LocalDate.now() : asOf;
    }

    // ---- portfolio at risk

    @GetMapping("/risk/summary")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Map<String, Object> summary() {
        RequestContext c = RequestContext.get();
        LocalDate asOf = fresh();
        Map<String, BigDecimal> rates = rates();
        List<Bucket> buckets = new ArrayList<>();
        for (String b : BUCKETS) {
            Bucket x = jdbc.sql("""
                            select count(*) loans, coalesce(sum(base_principal), 0) principal, coalesce(sum(base_arrears), 0) arrears
                            from loan_snapshot where company_id = :company and tenant_id = :tenant and (:branch is null or branch_id = :branch) and bucket = :bucket""")
                    .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("bucket", b)
                    .query((rs, i) -> new Bucket(b, rs.getLong(1), rs.getBigDecimal(2), rs.getBigDecimal(3), rates.get(b),
                            rs.getBigDecimal(2).multiply(rates.get(b)).movePointLeft(2).setScale(2, RoundingMode.HALF_UP))).single();
            buckets.add(x);
        }
        Group total = groups("1", "'All loans'", "").stream().findFirst().orElse(new Group(null, "All loans", 0, ZERO, ZERO, ZERO, ZERO, ZERO, ZERO));
        return Map.of("asOf", asOf, "total", total, "buckets", buckets,
                "byBranch", groups("s.branch_id", "b.name", "join branch b on b.id = s.branch_id"),
                "byOfficer", groups("coalesce(s.officer_id, 0)", "coalesce(u.full_name, 'Not assigned')", "left join app_user u on u.id = s.officer_id"),
                "byProduct", groups("s.product_id", "p.name", "join loan_product p on p.id = s.product_id"),
                "byGroup", groups("coalesce(g.id, 0)", "coalesce(g.name, 'Not in a group')",
                        "join loan_application la on la.id = s.application_id left join loan_group g on g.id = la.group_id"));
    }

    private List<Group> groups(String key, String label, String join) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select " + key + " id, " + label + " name, count(*) loans, coalesce(sum(s.base_principal), 0) principal, coalesce(sum(s.base_arrears), 0) arrears, "
                        + "coalesce(sum(case when s.days_in_arrears > 0 then s.base_principal else 0 end), 0) par1, "
                        + "coalesce(sum(case when s.days_in_arrears > 30 then s.base_principal else 0 end), 0) par30, "
                        + "coalesce(sum(case when s.days_in_arrears > 60 then s.base_principal else 0 end), 0) par60, "
                        + "coalesce(sum(case when s.days_in_arrears > 90 then s.base_principal else 0 end), 0) par90 "
                        + "from loan_snapshot s " + join + " where s.company_id = :company and s.tenant_id = :tenant and (:branch is null or s.branch_id = :branch) "
                        + (key.equals("1") ? "" : "group by " + key + ", " + label + " order by sum(s.base_principal) desc"))
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query((rs, i) -> new Group(rs.getObject(1, Long.class), rs.getString(2), rs.getLong(3), rs.getBigDecimal(4), rs.getBigDecimal(5),
                        rs.getBigDecimal(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getBigDecimal(9))).list().stream().filter(g -> g.loans() > 0).toList();
    }

    @GetMapping("/risk/loans")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Page<LoanLine> loans(@RequestParam(required = false) String bucket, @RequestParam(required = false) Long officerId,
                         @RequestParam(required = false) Long branchId, @RequestParam(defaultValue = "true") boolean arrearsOnly,
                         @RequestParam(required = false) String q, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        RequestContext c = RequestContext.get();
        fresh();
        int pageSize = Math.max(1, Math.min(size, 200)), at = Math.max(0, page);
        Long branch = c.branchId() != null ? c.branchId() : branchId;
        String like = q == null || q.isBlank() ? null : "%" + q.trim() + "%";
        String from = """
                from loan_snapshot s join loan_application a on a.id = s.application_id join loan_client k on k.id = a.client_id
                join loan_product p on p.id = s.product_id join branch b on b.id = s.branch_id left join app_user u on u.id = s.officer_id
                where s.company_id = :company and s.tenant_id = :tenant and (:branch is null or s.branch_id = :branch)
                  and (:officer is null or s.officer_id = :officer) and (:bucket is null or s.bucket = :bucket)
                  and (:all or s.days_in_arrears > 0) and (:like is null or a.number like :like or k.full_name like :like) """;
        long total = jdbc.sql("select count(*) " + from).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", branch)
                .param("officer", officerId).param("bucket", blank(bucket)).param("all", !arrearsOnly).param("like", like).query(Long.class).single();
        List<LoanLine> items = jdbc.sql("""
                        select s.application_id, a.number, k.full_name, k.phone, b.name, coalesce(u.full_name, 'Not assigned'), p.name, a.currency_code,
                          s.principal, s.arrears, s.days_in_arrears, s.bucket,
                          (select f.note from loan_followup f where f.application_id = a.id order by f.id desc limit 1),
                          (select cast(f.promise_date as char) from loan_followup f where f.application_id = a.id order by f.id desc limit 1),
                          (select count(*) from loan_followup f where f.application_id = a.id), s.restructured """ + " " + from + " order by s.days_in_arrears desc, s.application_id limit :limit offset :offset")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", branch).param("officer", officerId)
                .param("bucket", blank(bucket)).param("all", !arrearsOnly).param("like", like).param("limit", pageSize).param("offset", at * pageSize)
                .query((rs, i) -> new LoanLine(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
                        rs.getString(8), rs.getBigDecimal(9), rs.getBigDecimal(10), rs.getInt(11), rs.getString(12), rs.getString(13), rs.getString(14), rs.getLong(15), rs.getBoolean(16))).list();
        return new Page<>(items, total, at, pageSize);
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    // ---- who looks after a loan

    @GetMapping("/risk/officers")
    @PreAuthorize("hasAnyAuthority('LON.RISK.VIEW','LON.APPLICATION.VIEW')")
    List<Map<String, Object>> officers() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select distinct u.id, u.full_name name from app_user u join user_branch_access a on a.user_id = u.id and not a.is_deleted
                        where a.company_id = ? and a.tenant_id = ? and u.active and not u.is_deleted and not u.system_owner order by u.full_name""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    @PutMapping("/applications/{id}/officer")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    void assign(@PathVariable long id, @Valid @RequestBody Officer body) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from user_branch_access where user_id = ? and company_id = ? and tenant_id = ? and not is_deleted")
                .params(body.officerId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("That person has no access to this company");
        }
        accounts.find(id);
        jdbc.sql("update loan_application set officer_id = ? where id = ? and tenant_id = ?").params(body.officerId(), id, c.tenantId()).update();
        jdbc.sql("update loan_snapshot set officer_id = ? where application_id = ?").params(body.officerId(), id).update();
        logs.audit("ASSIGN", TYPE, id, null, body);
    }

    // ---- the lender's front page, and moving a whole portfolio

    record Reassign(@NotNull Long fromOfficerId, @NotNull Long toOfficerId) {
    }

    @GetMapping("/dashboard")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Map<String, Object> dashboard() {
        RequestContext c = RequestContext.get();
        LocalDate asOf = fresh();
        LocalDate today = LocalDate.now();
        LocalDate monthStart = today.withDayOfMonth(1);
        Group total = groups("1", "'All loans'", "").stream().findFirst().orElse(new Group(null, "All loans", 0, ZERO, ZERO, ZERO, ZERO, ZERO, ZERO));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("asOf", asOf);
        out.put("total", total);
        BigDecimal base = total.principal().signum() == 0 ? BigDecimal.ONE : total.principal();
        out.put("par1Percent", total.par1().multiply(BigDecimal.valueOf(100)).divide(base, 2, RoundingMode.HALF_UP));
        out.put("par30Percent", total.par30().multiply(BigDecimal.valueOf(100)).divide(base, 2, RoundingMode.HALF_UP));
        out.put("par90Percent", total.par90().multiply(BigDecimal.valueOf(100)).divide(base, 2, RoundingMode.HALF_UP));
        // collected, in the company currency
        BigDecimal collectedToday = collected(today, today);
        BigDecimal collectedMonth = collected(monthStart, today);
        out.put("collectedToday", collectedToday);
        out.put("collectedMonth", collectedMonth);
        // due this month: instalments falling due from the first of the month to today, and what is still unpaid on them
        Map<String, Object> due = jdbc.sql("""
                        select coalesce(sum(i.principal + i.interest), 0) due, coalesce(sum(i.principal_paid + i.interest_paid), 0) paid
                        from loan_schedule i join loan_application a on a.id = i.application_id
                        where a.company_id = :company and a.tenant_id = :tenant and a.status = 'DISBURSED' and (:branch is null or a.branch_id = :branch)
                          and i.due_date between :from and :to""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", monthStart).param("to", today)
                .query().singleRow();
        BigDecimal dueAmount = (BigDecimal) due.get("due");
        BigDecimal paidAmount = (BigDecimal) due.get("paid");
        out.put("dueThisMonth", dueAmount);
        out.put("paidOfDueThisMonth", paidAmount);
        out.put("collectionRatePercent", dueAmount.signum() == 0 ? null
                : paidAmount.multiply(BigDecimal.valueOf(100)).divide(dueAmount, 1, RoundingMode.HALF_UP));
        Map<String, Object> next = jdbc.sql("""
                        select count(*) loans, coalesce(sum(i.principal + i.interest - i.principal_paid - i.interest_paid), 0) amount
                        from loan_schedule i join loan_application a on a.id = i.application_id
                        where a.company_id = :company and a.tenant_id = :tenant and a.status = 'DISBURSED' and (:branch is null or a.branch_id = :branch)
                          and i.due_date > :today and i.due_date <= :end and i.principal + i.interest > i.principal_paid + i.interest_paid""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("today", today).param("end", today.plusDays(7))
                .query().singleRow();
        out.put("dueNextSevenDays", next);
        // paid out this month and the last six months
        out.put("disbursedMonth", jdbc.sql("""
                        select count(*) loans, coalesce(sum(amount), 0) amount from loan_application
                        where company_id = :company and tenant_id = :tenant and status in ('DISBURSED', 'CLOSED') and (:branch is null or branch_id = :branch)
                          and disbursed_date between :from and :to""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", monthStart).param("to", today)
                .query().singleRow());
        out.put("newClientsMonth", jdbc.sql("""
                        select count(*) from loan_client where company_id = :company and tenant_id = :tenant and (:branch is null or branch_id = :branch)
                          and created_at >= :from""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", monthStart.atStartOfDay())
                .query(Long.class).single());
        out.put("waitingForApproval", jdbc.sql("""
                        select count(*) from loan_application where company_id = :company and tenant_id = :tenant and (:branch is null or branch_id = :branch)
                          and status in ('PENDING', 'REFERRED', 'APPROVED')""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query(Long.class).single());
        List<Map<String, Object>> trend = new ArrayList<>();
        for (int k = 5; k >= 0; k--) {
            LocalDate from = monthStart.minusMonths(k);
            LocalDate to = k == 0 ? today : from.plusMonths(1).minusDays(1);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("month", from.toString().substring(0, 7));
            row.put("collected", collected(from, to));
            row.put("disbursed", jdbc.sql("""
                            select coalesce(sum(amount), 0) from loan_application
                            where company_id = :company and tenant_id = :tenant and status in ('DISBURSED', 'CLOSED') and (:branch is null or branch_id = :branch)
                              and disbursed_date between :from and :to""")
                    .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to)
                    .query(BigDecimal.class).single());
            trend.add(row);
        }
        out.put("trend", trend);
        List<Group> branches = groups("s.branch_id", "b.name", "join branch b on b.id = s.branch_id");
        out.put("worstBranches", branches.stream().filter(g -> g.principal().signum() > 0)
                .sorted((x, y) -> y.par30().multiply(x.principal()).compareTo(x.par30().multiply(y.principal()))).limit(5).toList());
        out.put("buckets", summary().get("buckets"));
        return out;
    }

    private BigDecimal collected(LocalDate from, LocalDate to) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select coalesce(sum(r.amount * coalesce(a.exchange_rate, 1)), 0) from loan_repayment r join loan_application a on a.id = r.application_id
                        where a.company_id = :company and a.tenant_id = :tenant and r.status = 'POSTED' and (:branch is null or a.branch_id = :branch)
                          and r.paid_date between :from and :to""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to)
                .query(BigDecimal.class).single().setScale(2, RoundingMode.HALF_UP);
    }

    /** Hands every running and waiting loan of one officer to another, for when someone leaves or a branch is reorganised. */
    @PostMapping("/risk/reassign")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    Map<String, Object> reassign(@Valid @RequestBody Reassign body) {
        RequestContext c = RequestContext.get();
        if (body.fromOfficerId().equals(body.toOfficerId())) throw ApiException.bad("Choose two different officers");
        if (jdbc.sql("select count(*) from user_branch_access where user_id = ? and company_id = ? and tenant_id = ? and not is_deleted")
                .params(body.toOfficerId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("That person has no access to this company");
        }
        int moved = jdbc.sql("""
                        update loan_application set officer_id = :to where company_id = :company and tenant_id = :tenant and officer_id = :from
                          and status in ('PENDING', 'REFERRED', 'APPROVED', 'DISBURSED') and (:branch is null or branch_id = :branch)""")
                .param("to", body.toOfficerId()).param("company", c.companyId()).param("tenant", c.tenantId()).param("from", body.fromOfficerId())
                .param("branch", c.branchId()).update();
        jdbc.sql("""
                        update loan_snapshot set officer_id = :to where company_id = :company and tenant_id = :tenant and officer_id = :from
                          and (:branch is null or branch_id = :branch)""")
                .param("to", body.toOfficerId()).param("company", c.companyId()).param("tenant", c.tenantId()).param("from", body.fromOfficerId())
                .param("branch", c.branchId()).update();
        logs.audit("REASSIGN", TYPE, null, null, Map.of("from", body.fromOfficerId(), "to", body.toOfficerId(), "loans", moved));
        return Map.of("moved", moved);
    }

    // ---- collections

    @GetMapping("/applications/{id}/followups")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    List<Map<String, Object>> followUps(@PathVariable long id) {
        accounts.find(id);
        return jdbc.sql("select id, user_name user, note, cast(promise_date as char) promiseDate, promise_amount promiseAmount, created_at createdAt from loan_followup where application_id = ? order by id desc")
                .param(id).query().listOfRows();
    }

    @PostMapping("/applications/{id}/followups")
    @PreAuthorize("hasAuthority('LON.RISK.CREATE')")
    void addFollowUp(@PathVariable long id, @Valid @RequestBody FollowUp body) {
        RequestContext c = RequestContext.get();
        accounts.find(id);
        jdbc.sql("insert into loan_followup (tenant_id, application_id, user_id, user_name, note, promise_date, promise_amount, created_at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), id, c.userId(), c.actor(), body.note(), body.promiseDate(), body.promiseAmount())).update();
        logs.audit("FOLLOW_UP", TYPE, id, null, body);
    }

    // ---- provisioning

    Map<String, BigDecimal> rates() {
        RequestContext c = RequestContext.get();
        Map<String, BigDecimal> out = new LinkedHashMap<>();
        BUCKETS.forEach(b -> out.put(b, DEFAULT_RATES.get(b)));
        jdbc.sql("select bucket, rate from loan_provision_rate where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId())
                .query((rs, i) -> out.put(rs.getString(1), rs.getBigDecimal(2))).list();
        return out;
    }

    @GetMapping("/risk/provision-rates")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Map<String, BigDecimal> provisionRates() {
        return rates();
    }

    @PutMapping("/risk/provision-rates")
    @PreAuthorize("hasAuthority('LON.RISK.POST')")
    void setRates(@Valid @RequestBody Rates body) {
        RequestContext c = RequestContext.get();
        for (Rate r : body.rates()) {
            if (!BUCKETS.contains(r.bucket())) {
                throw ApiException.bad("Unknown group " + r.bucket());
            }
            jdbc.sql("insert into loan_provision_rate (company_id, bucket, tenant_id, rate) values (?, ?, ?, ?) on duplicate key update rate = values(rate)")
                    .params(c.companyId(), r.bucket(), c.tenantId(), r.rate()).update();
        }
        logs.audit("PROVISION_RATES", TYPE, null, null, body);
    }

    record Provision(long branchId, String branch, BigDecimal principal, BigDecimal required, BigDecimal allowance, BigDecimal adjustment) {
    }

    /** What each branch should hold against its loans, what it holds, and the difference to post. */
    private List<Provision> provisions() {
        RequestContext c = RequestContext.get();
        Map<String, BigDecimal> rates = rates();
        long allowanceAccount = posting.account("LENDING_ALLOWANCE");
        record Held(long branchId, String branch, String bucket, BigDecimal principal) {
        }
        List<Held> held = jdbc.sql("""
                        select s.branch_id, b.name, s.bucket, sum(s.base_principal) from loan_snapshot s join branch b on b.id = s.branch_id
                        where s.company_id = :company and s.tenant_id = :tenant and (:branch is null or s.branch_id = :branch) group by s.branch_id, b.name, s.bucket""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query((rs, i) -> new Held(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBigDecimal(4))).list();
        Map<Long, Provision> byBranch = new TreeMap<>();
        for (Held h : held) {
            BigDecimal need = h.principal().multiply(rates.get(h.bucket())).movePointLeft(2);
            byBranch.merge(h.branchId(), new Provision(h.branchId(), h.branch(), h.principal(), need, ZERO, ZERO),
                    (a, b) -> new Provision(a.branchId(), a.branch(), a.principal().add(b.principal()), a.required().add(b.required()), ZERO, ZERO));
        }
        // branches that hold an allowance but no longer have loans still need it released
        jdbc.sql("""
                        select d.branch_id, b.name from account_daily_balance d join branch b on b.id = d.branch_id
                        where d.company_id = ? and d.tenant_id = ? and d.account_id = ? group by d.branch_id, b.name having sum(d.credit - d.debit) <> 0""")
                .params(c.companyId(), c.tenantId(), allowanceAccount)
                .query((rs, i) -> byBranch.putIfAbsent(rs.getLong(1), new Provision(rs.getLong(1), rs.getString(2), ZERO, ZERO, ZERO, ZERO))).list();
        List<Provision> out = new ArrayList<>();
        for (Provision p : byBranch.values()) {
            if (c.branchId() != null && c.branchId() != p.branchId()) {
                continue;
            }
            BigDecimal held2 = allowance(p.branchId(), allowanceAccount);
            BigDecimal required = p.required().setScale(2, RoundingMode.HALF_UP);
            out.add(new Provision(p.branchId(), p.branch(), p.principal(), required, held2, required.subtract(held2)));
        }
        return out;
    }

    private BigDecimal allowance(long branchId, long account) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select coalesce(sum(credit - debit), 0) from account_daily_balance where company_id = ? and tenant_id = ? and account_id = ? and branch_id = ?")
                .params(c.companyId(), c.tenantId(), account, branchId).query(BigDecimal.class).single().setScale(2, RoundingMode.HALF_UP);
    }

    @GetMapping("/risk/provision")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Map<String, Object> provisionPreview() {
        fresh();
        List<Provision> rows = provisions();
        return Map.of("branches", rows, "adjustment", rows.stream().map(Provision::adjustment).reduce(ZERO, BigDecimal::add));
    }

    /** Brings each branch's allowance up (or down) to what it should be, with one journal for each branch that changes. */
    @PostMapping("/risk/provision")
    @PreAuthorize("hasAuthority('LON.RISK.POST')")
    Map<String, Object> postProvision(@Valid @RequestBody OnDate body) {
        RequestContext c = RequestContext.get();
        if (body.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        refresh();
        long allowance = posting.account("LENDING_ALLOWANCE"), expense = posting.account("LENDING_PROVISION");
        String currency = lending.baseCurrency();
        int made = 0;
        BigDecimal total = ZERO;
        for (Provision p : provisions()) {
            if (p.adjustment().signum() == 0) {
                continue;
            }
            BigDecimal amount = p.adjustment().abs();
            boolean up = p.adjustment().signum() > 0;
            String text = "Loan loss allowance " + body.date() + " " + p.branch();
            List<SystemLine> lines = List.of(LoanAccountController.line(up ? expense : allowance, text, true, amount, amount),
                    LoanAccountController.line(up ? allowance : expense, text, false, amount, amount));
            Long journal = journals.postSystem("LOAN", p.branchId(), body.date(), currency, BigDecimal.ONE, text, "PROV " + body.date(), lines).getId();
            entities.flush();
            jdbc.sql("insert into loan_provision_run (tenant_id, company_id, branch_id, run_date, required, previous, adjustment, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), p.branchId(), body.date(), p.required(), p.allowance(), p.adjustment(), journal, c.actor()).update();
            made++;
            total = total.add(p.adjustment());
        }
        logs.audit("PROVISION", TYPE, null, null, body);
        return Map.of("journals", made, "adjustment", total);
    }

    // ---- write-off and recovery

    @PostMapping("/applications/{id}/write-off")
    @PreAuthorize("hasAuthority('LON.RISK.POST')")
    void writeOff(@PathVariable long id, @Valid @RequestBody WriteOff body) {
        Application a = accounts.lock(id);
        LoanAccountController.require(a, "DISBURSED");
        if (body.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        Position position = accounts.position(a, accounts.rows(id), LocalDate.now(), lending.calendar());
        if (position.arrears().signum() <= 0) {
            throw ApiException.bad("Only a loan that is behind on its payments can be written off");
        }
        BigDecimal owed = position.principal(), ownedBase = a.baseOutstanding();
        if (owed.signum() <= 0 || ownedBase.signum() <= 0) {
            throw ApiException.bad("Nothing is owed on this loan");
        }
        // a part of the principal, or all of it
        boolean partial = body.amount() != null && body.amount().compareTo(owed) < 0;
        if (body.amount() != null && body.amount().compareTo(owed) > 0) {
            throw ApiException.bad("Only " + owed.setScale(2, RoundingMode.HALF_UP) + " principal is owed");
        }
        int scale = posting.decimals(a.currencyCode());
        BigDecimal principal = partial ? body.amount() : owed;
        BigDecimal base = partial ? ownedBase.multiply(principal).divide(owed, posting.decimals(lending.baseCurrency()), RoundingMode.HALF_UP) : ownedBase;
        long allowanceAccount = posting.account("LENDING_ALLOWANCE");
        BigDecimal available = allowance(a.branchId(), allowanceAccount).max(ZERO);
        BigDecimal baseFromAllowance = available.min(base), baseToExpense = base.subtract(baseFromAllowance);
        BigDecimal fromAllowance = principal.multiply(baseFromAllowance).divide(base, scale, RoundingMode.HALF_UP).min(principal);
        BigDecimal toExpense = principal.subtract(fromAllowance);
        BigDecimal rate = a.exchangeRate() == null ? BigDecimal.ONE : a.exchangeRate();
        String text = (partial ? "Part write-off " : "Write-off ") + a.number() + " " + a.client();
        List<SystemLine> lines = new ArrayList<>();
        if (baseFromAllowance.signum() > 0) {
            lines.add(LoanAccountController.line(allowanceAccount, text, true, fromAllowance, baseFromAllowance));
        }
        if (baseToExpense.signum() > 0) {
            lines.add(LoanAccountController.line(posting.account("LENDING_PROVISION"), text, true, toExpense, baseToExpense));
        }
        lines.add(LoanAccountController.line(a.portfolioAccountId(), text, false, principal, base));
        // Written off in full, the interest earned but never received is given back as well.
        BigDecimal[] accrued = accounts.accrued(id);
        boolean giveBack = !partial && (accrued[0].signum() > 0 || accrued[1].signum() > 0);
        if (giveBack) {
            lines.add(LoanAccountController.line(posting.account("LENDING_INTEREST"), text, true, accrued[0], accrued[1]));
            lines.add(LoanAccountController.line(posting.account("LENDING_INT_RECEIVABLE"), text, false, accrued[0], accrued[1]));
        }
        Long journal = journals.postSystem("LOAN", a.branchId(), body.date(), a.currencyCode(), rate, text, a.number(), lines).getId();
        entities.flush();
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into loan_writeoff (application_id, tenant_id, written_off_on, principal, base_principal, from_allowance, note, journal_id, created_by, created_at, partial) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6), ?)")
                .params(Arrays.asList(id, c.tenantId(), body.date(), principal, base, baseFromAllowance, body.note(), journal, c.actor(), partial)).update();
        if (partial) {
            // the oldest unpaid principal goes first; the loan carries on with what is left
            BigDecimal left = principal;
            for (Row row : accounts.rows(id)) {
                BigDecimal take = left.min(row.principalDue());
                if (take.signum() > 0) {
                    jdbc.sql("update loan_schedule set principal = principal - ? where id = ?").params(take, row.id()).update();
                    left = left.subtract(take);
                }
            }
            jdbc.sql("update loan_application set base_outstanding = base_outstanding - ? where id = ?").params(base, id).update();
            jdbc.sql("update loan_snapshot set principal = principal - ?, base_principal = base_principal - ?, arrears = greatest(arrears - ?, 0), base_arrears = greatest(base_arrears - ?, 0) where application_id = ?")
                    .params(principal, base, principal, base, id).update();
        } else {
            jdbc.sql("update loan_application set status = 'WRITTEN_OFF', base_outstanding = 0, interest_income = interest_income - interest_receivable, interest_receivable = 0, interest_receivable_base = 0 where id = ?").param(id).update();
            jdbc.sql("delete from loan_snapshot where application_id = ?").param(id).update();
        }
        logs.audit("WRITE_OFF", TYPE, id, null, body);
    }

    @PostMapping("/applications/{id}/recovery")
    @PreAuthorize("hasAuthority('LON.RISK.POST')")
    void recover(@PathVariable long id, @Valid @RequestBody Recovery body) {
        Application a = accounts.lock(id);
        LoanAccountController.require(a, "WRITTEN_OFF");
        if (body.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        long bank = accounts.money(body.accountId());
        BigDecimal rate = accounts.rate(a.currencyCode(), null, body.date());
        BigDecimal base = accounts.base(body.amount(), rate);
        String text = "Recovery " + a.number() + " " + a.client();
        List<SystemLine> lines = List.of(LoanAccountController.line(bank, text, true, body.amount(), base),
                LoanAccountController.line(posting.account("LENDING_RECOVERY"), text, false, body.amount(), base));
        Long journal = journals.postSystem("LOAN", a.branchId(), body.date(), a.currencyCode(), rate, text, body.reference() == null ? a.number() : body.reference(), lines).getId();
        entities.flush();
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into loan_recovery (tenant_id, application_id, recovered_on, amount, base_amount, account_id, reference, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), id, body.date(), body.amount(), base, bank, body.reference(), journal, c.actor())).update();
        logs.audit("RECOVERY", TYPE, id, null, body);
    }

    // ---- credit insurance

    record Remit(@NotNull Long accountId, @NotNull LocalDate date, @NotNull @Positive BigDecimal amount, @Size(max = 60) String reference) {
    }

    record Claim(@NotNull LocalDate date, @Size(max = 250) String note) {
    }

    record Paid(@NotNull Long accountId, @NotNull LocalDate date, @Positive BigDecimal amount) {
    }

    /** Premiums kept from loans paid out, what has been sent to the insurer, what is still held for it, and claims. */
    @GetMapping("/insurance")
    @PreAuthorize("hasAuthority('LON.RISK.VIEW')")
    Map<String, Object> insurance() {
        RequestContext c = RequestContext.get();
        long payable = posting.account("LENDING_INSURANCE");
        BigDecimal held = jdbc.sql("select coalesce(sum(credit - debit), 0) from account_daily_balance where company_id = ? and tenant_id = ? and account_id = ? and (? is null or branch_id = ?)")
                .params(c.companyId(), c.tenantId(), payable, c.branchId(), c.branchId()).query(BigDecimal.class).single();
        BigDecimal collected = jdbc.sql("select coalesce(sum(insurance_amount), 0) from loan_application where company_id = ? and tenant_id = ? and journal_id is not null and (? is null or branch_id = ?)")
                .params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query(BigDecimal.class).single();
        return Map.of("held", held, "collected", collected,
                "remittances", jdbc.sql("select id, cast(remitted_on as char) date, amount, reference from loan_insurance_remittance where company_id = ? and tenant_id = ? and (? is null or branch_id = ?) order by id desc limit 100")
                        .params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query().listOfRows(),
                "claims", jdbc.sql("""
                                select cl.id, a.id applicationId, a.number, k.full_name client, cast(cl.claimed_on as char) claimedOn, cl.amount, cl.status, cl.note, cl.paid_amount paidAmount
                                from loan_insurance_claim cl join loan_application a on a.id = cl.application_id join loan_client k on k.id = a.client_id
                                where a.company_id = ? and a.tenant_id = ? and (? is null or a.branch_id = ?) order by cl.id desc limit 100""")
                        .params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query().listOfRows());
    }

    /** Sends the premiums held to the insurer. */
    @PostMapping("/insurance/remit")
    @PreAuthorize("hasAuthority('LON.RISK.POST')")
    void remit(@Valid @RequestBody Remit r) {
        RequestContext c = RequestContext.get();
        long branch = Lending.branch();
        if (r.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        long bank = accounts.money(r.accountId());
        long payable = posting.account("LENDING_INSURANCE");
        BigDecimal held = jdbc.sql("select coalesce(sum(credit - debit), 0) from account_daily_balance where company_id = ? and tenant_id = ? and account_id = ? and branch_id = ?")
                .params(c.companyId(), c.tenantId(), payable, branch).query(BigDecimal.class).single();
        if (r.amount().compareTo(held) > 0) {
            throw ApiException.bad("Only " + held.setScale(2, RoundingMode.HALF_UP) + " of premiums is held in this branch");
        }
        String currency = lending.baseCurrency();
        String text = "Loan insurance premiums to the insurer";
        Long journal = journals.postSystem("LOAN", branch, r.date(), currency, BigDecimal.ONE, text, r.reference() == null ? "INS " + r.date() : r.reference(),
                List.of(LoanAccountController.line(payable, text, true, r.amount(), r.amount()), LoanAccountController.line(bank, text, false, r.amount(), r.amount()))).getId();
        entities.flush();
        jdbc.sql("insert into loan_insurance_remittance (tenant_id, company_id, branch_id, remitted_on, amount, account_id, reference, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, r.date(), r.amount(), bank, r.reference(), journal, c.actor())).update();
        logs.audit("INSURANCE_REMIT", TYPE, null, null, r);
    }

    /** The borrower has died or can no longer pay and the insurance covers the loan: what is owed becomes a claim on the insurer. */
    @PostMapping("/applications/{id}/insurance-claim")
    @PreAuthorize("hasAuthority('LON.RISK.POST')")
    void claim(@PathVariable long id, @Valid @RequestBody Claim body) {
        Application a = accounts.lock(id);
        LoanAccountController.require(a, "DISBURSED");
        if (body.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        if (jdbc.sql("select insurance_amount from loan_application where id = ?").param(id).query(BigDecimal.class).single().signum() <= 0) {
            throw ApiException.bad("This loan was not insured");
        }
        Position p = accounts.position(a, accounts.rows(id), LocalDate.now(), lending.calendar());
        BigDecimal base = a.baseOutstanding();
        if (p.principal().signum() <= 0 || base.signum() <= 0) {
            throw ApiException.bad("Nothing is owed on this loan");
        }
        BigDecimal rate = a.exchangeRate() == null ? BigDecimal.ONE : a.exchangeRate();
        String text = "Insurance claim " + a.number() + " " + a.client();
        Long journal = journals.postSystem("LOAN", a.branchId(), body.date(), a.currencyCode(), rate, text, a.number(),
                List.of(LoanAccountController.line(posting.account("LENDING_CLAIMS"), text, true, p.principal(), base),
                        LoanAccountController.line(a.portfolioAccountId(), text, false, p.principal(), base))).getId();
        entities.flush();
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into loan_insurance_claim (tenant_id, application_id, claimed_on, amount, base_amount, status, note, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, 'CLAIMED', ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), id, body.date(), p.principal(), base, body.note(), journal, c.actor())).update();
        jdbc.sql("update loan_application set status = 'CLAIMED', base_outstanding = 0 where id = ?").param(id).update();
        jdbc.sql("delete from loan_snapshot where application_id = ?").param(id).update();
        logs.audit("INSURANCE_CLAIM", TYPE, id, null, body);
    }

    /** The insurer has paid. Anything it did not pay is a loss on the loan. */
    @PostMapping("/insurance/claims/{claimId}/paid")
    @PreAuthorize("hasAuthority('LON.RISK.POST')")
    void claimPaid(@PathVariable long claimId, @Valid @RequestBody Paid body) {
        RequestContext c = RequestContext.get();
        record Found(long applicationId, BigDecimal amount, BigDecimal base, String status) {
        }
        Found cl = jdbc.sql("select cl.application_id, cl.amount, cl.base_amount base, cl.status from loan_insurance_claim cl join loan_application a on a.id = cl.application_id where cl.id = ? and a.company_id = ? and a.tenant_id = ? for update")
                .params(claimId, c.companyId(), c.tenantId()).query(Found.class).optional().orElseThrow(ApiException::notFound);
        Application a = accounts.lock(cl.applicationId());
        if (!cl.status().equals("CLAIMED")) {
            throw ApiException.bad("That claim has already been settled");
        }
        if (body.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        BigDecimal received = body.amount() == null ? cl.amount() : body.amount();
        if (received.compareTo(cl.amount()) > 0) {
            throw ApiException.bad("The claim was only for " + cl.amount().setScale(2, RoundingMode.HALF_UP));
        }
        long bank = accounts.money(body.accountId());
        BigDecimal rate = accounts.rate(a.currencyCode(), null, body.date());
        BigDecimal receivedBase = accounts.base(received, rate).min(cl.base());
        BigDecimal short1 = cl.amount().subtract(received), shortBase = cl.base().subtract(receivedBase);
        String text = "Insurance paid " + a.number() + " " + a.client();
        List<SystemLine> lines = new ArrayList<>();
        lines.add(LoanAccountController.line(bank, text, true, received, receivedBase));
        if (short1.signum() > 0 || shortBase.signum() > 0) {
            lines.add(LoanAccountController.line(posting.account("LENDING_PROVISION"), text, true, short1, shortBase));
        }
        lines.add(LoanAccountController.line(posting.account("LENDING_CLAIMS"), text, false, cl.amount(), cl.base()));
        Long journal = journals.postSystem("LOAN", a.branchId(), body.date(), a.currencyCode(), rate, text, a.number(), lines).getId();
        entities.flush();
        jdbc.sql("update loan_insurance_claim set status = 'PAID', paid_on = ?, paid_amount = ?, paid_journal_id = ? where id = ?").params(body.date(), received, journal, claimId).update();
        jdbc.sql("update loan_application set status = 'CLOSED' where id = ?").param(cl.applicationId()).update();
        logs.audit("INSURANCE_PAID", TYPE, cl.applicationId(), null, body);
    }

    // ---- repayments from a branch's collections sheet

    /** Each line is recorded on its own, so one wrong number does not hold up the rest. */
    @PostMapping("/repayments/bulk")
    @PreAuthorize("hasAuthority('LON.REPAYMENT.CREATE')")
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    Map<String, Object> bulk(@Valid @RequestBody Bulk body) {
        RequestContext c = RequestContext.get();
        long branch = Lending.branch();
        List<Map<String, Object>> results = new ArrayList<>();
        int done = 0;
        for (BulkRow row : body.rows()) {
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("loanNumber", row.loanNumber());
            try {
                Long id = jdbc.sql("select id from loan_application where number = ? and company_id = ? and tenant_id = ? and branch_id = ?")
                        .params(row.loanNumber().trim(), c.companyId(), c.tenantId(), branch).query(Long.class).optional()
                        .orElseThrow(() -> ApiException.bad("No loan with that number in this branch"));
                Map<String, String> receipt = accounts.repay(id, new Repay(body.accountId(), body.date(), row.amount(), null, row.reference(), false));
                result.put("ok", true);
                result.put("receipt", receipt.get("receipt"));
                done++;
            } catch (ApiException e) {
                result.put("ok", false);
                result.put("error", e.getMessage());
            } catch (RuntimeException e) {
                result.put("ok", false);
                result.put("error", "It could not be recorded");
            }
            results.add(result);
        }
        return Map.of("recorded", done, "failed", results.size() - done, "results", results);
    }
}
