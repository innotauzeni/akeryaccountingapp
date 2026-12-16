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
                         boolean platform) {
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

    SignupService(TenantRepository tenants, CompanyRepository companies, BranchRepository branches, RoleRepository roles,
                  AppUserRepository users, UserBranchAccessRepository access, CurrencyRepository currencies,
                  PasswordService passwords, TransactionTemplate transaction, com.telaccount.accounting.platform.numbering.NumberingService numbering, com.telaccount.accounting.platform.billing.Licence licence) {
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
