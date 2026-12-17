package com.telaccount.accounting.identity.web;

import com.telaccount.accounting.identity.application.AuthService;
import com.telaccount.accounting.identity.application.MfaService;
import com.telaccount.accounting.identity.application.SignupService;
import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.domain.UserBranchAccess;
import com.telaccount.accounting.identity.infrastructure.AppUserRepository;
import com.telaccount.accounting.identity.infrastructure.UserBranchAccessRepository;
import com.telaccount.accounting.menu.MenuCatalogue;
import com.telaccount.accounting.organisation.domain.Branch;
import com.telaccount.accounting.organisation.domain.Tenant;
import com.telaccount.accounting.organisation.infrastructure.BranchRepository;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.organisation.infrastructure.TenantRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.settings.SettingService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.web.bind.annotation.*;

import java.util.*;

@RestController
@RequestMapping("/api")
class AuthController {
    static final String USERNAME = "[A-Za-z0-9._-]{3,60}";

    record Login(@NotBlank String identifier, @NotBlank String password) {
    }

    record Refresh(@NotBlank String refreshToken) {
    }

    record MfaLogin(@NotBlank String mfaToken, @NotBlank @Size(max = 30) String code) {
    }

    record Code(@NotBlank @Size(max = 30) String code) {
    }

    record MfaOff(@NotBlank String password, @NotBlank @Size(max = 30) String code) {
    }

    record SignupRequest(@NotBlank @Size(max = 150) String organisationName, @NotBlank @Size(max = 150) String companyName,
                         @NotBlank String baseCurrency, Long businessCategoryId,
                         @NotBlank @Size(max = 150) String fullName, @NotBlank @Email @Size(max = 190) String email,
                         @NotBlank String password, String verificationToken,
                         @Size(max = 30) List<String> modules) {
    }

    record Profile(@NotBlank @Size(max = 150) String fullName, String username) {
    }

    record Theme(@NotBlank @Pattern(regexp = "light|dark") String theme) {
    }

    record PasswordChange(@NotBlank String currentPassword, @NotBlank String newPassword) {
    }

    record BranchOption(Long id, String name, boolean headOffice, String address, String tradingName, String phone, String email) {
    }

    record CompanyOption(Long id, String name, String baseCurrency, boolean allBranches, List<BranchOption> branches, String address,
                         String phone, String email, String website, String taxNumber, String vatNumber, String tradingName, String bpNumber) {
    }

    record Me(String fullName, String email, String username, String theme,
              boolean systemOwner, boolean impersonating, Long homeTenantId, Long tenantId, String tenantName,
              Long companyId, Long branchId, List<CompanyOption> companies,
              Set<String> permissions, List<MenuCatalogue.Section> menu, Map<String, String> settings, int idleMinutes,
              boolean mustSetUpTwoStep) {
    }

    private final AuthService auth;
    private final SignupService signups;
    private final AppUserRepository users;
    private final UserBranchAccessRepository access;
    private final TenantRepository tenants;
    private final CompanyRepository companies;
    private final BranchRepository branches;
    private final MenuCatalogue catalogue;
    private final SettingService settings;
    private final LogService logs;
    private final MfaService mfa;

    AuthController(AuthService auth, SignupService signups, AppUserRepository users, UserBranchAccessRepository access,
                   TenantRepository tenants, CompanyRepository companies, BranchRepository branches,
                   MenuCatalogue catalogue, SettingService settings, LogService logs, MfaService mfa) {
        this.auth = auth;
        this.signups = signups;
        this.users = users;
        this.access = access;
        this.tenants = tenants;
        this.companies = companies;
        this.branches = branches;
        this.catalogue = catalogue;
        this.settings = settings;
        this.logs = logs;
        this.mfa = mfa;
    }

    @org.springframework.beans.factory.annotation.Value("${app.idle-minutes}")
    private int idleMinutes;

    @org.springframework.beans.factory.annotation.Autowired
    private com.telaccount.accounting.mail.SignupVerificationController verification;

    @org.springframework.beans.factory.annotation.Autowired
    private com.telaccount.accounting.platform.security.Throttle throttle;

    @PostMapping("/public/signup")
    void signup(@Valid @RequestBody SignupRequest r) {
        throttle.checkSignup();
        verification.consume(r.email(), r.verificationToken());
        throttle.signedUp();
        signups.signup(new SignupService.Signup(r.organisationName(), r.companyName(), r.baseCurrency(),
                r.businessCategoryId(), r.fullName(), null, r.email(), r.password(), false, r.modules()));
    }

    @PostMapping("/public/login")
    Map<String, Object> login(@Valid @RequestBody Login body,
                              @RequestHeader(value = "X-Forwarded-For", required = false) String forwardedFor) {
        throttle.checkSignIn();
        try {
            AuthService.LoginResult r = auth.login(body.identifier(), body.password(), forwardedFor);
            return r.mfaToken() != null ? Map.of("mfaRequired", true, "mfaToken", r.mfaToken())
                    : Map.of("accessToken", r.tokens().accessToken(), "refreshToken", r.tokens().refreshToken());
        } catch (ApiException e) {
            throttle.failedSignIn();
            throw e;
        }
    }

    /** The second step of signing in, for people who have two-step sign-in on. */
    @PostMapping("/public/login/mfa")
    AuthService.Tokens loginMfa(@Valid @RequestBody MfaLogin body, @RequestHeader(value = "X-Forwarded-For", required = false) String forwardedFor) {
        throttle.checkSignIn();
        try {
            return auth.completeMfa(body.mfaToken(), body.code(), forwardedFor);
        } catch (ApiException e) {
            throttle.failedSignIn();
            throw e;
        }
    }

