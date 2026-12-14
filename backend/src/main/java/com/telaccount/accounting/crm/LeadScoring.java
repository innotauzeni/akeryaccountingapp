package com.telaccount.accounting.crm;

import com.telaccount.accounting.platform.cluster.JobLock;
import com.telaccount.accounting.platform.context.RequestContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.*;

/**
 * The company's leads, each with its score. A score is worked out from the lead's own history, so it is kept on the lead (score, grade) and worked
 * out again when something about the lead changes (a deal, a follow-up, its status) and every night, because "spoken to in the last 7 days" ages.
 * That keeps a list of tens of thousands quick: a page of leads is read from the table, only that page is scored afresh, and "hot" or "best first"
 * need no sums over every lead.
 */
@Component
class LeadScoring {
    private static final Logger log = LoggerFactory.getLogger(LeadScoring.class);
    private static final int CHUNK = 1000;

    record Page(List<Map<String, Object>> items, long total, int page, int size) {
    }

    private final JdbcClient jdbc;
    private final CrmScope scope;
    private final JobLock jobs;

    LeadScoring(JdbcClient jdbc, CrmScope scope, JobLock jobs) {
        this.scope = scope;
        this.jdbc = jdbc;
        this.jobs = jobs;
    }

    private static final String COLUMNS = """
            select l.id, l.name, l.contact, l.phone, l.email, l.source, l.status, l.owner, l.notes, l.party_id partyId, cast(cast(l.created_at as date) as char) createdOn,
              datediff(utc_date(), cast(l.created_at as date)) ageDays,
              (select count(*) from crm_opportunity o where o.lead_id = l.id and o.stage not in ('WON', 'LOST')) openDeals,
              (select coalesce(sum(o.amount), 0) from crm_opportunity o where o.lead_id = l.id and o.stage not in ('WON', 'LOST')) openValue,
              (select datediff(utc_date(), cast(max(a.done_at) as date)) from crm_activity a
                where a.done_at is not null and (a.lead_id = l.id or a.opportunity_id in (select o.id from crm_opportunity o where o.lead_id = l.id))) talkedDaysAgo,
              (select count(*) from crm_activity a where a.done_at is null and a.due_date < utc_date()
                and (a.lead_id = l.id or a.opportunity_id in (select o.id from crm_opportunity o where o.lead_id = l.id))) overdue
            from crm_lead l""";

    /** The company's leads the person may see, up to 2,000, newest first, each scored afresh. For pick lists and small companies. */
    public List<Map<String, Object>> scored() {
        RequestContext c = RequestContext.get();
        return score(jdbc.sql(COLUMNS + " where l.company_id = ? and l.tenant_id = ? /*scope*/ order by l.id desc limit 2000".replace("/*scope*/", scope.and("l.owner")))
                .params(c.companyId(), c.tenantId()).query().listOfRows(), false);
    }

    /** One page of leads, filtered, searched and ordered in the database. grade is HOT, WARM, COLD, CUSTOMER or LOST; sort is score, new or name. */
    public Page page(String q, String status, String grade, String owner, String sort, int page, int size) {
        RequestContext c = RequestContext.get();
        int pageNo = Math.max(0, page), perPage = Math.max(1, Math.min(200, size));
        if ((grade != null && !grade.isBlank()) || "score".equals(sort)) {
            ensureScored(c.tenantId(), c.companyId());
        }
        StringBuilder where = new StringBuilder(" where l.company_id = ? and l.tenant_id = ?").append(scope.and("l.owner"));
        List<Object> params = new ArrayList<>(List.of(c.companyId(), c.tenantId()));
        if (q != null && !q.isBlank()) {
            String like = "%" + q.trim().toLowerCase(Locale.ROOT).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
            where.append(" and (lower(l.name) like ? or lower(l.contact) like ? or lower(l.phone) like ? or lower(l.email) like ?)");
            params.addAll(List.of(like, like, like, like));
        }
        if (status != null && !status.isBlank()) {
            where.append(" and l.status = ?");
            params.add(status);
        }
        if (grade != null && !grade.isBlank()) {
            switch (grade) {
                case "CUSTOMER" -> where.append(" and l.status = 'CONVERTED'");
                case "LOST" -> where.append(" and l.status = 'LOST'");
                default -> {
                    where.append(" and l.status not in ('CONVERTED', 'LOST') and l.grade = ?");
                    params.add(grade);
                }
            }
        }
        if (owner != null && !owner.isBlank()) {
            where.append(" and lower(l.owner) = ?");
            params.add(owner.trim().toLowerCase(Locale.ROOT));
        }
        long total = jdbc.sql("select count(*) from crm_lead l" + where).params(params).query(Long.class).single();
        String order = "score".equals(sort) ? " order by (l.status in ('CONVERTED', 'LOST')), l.score is null, l.score desc, l.id desc"
                : "name".equals(sort) ? " order by l.name, l.id" : " order by l.id desc";
        List<Long> ids = jdbc.sql("select l.id from crm_lead l" + where + order + " limit ? offset ?").params(concat(params, perPage, (long) pageNo * perPage)).query(Long.class).list();
        List<Map<String, Object>> rows = ids.isEmpty() ? List.of() : jdbc.sql(COLUMNS + " where l.id in (:ids)").param("ids", ids).query().listOfRows();
        Map<Long, Map<String, Object>> scored = new HashMap<>();
        for (Map<String, Object> m : score(rows, true)) {
            scored.put(((Number) m.get("id")).longValue(), m);
        }
        List<Map<String, Object>> items = new ArrayList<>();
        for (Long id : ids) {
            items.add(scored.get(id));
        }
        return new Page(items, total, pageNo, perPage);
    }

