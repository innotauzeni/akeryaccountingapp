package com.telaccount.accounting.identity.application;

import com.telaccount.accounting.identity.domain.*;
import com.telaccount.accounting.identity.infrastructure.*;
import com.telaccount.accounting.organisation.domain.Tenant;
import com.telaccount.accounting.organisation.infrastructure.TenantRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.security.TokenService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Deliberately not @Transactional: the tenant is only known after the user is found. */
@Service
public class AuthService {
    public record Tokens(String accessToken, String refreshToken) {
    }

    /** Either the sessions, or (when the person has two-step sign-in on) the word to send back with a code. */
    public record LoginResult(Tokens tokens, String mfaToken) {
    }

    private final AppUserRepository users;
    private final UserSessionRepository sessions;
    private final UserDeviceRepository devices;
    private final TenantRepository tenants;
    private final PasswordEncoder passwords;
    private final PasswordService passwordRules;
    private final TokenService tokens;
    private final LogService logs;
    private final com.telaccount.accounting.platform.tracking.SignInService signIns;
    private final MfaService mfa;
    private final SsoService sso;
    private final int maxFailed;
    private final int lockMinutes;
    private final int refreshDays;
    private final String dummyHash;

    AuthService(AppUserRepository users, UserSessionRepository sessions, UserDeviceRepository devices,
                TenantRepository tenants, PasswordEncoder passwords, PasswordService passwordRules,
                TokenService tokens, LogService logs,
                com.telaccount.accounting.platform.tracking.SignInService signIns, MfaService mfa, SsoService sso,
                @Value("${app.max-failed-logins}") int maxFailed, @Value("${app.lock-minutes}") int lockMinutes,
                @Value("${app.refresh-token-days}") int refreshDays) {
        this.users = users;
        this.sessions = sessions;
        this.devices = devices;
        this.tenants = tenants;
        this.passwords = passwords;
        this.passwordRules = passwordRules;
        this.tokens = tokens;
        this.logs = logs;
        this.signIns = signIns;
        this.mfa = mfa;
        this.sso = sso;
        this.maxFailed = maxFailed;
        this.lockMinutes = lockMinutes;
        this.refreshDays = refreshDays;
        this.dummyHash = passwords.encode("no-such-user");
    }

    /** The identifier is an email address or a username. */
    public LoginResult login(String identifier, String password, String forwardedFor) {
        String id = identifier.trim();
        AppUser user = (id.contains("@") ? users.findByEmail(id.toLowerCase(Locale.ROOT)) : users.findByUsername(id))
                .orElse(null);
        if (user == null) {
            passwords.matches(password, dummyHash); // same timing whether or not the account exists
            signIns.record("FAILED", id, null, forwardedFor);
            throw invalid();
        }
        RequestContext.set(new RequestContext(user.getTenantId(), user.getId(), user.getEmail(), null,
                null, null, false, Set.of(), RequestContext.get().client(), user.isSystemOwner(), false, null));
        if (user.getLockedUntil() != null && user.getLockedUntil().isAfter(Instant.now())) {
            signIns.record("BLOCKED", id, null, forwardedFor);
            throw invalid();
        }
        boolean usable = user.isActive()
                && (user.isSystemOwner() || tenants.findById(user.getTenantId()).map(Tenant::isActive).orElse(false));
        if (!passwords.matches(password, user.getPasswordHash()) || !usable) {
            user.setFailedLogins(user.getFailedLogins() + 1);
            boolean lock = user.getFailedLogins() >= maxFailed;
            if (lock) {
                user.setFailedLogins(0);
                user.setLockedUntil(Instant.now().plus(Duration.ofMinutes(lockMinutes)));
            }
            users.save(user);
            signIns.record(lock ? "BLOCKED" : "FAILED", id, null, forwardedFor);
            throw invalid();
        }
        // An organisation that signs in only through its company account does not take passwords. The system owner always can.
        if (!user.isSystemOwner() && sso.enforced(user.getTenantId())) {
            throw ApiException.forbidden("Your organisation signs in with its company account. Use the single sign-on button");
        }
        user.setFailedLogins(0);
        user.setLockedUntil(null);
        users.save(user);
        // The password was right. With two-step sign-in on, nothing is issued until the code is too.
        if (mfa.enabled(user.getId())) {
            return new LoginResult(null, mfa.challenge(user.getId()));
        }
        return new LoginResult(startSession(user, id, forwardedFor), null);
    }

    /** The second step: the word from the first, and the code from the app or a recovery code. */
    public Tokens completeMfa(String mfaToken, String code, String forwardedFor) {
        long userId = mfa.redeem(mfaToken, code);
        AppUser user = users.findById(userId).filter(AppUser::isActive).orElseThrow(AuthService::invalid);
        RequestContext.set(new RequestContext(user.getTenantId(), user.getId(), user.getEmail(), null,
                null, null, false, Set.of(), RequestContext.get().client(), user.isSystemOwner(), false, null));
        return startSession(user, user.getEmail(), forwardedFor);
    }

