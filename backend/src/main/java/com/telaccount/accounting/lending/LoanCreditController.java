package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.sms.SmsService;
import com.telaccount.accounting.storage.StorageService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ContentDisposition;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

/**
 * What a lender needs to know before and after saying yes: how much could be got back by selling what was pledged, the five Cs of credit scored by
 * the loan officer and checked on the ground by the field officer, the channel the client wants to be paid through, and the loan agreement that is
 * sent and signed before any money goes out.
 */
@RestController
@RequestMapping("/api/lending")
@Transactional
class LoanCreditController {
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
    private static final List<String> NUMBERS = List.of("monthly_sales", "purchases", "operating_costs", "other_income", "household_expenses", "other_instalments", "total_assets", "total_liabilities",
            "recommended_amount", "years_in_business", "bs_cash", "bs_bank", "bs_business_debtors", "bs_other_debtors", "bs_stock", "bs_business_fixed", "bs_household_fixed", "bs_business_creditors", "bs_other_creditors",
            "bs_long_term", "guarantor_income", "guarantor_debt");
    private static final List<String> SCORES = List.of("s_capacity", "s_character", "s_conditions", "s_capital", "s_collateral");
    private static final List<String> TEXTS = List.of("business_type", "capacity_note", "bureau_report", "credit_register", "trade_references", "character_note", "competition_note", "suppliers_note", "location_note",
            "skills_note", "conditions_note", "capital_note", "collateral_note", "recommendation", "field_note", "location_gps",
            "months_assessed", "competitive_advantage", "rejected_guarantors", "referred_by", "last_landlord", "last_supplier", "references_called");

    record Pledges(@NotNull List<Long> collateralIds) {
    }

    record Officer(@NotNull Long officerId) {
    }

    record Payout(Long paymentMethodId, @Size(max = 300) String details) {
    }

    record CollateralType(@NotBlank @Size(max = 60) String name, @NotNull @PositiveOrZero @Max(100) BigDecimal discountPct, @Size(max = 200) String notes, Boolean active) {
    }

    record Weight(@NotNull @PositiveOrZero @Max(100) BigDecimal weight) {
    }

    record Grade(@NotNull @PositiveOrZero @Max(100) BigDecimal minScore, @NotBlank @Size(max = 10) String grade, @NotBlank @Size(max = 40) String risk, @Pattern(regexp = "CONSIDER|DECLINE") String decision) {
    }

    record Send(@Size(max = 40) String via, boolean inform) {
    }

    record Wording(@NotBlank @Size(max = 60000) String body) {
    }

    record Recommend(@NotNull @Positive BigDecimal amount, @NotNull @Positive @Max(600) Integer tenor, @NotBlank @Size(max = 1000) String note) {
    }

    private final JdbcClient jdbc;
    private final LoanAccountController accounts;
    private final LogService logs;
    private final SmsService sms;
    private final StorageService storage;

    LoanCreditController(JdbcClient jdbc, LoanAccountController accounts, LogService logs, SmsService sms, StorageService storage) {
        this.jdbc = jdbc;
        this.accounts = accounts;
        this.logs = logs;
        this.sms = sms;
        this.storage = storage;
    }

    // ---- collateral types, with the discount usually taken off each

    private void seedTypes() {
        seedTypes(jdbc);
    }