    /** Scores every lead of the company that has never been scored or has changed since, in chunks. It writes, so it has its own transaction even when asked from a screen that only reads. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void ensureScored(long tenant, long company) {
        for (int i = 0; i < 500; i++) {
            List<Long> ids = jdbc.sql("select id from crm_lead where company_id = ? and tenant_id = ? and scored_at is null order by id limit " + CHUNK)
                    .params(company, tenant).query(Long.class).list();
            if (ids.isEmpty()) {
                return;
            }
            store(jdbc.sql(COLUMNS + " where l.id in (:ids)").param("ids", ids).query().listOfRows());
        }
    }

    /** Scores every lead of the company again (the nightly job): time has passed, so some have cooled. */
    public void rescoreAll(long tenant, long company) {
        long after = 0;
        while (true) {
            List<Long> ids = jdbc.sql("select id from crm_lead where company_id = ? and tenant_id = ? and id > ? order by id limit " + CHUNK).params(company, tenant, after).query(Long.class).list();
            if (ids.isEmpty()) {
                return;
            }
            store(jdbc.sql(COLUMNS + " where l.id in (:ids)").param("ids", ids).query().listOfRows());
            after = ids.getLast();
        }
    }

    /** Shortly after the server starts, and every hour, score any lead that has not been scored, so the first person to open a big list does not wait. */
    @Scheduled(initialDelay = 30_000, fixedDelay = 3_600_000)
    void warmUp() {
        jobs.run("crm-warm", Duration.ofMinutes(30), true, () -> {
            record Who(long tenant, long company) {
            }
            for (Who w : jdbc.sql("select distinct tenant_id, company_id from crm_lead where scored_at is null").query((rs, i) -> new Who(rs.getLong(1), rs.getLong(2))).list()) {
                try {
                    ensureScored(w.tenant(), w.company());
                } catch (RuntimeException e) {
                    log.warn("Scoring the new leads of company {} failed: {}", w.company(), e.getMessage());
                }
            }
        });
    }

    @Scheduled(cron = "${app.crm.rescore-cron:0 30 2 * * *}")
    void nightly() {
        jobs.run("crm-rescore", Duration.ofMinutes(50), false, () -> {
            record Who(long tenant, long company) {
            }
            for (Who w : jdbc.sql("select distinct tenant_id, company_id from crm_lead").query((rs, i) -> new Who(rs.getLong(1), rs.getLong(2))).list()) {
                try {
                    rescoreAll(w.tenant(), w.company());
                } catch (RuntimeException e) {
                    log.warn("Rescoring the leads of company {} failed: {}", w.company(), e.getMessage());
                }
            }
        });
    }

    // ---- something about a lead changed: it will be scored again the next time scores are needed

    public void changed(long leadId) {
        jdbc.sql("update crm_lead set scored_at = null where id = ?").param(leadId).update();
    }

    public void changedByDeal(long dealId) {
        jdbc.sql("update crm_lead set scored_at = null where id = (select lead_id from crm_opportunity where id = ?)").param(dealId).update();
    }

    public void changedByActivity(long activityId) {
        jdbc.sql("""
                update crm_lead set scored_at = null where id in (
                  select a.lead_id from crm_activity a where a.id = ?
                  union select o.lead_id from crm_activity a join crm_opportunity o on o.id = a.opportunity_id where a.id = ?)""").params(activityId, activityId).update();
    }

    // ---- working out

    private List<Map<String, Object>> score(List<Map<String, Object>> rows, boolean keep) {
        List<Map<String, Object>> out = new ArrayList<>();
        List<Map<String, Object>> toStore = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            LeadScore.Result s = LeadScore.of(new LeadScore.Input((String) r.get("status"), filled(r.get("email")), filled(r.get("phone")), filled(r.get("contact")),
                    (String) r.get("source"), ((Number) r.get("openDeals")).intValue(), (BigDecimal) r.get("openValue"),
                    r.get("talkedDaysAgo") == null ? null : ((Number) r.get("talkedDaysAgo")).intValue(), ((Number) r.get("overdue")).intValue(),
                    ((Number) r.get("ageDays")).longValue()));
            Map<String, Object> m = new LinkedHashMap<>(r);
            m.put("score", s.score());
            m.put("grade", s.grade());
            m.put("scoreReasons", s.reasons());
            out.add(m);
            toStore.add(m);
        }
        if (keep) {
            storeScored(toStore);
        }
        return out;
    }

    private void store(List<Map<String, Object>> rows) {
        score(rows, true);
    }

    /** Writes the scores in one statement for a whole batch, which is many times quicker than a row at a time. */
    private void storeScored(List<Map<String, Object>> scored) {
        for (int from = 0; from < scored.size(); from += CHUNK) {
            List<Map<String, Object>> part = scored.subList(from, Math.min(scored.size(), from + CHUNK));
            StringBuilder sql = new StringBuilder("update crm_lead l join (");
            List<Object> values = new ArrayList<>();
            for (Map<String, Object> m : part) {
                sql.append(values.isEmpty() ? "" : " union all ").append("select cast(? as signed) id, cast(? as signed) score, cast(? as char(8)) grade");
                values.add(m.get("id"));
                values.add(m.get("score"));
                values.add(m.get("grade"));
            }
            sql.append(") v on v.id = l.id set l.score = v.score, l.grade = v.grade, l.scored_at = utc_timestamp(6)");
            jdbc.sql(sql.toString()).params(values).update();
        }
    }

    private static boolean filled(Object value) {
        return value instanceof String s && !s.isBlank();
    }

    private static List<Object> concat(List<Object> base, Object... more) {
        List<Object> out = new ArrayList<>(base);
        out.addAll(Arrays.asList(more));
        return out;
    }
}
