package com.telaccount.accounting.payroll;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * PAYE processing, one employee and one month at a time: each month's figures are saved as a PAYE record that the
 * monthly summary, the yearly summary and the payslip are read from.
 */
@RestController
@RequestMapping("/api/payroll/paye")
@Transactional
class PayeController {
    private static final BigDecimal ZERO = BigDecimal.ZERO;

    record SettingRequest(@NotBlank String currencyCode, @NotNull @PositiveOrZero BigDecimal bonusExempt,
                          @NotNull @PositiveOrZero @Max(100) BigDecimal airtimePct, @NotNull @PositiveOrZero @Max(100) BigDecimal furniturePct,
                          @NotNull @PositiveOrZero @Max(100) BigDecimal loanRatePct, @NotNull @PositiveOrZero BigDecimal deductionCap,
                          @NotNull @PositiveOrZero BigDecimal creditElderly, @NotNull @PositiveOrZero BigDecimal creditBlind,
                          @NotNull @PositiveOrZero BigDecimal creditPhysical, @NotNull @PositiveOrZero BigDecimal creditMental,
                          boolean confirmed) {
    }

    record VehicleRate(@NotNull @PositiveOrZero Integer engineFrom, @NotNull @PositiveOrZero BigDecimal benefit) {
    }

    record VehicleRequest(@NotBlank String currencyCode, @Size(max = 30) List<@Valid VehicleRate> rates) {
    }

    record LiborRate(@NotNull @Min(1) @Max(24) Integer termMonths, @NotNull @PositiveOrZero @Max(100) BigDecimal ratePct) {
    }

    /** Everything that can change a month's PAYE. A blank amount counts as nothing. */
    record Form(Long employeeId, @NotNull LocalDate payDate, @NotBlank String currencyCode,
                BigDecimal salary, BigDecimal bonus, BigDecimal accommodation, Integer vehicleEngine, BigDecimal furniture,
                BigDecimal schoolFees, BigDecimal loan, @Size(max = 20) String loanPurpose, BigDecimal loanInterestPct, Integer loanPeriod,
                Integer loanDays, BigDecimal passage, BigDecimal leavePay, BigDecimal overtime, BigDecimal airtime, BigDecimal otherBenefit,
                BigDecimal pension, BigDecimal arrears, BigDecimal retirementAnnuity, BigDecimal professionalSubs,
                BigDecimal tradeAssociations, BigDecimal employmentCouncil, Boolean nssaApplies,
                Boolean elderly, Boolean blind, Boolean physical, Boolean mental,
                BigDecimal medicalExpenses, BigDecimal invalidAppliances, BigDecimal medicalAid,
                BigDecimal usdProportion, BigDecimal interbankRate) {
    }

    record Generate(@NotNull LocalDate payDate, @NotBlank String currencyCode) {
    }

    private final JdbcClient jdbc;
    private final PostingService posting;
    private final LogService logs;

    PayeController(JdbcClient jdbc, PostingService posting, LogService logs) {
        this.jdbc = jdbc;
        this.posting = posting;
        this.logs = logs;
    }

    // ---- set-up

