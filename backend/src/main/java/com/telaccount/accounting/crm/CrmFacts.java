package com.telaccount.accounting.crm;

import com.telaccount.accounting.platform.context.RequestContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.util.*;

/** What the CRM knows about one lead, deal or customer, read from one place for the timeline and for the AI assistant. */
@Component
class CrmFacts {
    private final JdbcClient jdbc;

    CrmFacts(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Everything that has happened to a lead, a deal or a customer, newest first. kind is lead, deal or customer. */
    List<Map<String, Object>> timeline(String kind, long id) {
        String noteWhere, activityWhere, stageWhere, created;
        switch (kind) {
            case "lead" -> {
                String deals = "select o.id from crm_opportunity o where o.lead_id = :id";
                noteWhere = "n.lead_id = :id or n.opportunity_id in (" + deals + ")";
                activityWhere = "a.lead_id = :id or a.opportunity_id in (" + deals + ")";
                stageWhere = "h.opportunity_id in (" + deals + ")";
                created = "select cast(l.created_at as char) at, 'CREATED' type, 'Lead added' title, concat_ws(' · ', l.source, l.contact) detail, l.owner who "
                        + "from crm_lead l where l.id = :id";
            }
            case "deal" -> {
                noteWhere = "n.opportunity_id = :id";
                activityWhere = "a.opportunity_id = :id";
                stageWhere = "h.opportunity_id = :id";
                created = "select cast(o.created_at as char) at, 'CREATED' type, 'Deal opened' title, o.title detail, o.owner who from crm_opportunity o where o.id = :id";
            }
            default -> {
                String leads = "select l.id from crm_lead l where l.party_id = :id", deals = "select o.id from crm_opportunity o where o.party_id = :id";
                noteWhere = "n.party_id = :id or n.lead_id in (" + leads + ") or n.opportunity_id in (" + deals + ")";
                activityWhere = "a.party_id = :id or a.lead_id in (" + leads + ") or a.opportunity_id in (" + deals + ")";
                stageWhere = "h.opportunity_id in (" + deals + ")";
                created = "select cast(p.created_at as char) at, 'CREATED' type, 'Customer added' title, p.name detail, p.created_by who from party p where p.id = :id";
            }
        }
        String sql = "select at, type, title, detail, who from ("
                + "select cast(n.created_at as char) at, 'NOTE' type, 'Note' title, n.body detail, n.created_by who from crm_note n "
                + "where n.company_id = :company and n.tenant_id = :tenant and (" + noteWhere + ") "
                + "union all select cast(coalesce(a.done_at, a.created_at) as char), if(a.done_at is null, 'TODO', 'DONE'), concat(a.kind, ': ', a.subject), "
                + "concat(if(a.done_at is null, concat('Due ', a.due_date), concat('Done, was due ', a.due_date)), coalesce(concat(' — ', a.outcome), '')), a.owner from crm_activity a "
                + "where a.company_id = :company and a.tenant_id = :tenant and (" + activityWhere + ") "
                + "union all select cast(h.changed_at as char), 'STAGE', concat('Deal moved to ', h.to_stage), "
                + "concat((select o.title from crm_opportunity o where o.id = h.opportunity_id), coalesce(concat(' (from ', h.from_stage, ')'), '')), h.changed_by from crm_stage_history h "
                + "where h.company_id = :company and h.tenant_id = :tenant and (" + stageWhere + ") "
                + "union all " + created + ") t order by at desc limit 200";
        RequestContext c = RequestContext.get();
        return jdbc.sql(sql).param("id", id).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows();
    }

    /**
     * The record and its recent history as plain text for the AI assistant. It holds only what the salesperson can already see in the CRM:
     * no ids, no money from the books other than what a customer owes, and no other customers.
     */
    String describe(String kind, long id) {
        RequestContext c = RequestContext.get();
        StringBuilder out = new StringBuilder("Today is ").append(java.time.LocalDate.now(java.time.ZoneOffset.UTC)).append(".\n");
        switch (kind) {
            case "lead" -> {
                Map<String, Object> l = jdbc.sql("select name, contact, phone, email, source, status, notes, cast(created_at as date) added from crm_lead where id = ? and company_id = ? and tenant_id = ?")
                        .params(id, c.companyId(), c.tenantId()).query().singleRow();
                out.append("A sales lead.\n");
                line(out, l, "name", "contact", "phone", "email", "source", "status", "added", "notes");
                for (Map<String, Object> d : jdbc.sql("select title, stage, amount, probability, cast(expected_close as char) expectedClose, next_step nextStep from crm_opportunity where lead_id = ? and company_id = ? and tenant_id = ?")
                        .params(id, c.companyId(), c.tenantId()).query().listOfRows()) {
                    out.append("Deal: ");
                    line(out, d, "title", "stage", "amount", "probability", "expectedClose", "nextStep");
                }
            }
            case "deal" -> {
                Map<String, Object> d = jdbc.sql("""
                        select o.title, o.stage, o.amount, o.probability, cast(o.expected_close as char) expectedClose, o.next_step nextStep, o.lost_reason lostReason,
                          coalesce(p.name, l.name) who, cast(o.created_at as date) opened
                        from crm_opportunity o left join party p on p.id = o.party_id left join crm_lead l on l.id = o.lead_id
                        where o.id = ? and o.company_id = ? and o.tenant_id = ?""").params(id, c.companyId(), c.tenantId()).query().singleRow();
                out.append("A sales deal.\n");
                line(out, d, "title", "who", "stage", "amount", "probability", "expectedClose", "nextStep", "lostReason", "opened");
            }
            default -> {
                Map<String, Object> p = jdbc.sql("select name, contact_name contactName, phone, email, city, industry from party where id = ? and company_id = ? and tenant_id = ?")
                        .params(id, c.companyId(), c.tenantId()).query().singleRow();
                out.append("An existing customer.\n");
                line(out, p, "name", "contactName", "phone", "email", "city", "industry");
                Map<String, Object> money = jdbc.sql("""
                        select count(*) invoices, coalesce(sum(base_total), 0) invoiced, coalesce(sum(base_total - base_settled), 0) owes, cast(max(document_date) as char) lastInvoice
                        from trade_document where party_id = ? and company_id = ? and tenant_id = ? and document_type = 'SALES_INVOICE' and status = 'POSTED' and not is_deleted""")
                        .params(id, c.companyId(), c.tenantId()).query().singleRow();
                out.append("Account: ");
                line(out, money, "invoices", "invoiced", "owes", "lastInvoice");
            }
        }
        List<Map<String, Object>> history = new ArrayList<>(timeline(kind, id));
        Collections.reverse(history);
        int from = Math.max(0, history.size() - 25);
        out.append("History, oldest first:\n");
        for (Map<String, Object> h : history.subList(from, history.size())) {
            out.append("- ").append(h.get("at")).append(' ').append(h.get("title")).append(h.get("detail") == null ? "" : " — " + h.get("detail")).append('\n');
        }
        return out.toString();
    }

    private static void line(StringBuilder out, Map<String, Object> row, String... keys) {
        List<String> parts = new ArrayList<>();
        for (String k : keys) {
            Object v = row.get(k);
            if (v != null && !v.toString().isBlank()) {
                parts.add(k + ": " + v);
            }
        }
        out.append(String.join("; ", parts)).append('\n');
    }
}
