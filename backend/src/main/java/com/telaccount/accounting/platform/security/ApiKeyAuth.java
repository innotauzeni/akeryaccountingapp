package com.telaccount.accounting.platform.security;

import com.telaccount.accounting.identity.application.ContextResolver;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.util.Set;
import java.util.stream.Collectors;

/**
 * Sign-in for other programs. A key can never do more than the person who made it, never reaches administration,
 * sign-in or platform screens, and a read-only key can only read.
 */
@Component
class ApiKeyAuth {
    /** Permissions no key ever carries: users and roles, settings and keys, logs, and the platform. */
    private static final Set<String> NEVER = Set.of("SEC.", "SET.", "PLT.", "LOG.");

    private final JdbcClient jdbc;
    private final ContextResolver resolver;

    ApiKeyAuth(JdbcClient jdbc, ContextResolver resolver) {
        this.jdbc = jdbc;
        this.resolver = resolver;
    }

    RequestContext authenticate(String key, String method, String path, Long branch, RequestContext.Client client) {
        record Key(long id, long tenantId, long companyId, long userId, boolean readOnly, String email) {
        }
        Key k = jdbc.sql("""
                        select k.id, k.tenant_id, k.company_id, k.user_id, k.read_only, u.email from api_key k
                        join app_user u on u.id = k.user_id and u.active and not u.system_owner
                        join tenant t on t.id = k.tenant_id and t.active
                        where k.key_hash = ? and k.revoked_at is null and (k.expires_at is null or k.expires_at > utc_timestamp(6))""")
                .param(TokenService.hash(key)).query(Key.class).optional()
                .orElseThrow(() -> ApiException.unauthorized("That key is not valid"));
        if (path.startsWith("/api/auth/") || path.startsWith("/api/platform/") || path.startsWith("/api/api-keys")
                || path.startsWith("/api/webhooks") || path.startsWith("/api/settings") || path.startsWith("/api/email")) {
            throw ApiException.forbidden("A system key cannot be used here");
        }
        if (k.readOnly() && !method.equals("GET")) {
            throw ApiException.forbidden("This key can only read");
        }
        RequestContext.set(RequestContext.anonymous(k.tenantId(), client));
        ContextResolver.Active active = resolver.resolve(k.userId(), k.companyId(), branch);
        if (!Long.valueOf(k.companyId()).equals(active.companyId())) {
            throw ApiException.forbidden("The person who made this key no longer has access to the company");
        }
        Set<String> permissions = active.permissions().stream()
                .filter(p -> NEVER.stream().noneMatch(p::startsWith))
                .filter(p -> !k.readOnly() || p.endsWith(".VIEW") || p.endsWith(".EXPORT"))
                .collect(Collectors.toSet());
        jdbc.sql("update api_key set last_used_at = utc_timestamp(6) where id = ? and (last_used_at is null or last_used_at < utc_timestamp(6) - interval 1 minute)")
                .param(k.id()).update();
        return new RequestContext(k.tenantId(), k.userId(), k.email(), null, active.companyId(), active.branchId(),
                active.companyWide(), permissions, client, false, false, null);
    }
}
