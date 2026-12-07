package com.telaccount.accounting.platform.context;

import java.math.BigDecimal;
import java.util.Set;

/**
 * Who is calling, for which tenant, company and branch, and from where.
 * owner = system owner; support = the owner working inside a subscriber's tenant.
 */
public record RequestContext(
        long tenantId, Long userId, String email, Long sessionId,
        Long companyId, Long branchId, boolean companyWide, Set<String> permissions,
        Client client, boolean owner, boolean support, Long impersonatorId) {

    public record Client(String ip, String deviceId, String userAgent, BigDecimal latitude, BigDecimal longitude) {
        public static final Client NONE = new Client(null, null, null, null, null);
    }

    private static final ThreadLocal<RequestContext> CURRENT = new ThreadLocal<>();
    private static final RequestContext ANONYMOUS = anonymous(0, Client.NONE);

    public static RequestContext anonymous(long tenantId, Client client) {
        return new RequestContext(tenantId, null, null, null, null, null, false, Set.of(), client, false, false, null);
    }

    /** The name written to logs; subscribers never see who the system owner is. */
    public String actor() {
        if (support) {
            return "System support";
        }
        return impersonatorId == null ? email : "System support as " + email;
    }

    public static RequestContext get() {
        RequestContext c = CURRENT.get();
        return c == null ? ANONYMOUS : c;
    }

    public static void set(RequestContext context) {
        CURRENT.set(context);
    }

    public static void clear() {
        CURRENT.remove();
    }
}
