package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.domain.UserBranchAccess;
import com.telaccount.accounting.identity.infrastructure.UserBranchAccessRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Objects;
import java.util.Set;

/** Stops privilege escalation: nobody can hand out, or take over, more than they hold. */
@Component
public class AccessGuard {
    private final UserBranchAccessRepository access;
    private final PermissionService permissions;

    AccessGuard(UserBranchAccessRepository access, PermissionService permissions) {
        this.access = access;
        this.permissions = permissions;
    }

    public void requireCompanyWide() {
        if (!RequestContext.get().companyWide()) {
            throw ApiException.forbidden("This needs access to all branches of the company");
        }
    }

    public void requireHolds(Set<String> wanted) {
        RequestContext c = RequestContext.get();
        if (!c.owner() && !c.permissions().containsAll(wanted)) {
            throw ApiException.forbidden("You cannot grant or manage permissions you do not have");
        }
    }

    public void requireGrantable(Long companyId, Long branchId, Long roleId) {
        RequestContext c = RequestContext.get();
        if (!Objects.equals(c.companyId(), companyId) || (!c.companyWide() && !Objects.equals(c.branchId(), branchId))) {
            throw ApiException.forbidden("Switch to the company or branch you want to manage");
        }
        requireHolds(permissions.ofRole(roleId));
    }

    /** Editing, or resetting the password of, a user needs authority over everything that user can do. */
    public void requireAuthorityOver(AppUser target) {
        RequestContext c = RequestContext.get();
        if (c.owner()) {
            return;
        }
        if (target.isSystemOwner()) {
            throw ApiException.notFound();
        }
        List<UserBranchAccess> theirs = access.findByUserId(target.getId());
        if (theirs.isEmpty()) {
            requireCompanyWide();
            return;
        }
        List<UserBranchAccess> mine = access.findByUserId(c.userId());
        boolean covered = theirs.stream().allMatch(t -> mine.stream().anyMatch(m ->
                m.getCompanyId().equals(t.getCompanyId())
                        && (m.getBranchId() == null || m.getBranchId().equals(t.getBranchId()))
                        && permissions.ofRole(m.getRoleId()).containsAll(permissions.ofRole(t.getRoleId()))));
        if (!covered) {
            throw ApiException.forbidden("That user has access beyond yours");
        }
    }
}
