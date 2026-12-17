package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.domain.*;
import com.telaccount.accounting.identity.infrastructure.*;
import com.telaccount.accounting.lookup.CurrencyRepository;
import com.telaccount.accounting.organisation.domain.*;
import com.telaccount.accounting.organisation.infrastructure.*;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Locale;

/** A new organisation: tenant, first company, head office, Super Admin. */
@Service
public class SignupService {
    public record Signup(String organisationName, String companyName, String baseCurrency, Long businessCategoryId,
                         String fullName, String username, String email, String password,
                         boolean platform, java.util.List<String> modules) {
        public Signup(String organisationName, String companyName, String baseCurrency, Long businessCategoryId, String fullName, String username, String email,
                      String password, boolean platform) {
            this(organisationName, companyName, baseCurrency, businessCategoryId, fullName, username, email, password, platform, java.util.List.of());
        }
    }

    private final TenantRepository tenants;
    private final CompanyRepository companies;
    private final BranchRepository branches;
    private final RoleRepository roles;
    private final AppUserRepository users;
    private final UserBranchAccessRepository access;
    private final CurrencyRepository currencies;
    private final PasswordService passwords;
    private final TransactionTemplate transaction;
    private final com.telaccount.accounting.platform.numbering.NumberingService numbering;
    private final com.telaccount.accounting.platform.billing.Licence licence;
    private final org.springframework.jdbc.core.simple.JdbcClient jdbc;

    SignupService(TenantRepository tenants, CompanyRepository companies, BranchRepository branches, RoleRepository roles,
                  AppUserRepository users, UserBranchAccessRepository access, CurrencyRepository currencies,
                  PasswordService passwords, TransactionTemplate transaction, com.telaccount.accounting.platform.numbering.NumberingService numbering, com.telaccount.accounting.platform.billing.Licence licence,
                  org.springframework.jdbc.core.simple.JdbcClient jdbc) {
        this.jdbc = jdbc;
        this.licence = licence;
        this.tenants = tenants;
        this.companies = companies;
        this.branches = branches;
        this.roles = roles;
        this.users = users;
        this.access = access;
        this.currencies = currencies;
        this.passwords = passwords;
        this.transaction = transaction;
        this.numbering = numbering;
    }

    public void signup(Signup in) {
        String email = in.email().trim().toLowerCase(Locale.ROOT);
        if (users.findByEmail(email).isPresent()) {
            throw ApiException.bad("That email is already registered");
        }
        if (in.username() != null && users.findByUsername(in.username()).isPresent()) {
            throw ApiException.bad("That username is taken");
        }
        if (!currencies.existsByCodeAndActiveTrue(in.baseCurrency())) {
            throw ApiException.bad("Unknown currency");
        }
        java.util.List<String> chosen = in.modules() == null ? java.util.List.of() : in.modules();
        if (!chosen.stream().allMatch(com.telaccount.accounting.platform.billing.BusinessChoices::known)) {
            throw ApiException.bad("Unknown module");
        }
        String hash = passwords.hash(in.password());
        Tenant tenant = new Tenant();
        tenant.setName(in.organisationName());
        tenant.setPlatform(in.platform());
        Long tenantId = tenants.save(tenant).getId();
        // Set the tenant before the next transaction opens its Hibernate session.
        RequestContext.set(RequestContext.anonymous(tenantId, RequestContext.get().client()));
        try {
            transaction.executeWithoutResult(tx -> create(tenantId, email, hash, in));
        } catch (RuntimeException e) {
            tenants.deleteById(tenantId);
            throw e;
        }
        if (!in.platform()) {
            licence.startTrial(tenantId);
            if (!chosen.isEmpty()) {
                licence.choose(tenantId, chosen);
            }
        }
    }

    /** The standard chart of accounts and this year's periods, so that posting works from the first day. */
    private void books(long tenant, long company) {
        java.util.Map<String, Long> ids = new java.util.HashMap<>();
        // parents sort before their children by code
        for (java.util.Map<String, Object> t : jdbc.sql("select t.code, t.name, t.account_type type, t.parent_code parent, t.postable, c.id category from account_template t "
                + "left join account_category c on c.name = t.category and c.account_type = t.account_type order by t.code").query().listOfRows()) {
            var key = new org.springframework.jdbc.support.GeneratedKeyHolder();
            jdbc.sql("insert into account (tenant_id, company_id, code, name, account_type, parent_id, postable, category_id, uuid, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, uuid(), utc_timestamp(6))")
                    .params(java.util.Arrays.asList(tenant, company, t.get("code"), t.get("name"), t.get("type"), ids.get((String) t.get("parent")), t.get("postable"), t.get("category"))).update(key);
            ids.put((String) t.get("code"), key.getKey().longValue());
        }
        var month = java.time.format.DateTimeFormatter.ofPattern("MMM yyyy", Locale.ENGLISH);
        java.time.LocalDate first = java.time.LocalDate.now().withDayOfYear(1);
        // this year and the next, so that nothing stops working on the first of January
        for (java.time.LocalDate start : java.util.List.of(first, first.plusYears(1))) {
            var year = new org.springframework.jdbc.support.GeneratedKeyHolder();
            jdbc.sql("insert into fiscal_year (tenant_id, company_id, name, start_date, end_date, uuid, created_at) values (?, ?, ?, ?, ?, uuid(), utc_timestamp(6))")
                    .params(tenant, company, "FY" + start.getYear(), start, start.plusYears(1).minusDays(1)).update(year);
            for (int i = 0; i < 12; i++) {
                java.time.LocalDate from = start.plusMonths(i);
                jdbc.sql("insert into accounting_period (tenant_id, company_id, fiscal_year_id, name, start_date, end_date, uuid, created_at) values (?, ?, ?, ?, ?, ?, uuid(), utc_timestamp(6))")
                        .params(tenant, company, year.getKey().longValue(), month.format(from), from, from.plusMonths(1).minusDays(1)).update();
            }
        }
    }

    private void create(Long tenantId, String email, String hash, Signup in) {
        Company company = new Company();
        company.setCode(com.telaccount.accounting.organisation.application.CompanyCodes.placeholder());
        company.setName(in.companyName());
        company.setBaseCurrency(in.baseCurrency());
        company.setBusinessCategoryId(in.businessCategoryId());
        companies.save(company);
        company.setCode(com.telaccount.accounting.organisation.application.CompanyCodes.of(company.getName(), company.getId()));
        numbering.seed(tenantId, company.getId());

        Branch branch = new Branch();
        branch.setCompanyId(company.getId());
        branch.setCode("HO");
        branch.setName("Head Office");
        branch.setHeadOffice(true);
        branches.save(branch);

        // Someone who does not want the accounting screens still needs books behind what they do choose.
        if (in.modules() != null && !in.modules().isEmpty() && !in.modules().contains("ACCOUNTING")) {
            books(tenantId, company.getId());
        }

        Role role = new Role();
        role.setName("Super Admin");
        role.setDescription("Full access to this organisation");
        role.setSystemRole(true);
        roles.save(role);

        AppUser user = new AppUser();
        user.setTenantId(tenantId);
        user.setEmail(email);
        user.setUsername(in.username());
        user.setFullName(in.fullName());
        user.setPasswordHash(hash);
        user.setSystemOwner(in.platform());
        users.save(user);

        UserBranchAccess grant = new UserBranchAccess();
        grant.setUserId(user.getId());
        grant.setCompanyId(company.getId());
        grant.setRoleId(role.getId());
        access.save(grant);
    }
}