    static void seedTypes(JdbcClient jdbc) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from loan_collateral_type where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single() > 0) {
            return;
        }
        int order = 10;
        for (Object[] t : new Object[][] {{"Motor vehicle", 30, "Cars, pick-ups and trucks: they lose value and a forced sale gets less"}, {"Household goods", 50, "Furniture, fridges, TVs: low resale value"},
                {"Electronics", 50, "Phones, laptops, TVs"}, {"Livestock", 40, "Cattle, goats and the like: price and health vary"}, {"Land or title deeds", 25, "Stands and houses with title"},
                {"Business assets and stock", 40, "Shop stock and equipment"}, {"Machinery and equipment", 40, "Tractors, mills, pumps"}, {"Salary assignment", 0, "Taken from pay"},
                {"Cash or savings lien", 0, "Held by the lender"}, {"Other", 50, ""}}) {
            jdbc.sql("insert ignore into loan_collateral_type (tenant_id, company_id, name, discount_pct, notes, sort_order, active) values (?, ?, ?, ?, ?, ?, true)")
                    .params(c.tenantId(), c.companyId(), t[0], t[1], t[2], order).update();
            order += 10;
        }
    }

    @GetMapping("/collateral-types")
    @PreAuthorize("hasAnyAuthority('LON.COLTYPE.VIEW','LON.CLIENT.VIEW')")
    PageResult<Map<String, Object>> types(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        seedTypes();
        return Listing.inMemory(jdbc.sql("select id, name, discount_pct discountPct, notes, active from loan_collateral_type where company_id = ? and tenant_id = ? order by sort_order, name")
                .params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> String.valueOf(r.get("name")));
    }

    @PostMapping("/collateral-types")
    @PreAuthorize("hasAuthority('LON.COLTYPE.CREATE')")
    void addType(@Valid @RequestBody CollateralType t) {
        RequestContext c = RequestContext.get();
        seedTypes();
        try {
            jdbc.sql("insert into loan_collateral_type (tenant_id, company_id, name, discount_pct, notes, sort_order, active) values (?, ?, ?, ?, ?, 500, ?)")
                    .params(c.tenantId(), c.companyId(), t.name().trim(), t.discountPct(), blank(t.notes()), !Boolean.FALSE.equals(t.active())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a collateral type with that name");
        }
    }

    @PutMapping("/collateral-types/{id}")
    @PreAuthorize("hasAuthority('LON.COLTYPE.EDIT')")
    void editType(@PathVariable long id, @Valid @RequestBody CollateralType t) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update loan_collateral_type set name = ?, discount_pct = ?, notes = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(t.name().trim(), t.discountPct(), blank(t.notes()), !Boolean.FALSE.equals(t.active()), id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
    }

    @GetMapping("/collateral-types/options")
    @PreAuthorize("hasAnyAuthority('LON.COLTYPE.VIEW','LON.CLIENT.VIEW')")
    List<Map<String, Object>> typeOptions() {
        RequestContext c = RequestContext.get();
        seedTypes();
        return jdbc.sql("select name id, name, discount_pct discountPct from loan_collateral_type where company_id = ? and tenant_id = ? and active order by sort_order, name").params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    // ---- what the pledged security would fetch

    @PutMapping("/applications/{id}/pledges")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    Map<String, Object> pledge(@PathVariable long id, @Valid @RequestBody Pledges p) {
        LoanAccountController.Application a = accounts.find(id);
        if (!List.of("PENDING", "REJECTED", "SUBMITTED", "REFERRED", "APPROVED").contains(a.status())) {
            throw ApiException.bad("The security can no longer be changed on this loan");
        }
        List<Long> own = jdbc.sql("select id from loan_collateral where client_id = ?").param(a.clientId()).query(Long.class).list();
        if (!own.containsAll(p.collateralIds())) {
            throw ApiException.bad("Only the client's own security can be pledged");
        }
        jdbc.sql("delete from loan_pledge where application_id = ?").param(id).update();
        for (Long cid : new LinkedHashSet<>(p.collateralIds())) {
            jdbc.sql("insert into loan_pledge (application_id, collateral_id) values (?, ?)").params(id, cid).update();
        }
        logs.audit("PLEDGE", "LoanApplication", id, null, p);
        return cover(id);
    }

    /**
     * What the pledged security is worth if it has to be sold: market value less the discount, set against everything the client will have to pay back.
     * Security in another currency is listed but not counted.
     */
    @GetMapping("/applications/{id}/cover")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW')")
    Map<String, Object> cover(@PathVariable long id) {
        LoanAccountController.Application a = accounts.find(id);
        BigDecimal repayable = accounts.rows(id).stream().map(r -> r.principal().add(r.interest())).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal minCover = jdbc.sql("select min_cover_pct from loan_product where id = ?").param(a.productId()).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO);
        List<Map<String, Object>> items = jdbc.sql("""
                        select c.id, c.collateral_type type, c.description, c.value, c.currency_code currency, c.discount_pct discountPct, round(c.value * (1 - c.discount_pct / 100), 2) recoverable, c.owner_name owner
                        from loan_pledge p join loan_collateral c on c.id = p.collateral_id where p.application_id = ? order by c.id""").param(id).query().listOfRows();
        BigDecimal market = BigDecimal.ZERO, recoverable = BigDecimal.ZERO;
        for (Map<String, Object> i : items) {
            boolean counted = a.currencyCode().equals(i.get("currency"));
            i.put("counted", counted);
            if (counted) {
                market = market.add((BigDecimal) i.get("value"));
                recoverable = recoverable.add((BigDecimal) i.get("recoverable"));
            }
        }
        BigDecimal required = minCover.signum() > 0 ? minCover : HUNDRED;
        BigDecimal needed = repayable.multiply(required).divide(HUNDRED, 2, RoundingMode.HALF_UP);
        BigDecimal ratio = repayable.signum() == 0 ? BigDecimal.ZERO : recoverable.multiply(HUNDRED).divide(repayable, 1, RoundingMode.HALF_UP);
        String verdict = items.isEmpty() ? "NONE" : recoverable.compareTo(needed) >= 0 ? "COVERED" : "SHORT";
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("currency", a.currencyCode());
        out.put("marketValue", market);
        out.put("recoverable", recoverable);
        out.put("repayable", repayable);
        out.put("requiredPct", required);
        out.put("needed", needed);
        out.put("coveragePct", ratio);
        out.put("shortfall", needed.subtract(recoverable).max(BigDecimal.ZERO));
        out.put("verdict", verdict);
        out.put("message", switch (verdict) {
            case "NONE" -> "No security is pledged to this loan.";
            case "COVERED" -> "If the security had to be sold, about " + recoverable.setScale(2, RoundingMode.HALF_UP).toPlainString() + " would be recovered: " + ratio.toPlainString() + "% of the " + repayable.setScale(2, RoundingMode.HALF_UP).toPlainString() + " to be repaid.";
            default -> "If the security had to be sold, only about " + recoverable.setScale(2, RoundingMode.HALF_UP).toPlainString() + " would be recovered, " + ratio.toPlainString() + "% of the " + repayable.setScale(2, RoundingMode.HALF_UP).toPlainString() + " to be repaid. "
                    + needed.subtract(recoverable).setScale(2, RoundingMode.HALF_UP).toPlainString() + " more is needed to reach " + required.stripTrailingZeros().toPlainString() + "% cover.";
        });
        return out;
    }

    // ---- who looks after the loan on the ground, and the channel the client wants to be paid through

    @PutMapping("/applications/{id}/field-officer")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    void fieldOfficer(@PathVariable long id, @Valid @RequestBody Officer o) {
        RequestContext c = RequestContext.get();
        accounts.find(id);
        if (jdbc.sql("select count(*) from user_branch_access where user_id = ? and company_id = ? and tenant_id = ? and not is_deleted").params(o.officerId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("That person has no access to this company");
        }
        jdbc.sql("update loan_application set field_officer_id = ? where id = ? and tenant_id = ?").params(o.officerId(), id, c.tenantId()).update();
        logs.audit("ASSIGN_FIELD", "LoanApplication", id, null, o);
    }

    @PutMapping("/applications/{id}/payout")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.EDIT','LON.DISBURSE.POST')")
    void payout(@PathVariable long id, @Valid @RequestBody Payout p) {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.find(id);
        if (a.status().equals("DISBURSED") || a.status().equals("CLOSED")) {
            throw ApiException.bad("The money has already been paid out");
        }
        if (p.paymentMethodId() != null && jdbc.sql("select count(*) from payment_method where id = ? and company_id = ? and tenant_id = ? and active").params(p.paymentMethodId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your payment methods");
        }
        jdbc.sql("update loan_application set payout_method_id = ?, payout_details = ? where id = ?").params(p.paymentMethodId(), blank(p.details()), id).update();
        logs.audit("PAYOUT_CHANNEL", "LoanApplication", id, null, p);
    }

    // ---- the credit scorecard and grades each lender sets for itself

    private void seedScoring() {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from loan_scorecard where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            int order = 10;
            for (Object[] s : new Object[][] {{"CAPACITY", "Capacity and cash flow", 30}, {"CHARACTER", "Character and commitment", 25}, {"CONDITIONS", "Competition and conditions", 15}, {"CAPITAL", "Capital", 20}, {"COLLATERAL", "Collateral", 10}}) {
                jdbc.sql("insert ignore into loan_scorecard (tenant_id, company_id, criterion, name, weight, sort_order) values (?, ?, ?, ?, ?, ?)").params(c.tenantId(), c.companyId(), s[0], s[1], s[2], order).update();
                order += 10;
            }
        }
        if (jdbc.sql("select count(*) from loan_grade where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            for (Object[] g : new Object[][] {{91, "A1", "Very low", "CONSIDER"}, {86, "A2", "Very low", "CONSIDER"}, {76, "B", "Low", "CONSIDER"}, {71, "C1", "Moderate", "CONSIDER"}, {66, "C2", "Moderate", "CONSIDER"},
                    {61, "D", "High", "CONSIDER"}, {55, "E", "Very high", "CONSIDER"}, {0, "F", "Not for credit", "DECLINE"}}) {
                jdbc.sql("insert ignore into loan_grade (tenant_id, company_id, min_score, grade, risk, decision) values (?, ?, ?, ?, ?, ?)").params(c.tenantId(), c.companyId(), g[0], g[1], g[2], g[3]).update();
            }
        }
    }

    @GetMapping("/scorecard")
    @PreAuthorize("hasAnyAuthority('LON.SCORE.VIEW','LON.APPLICATION.VIEW')")
    PageResult<Map<String, Object>> scorecard(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        seedScoring();
        return Listing.inMemory(jdbc.sql("select id, criterion, name, weight from loan_scorecard where company_id = ? and tenant_id = ? order by sort_order").params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> String.valueOf(r.get("name")));
    }

    @PutMapping("/scorecard/{id}")
    @PreAuthorize("hasAuthority('LON.SCORE.EDIT')")
    void weight(@PathVariable long id, @Valid @RequestBody Weight w) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update loan_scorecard set weight = ? where id = ? and company_id = ? and tenant_id = ?").params(w.weight(), id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
    }

    @GetMapping("/grades")
    @PreAuthorize("hasAnyAuthority('LON.GRADE.VIEW','LON.APPLICATION.VIEW')")
    PageResult<Map<String, Object>> grades(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        seedScoring();
        return Listing.inMemory(jdbc.sql("select id, min_score minScore, grade, risk, decision from loan_grade where company_id = ? and tenant_id = ? order by min_score desc").params(c.companyId(), c.tenantId()).query().listOfRows(), params,
                r -> r.get("grade") + " " + r.get("risk"));
    }

    @PostMapping("/grades")
    @PreAuthorize("hasAuthority('LON.GRADE.CREATE')")
    void addGrade(@Valid @RequestBody Grade g) {
        RequestContext c = RequestContext.get();
        seedScoring();
        try {
            jdbc.sql("insert into loan_grade (tenant_id, company_id, min_score, grade, risk, decision) values (?, ?, ?, ?, ?, ?)").params(c.tenantId(), c.companyId(), g.minScore(), g.grade().trim(), g.risk().trim(), g.decision() == null ? "CONSIDER" : g.decision()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a grade starting at that score");
        }
    }

    @PutMapping("/grades/{id}")
    @PreAuthorize("hasAuthority('LON.GRADE.EDIT')")
    void editGrade(@PathVariable long id, @Valid @RequestBody Grade g) {
        RequestContext c = RequestContext.get();
        try {
            if (jdbc.sql("update loan_grade set min_score = ?, grade = ?, risk = ?, decision = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(g.minScore(), g.grade().trim(), g.risk().trim(), g.decision() == null ? "CONSIDER" : g.decision(), id, c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a grade starting at that score");
        }
    }

    // ---- the appraisal: the five Cs

    @GetMapping("/applications/{id}/appraisal")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW')")
    Map<String, Object> appraisal(@PathVariable long id) {
        return compute(id);
    }

    private static final List<String> SECTIONS = List.of("CAPACITY", "CHARACTER", "CONDITIONS", "CAPITAL", "COLLATERAL");
    private static final Map<String, String> SECTION_KEYS = Map.of("CAPACITY", "sCapacity", "CHARACTER", "sCharacter", "CONDITIONS", "sConditions", "CAPITAL", "sCapital", "COLLATERAL", "sCollateral");

    private static BigDecimal perMonth(String frequency) {
        return switch (frequency == null ? "MONTHLY" : frequency) {
            case "DAILY" -> BigDecimal.valueOf(30);
            case "WEEKLY" -> BigDecimal.valueOf(52).divide(BigDecimal.valueOf(12), 6, RoundingMode.HALF_UP);
            case "FORTNIGHTLY" -> BigDecimal.valueOf(26).divide(BigDecimal.valueOf(12), 6, RoundingMode.HALF_UP);
            default -> BigDecimal.ONE;
        };
    }

    /** The rate per period at which what the client pays back is worth what the client really received (after the fee). */
    private static Double irr(double received, List<Double> pays) {
        if (received <= 0 || pays.stream().mapToDouble(Double::doubleValue).sum() <= received) {
            return null;
        }
        double lo = 0, hi = 5;
        for (int i = 0; i < 100; i++) {
            double mid = (lo + hi) / 2, npv = -received;
            for (int k = 0; k < pays.size(); k++) {
                npv += pays.get(k) / Math.pow(1 + mid, k + 1);
            }
            if (npv > 0) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        return (lo + hi) / 2;
    }

    static void seedCriteria(JdbcClient jdbc) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from loan_criterion where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single() > 0) {
            return;
        }
        int order = 10;
        for (String[] x : LoanCriteriaDefaults.ALL) {
            jdbc.sql("insert ignore into loan_criterion (tenant_id, company_id, section, code, heading, question, strong_text, meets_text, weak_text, weight, auto_rule, sort_order, active) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, true)")
                    .params(c.tenantId(), c.companyId(), x[0], x[1], x[2], x[3], x[4], x[5], x[6], new BigDecimal(x[7]), x[8], order).update();
            order += 10;
        }
    }

    private static double dbl(BigDecimal v) {
        return v == null ? 0 : v.doubleValue();
    }

    private static BigDecimal pct(double ratio) {
        return BigDecimal.valueOf(ratio * 100).setScale(1, RoundingMode.HALF_UP);
    }

    /** Everything the appraisal screen shows: the figures, the ratios worked out from them, each criterion with its rating, each C's score and the overall grade. */
    private Map<String, Object> compute(long id) {
        LoanAccountController.Application a = accounts.find(id);
        seedScoring();
        seedCriteria(jdbc);
        RequestContext c = RequestContext.get();
        Map<String, Object> row = jdbc.sql("select * from loan_appraisal where application_id = ?").param(id).query().listOfRows().stream().findFirst().orElse(null);
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> shown = new LinkedHashMap<>();
        if (row != null) {
            row.forEach((k, v) -> shown.put(camel(k), v instanceof java.sql.Date d ? d.toString() : v));
        }
        out.put("appraisal", row == null ? null : shown);
        List<Map<String, Object>> weights = jdbc.sql("select criterion, name, weight from loan_scorecard where company_id = ? and tenant_id = ? order by sort_order").params(c.companyId(), c.tenantId()).query().listOfRows();
        out.put("scorecard", weights);
        out.put("grades", jdbc.sql("select min_score minScore, grade, risk, decision from loan_grade where company_id = ? and tenant_id = ? order by min_score desc").params(c.companyId(), c.tenantId()).query().listOfRows());
        List<LoanAccountController.Row> schedule = accounts.rows(id);
        BigDecimal repayable = schedule.stream().map(r -> r.principal().add(r.interest())).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal instalment = a.instalments() > 0 ? repayable.divide(BigDecimal.valueOf(a.instalments()), 2, RoundingMode.HALF_UP) : BigDecimal.ZERO;
        BigDecimal monthly = instalment.multiply(perMonth(a.repaymentFrequency())).setScale(2, RoundingMode.HALF_UP);
        BigDecimal sales = num(shown, "monthlySales"), purchases = num(shown, "purchases"), costs = num(shown, "operatingCosts"), other = num(shown, "otherIncome"), household = num(shown, "householdExpenses"),
                inst = num(shown, "otherInstalments");
        BigDecimal stock = num(shown, "bsStock");
        BigDecimal assets = num(shown, "bsCash").add(num(shown, "bsBank")).add(num(shown, "bsBusinessDebtors")).add(num(shown, "bsOtherDebtors")).add(stock).add(num(shown, "bsBusinessFixed")).add(num(shown, "bsHouseholdFixed"));
        BigDecimal liabilities = num(shown, "bsBusinessCreditors").add(num(shown, "bsOtherCreditors")).add(num(shown, "bsLongTerm"));
        if (assets.signum() == 0 && liabilities.signum() == 0) {
            assets = num(shown, "totalAssets");
            liabilities = num(shown, "totalLiabilities");
        }
        BigDecimal gross = sales.subtract(purchases), net = gross.subtract(costs), income = net.add(other), surplus = income.subtract(household).subtract(inst);
        BigDecimal capital = assets.subtract(liabilities);
        boolean haveCash = sales.signum() > 0 || other.signum() > 0;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("monthlyInstalment", monthly);
        m.put("grossProfit", gross);
        m.put("netProfit", net);
        m.put("totalIncome", income);
        m.put("surplus", surplus);
        m.put("totalAssets", assets);
        m.put("totalLiabilities", liabilities);
        m.put("capital", capital);
        BigDecimal cmi = monthly.signum() == 0 ? null : surplus.divide(monthly, 2, RoundingMode.HALF_UP);
        m.put("cmi", cmi);
        m.put("debtToEquityPct", capital.signum() > 0 ? liabilities.multiply(HUNDRED).divide(capital, 1, RoundingMode.HALF_UP) : null);
        Double coverage = !haveCash ? null : surplus.signum() <= 0 ? Double.valueOf(9) : Double.valueOf(monthly.doubleValue() / surplus.doubleValue());
        m.put("coveragePct", coverage == null ? null : pct(coverage));
        BigDecimal withoutOther = surplus.subtract(other);
        m.put("coverageWithoutOtherIncomePct", !haveCash || withoutOther.signum() <= 0 ? null : pct(monthly.doubleValue() / withoutOther.doubleValue()));
        Double marginRatio = sales.signum() > 0 ? gross.doubleValue() / sales.doubleValue() : null;
        Double turnover = stock.signum() > 0 ? purchases.doubleValue() / stock.doubleValue() : null;
        List<Double> pays = schedule.stream().map(r -> r.principal().add(r.interest()).doubleValue()).toList();
        Double rate = irr(a.amount().subtract(a.feeAmount() == null ? BigDecimal.ZERO : a.feeAmount()).doubleValue(), pays);
        Double mpr = rate == null ? null : rate * perMonth(a.repaymentFrequency()).doubleValue();
        Double returnOnLoan = marginRatio == null || turnover == null || mpr == null || mpr <= 0 ? null : Math.round(marginRatio * turnover / mpr * 100) / 100.0;
        m.put("grossMarginPct", marginRatio == null ? null : pct(marginRatio));
        m.put("stockTurnoverPct", turnover == null ? null : pct(turnover));
        m.put("loanCostPerMonthPct", mpr == null ? null : pct(mpr));
        m.put("returnOnLoan", returnOnLoan);
        Double loanToCapital = assets.signum() == 0 && liabilities.signum() == 0 ? null : capital.signum() <= 0 ? Double.valueOf(9) : Double.valueOf(a.amount().doubleValue() / capital.doubleValue());
        m.put("loanToCapitalPct", loanToCapital == null ? null : pct(loanToCapital));
        Double surplusCover = !haveCash ? null : household.signum() <= 0 ? Double.valueOf(surplus.signum() > 0 ? 99 : 0) : Double.valueOf(surplus.doubleValue() / household.doubleValue());
        m.put("surplusToHousehold", surplusCover == null ? null : Math.round(surplusCover * 100) / 100.0);
        BigDecimal gIncome = num(shown, "guarantorIncome").subtract(num(shown, "guarantorDebt"));
        Double guarantorCover = gIncome.signum() > 0 ? monthly.doubleValue() / gIncome.doubleValue() : null;
        m.put("guarantorCoveragePct", guarantorCover == null ? null : pct(guarantorCover));
        Map<String, Object> cover = cover(id);
        BigDecimal recoverable = cover.get("recoverable") instanceof BigDecimal r ? r : BigDecimal.ZERO;
        double assetCover = a.amount().signum() == 0 ? 0 : recoverable.doubleValue() / a.amount().doubleValue();
        m.put("securityCoverOfLoanPct", pct(assetCover));
        out.put("metrics", m);
        out.put("cover", cover);

        // the ratings worked out from the figures
        Map<String, Integer> auto = new HashMap<>();
        if (coverage != null) {
            auto.put("COVERAGE", coverage <= 0.15 ? 5 : coverage <= 0.20 ? 4 : coverage <= 0.25 ? 3 : coverage <= 0.30 ? 2 : 1);
        }
        if (returnOnLoan != null) {
            auto.put("RETURN", returnOnLoan > 2 ? 5 : returnOnLoan > 1.8 ? 4 : returnOnLoan >= 1.3 ? 3 : returnOnLoan >= 1.1 ? 2 : 1);
        }
        if (loanToCapital != null) {
            auto.put("LOAN_TO_CAPITAL", loanToCapital <= 0.10 ? 5 : loanToCapital < 0.20 ? 4 : loanToCapital <= 0.40 ? 3 : loanToCapital <= 0.50 ? 2 : 1);
        }
        if (surplusCover != null) {
            auto.put("SURPLUS_COVER", surplusCover > 5 ? 5 : surplusCover >= 4 ? 4 : surplusCover >= 2 ? 3 : surplusCover >= 1.85 ? 2 : 1);
        }
        int byGuarantor = guarantorCover == null ? 0 : guarantorCover <= 0.25 ? 5 : guarantorCover <= 0.33 ? 4 : guarantorCover <= 0.70 ? 3 : guarantorCover <= 0.85 ? 2 : guarantorCover <= 1.0 ? 1 : 0;
        int byAssets = assetCover >= 1.5 ? 5 : assetCover >= 1.25 ? 4 : assetCover >= 1.0 ? 3 : assetCover >= 0.75 ? 2 : assetCover >= 0.5 ? 1 : 0;
        auto.put("SECURITY", byGuarantor > 0 ? byGuarantor : byAssets);

        Map<Long, Integer> saved = new HashMap<>();
        Map<Long, Object> notes = new HashMap<>();
        jdbc.sql("select criterion_id, rating, note from loan_rating where application_id = ?").param(id).query().listOfRows().forEach(r -> {
            saved.put(((Number) r.get("criterion_id")).longValue(), ((Number) r.get("rating")).intValue());
            notes.put(((Number) r.get("criterion_id")).longValue(), r.get("note"));
        });
        List<Map<String, Object>> criteria = jdbc.sql("""
                        select id, section, code, heading, question, strong_text strongText, meets_text meetsText, weak_text weakText, weight, auto_rule autoRule
                        from loan_criterion where company_id = ? and tenant_id = ? and active
                        order by field(section, 'CAPACITY', 'CHARACTER', 'CONDITIONS', 'CAPITAL', 'COLLATERAL'), sort_order, id""").params(c.companyId(), c.tenantId()).query().listOfRows();
        Map<String, double[]> sums = new HashMap<>();
        Map<String, int[]> counts = new HashMap<>();
        for (Map<String, Object> k : criteria) {
            long kid = ((Number) k.get("id")).longValue();
            Integer worked = k.get("autoRule") == null ? null : auto.get((String) k.get("autoRule"));
            Integer manual = saved.get(kid);
            Integer effective = worked != null ? worked : manual;
            k.put("auto", worked);
            k.put("rating", manual);
            k.put("effective", effective);
            k.put("note", notes.get(kid));
            String sec = (String) k.get("section");
            double[] s = sums.computeIfAbsent(sec, x -> new double[2]);
            int[] n = counts.computeIfAbsent(sec, x -> new int[2]);
            n[0]++;
            if (effective != null) {
                n[1]++;
                s[0] += dbl((BigDecimal) k.get("weight")) * effective;
            }
            s[1] += dbl((BigDecimal) k.get("weight"));
        }
        out.put("criteria", criteria);
        Map<String, Object> sections = new LinkedHashMap<>();
        for (String sec : SECTIONS) {
            double[] s = sums.get(sec);
            int[] n = counts.get(sec);
            Map<String, Object> one = new LinkedHashMap<>();
            boolean complete = s != null && n[0] > 0 && n[0] == n[1] && s[1] > 0;
            one.put("criteria", n == null ? 0 : n[0]);
            one.put("rated", n == null ? 0 : n[1]);
            one.put("complete", complete);
            BigDecimal score = complete ? BigDecimal.valueOf(s[0] / s[1] / 5 * 100).setScale(2, RoundingMode.HALF_UP) : null;
            one.put("score", score);
            sections.put(sec, one);
            if (score != null) {
                shown.put(SECTION_KEYS.get(sec), score);
            }
        }
        out.put("sections", sections);
        Map<String, Object> suggested = new LinkedHashMap<>();
        suggested.put("capacity", cmi == null || !haveCash ? null : BigDecimal.valueOf(Math.max(0, Math.min(100, Math.round(cmi.doubleValue() * 50)))));
        suggested.put("collateral", "NONE".equals(cover.get("verdict")) ? BigDecimal.ZERO : BigDecimal.valueOf(Math.max(0, Math.min(100, Math.round(((BigDecimal) cover.get("coveragePct")).doubleValue() / 1.5)))));
        out.put("suggested", suggested);
        out.put("loan", Map.of("amount", a.amount(), "instalments", a.instalments(), "currency", a.currencyCode(), "repayable", repayable));
        out.put("officerId", jdbc.sql("select officer_id from loan_application where id = ?").param(id).query((rs, i) -> rs.getObject(1, Long.class)).list().getFirst());
        out.put("fieldOfficerId", jdbc.sql("select field_officer_id from loan_application where id = ?").param(id).query((rs, i) -> rs.getObject(1, Long.class)).list().getFirst());
        out.put("score", scoreOf(shown, weights));
        return out;
    }

    /** Writes each C's score, the overall score and grade from the ratings, so that lists and reports show what the screen showed. */
    private void rescore(long id) {
        Map<String, Object> out = compute(id);
        if (out.get("appraisal") == null) {
            return;
        }
        @SuppressWarnings("unchecked")
        Map<String, Map<String, Object>> sections = (Map<String, Map<String, Object>>) (Map<?, ?>) out.get("sections");
        for (String sec : SECTIONS) {
            Object score = sections.get(sec).get("score");
            if (score != null) {
                jdbc.sql("update loan_appraisal set " + snake(SECTION_KEYS.get(sec)) + " = ? where application_id = ?").params(score, id).update();
            }
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> score = (Map<String, Object>) out.get("score");
        jdbc.sql("update loan_appraisal set weighted_score = ?, grade = ?, risk = ?, decision = ? where application_id = ?").params(score.get("score"), score.get("grade"), score.get("risk"), score.get("decision"), id).update();
    }

    private static String snake(String camel) {
        return camel.replaceAll("([A-Z])", "_$1").toLowerCase(Locale.ROOT);
    }

    /** Saves what the officers have written and scored. The weighted score and grade are worked out here, from the lender's own weights and grades. */
    @PutMapping("/applications/{id}/appraisal")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    Map<String, Object> saveAppraisal(@PathVariable long id, @RequestBody Map<String, Object> body) {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.find(id);
        if (a.status().equals("DISBURSED") || a.status().equals("CLOSED")) {
            throw ApiException.bad("The loan has been paid out: its appraisal can no longer be changed");
        }
        seedScoring();
        // only what was sent is changed: a save of the scores alone leaves the cash flow and the notes as they were
        Map<String, Object> values = new LinkedHashMap<>();
        for (String col : NUMBERS) {
            if (body.containsKey(camel(col))) {
                Object v = body.get(camel(col));
                values.put(col, v == null || v.toString().isBlank() ? (col.equals("recommended_amount") || col.equals("years_in_business") ? null : BigDecimal.ZERO) : decimal(v, col, false));
            }
        }
        for (String col : SCORES) {
            if (body.containsKey(camel(col))) {
                Object v = body.get(camel(col));
                values.put(col, v == null || v.toString().isBlank() ? null : decimal(v, col, true));
            }
        }
        for (String col : TEXTS) {
            if (body.containsKey(camel(col))) {
                Object v = body.get(camel(col));
                String s = v == null ? null : v.toString().trim();
                if (s != null && s.length() > 1000) {
                    throw ApiException.bad("That note is too long (1,000 characters at most)");
                }
                values.put(col, s == null || s.isEmpty() ? null : s);
            }
        }
        for (String col : List.of("business_verified", "home_verified")) {
            if (body.containsKey(camel(col))) {
                values.put(col, Boolean.TRUE.equals(body.get(camel(col))));
            }
        }
        for (String dateKey : List.of("visitedOn", "businessVisitOn", "homeVisitOn")) {
            if (body.containsKey(dateKey)) {
                Object visited = body.get(dateKey);
                values.put(snake(dateKey), visited == null || visited.toString().isBlank() ? null : LocalDate.parse(visited.toString()));
            }
        }
        if (body.containsKey("recommendedTenor")) {
            values.put("recommended_tenor", body.get("recommendedTenor") == null || body.get("recommendedTenor").toString().isBlank() ? null : Integer.valueOf(body.get("recommendedTenor").toString()));
        }
        List<Map<String, Object>> weights = jdbc.sql("select criterion, name, weight from loan_scorecard where company_id = ? and tenant_id = ? order by sort_order").params(c.companyId(), c.tenantId()).query().listOfRows();
        // the score is worked out from the saved scores with the new ones laid over them
        Map<String, Object> shown = new LinkedHashMap<>();
        jdbc.sql("select s_capacity, s_character, s_conditions, s_capital, s_collateral from loan_appraisal where application_id = ?").param(id).query().listOfRows().stream().findFirst().ifPresent(old -> old.forEach((k, v) -> shown.put(camel(k), v)));
        values.forEach((k, v) -> shown.put(camel(k), v));
        Map<String, Object> score = scoreOf(shown, weights);
        values.put("weighted_score", score.get("score"));
        values.put("grade", score.get("grade"));
        values.put("risk", score.get("risk"));
        values.put("decision", score.get("decision"));
        values.put("prepared_by", c.actor());
        values.put("prepared_on", LocalDate.now());
        List<String> columns = new ArrayList<>(values.keySet());
        List<Object> params = new ArrayList<>();
        params.add(id);
        params.add(c.tenantId());
        params.add(c.companyId());
        columns.forEach(k -> params.add(values.get(k)));
        jdbc.sql("insert into loan_appraisal (application_id, tenant_id, company_id, " + String.join(", ", columns) + ") values (?, ?, ?, " + String.join(", ", Collections.nCopies(columns.size(), "?")) + ") on duplicate key update "
                + String.join(", ", columns.stream().map(k -> k + " = values(" + k + ")").toList())).params(params).update();
        saveRatings(id, body.get("ratings"));
        rescore(id);
        logs.audit("APPRAISE", "LoanApplication", id, null, Map.of("score", String.valueOf(score.get("score"))));
        return appraisal(id);
    }

    /** Ratings arrive as {criterionId: 1 to 5}, or null to clear one. Only criteria of this company can be rated. */
    private void saveRatings(long id, Object sent) {
        if (!(sent instanceof Map<?, ?> ratings)) {
            return;
        }
        RequestContext c = RequestContext.get();
        for (Map.Entry<?, ?> e : ratings.entrySet()) {
            long criterion;
            try {
                criterion = Long.parseLong(e.getKey().toString());
            } catch (NumberFormatException ex) {
                throw ApiException.bad("Unknown criterion");
            }
            if (jdbc.sql("select count(*) from loan_criterion where id = ? and company_id = ? and tenant_id = ?").params(criterion, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
                throw ApiException.bad("Unknown criterion");
            }
            Object v = e.getValue();
            if (v == null || v.toString().isBlank()) {
                jdbc.sql("delete from loan_rating where application_id = ? and criterion_id = ?").params(id, criterion).update();
                continue;
            }
            int rating;
            try {
                rating = Integer.parseInt(v.toString());
            } catch (NumberFormatException ex) {
                throw ApiException.bad("A rating is a whole number from 1 to 5");
            }
            if (rating < 1 || rating > 5) {
                throw ApiException.bad("A rating is a whole number from 1 to 5");
            }
            jdbc.sql("insert into loan_rating (application_id, criterion_id, tenant_id, rating) values (?, ?, ?, ?) on duplicate key update rating = values(rating)").params(id, criterion, c.tenantId(), rating).update();
        }
    }

    // ---- the criteria each lender rates the five Cs on

    record Criterion(@NotBlank @Pattern(regexp = "CAPACITY|CHARACTER|CONDITIONS|CAPITAL|COLLATERAL") String section, @NotBlank @Size(max = 10) String code, @Size(max = 80) String heading,
                     @NotBlank @Size(max = 500) String question, @Size(max = 700) String strongText, @Size(max = 700) String meetsText, @Size(max = 700) String weakText,
                     @NotNull @PositiveOrZero @Max(100) BigDecimal weight, @Pattern(regexp = "COVERAGE|RETURN|LOAN_TO_CAPITAL|SURPLUS_COVER|SECURITY") String autoRule, Boolean active) {
    }

    @GetMapping("/criteria")
    @PreAuthorize("hasAnyAuthority('LON.CRITERIA.VIEW','LON.APPLICATION.VIEW')")
    PageResult<Map<String, Object>> criteria(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        seedCriteria(jdbc);
        return Listing.inMemory(jdbc.sql("""
                        select id, section, code, heading, question, strong_text strongText, meets_text meetsText, weak_text weakText, weight, auto_rule autoRule, active
                        from loan_criterion where company_id = ? and tenant_id = ?
                        order by field(section, 'CAPACITY', 'CHARACTER', 'CONDITIONS', 'CAPITAL', 'COLLATERAL'), sort_order, id""").params(c.companyId(), c.tenantId()).query().listOfRows(), params,
                r -> r.get("section") + " " + r.get("code") + " " + r.get("question"));
    }

    @PostMapping("/criteria")
    @PreAuthorize("hasAuthority('LON.CRITERIA.CREATE')")
    void addCriterion(@Valid @RequestBody Criterion k) {
        RequestContext c = RequestContext.get();
        seedCriteria(jdbc);
        try {
            jdbc.sql("insert into loan_criterion (tenant_id, company_id, section, code, heading, question, strong_text, meets_text, weak_text, weight, auto_rule, sort_order, active) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 900, ?)")
                    .params(c.tenantId(), c.companyId(), k.section(), k.code().trim(), blank(k.heading()), k.question().trim(), blank(k.strongText()), blank(k.meetsText()), blank(k.weakText()), k.weight(), blank(k.autoRule()), !Boolean.FALSE.equals(k.active())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a criterion with that number in that section");
        }
    }

    @PutMapping("/criteria/{id}")
    @PreAuthorize("hasAuthority('LON.CRITERIA.EDIT')")
    void editCriterion(@PathVariable long id, @Valid @RequestBody Criterion k) {
        RequestContext c = RequestContext.get();
        try {
            if (jdbc.sql("update loan_criterion set section = ?, code = ?, heading = ?, question = ?, strong_text = ?, meets_text = ?, weak_text = ?, weight = ?, auto_rule = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                    .params(k.section(), k.code().trim(), blank(k.heading()), k.question().trim(), blank(k.strongText()), blank(k.meetsText()), blank(k.weakText()), k.weight(), blank(k.autoRule()), !Boolean.FALSE.equals(k.active()), id, c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.notFound();
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("There is already a criterion with that number in that section");
        }
    }

    /** The field officer, or a supervisor, puts their name to the loan officer's work: it cannot be the same person. */
    @PostMapping("/applications/{id}/appraisal/recommend")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    Map<String, Object> recommend(@PathVariable long id, @Valid @RequestBody Recommend r) {
        RequestContext c = RequestContext.get();
        accounts.find(id);
        Map<String, Object> row = jdbc.sql("select prepared_by, weighted_score, decision from loan_appraisal where application_id = ?").param(id).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> ApiException.bad("The loan officer has not done the appraisal yet"));
        if (row.get("weighted_score") == null) {
            throw ApiException.bad("Score the appraisal first");
        }
        if (c.actor().equalsIgnoreCase(String.valueOf(row.get("prepared_by")))) {
            throw ApiException.bad("The recommendation must come from someone other than the loan officer who prepared the appraisal");
        }
        jdbc.sql("update loan_appraisal set recommended_amount = ?, recommended_tenor = ?, recommendation = ?, recommended_by = ?, recommended_on = curdate() where application_id = ?")
                .params(r.amount(), r.tenor(), r.note().trim(), c.actor(), id).update();
        logs.audit("RECOMMEND", "LoanApplication", id, null, r);
        return appraisal(id);
    }

    private Map<String, Object> scoreOf(Map<String, Object> shown, List<Map<String, Object>> weights) {
        BigDecimal total = BigDecimal.ZERO, weightSum = BigDecimal.ZERO;
        boolean complete = true;
        Map<String, String> keys = Map.of("CAPACITY", "sCapacity", "CHARACTER", "sCharacter", "CONDITIONS", "sConditions", "CAPITAL", "sCapital", "COLLATERAL", "sCollateral");
        for (Map<String, Object> w : weights) {
            Object s = shown.get(keys.get((String) w.get("criterion")));
            BigDecimal weight = (BigDecimal) w.get("weight");
            weightSum = weightSum.add(weight);
            if (s == null) {
                complete = false;
            } else {
                total = total.add(new BigDecimal(s.toString()).multiply(weight));
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("complete", complete);
        out.put("score", complete && weightSum.signum() > 0 ? total.divide(weightSum, 2, RoundingMode.HALF_UP) : null);
        RequestContext c = RequestContext.get();
        if (out.get("score") != null) {
            jdbc.sql("select grade, risk, decision from loan_grade where company_id = ? and tenant_id = ? and min_score <= ? order by min_score desc limit 1").params(c.companyId(), c.tenantId(), out.get("score")).query().listOfRows().stream().findFirst()
                    .ifPresent(g -> {
                        out.put("grade", g.get("grade"));
                        out.put("risk", g.get("risk"));
                        out.put("decision", g.get("decision"));
                    });
        }
        return out;
    }

    // ---- the agreement: made, sent, signed

    /** Where each approved loan stands: agreement not sent, awaiting signature, or ready to pay out. */
    @GetMapping("/agreements/stages")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW')")
    Map<Long, String> stages() {
        RequestContext c = RequestContext.get();
        Map<Long, String> out = new LinkedHashMap<>();
        jdbc.sql("select a.id, g.status from loan_application a left join loan_agreement g on g.application_id = a.id where a.company_id = ? and a.tenant_id = ? and a.status = 'APPROVED'").params(c.companyId(), c.tenantId())
                .query((rs, i) -> out.put(rs.getLong(1), rs.getString(2) == null ? "APPROVED_NO_AGREEMENT" : rs.getString(2).equals("SIGNED") ? "READY_TO_PAY" : "AWAITING_SIGNATURE")).list();
        return out;
    }

    @GetMapping("/applications/{id}/agreement")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW')")
    Map<String, Object> agreement(@PathVariable long id) {
        LoanAccountController.Application a = accounts.find(id);
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> g = jdbc.sql("""
                        select number, status, cast(sent_on as char) sentOn, sent_via sentVia, sent_by sentBy, cast(signed_on as char) signedOn, signed_by signedBy, witness, signed_note signedNote, file_id is not null hasCopy
                        from loan_agreement where application_id = ?""").param(id).query().listOfRows().stream().findFirst().orElse(null);
        if (g != null) {
            g = new LinkedHashMap<>(g);
            g.put("hasCopy", ((Number) g.get("hasCopy")).intValue() != 0);
        }
        out.put("agreement", g);
        out.put("required", jdbc.sql("select require_agreement from loan_product where id = ?").param(a.productId()).query(Boolean.class).optional().orElse(false));
        out.put("unverifiedGuarantors", jdbc.sql("select count(*) from loan_guarantor where client_id = ? and not verified").param(a.clientId()).query(Long.class).single());
        out.put("guarantors", jdbc.sql("select count(*) from loan_guarantor where client_id = ?").param(a.clientId()).query(Long.class).single());
        Map<String, Object> channel = jdbc.sql("select a.payout_method_id methodId, m.name method, a.payout_details details from loan_application a left join payment_method m on m.id = a.payout_method_id where a.id = ?").param(id).query().singleRow();
        out.put("payout", channel);
        out.put("stage", stage(a.status(), g, channel));
        return out;
    }

    private static String stage(String status, Map<String, Object> agreement, Map<String, Object> channel) {
        if (!status.equals("APPROVED")) {
            return status;
        }
        if (agreement == null) {
            return "APPROVED_NO_AGREEMENT";
        }
        return "SIGNED".equals(agreement.get("status")) ? "READY_TO_PAY" : "AWAITING_SIGNATURE";
    }

    /** The agreement goes to the client for signing: the loan must be approved, the payout channel chosen, and any guarantors checked. */
    @PostMapping("/applications/{id}/agreement/send")
    @PreAuthorize("hasAuthority('LON.DISBURSE.POST')")
    Map<String, Object> send(@PathVariable long id, @Valid @RequestBody Send s) {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.find(id);
        LoanAccountController.require(a, "APPROVED");
        Map<String, Object> pay = jdbc.sql("select payout_method_id, payout_details from loan_application where id = ?").param(id).query().singleRow();
        if (pay.get("payout_method_id") == null) {
            throw ApiException.bad("Record the channel the client wants to be paid through first");
        }
        long unverified = jdbc.sql("select count(*) from loan_guarantor where client_id = ? and not verified").param(a.clientId()).query(Long.class).single();
        if (unverified > 0) {
            throw ApiException.bad(unverified + " guarantor(s) have not been checked. Check each one (first name, surname, address and phone) before the agreement goes out");
        }
        Map<String, Object> existing = jdbc.sql("select status from loan_agreement where application_id = ?").param(id).query().listOfRows().stream().findFirst().orElse(null);
        if (existing != null && "SIGNED".equals(existing.get("status"))) {
            throw ApiException.bad("The agreement is already signed");
        }
        String via = s.via() == null || s.via().isBlank() ? "In person" : s.via().trim();
        jdbc.sql("""
                        insert into loan_agreement (application_id, tenant_id, company_id, number, status, sent_on, sent_via, sent_by) values (?, ?, ?, ?, 'SENT', curdate(), ?, ?)
                        on duplicate key update status = 'SENT', sent_on = curdate(), sent_via = values(sent_via), sent_by = values(sent_by)""")
                .params(id, c.tenantId(), c.companyId(), "AGR-" + a.number(), via, c.actor()).update();
        if (s.inform()) {
            String phone = jdbc.sql("select phone from loan_client where id = ?").param(a.clientId()).query(String.class).optional().orElse(null);
            if (phone != null && !phone.isBlank()) {
                String name = jdbc.sql("select coalesce(first_name, full_name) from loan_client where id = ?").param(a.clientId()).query(String.class).single();
                sms.later(phone, "Hello " + name + ", your loan " + a.number() + " of " + a.currencyCode() + " " + a.amount().stripTrailingZeros().toPlainString()
                        + " is approved. Your agreement is ready to sign. The money is paid out once it is signed.", "LOAN", "LoanApplication", id, "agreement-" + id + "-" + System.currentTimeMillis());
            }
        }
        logs.audit("AGREEMENT_SENT", "LoanApplication", id, null, s);
        return agreement(id);
    }

    /** The client has signed: a scanned copy may be kept. After this, the money can be paid out. */
    @PostMapping("/applications/{id}/agreement/signed")
    @PreAuthorize("hasAuthority('LON.DISBURSE.POST')")
    Map<String, Object> signed(@PathVariable long id, @RequestParam LocalDate signedOn, @RequestParam @NotBlank @Size(max = 150) String signedBy, @RequestParam(required = false) @Size(max = 150) String witness,
                               @RequestParam(required = false) @Size(max = 300) String note, @RequestParam(required = false) MultipartFile file) throws IOException {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.find(id);
        LoanAccountController.require(a, "APPROVED");
        if (jdbc.sql("select count(*) from loan_agreement where application_id = ?").param(id).query(Long.class).single() == 0) {
            throw ApiException.bad("Send the agreement first");
        }
        if (signedOn.isAfter(LocalDate.now())) {
            throw ApiException.bad("The signing date cannot be in the future");
        }
        Long fileId = null;
        if (file != null && !file.isEmpty()) {
            byte[] content = file.getBytes();
            String type = content.length > 4 && content[0] == '%' && content[1] == 'P' && content[2] == 'D' && content[3] == 'F' ? "pdf"
                    : content.length > 3 && (content[0] & 0xff) == 0xff && (content[1] & 0xff) == 0xd8 ? "jpg" : content.length > 8 && (content[0] & 0xff) == 0x89 && content[1] == 'P' ? "png" : null;
            if (type == null || content.length > 5 * 1024 * 1024) {
                throw ApiException.bad("Upload a PDF, JPG or PNG of up to 5 MB");
            }
            fileId = storage.save("agreement-" + a.number() + "." + type, content, "LOAN_DOCUMENT", "LOAN_AGREEMENT", id).id();
        }
        jdbc.sql("update loan_agreement set status = 'SIGNED', signed_on = ?, signed_by = ?, witness = ?, signed_note = ?, recorded_by = ?, file_id = coalesce(?, file_id) where application_id = ?")
                .params(signedOn, signedBy.trim(), blank(witness), blank(note), c.actor(), fileId, id).update();
        logs.audit("AGREEMENT_SIGNED", "LoanApplication", id, null, Map.of("signedBy", signedBy));
        return agreement(id);
    }

    @GetMapping("/applications/{id}/agreement/signed-copy")
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW')")
    ResponseEntity<byte[]> signedCopy(@PathVariable long id) throws IOException {
        accounts.find(id);
        Long fileId = jdbc.sql("select file_id from loan_agreement where application_id = ?").param(id).query((rs, i) -> rs.getObject(1, Long.class)).list().stream().filter(Objects::nonNull).findFirst().orElseThrow(ApiException::notFound);
        var f = storage.open(fileId);
        try (var in = f.content()) {
            return ResponseEntity.ok().header("Content-Disposition", ContentDisposition.attachment().filename("signed-agreement-" + id, StandardCharsets.UTF_8).build().toString())
                    .header("X-Content-Type-Options", "nosniff").body(in.readAllBytes());
        }
    }

    @GetMapping("/agreement-wording")
    @PreAuthorize("hasAnyAuthority('LON.WORDING.VIEW')")
    Map<String, Object> wording() {
        RequestContext c = RequestContext.get();
        String body = jdbc.sql("select body from loan_agreement_text where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(String.class).optional().orElse(null);
        return Map.of("body", body == null ? LoanAgreementText.DEFAULT : body, "custom", body != null, "placeholders", List.of("agreement_number", "date", "lender", "lender_address", "borrower", "id_number", "address", "phone", "product", "currency", "amount",
                "instalments", "repayment_frequency", "instalment_amount", "first_due", "maturity", "interest_rate", "method", "admin_fee", "insurance", "penalty", "early_charge", "advance_policy", "net_payout", "payout_channel", "payout_details",
                "purpose", "security", "guarantors", "schedule", "signatures"));
    }

    @PutMapping("/agreement-wording")
    @PreAuthorize("hasAuthority('LON.WORDING.EDIT')")
    void saveWording(@Valid @RequestBody Wording w) {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into loan_agreement_text (company_id, tenant_id, body, updated_by, updated_at) values (?, ?, ?, ?, utc_timestamp(6)) on duplicate key update body = values(body), updated_by = values(updated_by), updated_at = values(updated_at)")
                .params(c.companyId(), c.tenantId(), w.body(), c.actor()).update();
        logs.audit("UPDATE", "LoanAgreementText", c.companyId(), null, null);
    }

    @DeleteMapping("/agreement-wording")
    @PreAuthorize("hasAuthority('LON.WORDING.EDIT')")
    void resetWording() {
        RequestContext c = RequestContext.get();
        jdbc.sql("delete from loan_agreement_text where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).update();
    }

    /** The agreement ready to print, with this loan's figures put into the lender's wording. */
    @GetMapping(value = "/applications/{id}/agreement/document", produces = MediaType.TEXT_HTML_VALUE)
    @PreAuthorize("hasAnyAuthority('LON.APPLICATION.VIEW','LON.DISBURSE.VIEW')")
    String document(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        LoanAccountController.Application a = accounts.find(id);
        Map<String, Object> client = jdbc.sql("select full_name, national_id, address, city, phone from loan_client where id = ?").param(a.clientId()).query().singleRow();
        Map<String, Object> loan = jdbc.sql("select insurance_percent, insurance_amount, purpose, payout_method_id, payout_details from loan_application where id = ?").param(id).query().singleRow();
        Map<String, Object> product = jdbc.sql("select advance_policy, early_fee_pct from loan_product where id = ?").param(a.productId()).query().listOfRows().stream().findFirst().orElse(Map.of("advance_policy", "APPLY", "early_fee_pct", BigDecimal.ZERO));
        Map<String, Object> company = jdbc.sql("select name, address from company where id = ?").param(c.companyId()).query().listOfRows().stream().findFirst().orElse(Map.of("name", "The Lender"));
        String channel = jdbc.sql("select name from payment_method where id = ?").param(loan.get("payout_method_id")).query(String.class).optional().orElse("to be agreed");
        List<LoanAccountController.Row> rows = accounts.rows(id);
        BigDecimal repayable = rows.stream().map(r -> r.principal().add(r.interest())).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal instalment = a.instalments() > 0 ? repayable.divide(BigDecimal.valueOf(a.instalments()), 2, RoundingMode.HALF_UP) : BigDecimal.ZERO;
        String last = rows.isEmpty() ? "" : rows.getLast().due().toString();
        BigDecimal net = a.amount().subtract(a.feeAmount()).subtract((BigDecimal) loan.get("insurance_amount"));
        String currency = a.currencyCode();
        boolean hold = "HOLD".equals(product.get("advance_policy"));
        BigDecimal early = (BigDecimal) product.get("early_fee_pct");
        Map<String, String> v = new LinkedHashMap<>();
        v.put("agreement_number", "AGR-" + a.number());
        v.put("date", LocalDate.now().toString());
        v.put("lender", String.valueOf(company.get("name")));
        v.put("lender_address", company.get("address") == null ? String.valueOf(company.get("name")) : String.valueOf(company.get("address")));
        v.put("borrower", String.valueOf(client.get("full_name")));
        v.put("id_number", orDash(client.get("national_id")));
        v.put("address", orDash(String.join(", ", List.of(orEmpty(client.get("address")), orEmpty(client.get("city"))).stream().filter(x -> !x.isBlank()).toList())));
        v.put("phone", orDash(client.get("phone")));
        v.put("product", a.product());
        v.put("currency", currency);
        v.put("amount", money(a.amount()));
        v.put("instalments", String.valueOf(a.instalments()));
        v.put("repayment_frequency", a.repaymentFrequency().toLowerCase(Locale.ROOT).replace('_', ' '));
        v.put("instalment_amount", money(instalment));
        v.put("first_due", a.firstDueDate());
        v.put("maturity", last);
        v.put("interest_rate", a.interestRate().stripTrailingZeros().toPlainString() + "% " + a.rateFrequency().toLowerCase(Locale.ROOT).replace('_', ' '));
        v.put("method", a.method().equals("FLAT") ? "on the amount borrowed (flat)" : "on the balance still owing (reducing balance)");
        v.put("admin_fee", a.feeAmount().signum() == 0 ? "none" : (a.feeType().equals("PERCENT") ? a.feeValue().stripTrailingZeros().toPlainString() + "% of the loan, " : "") + currency + " " + money(a.feeAmount()));
        BigDecimal insurance = (BigDecimal) loan.get("insurance_amount");
        v.put("insurance", insurance.signum() == 0 ? "none" : ((BigDecimal) loan.get("insurance_percent")).stripTrailingZeros().toPlainString() + "% of the loan, " + currency + " " + money(insurance));
        v.put("penalty", a.penaltyRate().signum() == 0 ? "none" : a.penaltyType().equals("FIXED") ? currency + " " + money(a.penaltyRate()) + " " + a.penaltyFrequency().toLowerCase(Locale.ROOT).replace('_', ' ')
                : a.penaltyRate().stripTrailingZeros().toPlainString() + "% of the overdue amount, " + a.penaltyFrequency().toLowerCase(Locale.ROOT).replace('_', ' ') + (a.graceDays() > 0 ? ", after " + a.graceDays() + " days of grace" : ""));
        v.put("early_charge", hold && early.signum() > 0 ? "A charge of " + early.stripTrailingZeros().toPlainString() + "% is made on the part of a payment ahead of time that is more than the next instalment, because paying early breaks the repayment plan."
                : "No charge is made for paying ahead of time.");
        v.put("advance_policy", hold ? "Money paid before it is due is kept by the Lender in a separate account and is applied to the loan on the dates the instalments fall due, so the Borrower keeps paying according to the Schedule. The loan is not shortened and interest is not reduced."
                : "A payment bigger than what is due reduces the loan at once. Interest is charged only on what is still owing.");
        v.put("net_payout", money(net));
        v.put("payout_channel", channel);
        v.put("payout_details", orDash(loan.get("payout_details")));
        v.put("purpose", orDash(loan.get("purpose") == null ? a.purpose() : loan.get("purpose")));
        StringBuilder security = new StringBuilder("<ul>");
        for (Map<String, Object> i : jdbc.sql("select c.collateral_type t, c.description d, c.reference r, c.value v, c.currency_code cur, c.owner_name o from loan_pledge p join loan_collateral c on c.id = p.collateral_id where p.application_id = ?").param(id).query().listOfRows()) {
            security.append("<li>").append(esc(String.valueOf(i.get("t")))).append(": ").append(esc(String.valueOf(i.get("d")))).append(i.get("r") == null ? "" : " (" + esc(String.valueOf(i.get("r"))) + ")")
                    .append(", valued at ").append(esc(String.valueOf(i.get("cur")))).append(' ').append(money((BigDecimal) i.get("v"))).append(i.get("o") == null ? "" : ", owned by " + esc(String.valueOf(i.get("o")))).append("</li>");
        }
        v.put("security", security.length() == 4 ? "<p>No security is pledged.</p>" : security.append("</ul>").toString());
        StringBuilder guarantors = new StringBuilder("<ul>");
        for (Map<String, Object> g : jdbc.sql("select concat_ws(' ', first_name, surname) n, national_id i, phone p, address a from loan_guarantor where client_id = ?").param(a.clientId()).query().listOfRows()) {
            guarantors.append("<li>").append(esc(String.valueOf(g.get("n")))).append(", ID ").append(esc(orDash(g.get("i")))).append(", phone ").append(esc(orDash(g.get("p")))).append(", ").append(esc(orDash(g.get("a")))).append("</li>");
        }
        v.put("guarantors", guarantors.length() == 4 ? "<p>No guarantor.</p>" : guarantors.append("</ul>").toString());
        StringBuilder schedule = new StringBuilder("<table><tr><th>No.</th><th>Due</th><th class=n>Capital</th><th class=n>Interest</th><th class=n>Instalment</th></tr>");
        for (LoanAccountController.Row r : rows) {
            schedule.append("<tr><td>").append(r.no()).append("</td><td>").append(r.due()).append("</td><td class=n>").append(money(r.principal())).append("</td><td class=n>").append(money(r.interest()))
                    .append("</td><td class=n>").append(money(r.principal().add(r.interest()))).append("</td></tr>");
        }
        v.put("schedule", schedule.append("<tr><th colspan=2>Total</th><th class=n>").append(money(rows.stream().map(LoanAccountController.Row::principal).reduce(BigDecimal.ZERO, BigDecimal::add))).append("</th><th class=n>")
                .append(money(rows.stream().map(LoanAccountController.Row::interest).reduce(BigDecimal.ZERO, BigDecimal::add))).append("</th><th class=n>").append(money(repayable)).append("</th></tr></table>").toString());
        StringBuilder sign = new StringBuilder("<table class=sign>");
        sign.append("<tr><td>Borrower: ").append(esc(String.valueOf(client.get("full_name")))).append("</td><td>Signature ______________________</td><td>Right thumbprint</td><td>Date ____________</td></tr>");
        for (Map<String, Object> g : jdbc.sql("select concat_ws(' ', first_name, surname) n from loan_guarantor where client_id = ?").param(a.clientId()).query().listOfRows()) {
            sign.append("<tr><td>Guarantor: ").append(esc(String.valueOf(g.get("n")))).append("</td><td>Signature ______________________</td><td></td><td>Date ____________</td></tr>");
        }
        sign.append("<tr><td>Witness</td><td>Name and signature ______________________</td><td></td><td>Date ____________</td></tr>");
        sign.append("<tr><td>For the Lender: ").append(esc(String.valueOf(company.get("name")))).append("</td><td>Name and signature ______________________</td><td></td><td>Date ____________</td></tr></table>");
        v.put("signatures", sign.toString());
        String body = jdbc.sql("select body from loan_agreement_text where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(String.class).optional().orElse(LoanAgreementText.DEFAULT);
        return page(esc(String.valueOf(company.get("name"))) + " loan agreement " + esc(a.number()), render(body, v));
    }

    private static final Set<String> HTML_PARTS = Set.of("security", "guarantors", "schedule", "signatures");

    /** Plain wording to HTML: "# " is the title, "## " a heading, blank lines separate paragraphs, and the double-bracket names are filled in. */
    private static String render(String body, Map<String, String> v) {
        StringBuilder out = new StringBuilder();
        for (String block : body.replace("\r", "").split("\n\\s*\n")) {
            String b = block.strip();
            if (b.isEmpty()) {
                continue;
            }
            if (b.matches("\\{\\{(security|guarantors|schedule|signatures)}}")) {
                out.append(v.get(b.substring(2, b.length() - 2)));
                continue;
            }
            String text = b;
            for (Map.Entry<String, String> e : v.entrySet()) {
                if (!HTML_PARTS.contains(e.getKey())) {
                    text = text.replace("{{" + e.getKey() + "}}", e.getValue());
                }
            }
            if (text.startsWith("## ")) {
                out.append("<h2>").append(esc(text.substring(3))).append("</h2>");
            } else if (text.startsWith("# ")) {
                out.append("<h1>").append(esc(text.substring(2))).append("</h1>");
            } else {
                out.append("<p>").append(esc(text).replace("\n", "<br>")).append("</p>");
            }
        }
        return out.toString();
    }

    private static String page(String title, String content) {
        return "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + title + "</title><style>body{font:13px/1.55 'Segoe UI',Arial,sans-serif;color:#111;margin:28px auto;max-width:800px;padding:0 16px}"
                + "h1{font-size:21px;text-align:center;margin:0 0 14px}h2{font-size:15px;margin:20px 0 4px;border-bottom:1px solid #ccc;padding-bottom:2px}p{margin:6px 0;text-align:justify}table{width:100%;border-collapse:collapse;margin:8px 0}"
                + "td,th{border:1px solid #bbb;padding:4px 7px;text-align:left}th{background:#f1f3f9}.n{text-align:right}.sign td{height:44px;vertical-align:bottom}@media print{button{display:none}h2{page-break-after:avoid}}</style></head><body>"
                + "<button onclick=\"print()\" style=\"float:right;padding:8px 14px\">Print or save as PDF</button>" + content + "</body></html>";
    }

    // ---- helpers

    private static BigDecimal num(Map<String, Object> m, String key) {
        Object v = m.get(key);
        return v == null ? BigDecimal.ZERO : new BigDecimal(v.toString());
    }

    private static BigDecimal decimal(Object v, String name, boolean score) {
        BigDecimal d;
        try {
            d = new BigDecimal(v.toString().replace(",", "").trim());
        } catch (NumberFormatException e) {
            throw ApiException.bad("\"" + v + "\" is not a number");
        }
        if (d.signum() < 0 || score && d.compareTo(HUNDRED) > 0) {
            throw ApiException.bad(score ? "A score is between 0 and 100" : "Amounts cannot be negative");
        }
        return d.setScale(4, RoundingMode.HALF_UP);
    }

    private static String camel(String s) {
        StringBuilder out = new StringBuilder();
        boolean up = false;
        for (char ch : s.toCharArray()) {
            if (ch == '_') {
                up = true;
            } else {
                out.append(up ? Character.toUpperCase(ch) : ch);
                up = false;
            }
        }
        return out.toString();
    }

    private static String money(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }

    private static String esc(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    private static String orDash(Object v) {
        return v == null || v.toString().isBlank() ? "-" : v.toString();
    }

    private static String orEmpty(Object v) {
        return v == null ? "" : v.toString();
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
