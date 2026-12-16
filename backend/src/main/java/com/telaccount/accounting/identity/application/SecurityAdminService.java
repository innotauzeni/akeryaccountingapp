package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.domain.*;
import com.telaccount.accounting.identity.infrastructure.*;
import com.telaccount.accounting.menu.MenuCatalogue;
import com.telaccount.accounting.menu.infrastructure.PermissionRepository;
import com.telaccount.accounting.organisation.infrastructure.BranchRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
@Transactional
public class SecurityAdminService {
    private final AppUserRepository users;
    private final RoleRepository roles;
    private final RolePermissionRepository rolePermissions;
    private final RoleMenuRepository roleMenus;
    private final PermissionRepository permissionRows;
    private final UserBranchAccessRepository access;
    private final UserSessionRepository sessions;
    private final BranchRepository branches;
    private final AccessGuard guard;
    private final PermissionService permissions;
    private final PasswordService passwords;
    private final LogService logs;
    private final com.telaccount.accounting.platform.approval.ApprovalLevelRepository approvalLevels;
    private final MfaService mfa;
    private final com.telaccount.accounting.platform.billing.Licence licence;

    SecurityAdminService(AppUserRepository users, RoleRepository roles, RolePermissionRepository rolePermissions,
                         RoleMenuRepository roleMenus, PermissionRepository permissionRows,
                         UserBranchAccessRepository access, UserSessionRepository sessions, BranchRepository branches,
                         AccessGuard guard, PermissionService permissions, PasswordService passwords, LogService logs,
                         com.telaccount.accounting.platform.approval.ApprovalLevelRepository approvalLevels, MfaService mfa, com.telaccount.accounting.platform.billing.Licence licence) {
        this.licence = licence;
        this.users = users;
        this.roles = roles;
        this.rolePermissions = rolePermissions;
        this.roleMenus = roleMenus;
        this.permissionRows = permissionRows;
        this.access = access;
        this.sessions = sessions;
        this.branches = branches;
        this.guard = guard;
        this.permissions = permissions;
        this.passwords = passwords;
        this.logs = logs;
        this.approvalLevels = approvalLevels;
        this.mfa = mfa;
    }

    /** The password is only set here for a new user; later changes go through resetPassword. */
    public AppUser saveUser(Long id, String email, String fullName, String password, boolean active) {
        RequestContext c = RequestContext.get();
        AppUser user;
        if (id == null) {
            user = new AppUser();
            user.setTenantId(c.tenantId());
            user.setPasswordHash(passwords.hash(password));
        } else {
            user = member(id);
            if (!id.equals(c.userId())) {
                guard.requireAuthorityOver(user);
            } else if (!active) {
                throw ApiException.bad("You cannot deactivate yourself");
            }
        }
        // a new user, or one switched back on, needs a place in the plan
        if (active && (id == null || !user.isActive())) {
            licence.requireUserRoom(c.tenantId());
        }
        user.setEmail(email.trim().toLowerCase(Locale.ROOT));
        user.setFullName(fullName);
        user.setActive(active);
        users.save(user);
        logs.audit(id == null ? "CREATE" : "UPDATE", "User", user.getId(), null,
                Map.of("email", user.getEmail(), "fullName", fullName, "active", active));
        return user;
    }

    public void resetPassword(long userId, String password) {
        AppUser user = member(userId);
        guard.requireAuthorityOver(user);
        passwords.set(user, password, null);
        logs.audit("RESET_PASSWORD", "User", userId, null, Map.of("email", user.getEmail()));
    }

    /** A lost phone: the person signs in with the password and sets two-step sign-in up again. */
    public void resetTwoStep(long userId) {
        AppUser user = member(userId);
        guard.requireAuthorityOver(user);
        mfa.reset(userId);
        logs.audit("RESET_MFA", "User", userId, null, Map.of("email", user.getEmail()));
    }

