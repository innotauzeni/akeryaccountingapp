package com.telaccount.accounting.identity.web;

import com.telaccount.accounting.identity.application.PermissionService;
import com.telaccount.accounting.identity.application.SecurityAdminService;
import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.domain.Role;
import com.telaccount.accounting.identity.domain.UserBranchAccess;
import com.telaccount.accounting.identity.domain.UserSession;
import com.telaccount.accounting.identity.infrastructure.*;
import com.telaccount.accounting.menu.MenuCatalogue;
import com.telaccount.accounting.organisation.domain.Branch;
import com.telaccount.accounting.organisation.infrastructure.BranchRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.PageResult;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api")
class SecurityAdminController {
    record UserView(Long id, String email, String username, String fullName, boolean active, Instant lastLoginAt) {
        static UserView of(AppUser u) {
            return new UserView(u.getId(), u.getEmail(), u.getUsername(), u.getFullName(), u.isActive(), u.getLastLoginAt());
        }
    }

    record UserRequest(@NotBlank @Email @Size(max = 190) String email, @NotBlank @Size(max = 150) String fullName,
                       String password, boolean active) {
    }

    record RoleView(Long id, String name, String description, boolean systemRole, boolean thisCompanyOnly, Set<Long> menus,
                    Set<String> permissions) {
    }

    record RoleRequest(@NotBlank @Size(max = 80) String name, @Size(max = 250) String description,
                       @NotNull Set<Long> menus, @NotNull Set<String> permissions, Boolean thisCompanyOnly) {
    }

    record AccessView(Long id, String user, String branch, String role) {
    }

    record AccessRequest(@NotNull Long userId, Long branchId, @NotNull Long roleId) {
    }

    record SessionView(Long id, String user, String ipAddress, String userAgent, Instant createdAt, Instant lastSeenAt) {
    }

    record Option(Long id, String name) {
    }

    private final SecurityAdminService service;
    private final PermissionService permissions;
    private final AppUserRepository users;
    private final RoleRepository roles;
    private final UserBranchAccessRepository access;
    private final UserSessionRepository sessions;
    private final BranchRepository branches;
    private final MenuCatalogue catalogue;
    private final TransactionTemplate transaction;
    private final RoleMenuRepository roleMenus;

    SecurityAdminController(SecurityAdminService service, PermissionService permissions, AppUserRepository users,
                            RoleRepository roles, UserBranchAccessRepository access, UserSessionRepository sessions,
                            BranchRepository branches, MenuCatalogue catalogue, TransactionTemplate transaction,
                            RoleMenuRepository roleMenus) {
        this.service = service;
        this.permissions = permissions;
        this.users = users;
        this.roles = roles;
        this.access = access;
        this.sessions = sessions;
        this.branches = branches;
        this.catalogue = catalogue;
        this.transaction = transaction;
        this.roleMenus = roleMenus;
    }

    private static final Listing USERS = Listing.of("email,fullName,username", "active", "email,fullName,lastLoginAt,createdAt");

    private static boolean ofThisCompany(Role r) {
        return r.getCompanyId() == null || r.getCompanyId().equals(RequestContext.get().companyId());
    }

    @GetMapping("/users")
    @PreAuthorize("hasAuthority('SEC.USER.VIEW')")
    PageResult<UserView> users(@RequestParam Map<String, String> params) {
        return PageResult.of(users.findAll(USERS.<AppUser>where(params).and(members()), USERS.page(params)), UserView::of);
    }

    record NewPassword(@NotBlank String password) {
    }

    @PostMapping("/users/{id}/two-step/reset")
    @PreAuthorize("hasAuthority('SEC.USER.RESET_PASSWORD')")
    void resetTwoStep(@PathVariable long id) {
        service.resetTwoStep(id);
    }

    @PostMapping("/users/{id}/password")
    @PreAuthorize("hasAuthority('SEC.USER.RESET_PASSWORD')")
    void resetPassword(@PathVariable long id, @Valid @RequestBody NewPassword body) {
        service.resetPassword(id, body.password());
    }

    /** Users of this tenant; system owners are invisible to everyone else. */
    private static Specification<AppUser> members() {
        RequestContext c = RequestContext.get();
        return (root, query, cb) -> c.owner() ? cb.equal(root.get("tenantId"), c.tenantId())
                : cb.and(cb.equal(root.get("tenantId"), c.tenantId()), cb.isFalse(root.get("systemOwner")));
    }

    @PostMapping("/users")
    @PreAuthorize("hasAuthority('SEC.USER.CREATE')")
    UserView createUser(@Valid @RequestBody UserRequest r) {
        return UserView.of(service.saveUser(null, r.email(), r.fullName(), r.password(), r.active()));
    }

    @PutMapping("/users/{id}")
    @PreAuthorize("hasAuthority('SEC.USER.EDIT')")
    UserView updateUser(@PathVariable long id, @Valid @RequestBody UserRequest r) {
        return UserView.of(service.saveUser(id, r.email(), r.fullName(), r.password(), r.active()));
    }

    @GetMapping("/menu-catalogue")
    @PreAuthorize("hasAuthority('SEC.ROLE.VIEW')")
    List<MenuCatalogue.Section> menuCatalogue() {
        return catalogue.forSubscribers(catalogue.sections());
    }

