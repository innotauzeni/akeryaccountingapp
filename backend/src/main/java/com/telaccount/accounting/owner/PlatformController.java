package com.telaccount.accounting.owner;

import com.telaccount.accounting.identity.application.AuthService;
import com.telaccount.accounting.identity.application.PasswordService;
import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.infrastructure.AppUserRepository;
import com.telaccount.accounting.organisation.domain.Tenant;
import com.telaccount.accounting.organisation.infrastructure.TenantRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;

/** System owner screens, across every organisation. PLT permissions can never be given to a role. */
@RestController
@RequestMapping("/api/platform")
class PlatformController {
    record TenantView(Long id, String name, String countryCode, boolean active, boolean platform,
                      long companies, long users, Instant createdAt) {
    }

    record UserView(Long id, String email, String username, String fullName, Long tenantId, String organisation,
                    boolean active, boolean systemOwner, Instant lastLoginAt) {
    }

    record Active(boolean active) {
    }

    record NewPassword(@NotBlank String password) {
    }

    private static final Listing TENANTS = Listing.of("name", "active", "name,createdAt");
    private static final Listing USERS = Listing.of("email,fullName,username", "active,tenantId", "email,fullName,lastLoginAt");

    private final TenantRepository tenants;
    private final AppUserRepository users;
    private final JdbcClient jdbc;
    private final PasswordService passwords;
    private final AuthService auth;
    private final LogService logs;

    PlatformController(TenantRepository tenants, AppUserRepository users, JdbcClient jdbc, PasswordService passwords,
                       AuthService auth, LogService logs) {
        this.tenants = tenants;
        this.users = users;
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.auth = auth;
        this.logs = logs;
    }

    @GetMapping("/tenants")
    @PreAuthorize("hasAuthority('PLT.TENANT.VIEW')")
    PageResult<TenantView> tenants(@RequestParam Map<String, String> params) {
        return PageResult.of(tenants.findAll(TENANTS.<Tenant>where(params), TENANTS.page(params)),
                t -> new TenantView(t.getId(), t.getName(), t.getCountryCode(), t.isActive(), t.isPlatform(),
                        count("select count(*) from company where tenant_id = ?", t.getId()),
                        count("select count(*) from app_user where tenant_id = ?", t.getId()), t.getCreatedAt()));
    }

    /** Suspending an organisation signs its users out at their next request. */
    @PutMapping("/tenants/{id}")
    @PreAuthorize("hasAuthority('PLT.TENANT.EDIT')")
    void tenant(@PathVariable long id, @RequestBody Active body) {
        Tenant tenant = tenants.findById(id).orElseThrow(ApiException::notFound);
        if (tenant.isPlatform()) {
            throw ApiException.bad("The platform organisation cannot be suspended");
        }
        tenant.setActive(body.active());
        tenants.save(tenant);
        logs.audit(body.active() ? "ACTIVATE" : "SUSPEND", "Organisation", id, null, Map.of("name", tenant.getName()));
    }

    @GetMapping("/users")
    @PreAuthorize("hasAuthority('PLT.USER.VIEW')")
    PageResult<UserView> users(@RequestParam Map<String, String> params) {
        var page = users.findAll(USERS.<AppUser>where(params), USERS.page(params));
        Map<Long, String> names = tenants.findAllById(page.map(AppUser::getTenantId).toSet()).stream()
                .collect(Collectors.toMap(Tenant::getId, Tenant::getName));
        return PageResult.of(page, u -> new UserView(u.getId(), u.getEmail(), u.getUsername(), u.getFullName(),
                u.getTenantId(), names.get(u.getTenantId()), u.isActive(), u.isSystemOwner(), u.getLastLoginAt()));
    }

    @PutMapping("/users/{id}")
    @PreAuthorize("hasAuthority('PLT.USER.EDIT')")
    void user(@PathVariable long id, @RequestBody Active body) {
        if (id == RequestContext.get().userId()) {
            throw ApiException.bad("You cannot deactivate yourself");
        }
        AppUser user = users.findById(id).orElseThrow(ApiException::notFound);
        user.setActive(body.active());
        users.save(user);
        logs.audit(body.active() ? "ACTIVATE" : "DEACTIVATE", "User", id, null, Map.of("email", user.getEmail()));
    }

    @PostMapping("/users/{id}/password")
    @PreAuthorize("hasAuthority('PLT.USER.RESET_PASSWORD')")
    void password(@PathVariable long id, @Valid @RequestBody NewPassword body) {
        AppUser user = users.findById(id).orElseThrow(ApiException::notFound);
        passwords.set(user, body.password(), RequestContext.get().sessionId());
        logs.audit("RESET_PASSWORD", "User", id, null, Map.of("email", user.getEmail()));
    }

    @PostMapping("/users/{id}/impersonate")
    @PreAuthorize("hasAuthority('PLT.USER.IMPERSONATE')")
    AuthService.Tokens impersonate(@PathVariable long id) {
        return auth.impersonate(id);
    }

    private long count(String sql, Long tenantId) {
        return jdbc.sql(sql).param(tenantId).query(Long.class).single();
    }
}
