package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.domain.UserBranchAccess;
import com.telaccount.accounting.identity.infrastructure.UserBranchAccessRepository;
import com.telaccount.accounting.organisation.domain.Branch;
import com.telaccount.accounting.organisation.domain.Company;
import com.telaccount.accounting.organisation.infrastructure.BranchRepository;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.stereotype.Service;

import java.util.*;

/** Decides which company and branch a request acts in, and with which role. Run with the tenant already set. */
@Service
public class ContextResolver {
    public record Active(Long companyId, Long branchId, boolean companyWide, Set<String> permissions) {
    }

    private final UserBranchAccessRepository access;
    private final CompanyRepository companies;
    private final BranchRepository branches;
    private final PermissionService permissions;

    ContextResolver(UserBranchAccessRepository access, CompanyRepository companies, BranchRepository branches,
                    PermissionService permissions) {
        this.access = access;
        this.companies = companies;
        this.branches = branches;
        this.permissions = permissions;
    }

    /** The system owner may work in any company and branch of the selected tenant. */
    public Active resolveOwner(Long companyId, Long branchId) {
        Long company = companyId != null && companies.findById(companyId).isPresent() ? companyId
                : companies.findAllByOrderByName().stream().map(Company::getId).findFirst().orElse(null);
        Long branch = branchId != null && branches.findById(branchId).map(b -> b.getCompanyId().equals(company)).orElse(false)
                ? branchId : null;
        return new Active(company, branch, true, permissions.everyPermission());
    }

    public Active resolve(Long userId, Long companyId, Long branchId) {
        List<UserBranchAccess> grants = access.findByUserId(userId).stream()
                .sorted(Comparator.comparing(UserBranchAccess::getId)).toList();
        if (grants.isEmpty()) {
            return new Active(null, null, false, Set.of());
        }
        if (companyId == null) {
            companyId = grants.getFirst().getCompanyId();
            branchId = grants.getFirst().getBranchId();
        }
        Long company = companyId, branch = branchId;
        if (branch != null && !branches.findById(branch).map(Branch::getCompanyId).map(company::equals).orElse(false)) {
            throw ApiException.forbidden("That branch is not part of the company");
        }
        List<UserBranchAccess> inCompany = grants.stream().filter(g -> g.getCompanyId().equals(company)).toList();
        Optional<UserBranchAccess> wide = inCompany.stream().filter(g -> g.getBranchId() == null).findFirst();
        UserBranchAccess grant = inCompany.stream().filter(g -> branch != null && branch.equals(g.getBranchId())).findFirst()
                .or(() -> wide)
                .orElseThrow(() -> ApiException.forbidden("You have no access to that company or branch"));
        // A branch specific grant decides the role while working in that branch.
        return new Active(company, branch, wide.isPresent(), permissions.licensed(com.telaccount.accounting.platform.context.RequestContext.get().tenantId(), permissions.ofRole(grant.getRoleId())));
    }
}