    /** A person the company's identity provider has vouched for. Its own checks, including any second step, replace ours. */
    public Tokens signInViaSso(long userId, String forwardedFor) {
        AppUser user = users.findById(userId).filter(AppUser::isActive).orElseThrow(AuthService::invalid);
        RequestContext.set(new RequestContext(user.getTenantId(), user.getId(), user.getEmail(), null,
                null, null, false, Set.of(), RequestContext.get().client(), false, false, null));
        user.setLastLoginAt(Instant.now());
        users.save(user);
        rememberDevice(user, RequestContext.get().client());
        UserSession session = newSession(user, null);
        session.setViaSso(true);
        Tokens issued = issue(session); // saves the session
        signIns.record("SUCCESS", user.getEmail(), session.getId(), forwardedFor);
        return issued;
    }

    public boolean isSsoSession(Long sessionId) {
        return sessionId != null && sessions.findById(sessionId).map(UserSession::isViaSso).orElse(false);
    }

    private Tokens startSession(AppUser user, String identifier, String forwardedFor) {
        user.setLastLoginAt(Instant.now());
        users.save(user);
        rememberDevice(user, RequestContext.get().client());
        UserSession session = newSession(user, null);
        Tokens issued = issue(session);
        signIns.record("SUCCESS", identifier, session.getId(), forwardedFor);
        return issued;
    }

    /** System owner only: open a session as another user, always traceable to the owner. */
    public Tokens impersonate(Long userId) {
        RequestContext c = RequestContext.get();
        if (!c.owner()) {
            throw ApiException.forbidden("Only the system owner can do this");
        }
        AppUser target = users.findById(userId).filter(u -> u.isActive() && !u.isSystemOwner())
                .orElseThrow(() -> ApiException.bad("You cannot sign in as that user"));
        logs.audit("SIGN_IN_AS", "User", target.getId(), null, Map.of("email", target.getEmail()));
        return issue(newSession(target, c.userId()));
    }

    public Tokens refresh(String refreshToken) {
        UserSession session = sessions.findByRefreshHash(TokenService.hash(refreshToken))
                .filter(s -> !s.isRevoked() && s.getExpiresAt().isAfter(Instant.now()))
                .orElseThrow(() -> ApiException.unauthorized("Please sign in again"));
        users.findById(session.getUserId()).filter(AppUser::isActive)
                .orElseThrow(() -> ApiException.unauthorized("This account is not active"));
        return issue(session);
    }

    public void logout() {
        sessions.findById(RequestContext.get().sessionId()).ifPresent(s -> {
            s.setRevoked(true);
            sessions.save(s);
        });
        signIns.end(RequestContext.get().sessionId(), "signout");
    }

    public void changeOwnPassword(String current, String next) {
        RequestContext c = RequestContext.get();
        if (c.impersonatorId() != null) {
            throw ApiException.forbidden("Not available while signed in as another user");
        }
        AppUser user = users.findById(c.userId()).orElseThrow(ApiException::notFound);
        if (!passwords.matches(current, user.getPasswordHash())) {
            throw ApiException.bad("The current password is wrong");
        }
        passwordRules.set(user, next, c.sessionId());
        logs.audit("CHANGE_PASSWORD", "User", c.userId(), null, null);
    }

    private UserSession newSession(AppUser user, Long impersonatorId) {
        RequestContext.Client client = RequestContext.get().client();
        UserSession session = new UserSession();
        session.setTenantId(user.getTenantId());
        session.setUserId(user.getId());
        session.setImpersonatorId(impersonatorId);
        session.setDeviceId(client.deviceId());
        session.setIpAddress(client.ip());
        session.setUserAgent(client.userAgent());
        return session;
    }

    /** Rotates the refresh token on every use. */
    private Tokens issue(UserSession session) {
        String refresh = tokens.newRefreshToken();
        session.setRefreshHash(TokenService.hash(refresh));
        session.setLastSeenAt(Instant.now());
        session.setExpiresAt(Instant.now().plus(Duration.ofDays(refreshDays)));
        sessions.save(session);
        return new Tokens(tokens.accessToken(session.getUserId(), session.getId()), refresh);
    }

    private void rememberDevice(AppUser user, RequestContext.Client client) {
        if (client.deviceId() == null) {
            return;
        }
        UserDevice device = devices.findByUserIdAndDeviceId(user.getId(), client.deviceId()).orElseGet(() -> {
            UserDevice d = new UserDevice();
            d.setTenantId(user.getTenantId());
            d.setUserId(user.getId());
            d.setDeviceId(client.deviceId());
            return d;
        });
        String ua = client.userAgent() == null ? "" : client.userAgent();
        device.setBrowser(ua.contains("Edg/") ? "Edge" : ua.contains("Firefox/") ? "Firefox"
                : ua.contains("Chrome/") ? "Chrome" : ua.contains("Safari/") ? "Safari" : "Other");
        device.setOs(ua.contains("Windows") ? "Windows" : ua.contains("Android") ? "Android"
                : ua.contains("iPhone") || ua.contains("iPad") ? "iOS" : ua.contains("Mac OS") ? "macOS"
                : ua.contains("Linux") ? "Linux" : "Other");
        device.setDeviceType(ua.contains("Mobi") ? "Mobile" : "Desktop");
        device.setLastSeenAt(Instant.now());
        devices.save(device);
    }

    private static ApiException invalid() {
        return ApiException.unauthorized("Wrong email, username or password, or the account is locked");
    }
}
