package com.telaccount.accounting.crm;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.stream.Collectors;

/**
 * Whose leads, deals and follow-ups the signed-in person may see. One rule, used by every CRM screen:
 * <ul>
 * <li>with the permission <b>See everyone's</b> (CRM.PIPELINE.VIEW_ALL), or as the system owner: everything in the company;</li>
 * <li>with <b>See my team's</b> (CRM.PIPELINE.VIEW_TEAM): their own, and those of the people in teams they lead;</li>
 * <li>otherwise: only their own.</li>
 * </ul>
 * An item belongs to its owner (the person it was given to). The people allowed are put into the SQL as quoted text, so each address is checked
 * against a strict pattern first; nothing a user typed can reach the query.
 */
@Component
class CrmScope {
    private static final java.util.regex.Pattern SAFE = java.util.regex.Pattern.compile("^[A-Za-z0-9._%+@-]{1,190}$");

    private final JdbcClient jdbc;

    CrmScope(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    enum Mode { ALL, TEAM, OWN }

    Mode mode() {
        RequestContext c = RequestContext.get();
        if (c.owner() || c.support() || c.permissions().contains("CRM.PIPELINE.VIEW_ALL")) {
            return Mode.ALL;
        }
        return c.permissions().contains("CRM.PIPELINE.VIEW_TEAM") ? Mode.TEAM : Mode.OWN;
    }

    boolean all() {
        return mode() == Mode.ALL;
    }

    /** The addresses (lower case) whose work the person may see; empty is never returned for a person who is signed in. Null means everyone. */
    Set<String> people() {
        Mode mode = mode();
        if (mode == Mode.ALL) {
            return null;
        }
        RequestContext c = RequestContext.get();
        Set<String> out = new LinkedHashSet<>();
        String me = c.email() == null ? "" : c.email().toLowerCase(Locale.ROOT);
        out.add(me);
        if (mode == Mode.TEAM) {
            out.addAll(jdbc.sql("""
                    select lower(m.email) from crm_team_member m where m.tenant_id = ? and m.team_id in (
                      select l.team_id from crm_team_member l join crm_team t on t.id = l.team_id
                      where l.tenant_id = ? and t.company_id = ? and l.is_lead and lower(l.email) = ?)""")
                    .params(c.tenantId(), c.tenantId(), c.companyId(), me).query(String.class).list());
        }
        return out.stream().filter(e -> SAFE.matcher(e).matches()).collect(Collectors.toCollection(LinkedHashSet::new));
    }

    boolean sees(String owner) {
        Set<String> people = people();
        return people == null || (owner != null && people.contains(owner.toLowerCase(Locale.ROOT)));
    }

    /** A condition on an owner column that is true for what the person may see. */
    String cond(String column) {
        Set<String> people = people();
        if (people == null) {
            return "1 = 1";
        }
        return people.isEmpty() ? "1 = 0" : "lower(" + column + ") in (" + people.stream().map(e -> "'" + e + "'").collect(Collectors.joining(",")) + ")";
    }

    /** The same, to add to the end of a where clause. */
    String and(String column) {
        return all() ? "" : " and " + cond(column);
    }

    /** Follow-ups: the person's own, or any on a lead or deal they may see. */
    String activities(String alias) {
        if (all()) {
            return "";
        }
        return " and (" + cond(alias + ".owner") + " or " + alias + ".lead_id in (select id from crm_lead where " + cond("owner") + ") or "
                + alias + ".opportunity_id in (select id from crm_opportunity where " + cond("owner") + "))";
    }

    /** What to add to an "is it mine" check on one of the CRM tables. Other tables are not owned by a salesperson. */
    String extra(String table) {
        return switch (table) {
            case "crm_lead", "crm_opportunity" -> and("owner");
            case "crm_activity" -> activities("crm_activity");
            default -> "";
        };
    }

    /** A customer belongs to the company, not to a salesperson: it may be seen with the right to see everything, or by someone with a lead or deal for it. */
    void requireCustomer(long partyId) {
        if (all()) {
            return;
        }
        RequestContext c = RequestContext.get();
        long mine = jdbc.sql("select (select count(*) from crm_lead where party_id = ? and company_id = ? and tenant_id = ? and " + cond("owner") + ") "
                        + "+ (select count(*) from crm_opportunity where party_id = ? and company_id = ? and tenant_id = ? and " + cond("owner") + ")")
                .params(partyId, c.companyId(), c.tenantId(), partyId, c.companyId(), c.tenantId()).query(Long.class).single();
        if (mine == 0) {
            throw ApiException.notFound();
        }
    }
}