    @GetMapping("/auth/mfa")
    Map<String, Object> mfaStatus() {
        long id = RequestContext.get().userId();
        boolean on = mfa.enabled(id);
        return Map.of("enabled", on, "recoveryCodesLeft", on ? mfa.recoveryCodesLeft(id) : 0);
    }

    @PostMapping("/auth/mfa/setup")
    MfaService.Setup mfaSetup() {
        notWhileImpersonating();
        return mfa.begin(RequestContext.get().userId(), self().getEmail());
    }

    @PostMapping("/auth/mfa/enable")
    Map<String, Object> mfaEnable(@Valid @RequestBody Code body) {
        notWhileImpersonating();
        List<String> codes = mfa.enable(RequestContext.get().userId(), body.code());
        logs.audit("ENABLE_MFA", "User", RequestContext.get().userId(), null, null);
        return Map.of("recoveryCodes", codes);
    }

    @PostMapping("/auth/mfa/disable")
    void mfaDisable(@Valid @RequestBody MfaOff body) {
        notWhileImpersonating();
        AppUser user = self();
        mfa.disable(user.getId(), user.getPasswordHash(), body.password(), body.code());
        logs.audit("DISABLE_MFA", "User", user.getId(), null, null);
    }

    private static void notWhileImpersonating() {
        if (RequestContext.get().impersonatorId() != null) {
            throw ApiException.forbidden("Not available while signed in as another user");
        }
    }

    @PostMapping("/public/refresh")
    AuthService.Tokens refresh(@Valid @RequestBody Refresh body) {
        return auth.refresh(body.refreshToken());
    }

    @PostMapping("/auth/logout")
    void logout() {
        auth.logout();
    }

    @PostMapping("/auth/password")
    void changePassword(@Valid @RequestBody PasswordChange body) {
        auth.changeOwnPassword(body.currentPassword(), body.newPassword());
    }

    @PutMapping("/auth/theme")
    void theme(@Valid @RequestBody Theme body) {
        AppUser user = self();
        user.setTheme(body.theme());
        users.save(user);
    }

    @PutMapping("/auth/profile")
    void profile(@Valid @RequestBody Profile body) {
        if (RequestContext.get().impersonatorId() != null) {
            throw ApiException.forbidden("Not available while signed in as another user");
        }
        AppUser user = self();
        String username = body.username() == null || body.username().isBlank() ? null : body.username().trim();
        if (username != null) {
            if (!username.matches(USERNAME)) {
                throw ApiException.bad("A username has 3 to 60 letters, digits, dots, dashes or underscores");
            }
            if (users.findByUsername(username).map(u -> !u.getId().equals(user.getId())).orElse(false)) {
                throw ApiException.bad("That username is taken");
            }
        }
        user.setFullName(body.fullName());
        user.setUsername(username);
        users.save(user);
        logs.audit("UPDATE", "Profile", user.getId(), null,
                Map.of("fullName", body.fullName(), "username", username == null ? "" : username));
    }

    /** Everything the screen needs; called after sign-in and after every switch. */
    @GetMapping("/me")
    Me me() {
        RequestContext c = RequestContext.get();
        AppUser user = self();
        List<UserBranchAccess> grants = c.owner() ? List.of() : access.findByUserId(c.userId());
        List<CompanyOption> options = companies.findAllByOrderByName().stream()
                .filter(company -> c.owner() || grants.stream().anyMatch(g -> g.getCompanyId().equals(company.getId())))
                .map(company -> {
                    List<UserBranchAccess> own = grants.stream().filter(g -> g.getCompanyId().equals(company.getId())).toList();
                    boolean all = c.owner() || own.stream().anyMatch(g -> g.getBranchId() == null);
                    return new CompanyOption(company.getId(), company.getName(), company.getBaseCurrency(), all,
                            branches.findByCompanyIdOrderByName(company.getId()).stream().filter(Branch::isActive)
                                    .filter(b -> all || own.stream().anyMatch(g -> b.getId().equals(g.getBranchId())))
                                    .map(b -> new BranchOption(b.getId(), b.getName(), b.isHeadOffice(), b.getAddress(),
                                            b.getTradingName(), b.getPhone(), b.getEmail())).toList(), company.getAddress(),
                            company.getPhone(), company.getEmail(), company.getWebsite(), company.getTaxNumber(), company.getVatNumber(),
                            company.getTradingName(), company.getBpNumber());
                }).toList();
        String tenantName = tenants.findById(c.tenantId()).map(Tenant::getName).orElse("");
        Map<String, String> effective = settings.effective(c.companyId(), c.branchId());
        return new Me(user.getFullName(), user.getEmail(), user.getUsername(), user.getTheme(),
                c.owner(), c.impersonatorId() != null, user.getTenantId(), c.tenantId(), tenantName,
                c.companyId(), c.branchId(), options, c.permissions(),
                catalogue.visibleTo(catalogue.sections(), c.permissions()),
                effective, idle(effective), mustSetUpTwoStep(user, c));
    }

    /** The organisation requires two-step sign-in and this person has not set it up (and did not sign in through the company account). */
    private boolean mustSetUpTwoStep(AppUser user, RequestContext c) {
        return !c.owner() && c.impersonatorId() == null && tenants.findById(user.getTenantId()).map(Tenant::isRequireMfa).orElse(false)
                && !auth.isSsoSession(c.sessionId()) && !mfa.enabled(user.getId());
    }

    /** The server setting 0 switches idle sign-out off everywhere. */
    private int idle(Map<String, String> effective) {
        return idleMinutes == 0 ? 0 : Integer.parseInt(effective.getOrDefault("security.idleMinutes", String.valueOf(idleMinutes)));
    }

    private AppUser self() {
        return users.findById(RequestContext.get().userId()).orElseThrow(ApiException::notFound);
    }
}
