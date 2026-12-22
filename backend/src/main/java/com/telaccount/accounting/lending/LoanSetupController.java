package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Loan products, and which days are not working days. */
@RestController
@RequestMapping("/api/lending")
@Transactional
class LoanSetupController {
    /** Flat, so the same shape serves the generic list screen and the application form. */
    record Product(long id, String name, String currencyCode, BigDecimal minAmount, BigDecimal maxAmount, String feeType,
                   BigDecimal feeValue, BigDecimal interestRate, String rateFrequency, String method, String repaymentFrequency,
                   int instalments, String penaltyType, BigDecimal penaltyRate, String penaltyBase, String penaltyFrequency,
                   int graceDays, boolean active, BigDecimal insurancePercent, BigDecimal minCoverPct, String advancePolicy, BigDecimal earlyFeePct, boolean requireAgreement, boolean requireCreditReview, int reminderDays, boolean requireBureauCheck, int maxOtherLoans) {
    }

    record ProductRequest(@NotBlank @Size(max = 100) String name, @NotBlank String currencyCode, @PositiveOrZero BigDecimal minAmount,
                          @PositiveOrZero BigDecimal maxAmount, String feeType, BigDecimal feeValue, BigDecimal interestRate,
                          String rateFrequency, String method, String repaymentFrequency, Integer instalments, String penaltyType,
                          BigDecimal penaltyRate, String penaltyBase, String penaltyFrequency, Integer graceDays, Boolean active,
                          @PositiveOrZero @Max(100) BigDecimal insurancePercent, @PositiveOrZero @Max(1000) BigDecimal minCoverPct, @Pattern(regexp = "APPLY|HOLD") String advancePolicy,
                          @PositiveOrZero @Max(100) BigDecimal earlyFeePct, Boolean requireAgreement, Boolean requireCreditReview, @Min(0) @Max(60) Integer reminderDays, Boolean requireBureauCheck, @Min(0) @Max(50) Integer maxOtherLoans) {
        Terms terms() {
            return new Terms(feeType, feeValue, interestRate, rateFrequency, method, repaymentFrequency, instalments, penaltyType,
                    penaltyRate, penaltyBase, penaltyFrequency, graceDays);
        }
    }

    record Calendar(boolean saturdayWorking, boolean sundayWorking) {
    }

    record Holiday(@NotNull LocalDate date, @NotBlank @Size(max = 100) String name) {
    }

    private final JdbcClient jdbc;
    private final jakarta.validation.Validator validator;
    private final Lending lending;
    private final LogService logs;

    LoanSetupController(JdbcClient jdbc, jakarta.validation.Validator validator, Lending lending, LogService logs) {
        this.jdbc = jdbc;
        this.validator = validator;
        this.lending = lending;
        this.logs = logs;
    }

    @GetMapping("/products")
    @PreAuthorize("hasAnyAuthority('LON.PRODUCT.VIEW','LON.APPLICATION.VIEW')")
    public PageResult<Product> products(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Product> rows = jdbc.sql("""
                        select id, name, currency_code, min_amount, max_amount, fee_type, fee_value, interest_rate, rate_frequency, method,
                               repayment_frequency, instalments, penalty_type, penalty_rate, penalty_base, penalty_frequency, grace_days, active, insurance_percent, min_cover_pct, advance_policy, early_fee_pct, require_agreement, require_credit_review, reminder_days, require_bureau_check, max_other_loans
                        from loan_product where company_id = ? and tenant_id = ? order by name""")
                .params(c.companyId(), c.tenantId()).query(Product.class).list();
        return Listing.inMemory(rows, params, Product::name);
    }

    @PostMapping("/products")
    @PreAuthorize("hasAuthority('LON.PRODUCT.CREATE')")
    public void create(@Valid @RequestBody ProductRequest r) {
        save(null, r);
    }

    @PutMapping("/products/{id}")
    @PreAuthorize("hasAuthority('LON.PRODUCT.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody ProductRequest r) {
        save(id, r);
    }