    @CacheEvict(value = "rolePermissions", allEntries = true)
    public Role saveRole(Long id, String name, String description, Set<Long> menus, Set<String> wanted, boolean thisCompanyOnly) {
        guard.requireCompanyWide();
        if (!permissions.subscriberPermissions().containsAll(wanted)) {
            throw ApiException.bad("Unknown permission");
        }
        Role role = id == null ? new Role() : roles.findById(id).orElseThrow(ApiException::notFound);
        Long company = RequestContext.get().companyId();
        if (role.getCompanyId() != null && !role.getCompanyId().equals(company)) {
            throw ApiException.notFound();
        }
        if (thisCompanyOnly && id != null && access.findByRoleId(id).stream().anyMatch(x -> !x.getCompanyId().equals(company))) {
            throw ApiException.bad("People in other companies hold this role, so it cannot be limited to this company");
        }
        if (role.isSystemRole()) {
            throw ApiException.bad("The system role cannot be changed");
        }
        Set<String> before = id == null ? Set.of() : new TreeSet<>(permissions.resolve(role));
        guard.requireHolds(before);
        guard.requireHolds(wanted);
        role.setName(name);
        role.setDescription(description);
        role.setCompanyId(thisCompanyOnly ? company : null);
        roles.save(role);

        rolePermissions.clear(role.getId());
        roleMenus.clear(role.getId());
        var rows = permissionRows.catalogue().stream().filter(p -> wanted.contains(p.getName()))
                .filter(p -> menus.contains(p.getSubModule().getModule().getId())).toList();
        for (var p : rows) {
            RolePermission link = new RolePermission();
            link.setRoleId(role.getId());
            link.setPermission(p);
            rolePermissions.save(link);
        }
        for (Long moduleId : rows.stream().map(p -> p.getSubModule().getModule().getId()).distinct().toList()) {
            RoleMenu menu = new RoleMenu();
            menu.setRoleId(role.getId());
            menu.setSystemModuleId(moduleId);
            roleMenus.save(menu);
        }
        logs.audit(id == null ? "CREATE" : "UPDATE", "Role", role.getId(),
                Map.of("permissions", before), Map.of("name", name, "permissions", wanted));
        return role;
    }

    @CacheEvict(value = "rolePermissions", allEntries = true)
    public void deleteRole(long id) {
        guard.requireCompanyWide();
        Role role = roles.findById(id).orElseThrow(ApiException::notFound);
        if (role.isSystemRole() || access.existsByRoleId(id) || approvalLevels.usesApprover("ROLE", id) > 0) {
            throw ApiException.bad("This role is in use or is a system role");
        }
        guard.requireHolds(permissions.resolve(role));
        logs.audit("DELETE", "Role", id, Map.of("name", role.getName()), null);
        rolePermissions.clear(id);
        roleMenus.clear(id);
        Role fresh = roles.findById(id).orElseThrow(ApiException::notFound);
        // Frees the name for reuse while keeping the row for history.
        String suffix = " #" + id;
        fresh.setName(fresh.getName().substring(0, Math.min(fresh.getName().length(), 80 - suffix.length())) + suffix);
        fresh.softDelete();
    }

    public void grant(long userId, Long branchId, long roleId) {
        RequestContext c = RequestContext.get();
        guard.requireAuthorityOver(member(userId));
        roles.findById(roleId).filter(x -> x.getCompanyId() == null || x.getCompanyId().equals(c.companyId()))
                .orElseThrow(() -> ApiException.bad("That role belongs to another company"));
        if (branchId != null && !branches.findById(branchId).map(b -> b.getCompanyId().equals(c.companyId())).orElse(false)) {
            throw ApiException.bad("That branch is not part of the current company");
        }
        guard.requireGrantable(c.companyId(), branchId, roleId);
        if (access.findByUserId(userId).stream().anyMatch(a -> a.getCompanyId().equals(c.companyId())
                && Objects.equals(a.getBranchId(), branchId))) {
            throw ApiException.bad("The user already has a role there. Remove it first.");
        }
        UserBranchAccess row = new UserBranchAccess();
        row.setUserId(userId);
        row.setCompanyId(c.companyId());
        row.setBranchId(branchId);
        row.setRoleId(roleId);
        access.save(row);
        logs.audit("CREATE", "BranchAccess", row.getId(), null, describe(row));
    }

    public void revoke(long accessId) {
        UserBranchAccess row = access.findById(accessId).orElseThrow(ApiException::notFound);
        guard.requireGrantable(row.getCompanyId(), row.getBranchId(), row.getRoleId());
        if (row.getUserId().equals(RequestContext.get().userId())) {
            throw ApiException.bad("You cannot remove your own access");
        }
        logs.audit("DELETE", "BranchAccess", accessId, describe(row), null);
        row.softDelete();
    }

    public void endSession(long sessionId) {
        UserSession session = sessions.findById(sessionId)
                .filter(s -> s.getTenantId().equals(RequestContext.get().tenantId())).orElseThrow(ApiException::notFound);
        guard.requireAuthorityOver(users.findById(session.getUserId()).orElseThrow(ApiException::notFound));
        session.setRevoked(true);
        logs.audit("END_SESSION", "UserSession", sessionId, null, null);
    }

    /** A user of the current tenant. */
    private AppUser member(long id) {
        return users.findByIdAndTenantId(id, RequestContext.get().tenantId()).orElseThrow(ApiException::notFound);
    }

    private static Map<String, Object> describe(UserBranchAccess a) {
        return Map.of("userId", a.getUserId(), "companyId", a.getCompanyId(), "roleId", a.getRoleId(),
                "branchId", a.getBranchId() == null ? "all" : a.getBranchId());
    }
}
