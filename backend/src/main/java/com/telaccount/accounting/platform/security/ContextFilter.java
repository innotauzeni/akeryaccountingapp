package com.telaccount.accounting.platform.security;

import com.telaccount.accounting.identity.application.ContextResolver;
import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.domain.UserSession;
import com.telaccount.accounting.identity.infrastructure.AppUserRepository;
import com.telaccount.accounting.identity.infrastructure.UserSessionRepository;
import com.telaccount.accounting.organisation.domain.Tenant;
import com.telaccount.accounting.organisation.infrastructure.TenantRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.Instant;

/** Authenticates the token and builds the RequestContext. Not a bean, so it runs only in the security chain. */
class ContextFilter extends OncePerRequestFilter {
    private final TokenService tokens;
    private final AppUserRepository users;
    private final UserSessionRepository sessions;
    private final ContextResolver resolver;
    private final TenantRepository tenants;
    private final ApiKeyAuth apiKeys;
    private final com.telaccount.accounting.identity.application.MfaService mfa;
    private final com.telaccount.accounting.platform.billing.Licence licence;

    ContextFilter(TokenService tokens, AppUserRepository users, UserSessionRepository sessions, ContextResolver resolver,
                  TenantRepository tenants, ApiKeyAuth apiKeys,
                  com.telaccount.accounting.identity.application.MfaService mfa, com.telaccount.accounting.platform.billing.Licence licence) {
        this.licence = licence;
        this.apiKeys = apiKeys;
        this.mfa = mfa;
        this.tokens = tokens;
        this.users = users;
        this.sessions = sessions;
        this.resolver = resolver;
        this.tenants = tenants;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        RequestContext.Client client = new RequestContext.Client(request.getRemoteAddr(),
                cut(request.getHeader("X-Device-Id"), 64), cut(request.getHeader("User-Agent"), 400),
                coordinate(request.getHeader("X-Latitude"), 90), coordinate(request.getHeader("X-Longitude"), 180));
        RequestContext.set(RequestContext.anonymous(0, client));
        try {
            String header = request.getHeader("Authorization");
            // Public endpoints ignore tokens, so an expired one never blocks sign-in or refresh.
            if (header != null && header.startsWith("Bearer ") && !request.getRequestURI().startsWith("/api/public/")) {
                if (header.startsWith("Bearer ak_")) {
                    RequestContext context = apiKeys.authenticate(header.substring(7), request.getMethod(), request.getRequestURI(),
                            number(request.getHeader("X-Branch-Id")), client);
                    RequestContext.set(context);
                    SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                            context.email(), null, context.permissions().stream().map(SimpleGrantedAuthority::new).toList()));
                } else {
                    authenticate(header.substring(7), request, client);
                }
            }
            chain.doFilter(request, response);
        } catch (ApiException e) {
            response.setStatus(e.status().value());
            response.setContentType("application/problem+json");
            response.getWriter().write("{\"status\":" + e.status().value() + ",\"detail\":\"" + e.getMessage() + "\"}");
        } finally {
            RequestContext.clear();
            SecurityContextHolder.clearContext();
        }
    }

    private void authenticate(String token, HttpServletRequest request, RequestContext.Client client) {
        Jwt jwt;
        try {
            jwt = tokens.decode(token);
        } catch (JwtException e) {
            throw ApiException.unauthorized("Your session has expired");
        }
        UserSession session = sessions.findById(Long.valueOf(jwt.getClaimAsString("sid")))
                .filter(s -> !s.isRevoked() && s.getExpiresAt().isAfter(Instant.now()))
                .orElseThrow(() -> ApiException.unauthorized("Your session has ended"));
        AppUser user = users.findById(Long.valueOf(jwt.getSubject())).filter(AppUser::isActive)
                .orElseThrow(() -> ApiException.unauthorized("This account is not active"));

        boolean owner = user.isSystemOwner();
        Long selected = owner ? number(request.getHeader("X-Tenant-Id")) : null;
        long tenantId = selected == null ? user.getTenantId() : selected;
        Tenant tenant = tenants.findById(tenantId).orElseThrow(() -> ApiException.unauthorized("Unknown organisation"));
        if (!owner && session.getImpersonatorId() == null && !tenant.isActive()) {
            throw ApiException.unauthorized("This organisation is suspended");
        }
        // An organisation whose trial has ended or whose subscription is cancelled can only reach the screens that say so.
        if (!owner && session.getImpersonatorId() == null) {
            String blocked = licence.of(tenantId).blockedReason();
            String uri = request.getRequestURI();
            if (blocked != null && !uri.equals("/api/me") && !uri.startsWith("/api/auth/") && !uri.startsWith("/api/licence")) {
                throw ApiException.forbidden(blocked);
            }
        }
        // A company that requires two-step sign-in: until the person has set it up, only the screens to set it up work.
        // Signed in through the company's single sign-on, the identity provider has already done the second step.
        if (!owner && session.getImpersonatorId() == null && tenant.isRequireMfa() && !session.isViaSso() && !request.getRequestURI().equals("/api/me")
                && !request.getRequestURI().startsWith("/api/auth/") && !mfa.enabled(user.getId())) {
            throw ApiException.forbidden("Two-step sign-in is required by your organisation. Set it up under My profile");
        }
        RequestContext.set(RequestContext.anonymous(tenantId, client));
        // Sign-out must work even if the selected branch has been taken away.
        boolean withoutBranch = request.getRequestURI().equals("/api/auth/logout");
        Long company = withoutBranch ? null : number(request.getHeader("X-Company-Id"));
        Long branch = withoutBranch ? null : number(request.getHeader("X-Branch-Id"));
        ContextResolver.Active active = owner ? resolver.resolveOwner(company, branch)
                : resolver.resolve(user.getId(), company, branch);
        RequestContext.set(new RequestContext(tenantId, user.getId(), user.getEmail(), session.getId(),
                active.companyId(), active.branchId(), active.companyWide(), active.permissions(), client,
                owner, owner && tenantId != user.getTenantId(), session.getImpersonatorId()));
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                user.getEmail(), null, active.permissions().stream().map(SimpleGrantedAuthority::new).toList()));
    }

    private static Long number(String value) {
        try {
            return value == null || value.isBlank() ? null : Long.valueOf(value);
        } catch (NumberFormatException e) {
            throw ApiException.unauthorized("Invalid company or branch");
        }
    }

    private static BigDecimal coordinate(String value, int limit) {
        try {
            BigDecimal d = value == null ? null : new BigDecimal(value);
            return d == null || d.abs().compareTo(BigDecimal.valueOf(limit)) > 0 ? null : d;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