    @GetMapping("/setup")
    @PreAuthorize("hasAnyAuthority('PAY.PAYE.VIEW','PAY.SETUP.VIEW')")
    public Map<String, Object> setup() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "settings", camel(jdbc.sql("""
                                select currency_code, bonus_exempt, airtime_pct, furniture_pct, loan_rate_pct, deduction_cap, credit_elderly,
                                       credit_blind, credit_physical, credit_mental, confirmed_by from paye_setting
                                where company_id = ? and tenant_id = ? order by currency_code""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows()),
                "vehicleRates", camel(jdbc.sql("select currency_code, engine_from, benefit from paye_vehicle_rate where company_id = ? and tenant_id = ? order by currency_code, engine_from")
                        .params(c.companyId(), c.tenantId()).query().listOfRows()),
                "liborRates", camel(jdbc.sql("select term_months, rate_pct from paye_libor_rate where company_id = ? and tenant_id = ? order by term_months")
                        .params(c.companyId(), c.tenantId()).query().listOfRows()),
                "taxTables", jdbc.sql("select currency_code currencyCode, aids_levy aidsLevy, (confirmed_by is not null) confirmed from payroll_table where company_id = ? and tenant_id = ?")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "employees", jdbc.sql("""
                                select id, code, full_name fullName, job_title jobTitle, currency_code currencyCode, basic_salary basicSalary
                                from employee where company_id = ? and tenant_id = ? and (end_date is null or end_date >= curdate()) order by full_name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    /** Saving without the confirmation tick leaves the rates unusable until someone has checked them. */
    @PutMapping("/settings")
    @PreAuthorize("hasAuthority('PAY.SETUP.EDIT')")
    public void settings(@Valid @RequestBody SettingRequest r) {
        RequestContext c = RequestContext.get();
        jdbc.sql("""
                        replace into paye_setting (tenant_id, company_id, currency_code, bonus_exempt, airtime_pct, furniture_pct, loan_rate_pct,
                          deduction_cap, credit_elderly, credit_blind, credit_physical, credit_mental, confirmed_by, confirmed_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, if(? is null, null, utc_timestamp(6)))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.currencyCode(), r.bonusExempt(), r.airtimePct(), r.furniturePct(),
                        r.loanRatePct(), r.deductionCap(), r.creditElderly(), r.creditBlind(), r.creditPhysical(), r.creditMental(),
                        r.confirmed() ? c.actor() : null, r.confirmed() ? c.actor() : null))
                .update();
        logs.audit("SAVE", "PayeSetting", r.currencyCode(), null, r);
    }

    @PutMapping("/vehicle-rates")
    @PreAuthorize("hasAuthority('PAY.SETUP.EDIT')")
    public void vehicleRates(@Valid @RequestBody VehicleRequest r) {
        RequestContext c = RequestContext.get();
        jdbc.sql("delete from paye_vehicle_rate where company_id = ? and tenant_id = ? and currency_code = ?")
                .params(c.companyId(), c.tenantId(), r.currencyCode()).update();
        for (VehicleRate v : r.rates() == null ? List.<VehicleRate>of() : r.rates()) {
            jdbc.sql("replace into paye_vehicle_rate (tenant_id, company_id, currency_code, engine_from, benefit) values (?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), r.currencyCode(), v.engineFrom(), v.benefit()).update();
        }
        logs.audit("SAVE", "PayeVehicleRates", r.currencyCode(), null, r);
    }

    @PutMapping("/libor")
    @PreAuthorize("hasAuthority('PAY.SETUP.EDIT')")
    public void libor(@Valid @RequestBody List<@Valid LiborRate> rates) {
        RequestContext c = RequestContext.get();
        jdbc.sql("delete from paye_libor_rate where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).update();
        for (LiborRate l : rates) {
            jdbc.sql("replace into paye_libor_rate (tenant_id, company_id, term_months, rate_pct) values (?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), l.termMonths(), l.ratePct()).update();
        }
        logs.audit("SAVE", "PayeLiborRates", "all", null, rates);
    }

    // ---- working a month out

    /** Works the figures out without saving, so the screen can show them as the person types. */
    @PostMapping("/calculate")
    @PreAuthorize("hasAuthority('PAY.PAYE.VIEW')")
    public Map<String, Object> calculate(@Valid @RequestBody Form f) {
        PayeMath.Result r = work(f);
        return result(r);
    }

    @PostMapping("/records")
    @PreAuthorize("hasAuthority('PAY.PAYE.CREATE')")
    public Map<String, Object> save(@Valid @RequestBody Form f) {
        if (f.employeeId() == null) {
            throw ApiException.bad("Choose the employee");
        }
        long id = store(f);
        logs.audit("SAVE", "PayeRecord", id, null, Map.of("employee", f.employeeId(), "period", YearMonth.from(f.payDate()).toString()));
        return Map.of("id", id);
    }

    /** Carries last month's figures into a new month: pay is taken from the employee's current salary and bonuses are not repeated. */
    @PostMapping("/generate")
    @PreAuthorize("hasAuthority('PAY.PAYE.CREATE')")
    public Map<String, Object> generate(@Valid @RequestBody Generate g) {
        RequestContext c = RequestContext.get();
        String period = YearMonth.from(g.payDate()).toString();
        String last = jdbc.sql("select max(period) from paye_record where company_id = ? and tenant_id = ? and period < ?")
                .params(c.companyId(), c.tenantId(), period).query(String.class).list().getFirst();
        if (last == null) {
            throw ApiException.bad("There is no earlier month to carry forward. Process the first month by hand.");
        }
        List<Map<String, Object>> rows = jdbc.sql("""
                        select r.*, e.basic_salary current_salary from paye_record r join employee e on e.id = r.employee_id
                        where r.company_id = ? and r.tenant_id = ? and r.period = ? and r.currency_code = ?
                          and (e.end_date is null or e.end_date >= ?)
                          and not exists (select 1 from paye_record n where n.employee_id = r.employee_id and n.period = ?)""")
                .params(c.companyId(), c.tenantId(), last, g.currencyCode(), g.payDate().withDayOfMonth(1), period).query().listOfRows();
        int created = 0;
        for (Map<String, Object> m : rows) {
            store(new Form(((Number) m.get("employee_id")).longValue(), g.payDate(), g.currencyCode(), dec(m.get("current_salary")), ZERO,
                    dec(m.get("accommodation")), ((Number) m.get("vehicle_engine")).intValue(), dec(m.get("furniture")), dec(m.get("school_fees")),
                    dec(m.get("loan")), (String) m.get("loan_purpose"), dec(m.get("loan_interest_pct")), ((Number) m.get("loan_period")).intValue(),
                    ((Number) m.get("loan_days")).intValue(), dec(m.get("passage")), dec(m.get("leave_pay")), dec(m.get("overtime")),
                    dec(m.get("airtime")), dec(m.get("other_benefit")), dec(m.get("pension")), dec(m.get("arrears_contribution")),
                    dec(m.get("retirement_annuity")), dec(m.get("professional_subs")), dec(m.get("trade_associations")),
                    dec(m.get("employment_council")), flag(m.get("nssa_applies")), flag(m.get("elderly")), flag(m.get("blind")),
                    flag(m.get("physical")), flag(m.get("mental")), dec(m.get("medical_expenses")), dec(m.get("invalid_appliances")),
                    dec(m.get("medical_aid")), dec(m.get("usd_proportion")), dec(m.get("interbank_rate"))));
            created++;
        }
        logs.audit("GENERATE", "PayeRecord", period, null, Map.of("from", last, "created", created));
        return Map.of("created", created, "from", last, "period", period);
    }

    // ---- reading it back

    @GetMapping("/periods")
    @PreAuthorize("hasAuthority('PAY.PAYE.VIEW')")
    public List<Map<String, Object>> periods() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select period, count(*) employees, sum(gross_income) gross, sum(total_tax) tax from paye_record
                        where company_id = ? and tenant_id = ? group by period order by period desc""")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    /** One month (period=2026-05) as a list, or a whole year (year=2026) with each employee's twelve months added up. */
    @GetMapping("/report")
    @PreAuthorize("hasAuthority('PAY.PAYE.VIEW')")
    public Map<String, Object> report(@RequestParam(required = false) String period, @RequestParam(required = false) Integer year) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows;
        if (period != null) {
            rows = jdbc.sql("""
                            select r.id, r.employee_id, e.code employee_code, e.full_name employee_name, e.job_title, e.national_id, r.period, r.currency_code,
                                   r.gross_income, r.deductions, r.nssa_amount, r.taxable_income, r.income_tax, r.credits, r.aids_levy, r.total_tax,
                                   r.usd_proportion, r.interbank_rate, r.pay_date, r.bracket
                            from paye_record r join employee e on e.id = r.employee_id
                            where r.company_id = ? and r.tenant_id = ? and r.period = ? order by e.full_name""")
                    .params(c.companyId(), c.tenantId(), period).query().listOfRows();
        } else if (year != null) {
            rows = jdbc.sql("""
                            select r.employee_id, e.code employee_code, e.full_name employee_name, e.job_title, e.national_id, r.currency_code,
                                   count(*) months, sum(r.gross_income) gross_income, sum(r.deductions) deductions, sum(r.nssa_amount) nssa_amount,
                                   sum(r.taxable_income) taxable_income, sum(r.income_tax) income_tax, sum(r.credits) credits,
                                   sum(r.aids_levy) aids_levy, sum(r.total_tax) total_tax
                            from paye_record r join employee e on e.id = r.employee_id
                            where r.company_id = ? and r.tenant_id = ? and r.period like ? group by r.employee_id, e.code, e.full_name, e.job_title,
                              e.national_id, r.currency_code order by e.full_name""")
                    .params(c.companyId(), c.tenantId(), year + "-%").query().listOfRows();
        } else {
            throw ApiException.bad("Choose a month or a year");
        }
        Map<String, BigDecimal> totals = new LinkedHashMap<>();
        for (String k : List.of("gross_income", "deductions", "nssa_amount", "taxable_income", "income_tax", "credits", "aids_levy", "total_tax")) {
            BigDecimal t = ZERO;
            for (Map<String, Object> r : rows) {
                t = t.add(dec(r.get(k)));
            }
            totals.put(camelKey(k), t);
        }
        return Map.of("rows", camel(rows), "totals", totals);
    }

    @GetMapping("/records/{id}")
    @PreAuthorize("hasAuthority('PAY.PAYE.VIEW')")
    public Map<String, Object> one(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select r.*, e.code employee_code, e.full_name employee_name, e.job_title, e.national_id, e.nssa_number
                        from paye_record r join employee e on e.id = r.employee_id
                        where r.id = ? and r.company_id = ? and r.tenant_id = ?""")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows();
        if (rows.isEmpty()) {
            throw ApiException.notFound();
        }
        Map<String, Object> out = camel(rows).getFirst();
        out.put("companyName", jdbc.sql("select name from company where id = ?").param(c.companyId()).query(String.class).list().getFirst());
        return out;
    }

    /** The saved figures for one employee and month, for filling the form again. */
    @GetMapping("/employee/{employeeId}")
    @PreAuthorize("hasAuthority('PAY.PAYE.VIEW')")
    public Object latest(@PathVariable long employeeId, @RequestParam(required = false) String period) {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> rows = jdbc.sql("""
                        select r.* from paye_record r where r.employee_id = ? and r.company_id = ? and r.tenant_id = ?
                          and (? is null or r.period = ?) order by r.period desc limit 1""")
                .params(employeeId, c.companyId(), c.tenantId(), period, period).query().listOfRows();
        return rows.isEmpty() ? Map.of() : camel(rows).getFirst();
    }

    @DeleteMapping("/records/{id}")
    @PreAuthorize("hasAuthority('PAY.PAYE.DELETE')")
    public void delete(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("delete from paye_record where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.notFound();
        }
        logs.audit("DELETE", "PayeRecord", id, null, null);
    }

    // ---- helpers

    private PayeMath.Result work(Form f) {
        RequestContext c = RequestContext.get();
        String cur = f.currencyCode();
        List<Map<String, Object>> t = jdbc.sql("""
                        select aids_levy, nssa_employee, nssa_employer, nssa_ceiling, training_levy, bands, confirmed_by from payroll_table
                        where company_id = ? and tenant_id = ? and currency_code = ?""").params(c.companyId(), c.tenantId(), cur).query().listOfRows();
        if (t.isEmpty() || t.getFirst().get("confirmed_by") == null) {
            throw ApiException.bad("The " + cur + " tax table has not been set up and confirmed. Do that under Tax Tables & Pay Items first.");
        }
        Map<String, Object> tr = t.getFirst();
        PayMath.Table table = new PayMath.Table(dec(tr.get("aids_levy")), dec(tr.get("nssa_employee")), dec(tr.get("nssa_employer")),
                tr.get("nssa_ceiling") == null ? null : dec(tr.get("nssa_ceiling")), dec(tr.get("training_levy")), (String) tr.get("bands"));
        List<Map<String, Object>> s = jdbc.sql("select * from paye_setting where company_id = ? and tenant_id = ? and currency_code = ?")
                .params(c.companyId(), c.tenantId(), cur).query().listOfRows();
        if (s.isEmpty() || s.getFirst().get("confirmed_by") == null) {
            throw ApiException.bad("The " + cur + " PAYE rates have not been set up and confirmed. Do that on the PAYE rates tab first.");
        }
        Map<String, Object> sr = s.getFirst();
        PayeMath.Settings settings = new PayeMath.Settings(dec(sr.get("bonus_exempt")), dec(sr.get("airtime_pct")), dec(sr.get("furniture_pct")),
                dec(sr.get("loan_rate_pct")), dec(sr.get("deduction_cap")), dec(sr.get("credit_elderly")), dec(sr.get("credit_blind")),
                dec(sr.get("credit_physical")), dec(sr.get("credit_mental")));

        int engine = f.vehicleEngine() == null ? 0 : f.vehicleEngine();
        BigDecimal vehicle = engine <= 0 ? ZERO : jdbc.sql("""
                        select benefit from paye_vehicle_rate where company_id = ? and tenant_id = ? and currency_code = ? and engine_from <= ?
                        order by engine_from desc limit 1""").params(c.companyId(), c.tenantId(), cur, engine).query(BigDecimal.class).list()
                .stream().findFirst().orElse(ZERO);
        // The interbank rate that applies is the one for the loan's term, rounded up to 1, 3, 6 or 12 months.
        int period = f.loanPeriod() == null ? 0 : f.loanPeriod();
        int term = period <= 1 ? 1 : period <= 3 ? 3 : period <= 6 ? 6 : 12;
        BigDecimal libor = jdbc.sql("select rate_pct from paye_libor_rate where company_id = ? and tenant_id = ? and term_months = ?")
                .params(c.companyId(), c.tenantId(), term).query(BigDecimal.class).list().stream().findFirst().orElse(ZERO);

        PayeMath.Input in = new PayeMath.Input(nz(f.salary()), nz(f.bonus()), nz(f.accommodation()), vehicle, nz(f.furniture()), nz(f.schoolFees()),
                nz(f.loan()), f.loanPurpose(), nz(f.loanInterestPct()), libor, f.loanDays() == null ? 0 : f.loanDays(), nz(f.passage()),
                nz(f.leavePay()), nz(f.overtime()), nz(f.airtime()), nz(f.otherBenefit()), nz(f.pension()), nz(f.arrears()),
                nz(f.retirementAnnuity()), nz(f.professionalSubs()), nz(f.tradeAssociations()), nz(f.employmentCouncil()),
                f.nssaApplies() == null || f.nssaApplies(), Boolean.TRUE.equals(f.elderly()), Boolean.TRUE.equals(f.blind()),
                Boolean.TRUE.equals(f.physical()), Boolean.TRUE.equals(f.mental()), nz(f.medicalExpenses()), nz(f.invalidAppliances()),
                nz(f.medicalAid()));
        return PayeMath.calculate(in, settings, table, posting.decimals(cur));
    }

    private long store(Form f) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from employee where id = ? and company_id = ? and tenant_id = ?").params(f.employeeId(), c.companyId(), c.tenantId())
                .query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown employee");
        }
        PayeMath.Result r = work(f);
        String period = YearMonth.from(f.payDate()).toString();
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("tenant_id", c.tenantId());
        v.put("company_id", c.companyId());
        v.put("employee_id", f.employeeId());
        v.put("period", period);
        v.put("pay_date", f.payDate());
        v.put("currency_code", f.currencyCode());
        v.put("salary", nz(f.salary()));
        v.put("bonus", nz(f.bonus()));
        v.put("accommodation", nz(f.accommodation()));
        v.put("vehicle_engine", f.vehicleEngine() == null ? 0 : f.vehicleEngine());
        v.put("furniture", nz(f.furniture()));
        v.put("school_fees", nz(f.schoolFees()));
        v.put("loan", nz(f.loan()));
        v.put("loan_purpose", f.loanPurpose());
        v.put("loan_interest_pct", nz(f.loanInterestPct()));
        v.put("loan_period", f.loanPeriod() == null ? 0 : f.loanPeriod());
        v.put("loan_days", f.loanDays() == null ? 0 : f.loanDays());
        v.put("passage", nz(f.passage()));
        v.put("leave_pay", nz(f.leavePay()));
        v.put("overtime", nz(f.overtime()));
        v.put("airtime", nz(f.airtime()));
        v.put("other_benefit", nz(f.otherBenefit()));
        v.put("pension", nz(f.pension()));
        v.put("arrears_contribution", nz(f.arrears()));
        v.put("retirement_annuity", nz(f.retirementAnnuity()));
        v.put("professional_subs", nz(f.professionalSubs()));
        v.put("trade_associations", nz(f.tradeAssociations()));
        v.put("employment_council", nz(f.employmentCouncil()));
        v.put("nssa_applies", f.nssaApplies() == null || f.nssaApplies());
        v.put("elderly", Boolean.TRUE.equals(f.elderly()));
        v.put("blind", Boolean.TRUE.equals(f.blind()));
        v.put("physical", Boolean.TRUE.equals(f.physical()));
        v.put("mental", Boolean.TRUE.equals(f.mental()));
        v.put("medical_expenses", nz(f.medicalExpenses()));
        v.put("invalid_appliances", nz(f.invalidAppliances()));
        v.put("medical_aid", nz(f.medicalAid()));
        v.put("usd_proportion", f.usdProportion() == null ? BigDecimal.valueOf(100) : f.usdProportion());
        v.put("interbank_rate", f.interbankRate() == null || f.interbankRate().signum() <= 0 ? BigDecimal.ONE : f.interbankRate());
        v.put("gross_income", r.gross());
        v.put("deductions", r.deductions());
        v.put("nssa_amount", r.nssa());
        v.put("taxable_income", r.taxable());
        v.put("income_tax", r.incomeTax());
        v.put("credits", r.credits());
        v.put("aids_levy", r.aidsLevy());
        v.put("total_tax", r.totalTax());
        v.put("bracket", r.bracket());
        v.put("created_by", c.actor());
        jdbc.sql("delete from paye_record where employee_id = ? and period = ? and company_id = ?").params(f.employeeId(), period, c.companyId()).update();
        String cols = String.join(", ", v.keySet());
        String marks = String.join(", ", Collections.nCopies(v.size(), "?"));
        var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbc.sql("insert into paye_record (" + cols + ", created_at) values (" + marks + ", utc_timestamp(6))").params(new ArrayList<>(v.values())).update(key);
        return key.getKey().longValue();
    }

    private static Map<String, Object> result(PayeMath.Result r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("bonusTaxable", r.bonusTaxable());
        m.put("airtimeTaxable", r.airtimeTaxable());
        m.put("furnitureTaxable", r.furnitureTaxable());
        m.put("loanBenefit", r.loanBenefit());
        m.put("vehicleBenefit", r.vehicleBenefit());
        m.put("gross", r.gross());
        m.put("nssa", r.nssa());
        m.put("deductions", r.deductions());
        m.put("taxable", r.taxable());
        m.put("incomeTax", r.incomeTax());
        m.put("credits", r.credits());
        m.put("taxAfterCredits", r.taxAfterCredits());
        m.put("aidsLevy", r.aidsLevy());
        m.put("totalTax", r.totalTax());
        m.put("bracket", r.bracket());
        return m;
    }

    private static BigDecimal nz(BigDecimal v) {
        return v == null ? ZERO : v;
    }

    private static BigDecimal dec(Object v) {
        return v == null ? ZERO : v instanceof BigDecimal b ? b : new BigDecimal(v.toString());
    }

    private static boolean flag(Object v) {
        return v instanceof Boolean b ? b : v instanceof Number n && n.intValue() != 0;
    }

    private static String camelKey(String snake) {
        StringBuilder out = new StringBuilder();
        boolean up = false;
        for (char ch : snake.toCharArray()) {
            if (ch == '_') {
                up = true;
            } else {
                out.append(up ? Character.toUpperCase(ch) : ch);
                up = false;
            }
        }
        return out.toString();
    }

    private static List<Map<String, Object>> camel(List<Map<String, Object>> rows) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            r.forEach((k, v) -> m.put(camelKey(k), v instanceof java.sql.Date d ? d.toString() : v));
            out.add(m);
        }
        return out;
    }
}
