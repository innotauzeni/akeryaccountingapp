package com.telaccount.accounting.payroll;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Tax tables, pay items and employees. */
@RestController
@RequestMapping("/api/payroll")
@Transactional
class PayrollSetupController {
    record TableRequest(@NotBlank String currencyCode, @NotBlank @Size(max = 100) String name,
                        @NotNull @PositiveOrZero @Max(100) BigDecimal aidsLevy, @NotNull @PositiveOrZero @Max(100) BigDecimal nssaEmployee,
                        @NotNull @PositiveOrZero @Max(100) BigDecimal nssaEmployer, @PositiveOrZero BigDecimal nssaCeiling,
                        @NotNull @PositiveOrZero @Max(100) BigDecimal trainingLevy, @NotBlank @Size(max = 500) String bands,
                        boolean confirmed) {
    }

    record ItemRequest(@NotBlank @Size(max = 100) String name, @NotBlank @Pattern(regexp = "EARNING|DEDUCTION") String kind,
                       boolean taxable, boolean pensionable) {
    }

    record Recurring(@NotNull Long itemId, @NotNull @PositiveOrZero BigDecimal amount) {
    }

    record EmployeeRequest(@NotBlank @Size(max = 150) String fullName, @Size(max = 40) String nationalId, @Size(max = 40) String nssaNumber,
                           @Size(max = 100) String jobTitle, Long costCentreId, @NotBlank String currencyCode,
                           @NotNull @PositiveOrZero BigDecimal basicSalary, @PositiveOrZero BigDecimal taxCredit,
                           @Size(max = 100) String bankName, @Size(max = 40) String bankAccount, @Email @Size(max = 190) String email,
                           @NotNull LocalDate startDate, LocalDate endDate, @Size(max = 50) List<@Valid Recurring> items) {
    }

    private final JdbcClient jdbc;
    private final NumberingService numbering;
    private final LogService logs;

    PayrollSetupController(JdbcClient jdbc, NumberingService numbering, LogService logs) {
        this.jdbc = jdbc;
        this.numbering = numbering;
        this.logs = logs;
    }