    @GetMapping("/roles")
    @PreAuthorize("hasAuthority('SEC.ROLE.VIEW')")
    List<RoleView> roles() {
        return transaction.execute(tx -> roles.findAllByOrderByName().stream().filter(SecurityAdminController::ofThisCompany).map(r -> {
            Set<Long> menus = r.isSystemRole()
                    ? catalogue.forSubscribers(catalogue.sections()).stream().flatMap(s -> s.modules().stream())
                            .map(MenuCatalogue.Module::id).collect(Collectors.toSet())
                    : roleMenus.findByRoleId(r.getId()).stream().map(m -> m.getSystemModuleId()).collect(Collectors.toSet());
            return new RoleView(r.getId(), r.getName(), r.getDescription(), r.isSystemRole(), r.getCompanyId() != null, menus,
                    new TreeSet<>(permissions.resolve(r)));
        }).toList());
    }

    @PostMapping("/roles")
    @PreAuthorize("hasAuthority('SEC.ROLE.CREATE')")
    Map<String, Long> createRole(@Valid @RequestBody RoleRequest r) {
        return Map.of("id", service.saveRole(null, r.name(), r.description(), r.menus(), r.permissions(), Boolean.TRUE.equals(r.thisCompanyOnly())).getId());
    }

    @PutMapping("/roles/{id}")
    @PreAuthorize("hasAuthority('SEC.ROLE.EDIT')")
    void updateRole(@PathVariable long id, @Valid @RequestBody RoleRequest r) {
        service.saveRole(id, r.name(), r.description(), r.menus(), r.permissions(), Boolean.TRUE.equals(r.thisCompanyOnly()));
    }

    @DeleteMapping("/roles/{id}")
    @PreAuthorize("hasAuthority('SEC.ROLE.DELETE')")
    void deleteRole(@PathVariable long id) {
        service.deleteRole(id);
    }

    /** Access rows of the current company. */
    @GetMapping("/access")
    @PreAuthorize("hasAuthority('SEC.ACCESS.VIEW')")
    PageResult<AccessView> access(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<UserBranchAccess> rows = access.findByCompanyId(c.companyId()).stream()
                .filter(a -> c.companyWide() || Objects.equals(c.branchId(), a.getBranchId())).toList();
        Map<Long, String> userNames = users.findAllById(rows.stream().map(UserBranchAccess::getUserId).toList()).stream()
                .filter(u -> c.owner() || !u.isSystemOwner())
                .collect(Collectors.toMap(AppUser::getId, SecurityAdminController::who));
        Map<Long, String> roleNames = roles.findAllByOrderByName().stream().collect(Collectors.toMap(Role::getId, Role::getName));
        Map<Long, String> branchNames = branches.findByCompanyIdOrderByName(c.companyId()).stream()
                .collect(Collectors.toMap(Branch::getId, Branch::getName));
        List<AccessView> views = rows.stream().filter(a -> userNames.containsKey(a.getUserId()))
                .map(a -> new AccessView(a.getId(), userNames.get(a.getUserId()),
                        a.getBranchId() == null ? "All branches" : branchNames.get(a.getBranchId()), roleNames.get(a.getRoleId())))
                .toList();
        return Listing.inMemory(views, params, v -> v.user() + " " + v.branch() + " " + v.role());
    }

    /** A person as a human can tell them apart: full name, e-mail and username. */
    private static String who(AppUser u) {
        String name = u.getFullName() == null ? "" : u.getFullName().trim();
        String login = u.getUsername() == null || u.getUsername().isBlank() || u.getUsername().equalsIgnoreCase(u.getEmail()) ? "" : " (" + u.getUsername().trim() + ")";
        return (name.isEmpty() ? "" : name + " · ") + u.getEmail() + login;
    }

    @GetMapping("/access/options")
    @PreAuthorize("hasAuthority('SEC.ACCESS.CREATE')")
    Map<String, List<Option>> accessOptions() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "users", users.findAll(members(), Sort.by("email")).stream()
                        .map(u -> new Option(u.getId(), who(u))).toList(),
                "roles", roles.findAllByOrderByName().stream().filter(SecurityAdminController::ofThisCompany).map(r -> new Option(r.getId(), r.getName())).toList(),
                "branches", branches.findByCompanyIdOrderByName(c.companyId()).stream()
                        .map(b -> new Option(b.getId(), b.getName())).toList());
    }

    @PostMapping("/access")
    @PreAuthorize("hasAuthority('SEC.ACCESS.CREATE')")
    void grant(@Valid @RequestBody AccessRequest r) {
        service.grant(r.userId(), r.branchId(), r.roleId());
    }

    @DeleteMapping("/access/{id}")
    @PreAuthorize("hasAuthority('SEC.ACCESS.DELETE')")
    void revoke(@PathVariable long id) {
        service.revoke(id);
    }

    @GetMapping("/sessions")
    @PreAuthorize("hasAuthority('SEC.SESSION.VIEW')")
    PageResult<SessionView> sessions(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<UserSession> rows = sessions.findByTenantIdAndRevokedFalseAndExpiresAtAfterOrderByLastSeenAtDesc(
                c.tenantId(), Instant.now()).stream().filter(s -> c.owner() || s.getImpersonatorId() == null).toList();
        Map<Long, String> names = users.findAllById(rows.stream().map(UserSession::getUserId).distinct().toList()).stream()
                .filter(u -> c.owner() || !u.isSystemOwner())
                .collect(Collectors.toMap(AppUser::getId, SecurityAdminController::who));
        List<SessionView> views = rows.stream().filter(s -> names.containsKey(s.getUserId()))
                .map(s -> new SessionView(s.getId(), names.get(s.getUserId()), s.getIpAddress(), s.getUserAgent(),
                        s.getCreatedAt(), s.getLastSeenAt())).toList();
        return Listing.inMemory(views, params, v -> v.user() + " " + v.ipAddress() + " " + v.userAgent());
    }

    @DeleteMapping("/sessions/{id}")
    @PreAuthorize("hasAuthority('SEC.SESSION.DELETE')")
    void endSession(@PathVariable long id) {
        service.endSession(id);
    }
}
