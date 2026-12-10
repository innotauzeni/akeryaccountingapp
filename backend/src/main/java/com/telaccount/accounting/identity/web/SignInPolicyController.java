package com.telaccount.accounting.identity.web;

import com.telaccount.accounting.identity.application.AuthService;
import com.telaccount.accounting.identity.application.SsoService;
import com.telaccount.accounting.organisation.domain.Tenant;
import com.telaccount.accounting.organisation.infrastructure.TenantRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.security.Throttle;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/** The sign-in rules of an organisation: compulsory two-step sign-in, and signing in with the company's own account. */
@RestController
@RequestMapping("/api")
class SignInPolicyController {
    record Policy(boolean requireTwoStep) {
    }

    record SsoBody(@NotBlank @Size(max = 300) String issuer, @NotBlank @Size(max = 300) String clientId, @Size(max = 500) String clientSecret,
                   @NotBlank @Size(max = 500) String emailDomains, boolean enabled, boolean enforce) {
    }

    record Start(@NotBlank @Email @Size(max = 190) String email) {
    }

    record Ticket(@NotBlank @Size(max = 100) String ticket) {
    }

    record Person(long id, String fullName, String email, boolean twoStep) {
    }

    private final JdbcClient jdbc;
    private final TenantRepository tenants;
    private final SsoService sso;
    private final AuthService auth;
    private final LogService logs;
    private final Throttle throttle;

    SignInPolicyController(JdbcClient jdbc, TenantRepository tenants, SsoService sso, AuthService auth, LogService logs, Throttle throttle) {
        this.jdbc = jdbc;
        this.tenants = tenants;
        this.sso = sso;
        this.auth = auth;
        this.logs = logs;
        this.throttle = throttle;
    }

    @GetMapping("/security/policy")
    @PreAuthorize("hasAuthority('SEC.POLICY.VIEW')")
    Map<String, Object> policy(HttpServletRequest request) {
        RequestContext c = RequestContext.get();
        List<Person> people = jdbc.sql("""
                        select u.id, u.full_name, u.email, m.user_id is not null twoStep from app_user u left join user_mfa m on m.user_id = u.id and m.enabled
                        where u.tenant_id = ? and u.active and not u.system_owner and not u.is_deleted order by u.full_name""")
                .param(c.tenantId()).query((rs, n) -> new Person(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4))).list();
        boolean required = tenants.findById(c.tenantId()).map(Tenant::isRequireMfa).orElse(false);
        return Map.of("requireTwoStep", required, "people", people, "sso", sso.config(c.tenantId()), "redirectUri", sso.redirectUri(base(request)));
    }

    @PutMapping("/security/policy")
    @PreAuthorize("hasAuthority('SEC.POLICY.EDIT')")
    @Transactional
    void setPolicy(@Valid @RequestBody Policy body) {
        RequestContext c = RequestContext.get();
        Tenant tenant = tenants.findById(c.tenantId()).orElseThrow(ApiException::notFound);
        tenant.setRequireMfa(body.requireTwoStep());
        tenants.save(tenant);
        logs.audit("UPDATE", "SignInPolicy", c.tenantId(), null, body);
    }

    @PutMapping("/security/sso")
    @PreAuthorize("hasAuthority('SEC.POLICY.EDIT')")
    void saveSso(@Valid @RequestBody SsoBody body) {
        RequestContext c = RequestContext.get();
        sso.save(c.tenantId(), new SsoService.Save(body.issuer(), body.clientId(), body.clientSecret(), body.emailDomains(), body.enabled(), body.enforce()));
        logs.audit("UPDATE", "SingleSignOn", c.tenantId(), null, Map.of("issuer", body.issuer(), "enabled", body.enabled(), "enforce", body.enforce(), "domains", body.emailDomains()));
    }

    // ---- public: the browser's three steps

    /** Where to send the browser to sign in with the company account for this email address. */
    @PostMapping("/public/sso/start")
    Map<String, String> start(@Valid @RequestBody Start body, HttpServletRequest request) {
        throttle.checkSignIn();
        try {
            return Map.of("url", sso.start(body.email(), base(request)));
        } catch (ApiException e) {
            throttle.failedSignIn();
            throw e;
        }
    }

    /** The identity provider sends the browser here. The answer is a redirect to a page of ours, never a token in the address. */
    @GetMapping("/public/sso/callback")
    ResponseEntity<Void> callback(@RequestParam(required = false) String state, @RequestParam(required = false) String code, @RequestParam(required = false) String error,
                                  @RequestHeader(value = "X-Forwarded-For", required = false) String forwardedFor) {
        SsoService.Outcome outcome = sso.callback(state, code, error, forwardedFor);
        String to = outcome.ticket() != null ? "/sso-done#ticket=" + outcome.ticket()
                : "/login?ssoError=" + URLEncoder.encode(outcome.error(), StandardCharsets.UTF_8);
        return ResponseEntity.status(302).header("Location", to).header("Cache-Control", "no-store").build();
    }

    @PostMapping("/public/sso/exchange")
    AuthService.Tokens exchange(@Valid @RequestBody Ticket body, @RequestHeader(value = "X-Forwarded-For", required = false) String forwardedFor) {
        throttle.checkSignIn();
        try {
            SsoService.Redeemed r = sso.redeem(body.ticket());
            return auth.signInViaSso(r.userId(), r.forwardedFor() != null ? r.forwardedFor() : forwardedFor);
        } catch (ApiException e) {
            throttle.failedSignIn();
            throw e;
        }
    }

    private static String base(HttpServletRequest request) {
        String host = request.getHeader("Host");
        return request.getScheme() + "://" + (host == null || host.isBlank() ? request.getServerName() + ":" + request.getServerPort() : host);
    }
}
