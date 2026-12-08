package com.telaccount.accounting.organisation.web;

import com.telaccount.accounting.organisation.application.OrganisationService;
import com.telaccount.accounting.organisation.application.OrganisationService.BranchData;
import com.telaccount.accounting.organisation.application.OrganisationService.CompanyData;
import com.telaccount.accounting.organisation.domain.Branch;
import com.telaccount.accounting.organisation.domain.Company;
import com.telaccount.accounting.organisation.infrastructure.BranchRepository;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import com.telaccount.accounting.platform.web.ApiException;
import java.util.function.Function;
import com.telaccount.accounting.platform.query.Listing;
import org.springframework.data.jpa.domain.Specification;

@RestController
@RequestMapping("/api")
class OrganisationController {
    record CompanyRequest(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 150) String name,
                          @NotBlank String baseCurrency, Long businessCategoryId, @Size(max = 40) String taxNumber,
                          @Size(max = 40) String vatNumber, @Size(max = 300) String address, boolean active, @Size(max = 60) String phone,
                          @jakarta.validation.constraints.Email @Size(max = 190) String email, @Size(max = 120) String website,
                          @Size(max = 150) String tradingName, @Size(max = 40) String bpNumber, @Size(max = 40) String taxClearance,
                          java.time.LocalDate taxClearanceExpiry, @Size(max = 40) String tradeLicence) {
        CompanyData data() {
            return new CompanyData(code, name, baseCurrency, businessCategoryId, taxNumber, vatNumber, address, active, phone, email, website,
                    tradingName, bpNumber, taxClearance, taxClearanceExpiry, tradeLicence);
        }
    }

    record BranchRequest(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 150) String name,
                         boolean headOffice, @Size(max = 300) String address, boolean active, @Size(max = 150) String tradingName,
                         @Size(max = 60) String phone, @Size(max = 60) String altPhone, @Email @Size(max = 190) String email,
                         @Email @Size(max = 190) String altEmail) {
        BranchData data() {
            return new BranchData(code, name, headOffice, address, active, tradingName, phone, altPhone, email, altEmail);
        }
    }

    record CompanyProfile(Company company, List<Branch> branches) {
    }

    private final OrganisationService service;
    private final CompanyRepository companies;
    private final BranchRepository branches;

    OrganisationController(OrganisationService service, CompanyRepository companies, BranchRepository branches) {
        this.service = service;
        this.companies = companies;
        this.branches = branches;
    }

    private static final Listing COMPANIES = Listing.of("code,name,tradingName,vatNumber,taxNumber,bpNumber", "active,baseCurrency,businessCategoryId", "code,name,baseCurrency");
    private static final Listing BRANCHES = Listing.of("code,name,tradingName,address,phone", "active,headOffice", "code,name");

    @GetMapping("/companies")
    @PreAuthorize("hasAuthority('ORG.COMPANY.VIEW')")
    PageResult<Company> companies(@RequestParam Map<String, String> params) {
        return PageResult.of(companies.findAll(COMPANIES.<Company>where(params), COMPANIES.page(params)), Function.identity());
    }

    /** One company, with its branches when it is the company being worked in. */
    @GetMapping("/companies/{id}")
    @PreAuthorize("hasAuthority('ORG.COMPANY.VIEW')")
    CompanyProfile company(@PathVariable long id) {
        Company company = companies.findById(id).orElseThrow(ApiException::notFound);
        boolean current = Objects.equals(RequestContext.get().companyId(), company.getId());
        return new CompanyProfile(company, current ? branches.findByCompanyIdOrderByName(id) : List.of());
    }

    @GetMapping("/branches/{id}")
    @PreAuthorize("hasAuthority('ORG.BRANCH.VIEW')")
    Branch branch(@PathVariable long id) {
        return branches.findById(id).filter(b -> b.getCompanyId().equals(RequestContext.get().companyId()))
                .orElseThrow(ApiException::notFound);
    }

    @PostMapping("/companies")
    @PreAuthorize("hasAuthority('ORG.COMPANY.CREATE')")
    Company createCompany(@Valid @RequestBody CompanyRequest r) {
        return service.createCompany(r.data());
    }

    @PutMapping("/companies/{id}")
    @PreAuthorize("hasAuthority('ORG.COMPANY.EDIT')")
    Company updateCompany(@PathVariable long id, @Valid @RequestBody CompanyRequest r) {
        return service.updateCompany(id, r.data());
    }

    /** Branches of the company currently selected. */
    @GetMapping("/branches")
    @PreAuthorize("hasAuthority('ORG.BRANCH.VIEW')")
    PageResult<Branch> branches(@RequestParam Map<String, String> params) {
        Long company = RequestContext.get().companyId();
        Specification<Branch> inCompany = (root, query, cb) -> cb.equal(root.get("companyId"), company);
        return PageResult.of(branches.findAll(BRANCHES.<Branch>where(params).and(inCompany), BRANCHES.page(params)), Function.identity());
    }

    @PostMapping("/branches")
    @PreAuthorize("hasAuthority('ORG.BRANCH.CREATE')")
    Branch createBranch(@Valid @RequestBody BranchRequest r) {
        return service.createBranch(r.data());
    }

    @PutMapping("/branches/{id}")
    @PreAuthorize("hasAuthority('ORG.BRANCH.EDIT')")
    Branch updateBranch(@PathVariable long id, @Valid @RequestBody BranchRequest r) {
        return service.updateBranch(id, r.data());
    }
}
