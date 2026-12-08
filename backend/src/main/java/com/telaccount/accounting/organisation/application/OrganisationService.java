package com.telaccount.accounting.organisation.application;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.identity.domain.UserBranchAccess;
import com.telaccount.accounting.identity.infrastructure.UserBranchAccessRepository;
import com.telaccount.accounting.organisation.domain.*;
import com.telaccount.accounting.organisation.infrastructure.*;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Objects;

@Service
@Transactional
public class OrganisationService {
    public record CompanyData(String code, String name, String baseCurrency, Long businessCategoryId, String taxNumber,
                              String vatNumber,
                              String address, boolean active, String phone, String email, String website) {
    }

    public record BranchData(String code, String name, boolean headOffice, String address, boolean active) {
    }

    private final CompanyRepository companies;
    private final BranchRepository branches;
    private final UserBranchAccessRepository access;
    private final AccessGuard guard;
    private final LogService logs;
    private final com.telaccount.accounting.lookup.CurrencyRepository currencies;

    OrganisationService(CompanyRepository companies, BranchRepository branches, UserBranchAccessRepository access,
                        AccessGuard guard, LogService logs, com.telaccount.accounting.lookup.CurrencyRepository currencies) {
        this.companies = companies;
        this.branches = branches;
        this.access = access;
        this.guard = guard;
        this.logs = logs;
        this.currencies = currencies;
    }

    public Company createCompany(CompanyData data) {
        guard.requireCompanyWide();
        RequestContext c = RequestContext.get();
        requireCurrency(data.baseCurrency());
        Company company = companies.save(apply(new Company(), data));
        // The creator keeps the same role in the new company, otherwise nobody could open it.
        if (!c.owner()) {
            UserBranchAccess current = access.findByUserId(c.userId()).stream()
                    .filter(a -> a.getCompanyId().equals(c.companyId()) && a.getBranchId() == null).findFirst().orElseThrow();
            UserBranchAccess grant = new UserBranchAccess();
            grant.setUserId(c.userId());
            grant.setCompanyId(company.getId());
            grant.setRoleId(current.getRoleId());
            access.save(grant);
        }
        logs.audit("CREATE", "Company", company.getId(), null, data);
        return company;
    }

    public Company updateCompany(long id, CompanyData data) {
        requireCurrentCompany(id);
        Company company = companies.findById(id).orElseThrow(ApiException::notFound);
        CompanyData before = new CompanyData(company.getCode(), company.getName(), company.getBaseCurrency(),
                company.getBusinessCategoryId(), company.getTaxNumber(), company.getVatNumber(), company.getAddress(),
                company.isActive(), company.getPhone(), company.getEmail(), company.getWebsite());
        if (!before.baseCurrency().equals(data.baseCurrency())) {
            throw ApiException.bad("The base currency cannot be changed");
        }
        logs.audit("UPDATE", "Company", id, before, data);
        return apply(company, data);
    }

    public Branch createBranch(BranchData data) {
        guard.requireCompanyWide();
        Branch branch = new Branch();
        branch.setCompanyId(RequestContext.get().companyId());
        apply(branch, data);
        branches.save(branch);
        logs.audit("CREATE", "Branch", branch.getId(), null, data);
        return branch;
    }

    public Branch updateBranch(long id, BranchData data) {
        Branch branch = branches.findById(id).orElseThrow(ApiException::notFound);
        requireCurrentCompany(branch.getCompanyId());
        BranchData before = new BranchData(branch.getCode(), branch.getName(), branch.isHeadOffice(),
                branch.getAddress(), branch.isActive());
        logs.audit("UPDATE", "Branch", id, before, data);
        return apply(branch, data);
    }

    private void requireCurrency(String code) {
        if (!currencies.existsByCodeAndActiveTrue(code)) {
            throw ApiException.bad("Unknown currency");
        }
    }

    private void requireCurrentCompany(Long companyId) {
        guard.requireCompanyWide();
        if (!Objects.equals(RequestContext.get().companyId(), companyId)) {
            throw ApiException.forbidden("Switch to that company first");
        }
    }

    private static Company apply(Company c, CompanyData d) {
        c.setCode(d.code());
        c.setName(d.name());
        c.setBaseCurrency(d.baseCurrency());
        c.setBusinessCategoryId(d.businessCategoryId());
        c.setTaxNumber(d.taxNumber());
        c.setVatNumber(d.vatNumber());
        c.setAddress(d.address());
        c.setPhone(d.phone());
        c.setEmail(d.email());
        c.setWebsite(d.website());
        c.setActive(d.active());
        return c;
    }

    private static Branch apply(Branch b, BranchData d) {
        b.setCode(d.code());
        b.setName(d.name());
        b.setHeadOffice(d.headOffice());
        b.setAddress(d.address());
        b.setActive(d.active());
        return b;
    }
}