    @GetMapping("/setup")
    @PreAuthorize("hasAnyAuthority('PAY.SETUP.VIEW','PAY.EMPLOYEE.VIEW','PAY.RUN.VIEW')")
    public Map<String, Object> setup() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "templates", jdbc.sql("""
                        select currency_code currencyCode, name, aids_levy aidsLevy, nssa_employee nssaEmployee, nssa_employer nssaEmployer,
                               nssa_ceiling nssaCeiling, training_levy trainingLevy, bands, source from payroll_template order by currency_code""")
                        .query().listOfRows(),
                "tables", jdbc.sql("""
                                select currency_code currencyCode, name, aids_levy aidsLevy, nssa_employee nssaEmployee,
                                       nssa_employer nssaEmployer, nssa_ceiling nssaCeiling, training_levy trainingLevy, bands,
                                       confirmed_by confirmedBy from payroll_table where company_id = ? and tenant_id = ? order by currency_code""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "items", jdbc.sql("select id, name, kind, taxable, pensionable from pay_item where company_id = ? and tenant_id = ? order by kind, name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "costCentres", jdbc.sql("select id, concat(code, ' ', name) name from cost_centre where company_id = ? and tenant_id = ? and active order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    /** Saving without the confirmation tick leaves the table unusable until someone has checked it. */
    @PutMapping("/tables")
    @PreAuthorize("hasAuthority('PAY.SETUP.EDIT')")
    public void table(@Valid @RequestBody TableRequest r) {
        RequestContext c = RequestContext.get();
        try {
            PayMath.check(r.bands());
        } catch (RuntimeException e) {
            throw ApiException.bad("Write each band as lower:rate:deduct, lowest first, separated by commas");
        }
        jdbc.sql("""
                        replace into payroll_table (tenant_id, company_id, currency_code, name, aids_levy, nssa_employee, nssa_employer,
                          nssa_ceiling, training_levy, bands, confirmed_by, confirmed_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, if(? is null, null, utc_timestamp(6)))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.currencyCode(), r.name(), r.aidsLevy(), r.nssaEmployee(),
                        r.nssaEmployer(), r.nssaCeiling(), r.trainingLevy(), r.bands(), r.confirmed() ? c.actor() : null,
                        r.confirmed() ? c.actor() : null))
                .update();
        logs.audit("SAVE", "PayrollTable", r.currencyCode(), null, r);
    }

    @PostMapping("/items")
    @PreAuthorize("hasAuthority('PAY.SETUP.EDIT')")
    public void item(@Valid @RequestBody ItemRequest r) {
        RequestContext c = RequestContext.get();
        boolean earning = r.kind().equals("EARNING");
        try {
            jdbc.sql("insert into pay_item (tenant_id, company_id, name, kind, taxable, pensionable) values (?, ?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), r.name(), r.kind(), earning && r.taxable(), earning && r.pensionable()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That pay item already exists");
        }
        logs.audit("CREATE", "PayItem", r.name(), null, r);
    }

    @GetMapping("/employees")
    @PreAuthorize("hasAuthority('PAY.EMPLOYEE.VIEW')")
    public Map<String, Object> employees() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "employees", jdbc.sql("""
                                select id, code, full_name fullName, national_id nationalId, nssa_number nssaNumber, job_title jobTitle,
                                       cost_centre_id costCentreId, currency_code currencyCode, basic_salary basicSalary,
                                       tax_credit taxCredit, bank_name bankName, bank_account bankAccount, email,
                                       cast(start_date as char) startDate, cast(end_date as char) endDate
                                from employee where company_id = :company and tenant_id = :tenant
                                  and (:branch is null or branch_id = :branch) order by full_name""")
                        .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows(),
                "items", jdbc.sql("""
                                select i.employee_id employeeId, i.item_id itemId, i.amount from employee_item i
                                join employee e on e.id = i.employee_id where e.company_id = ? and e.tenant_id = ?""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PostMapping("/employees")
    @PreAuthorize("hasAuthority('PAY.EMPLOYEE.CREATE')")
    public void create(@Valid @RequestBody EmployeeRequest r) {
        RequestContext c = RequestContext.get();
        Long branch = c.branchId();
        if (branch == null) {
            throw ApiException.bad("Select the employee's branch first");
        }
        String code = numbering.next(numbering.sequence(c.companyId(), branch, "EMPLOYEE"), branch, LocalDate.now());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into employee (tenant_id, company_id, branch_id, code, full_name, currency_code, basic_salary, start_date)
                        values (?, ?, ?, ?, ?, ?, ?, ?)""")
                .params(c.tenantId(), c.companyId(), branch, code, r.fullName(), r.currencyCode(), r.basicSalary(), r.startDate())
                .update(key);
        save(key.getKey().longValue(), r);
        logs.audit("CREATE", "Employee", code, null, Map.of("name", r.fullName()));
    }

    @PutMapping("/employees/{id}")
    @PreAuthorize("hasAuthority('PAY.EMPLOYEE.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody EmployeeRequest r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from employee where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        save(id, r);
        // Salary figures are not written to the audit trail, which more people can read than payroll.
        logs.audit("UPDATE", "Employee", id, null, Map.of("name", r.fullName()));
    }

    private void save(long id, EmployeeRequest r) {
        RequestContext c = RequestContext.get();
        if (r.costCentreId() != null && jdbc.sql("select count(*) from cost_centre where id = ? and company_id = ? and tenant_id = ?")
                .params(r.costCentreId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown cost centre");
        }
        jdbc.sql("""
                        update employee set full_name = ?, national_id = ?, nssa_number = ?, job_title = ?, cost_centre_id = ?,
                          currency_code = ?, basic_salary = ?, tax_credit = ?, bank_name = ?, bank_account = ?, email = ?,
                          start_date = ?, end_date = ? where id = ?""")
                .params(Arrays.asList(r.fullName(), r.nationalId(), r.nssaNumber(), r.jobTitle(), r.costCentreId(), r.currencyCode(),
                        r.basicSalary(), r.taxCredit() == null ? BigDecimal.ZERO : r.taxCredit(), r.bankName(), r.bankAccount(), r.email(),
                        r.startDate(), r.endDate(), id))
                .update();
        jdbc.sql("delete from employee_item where employee_id = ?").param(id).update();
        for (Recurring item : r.items() == null ? List.<Recurring>of() : r.items()) {
            if (item.amount().signum() == 0) {
                continue;
            }
            if (jdbc.sql("insert into employee_item (employee_id, item_id, amount) select ?, id, ? from pay_item where id = ? and company_id = ? and tenant_id = ?")
                    .params(id, item.amount(), item.itemId(), c.companyId(), c.tenantId()).update() == 0) {
                throw ApiException.bad("Unknown pay item");
            }
        }
    }
}