    private void save(Long id, ProductRequest r) {
        RequestContext c = RequestContext.get();
        Terms t = r.terms();
        var problems = validator.validate(t);
        if (!problems.isEmpty()) {
            var first = problems.iterator().next();
            throw ApiException.bad(first.getPropertyPath() + " " + first.getMessage());
        }
        if (r.minAmount() != null && r.maxAmount() != null && r.minAmount().compareTo(r.maxAmount()) > 0) {
            throw ApiException.bad("The smallest amount is above the largest");
        }
        List<Object> values = new ArrayList<>(Arrays.asList(r.name(), r.currencyCode(), r.minAmount(), r.maxAmount(), t.feeType(), t.feeValue(),
                t.interestRate(), t.rateFrequency(), t.method(), t.repaymentFrequency(), t.instalments(), t.penaltyType(), t.penaltyRate(),
                t.penaltyBase(), t.penaltyFrequency(), t.graceDays(), !Boolean.FALSE.equals(r.active()), r.insurancePercent() == null ? BigDecimal.ZERO : r.insurancePercent(),
                r.minCoverPct() == null ? BigDecimal.ZERO : r.minCoverPct(), r.advancePolicy() == null ? "APPLY" : r.advancePolicy(), r.earlyFeePct() == null ? BigDecimal.ZERO : r.earlyFeePct(), Boolean.TRUE.equals(r.requireAgreement()), Boolean.TRUE.equals(r.requireCreditReview()), r.reminderDays() == null ? 3 : r.reminderDays(), Boolean.TRUE.equals(r.requireBureauCheck()), r.maxOtherLoans() == null ? 0 : r.maxOtherLoans()));
        try {
            if (id == null) {
                values.add(c.tenantId());
                values.add(c.companyId());
                jdbc.sql("""
                                insert into loan_product (name, currency_code, min_amount, max_amount, fee_type, fee_value, interest_rate,
                                  rate_frequency, method, repayment_frequency, instalments, penalty_type, penalty_rate, penalty_base,
                                  penalty_frequency, grace_days, active, insurance_percent, min_cover_pct, advance_policy, early_fee_pct, require_agreement, require_credit_review, reminder_days, require_bureau_check, max_other_loans, tenant_id, company_id)
                                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""").params(values).update();
            } else {
                values.add(id);
                values.add(c.companyId());
                values.add(c.tenantId());
                if (jdbc.sql("""
                                update loan_product set name = ?, currency_code = ?, min_amount = ?, max_amount = ?, fee_type = ?, fee_value = ?,
                                  interest_rate = ?, rate_frequency = ?, method = ?, repayment_frequency = ?, instalments = ?, penalty_type = ?,
                                  penalty_rate = ?, penalty_base = ?, penalty_frequency = ?, grace_days = ?, active = ?, insurance_percent = ?,
                                  min_cover_pct = ?, advance_policy = ?, early_fee_pct = ?, require_agreement = ?, require_credit_review = ?, reminder_days = ?, require_bureau_check = ?, max_other_loans = ?
                                where id = ? and company_id = ? and tenant_id = ?""").params(values).update() == 0) {
                    throw ApiException.notFound();
                }
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("A product with that name already exists");
        }
        logs.audit(id == null ? "CREATE" : "UPDATE", "LoanProduct", r.name(), null, r);
    }

    @GetMapping("/calendar")
    @PreAuthorize("hasAuthority('LON.CALENDAR.VIEW')")
    public Map<String, Object> calendar() {
        RequestContext c = RequestContext.get();
        LoanMath.Calendar calendar = lending.calendar();
        return Map.of("saturdayWorking", calendar.saturdayWorking(), "sundayWorking", calendar.sundayWorking(),
                "holidays", jdbc.sql("select id, cast(holiday as char) date, name from loan_holiday where company_id = ? and tenant_id = ? order by holiday")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PutMapping("/calendar")
    @PreAuthorize("hasAuthority('LON.CALENDAR.EDIT')")
    public void weekend(@RequestBody Calendar body) {
        RequestContext c = RequestContext.get();
        jdbc.sql("replace into loan_calendar (company_id, tenant_id, saturday_working, sunday_working) values (?, ?, ?, ?)")
                .params(c.companyId(), c.tenantId(), body.saturdayWorking(), body.sundayWorking()).update();
        logs.audit("UPDATE", "LoanCalendar", c.companyId(), null, body);
    }

    @PostMapping("/holidays")
    @PreAuthorize("hasAuthority('LON.CALENDAR.EDIT')")
    public void addHoliday(@Valid @RequestBody Holiday h) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into loan_holiday (tenant_id, company_id, holiday, name) values (?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), h.date(), h.name()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That date is already a holiday");
        }
    }

    /** Zimbabwe's public holidays for a year, as a list to look over before importing. */
    @GetMapping("/holidays/standard")
    @PreAuthorize("hasAnyAuthority('LON.CALENDAR.VIEW','LON.CALENDAR.EDIT')")
    public List<Map<String, Object>> standardHolidays(@RequestParam int year) {
        if (year < 2000 || year > 2100) {
            throw ApiException.bad("Choose a year between 2000 and 2100");
        }
        RequestContext c = RequestContext.get();
        Set<LocalDate> have = new HashSet<>(jdbc.sql("select holiday from loan_holiday where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(LocalDate.class).list());
        List<Map<String, Object>> out = new ArrayList<>();
        for (ZimbabweHolidays.Day d : ZimbabweHolidays.forYear(year)) {
            out.add(Map.of("date", d.date().toString(), "name", d.name(), "weekday", d.date().getDayOfWeek().toString(), "have", have.contains(d.date())));
        }
        return out;
    }

    record Import(@NotNull @Size(min = 1, max = 5) List<@Min(2000) @Max(2100) Integer> years) {
    }

    /** Adds the standard holidays for the years chosen. Dates already entered are left as they are, so importing twice does no harm. */
    @PostMapping("/holidays/import")
    @PreAuthorize("hasAuthority('LON.CALENDAR.EDIT')")
    public Map<String, Object> importHolidays(@Valid @RequestBody Import body) {
        RequestContext c = RequestContext.get();
        int added = 0, skipped = 0;
        for (int year : new TreeSet<>(body.years())) {
            for (ZimbabweHolidays.Day d : ZimbabweHolidays.forYear(year)) {
                int n = jdbc.sql("insert ignore into loan_holiday (tenant_id, company_id, holiday, name) values (?, ?, ?, ?)")
                        .params(c.tenantId(), c.companyId(), d.date(), d.name()).update();
                if (n > 0) {
                    added++;
                } else {
                    skipped++;
                }
            }
        }
        logs.audit("IMPORT", "LoanHoliday", c.companyId(), null, body);
        return Map.of("added", added, "skipped", skipped);
    }

    @DeleteMapping("/holidays/{id}")
    @PreAuthorize("hasAuthority('LON.CALENDAR.EDIT')")
    public void removeHoliday(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        jdbc.sql("delete from loan_holiday where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).update();
    }
}
