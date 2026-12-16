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
                              String address, boolean active, String phone, String email, String website, String tradingName,
                              String bpNumber, String taxClearance, java.time.LocalDate taxClearanceExpiry, String tradeLicence) {
    }

    public record BranchData(String code, String name, boolean headOffice, String address, boolean active, String tradingName,
                             String phone, String altPhone, String email, String altEmail) {
    }

    private final CompanyRepository companies;
    private final BranchRepository branches;
    private final UserBranchAccessRepository access;
    private final AccessGuard guard;
    private final LogService logs;
    private final com.telaccount.accounting.lookup.CurrencyRepository currencies;
    private final com.telaccount.accounting.platform.numbering.NumberingService numbering;
    private final com.telaccount.accounting.platform.billing.Licence licence;

    OrganisationService(CompanyRepository companies, BranchRepository branches, UserBranchAccessRepository access,
                        AccessGuard guard, LogService logs, com.telaccount.accounting.lookup.CurrencyRepository currencies,
                        com.telaccount.accounting.platform.numbering.NumberingService numbering, com.telaccount.accounting.platform.billing.Licence licence) {
        this.licence = licence;
        this.companies = companies;
        this.branches = branches;
        this.access = access;
        this.guard = guard;
        this.logs = logs;
        this.currencies = currencies;
        this.numbering = numbering;
    }

    public Company createCompany(CompanyData data) {
        guard.requireCompanyWide();
        RequestContext c = RequestContext.get();
        requireCurrency(data.baseCurrency());
        Company company = companies.save(apply(new Company(), data));
        if (data.code() == null || data.code().isBlank()) {
            // no code was given: make one from the name and the number
            company.setCode(CompanyCodes.of(company.getName(), company.getId()));
        }
        numbering.seed(c.tenantId(), company.getId());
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
        CompanyData before = data(company);
        if (!before.baseCurrency().equals(data.baseCurrency())) {
            throw ApiException.bad("The base currency cannot be changed");
        }
        logs.audit("UPDATE", "Company", id, before, data);
        return apply(company, data);
    }

    public Branch createBranch(BranchData data) {
        guard.requireCompanyWide();
        licence.requireBranchRoom(RequestContext.get().tenantId());
        Branch branch = new Branch();
        branch.setCompanyId(RequestContext.get().companyId());
        apply(branch, data);
        branches.save(branch);
        keepOneHeadOffice(branch);
        logs.audit("CREATE", "Branch", branch.getId(), null, data);
        return branch;
    }

    public Branch updateBranch(long id, BranchData data) {
        Branch branch = branches.findById(id).orElseThrow(ApiException::notFound);
        requireCurrentCompany(branch.getCompanyId());
        logs.audit("UPDATE", "Branch", id, data(branch), data);
        apply(branch, data);
        keepOneHeadOffice(branch);
        return branch;
    }

    /** Naming a new head office takes the title from the old one. */
    private void keepOneHeadOffice(Branch head) {
        if (head.isHeadOffice()) {
            branches.findByCompanyIdOrderByName(head.getCompanyId()).stream()
                    .filter(b -> !b.getId().equals(head.getId())).forEach(b -> b.setHeadOffice(false));
        }
    }

    private static CompanyData data(Company c) {
        return new CompanyData(c.getCode(), c.getName(), c.getBaseCurrency(), c.getBusinessCategoryId(), c.getTaxNumber(),
                c.getVatNumber(), c.getAddress(), c.isActive(), c.getPhone(), c.getEmail(), c.getWebsite(), c.getTradingName(),
                c.getBpNumber(), c.getTaxClearance(), c.getTaxClearanceExpiry(), c.getTradeLicence());
    }

    private static BranchData data(Branch b) {
        return new BranchData(b.getCode(), b.getName(), b.isHeadOffice(), b.getAddress(), b.isActive(), b.getTradingName(),
                b.getPhone(), b.getAltPhone(), b.getEmail(), b.getAltEmail());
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
        // a blank code leaves an existing company's code alone, and gives a new company a placeholder until it has its number
        if (d.code() != null && !d.code().isBlank()) {
            c.setCode(d.code().trim());
        } else if (c.getCode() == null) {
            c.setCode(CompanyCodes.placeholder());
        }
        c.setName(d.name());
        c.setBaseCurrency(d.baseCurrency());
        c.setBusinessCategoryId(d.businessCategoryId());
        c.setTaxNumber(d.taxNumber());
        c.setVatNumber(d.vatNumber());
        c.setAddress(d.address());
        c.setPhone(d.phone());
        c.setEmail(d.email());
        c.setWebsite(d.website());
        c.setTradingName(d.tradingName());
        c.setBpNumber(d.bpNumber());
        c.setTaxClearance(d.taxClearance());
        c.setTaxClearanceExpiry(d.taxClearanceExpiry());
        c.setTradeLicence(d.tradeLicence());
        c.setActive(d.active());
        return c;
    }

    private static Branch apply(Branch b, BranchData d) {
        b.setCode(d.code());
        b.setName(d.name());
        b.setHeadOffice(d.headOffice());
        b.setAddress(d.address());
        b.setTradingName(d.tradingName());
        b.setPhone(d.phone());
        b.setAltPhone(d.altPhone());
        b.setEmail(d.email());
        b.setAltEmail(d.altEmail());
        b.setActive(d.active());
        return b;
    }
}
