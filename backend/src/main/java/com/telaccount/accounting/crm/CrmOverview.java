package com.telaccount.accounting.crm;

import com.telaccount.accounting.platform.context.RequestContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.*;

/**
 * The sales picture on one page: how much is in the pipeline and how likely it is to land, how well deals are won and how fast, which
 * lead sources pay, who is performing, what is due, and which deals are going cold. Everything is for the selected company.
 * Nothing here is stored; it is worked out from the leads, deals and follow-ups each time.
 */
@Component
class CrmOverview {
    /** A deal nobody has touched for this many days is going cold. */
    static final int COLD_DAYS = 14;

    private final JdbcClient jdbc;
    private final LeadScoring scoring;
    private final CrmScope scope;

    CrmOverview(JdbcClient jdbc, LeadScoring scoring, CrmScope scope) {
        this.scope = scope;
        this.jdbc = jdbc;
        this.scoring = scoring;
    }

    /** A query limited to what the signed-in person may see: their own, their team's, or everyone's. */
    private JdbcClient.StatementSpec q(String sql) {
        return jdbc.sql(sql
                .replace("from crm_opportunity where company_id = ? and tenant_id = ?", "from crm_opportunity where company_id = ? and tenant_id = ?" + scope.and("owner"))
                .replace("from crm_lead where company_id = ? and tenant_id = ?", "from crm_lead where company_id = ? and tenant_id = ?" + scope.and("owner"))
                .replace("from crm_activity where company_id = ? and tenant_id = ?", "from crm_activity where company_id = ? and tenant_id = ?" + scope.activities("crm_activity"))
                .replace("where o.company_id = ? and o.tenant_id = ?", "where o.company_id = ? and o.tenant_id = ?" + scope.and("o.owner")));
    }

    Map<String, Object> build() {
        RequestContext c = RequestContext.get();
        long company = c.companyId(), tenant = c.tenantId();
        // first, before anything is read: scoring is committed on its own, and this request must be able to see it
        scoring.ensureScored(tenant, company);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("scope", scope.mode().name());

        Map<String, Object> open = q("select count(*) deals, coalesce(sum(amount), 0) value, coalesce(sum(amount * probability / 100), 0) weighted "
                + "from crm_opportunity where company_id = ? and tenant_id = ? and stage not in ('WON', 'LOST')").params(company, tenant).query().singleRow();
        Map<String, Object> recent = q("""
                select coalesce(sum(stage = 'WON'), 0) won, coalesce(sum(stage = 'LOST'), 0) lost, coalesce(sum(if(stage = 'WON', amount, 0)), 0) wonValue
                from crm_opportunity where company_id = ? and tenant_id = ? and closed_at >= utc_timestamp(6) - interval 90 day""").params(company, tenant).query().singleRow();
        Map<String, Object> year = q("""
                select coalesce(sum(if(stage = 'WON', amount, 0)), 0) wonValue, coalesce(sum(stage = 'WON'), 0) won,
                  avg(if(stage = 'WON', datediff(closed_at, created_at), null)) cycleDays
                from crm_opportunity where company_id = ? and tenant_id = ? and closed_at >= utc_timestamp(6) - interval 365 day""").params(company, tenant).query().singleRow();
        long won = num(recent.get("won")).longValue(), lost = num(recent.get("lost")).longValue();
        Map<String, Object> kpis = new LinkedHashMap<>();
        kpis.put("openDeals", open.get("deals"));
        kpis.put("openValue", open.get("value"));
        kpis.put("weightedValue", open.get("weighted"));
        kpis.put("won90", won);
        kpis.put("lost90", lost);
        kpis.put("wonValue90", recent.get("wonValue"));
        kpis.put("winRate", won + lost == 0 ? null : Math.round(100.0 * won / (won + lost)));
        kpis.put("wonValueYear", year.get("wonValue"));
        kpis.put("avgDeal", num(year.get("won")).longValue() == 0 ? null : num(year.get("wonValue")).divide(num(year.get("won")), 2, java.math.RoundingMode.HALF_UP));
        kpis.put("cycleDays", year.get("cycleDays") == null ? null : Math.round(num(year.get("cycleDays")).doubleValue()));
        out.put("kpis", kpis);

        // follow-ups
        out.put("followUps", q("""
                select coalesce(sum(done_at is null and due_date < utc_date()), 0) overdue, coalesce(sum(done_at is null and due_date = utc_date()), 0) today,
                  coalesce(sum(done_at is null and due_date > utc_date() and due_date <= utc_date() + interval 7 day), 0) week,
                  coalesce(sum(done_at >= utc_timestamp(6) - interval 7 day), 0) doneWeek
                from crm_activity where company_id = ? and tenant_id = ?""").params(company, tenant).query().singleRow());

        // leads: counted in the database from the kept scores, so it is quick however many there are
        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (String s : CrmController.LEAD_STATUSES) {
            byStatus.put(s, 0L);
        }
        long total = 0;
        for (Map<String, Object> r : q("select status, count(*) n from crm_lead where company_id = ? and tenant_id = ? group by status").params(company, tenant).query().listOfRows()) {
            byStatus.merge((String) r.get("status"), num(r.get("n")).longValue(), Long::sum);
            total += num(r.get("n")).longValue();
        }
        Map<String, Long> grades = new HashMap<>();
        for (Map<String, Object> r : q("select grade, count(*) n from crm_lead where company_id = ? and tenant_id = ? and status not in ('CONVERTED', 'LOST') group by grade").params(company, tenant).query().listOfRows()) {
            grades.put(String.valueOf(r.get("grade")), num(r.get("n")).longValue());
        }
        long newThisMonth = num(q("select count(*) from crm_lead where company_id = ? and tenant_id = ? and created_at >= utc_timestamp(6) - interval 30 day").params(company, tenant).query(Long.class).single()).longValue();
        long converted = byStatus.getOrDefault("CONVERTED", 0L);
        Map<String, Object> leadBox = new LinkedHashMap<>();
        leadBox.put("total", total);
        leadBox.put("newThisMonth", newThisMonth);
        leadBox.put("byStatus", byStatus);
        leadBox.put("hot", grades.getOrDefault("HOT", 0L));
        leadBox.put("warm", grades.getOrDefault("WARM", 0L));
        leadBox.put("cold", grades.getOrDefault("COLD", 0L));
        leadBox.put("conversionRate", total == 0 ? null : Math.round(100.0 * converted / total));
        leadBox.put("callFirst", q("select id, name, score, coalesce(phone, '') phone from crm_lead where company_id = ? and tenant_id = ? and grade = 'HOT' and status not in ('CONVERTED', 'LOST') order by score desc, id limit 5")
                .params(company, tenant).query().listOfRows());
        out.put("leads", leadBox);

        // pipeline by stage, in the order deals travel
        Map<String, Map<String, Object>> stages = new LinkedHashMap<>();
        for (String s : CrmController.STAGES) {
            stages.put(s, new LinkedHashMap<>(Map.of("stage", s, "deals", 0L, "value", BigDecimal.ZERO)));
        }
        q("select stage, count(*) deals, coalesce(sum(amount), 0) value from crm_opportunity where company_id = ? and tenant_id = ? group by stage")
                .params(company, tenant).query().listOfRows().forEach(r -> {
                    Map<String, Object> s = stages.get((String) r.get("stage"));
                    if (s != null) {
                        s.put("deals", r.get("deals"));
                        s.put("value", r.get("value"));
                    }
                });
        out.put("stages", stages.values());

        // where leads come from, and which sources turn into customers
        out.put("sources", q("""
                select coalesce(nullif(trim(source), ''), 'Not recorded') source, count(*) leads, coalesce(sum(status = 'CONVERTED'), 0) customers,
                  round(100 * coalesce(sum(status = 'CONVERTED'), 0) / count(*)) rate
                from crm_lead where company_id = ? and tenant_id = ? group by 1 order by leads desc limit 8""").params(company, tenant).query().listOfRows());

        // what is expected to close, month by month, plus what is already late and what has no date
        out.put("forecast", q("""
                select if(expected_close is null, 'No date', if(expected_close < utc_date(), 'Overdue', date_format(expected_close, '%Y-%m'))) period,
                  count(*) deals, coalesce(sum(amount), 0) value, coalesce(sum(amount * probability / 100), 0) weighted
                from crm_opportunity where company_id = ? and tenant_id = ? and stage not in ('WON', 'LOST')
                  and (expected_close is null or expected_close < utc_date() + interval 6 month)
                group by 1 order by if(period = 'Overdue', 0, if(period = 'No date', 2, 1)), period""").params(company, tenant).query().listOfRows());

        // wins and losses by month for the last six months
        out.put("months", q("""
                select date_format(closed_at, '%Y-%m') month, coalesce(sum(stage = 'WON'), 0) won, coalesce(sum(stage = 'LOST'), 0) lost,
                  coalesce(sum(if(stage = 'WON', amount, 0)), 0) wonValue, coalesce(sum(if(stage = 'LOST', amount, 0)), 0) lostValue
                from crm_opportunity where company_id = ? and tenant_id = ? and closed_at >= date_format(utc_date() - interval 5 month, '%Y-%m-01')
                group by 1 order by 1""").params(company, tenant).query().listOfRows());

        out.put("lostReasons", q("""
                select coalesce(nullif(trim(lost_reason), ''), 'No reason given') reason, count(*) deals, coalesce(sum(amount), 0) value
                from crm_opportunity where company_id = ? and tenant_id = ? and stage = 'LOST' and closed_at >= utc_timestamp(6) - interval 365 day
                group by 1 order by deals desc limit 6""").params(company, tenant).query().listOfRows());

        // people
        Map<String, Map<String, Object>> reps = new LinkedHashMap<>();
        q("select owner, count(*) deals, coalesce(sum(amount), 0) value from crm_opportunity where company_id = ? and tenant_id = ? and stage not in ('WON', 'LOST') group by owner")
                .params(company, tenant).query().listOfRows().forEach(r -> rep(reps, r).putAll(Map.of("openDeals", r.get("deals"), "openValue", r.get("value"))));
        q("select owner, count(*) deals, coalesce(sum(amount), 0) value from crm_opportunity where company_id = ? and tenant_id = ? and stage = 'WON' and closed_at >= utc_timestamp(6) - interval 365 day group by owner")
                .params(company, tenant).query().listOfRows().forEach(r -> rep(reps, r).putAll(Map.of("wonDeals", r.get("deals"), "wonValue", r.get("value"))));
        q("""
                select owner, coalesce(sum(done_at >= utc_timestamp(6) - interval 30 day), 0) done30, coalesce(sum(done_at is null and due_date < utc_date()), 0) overdue
                from crm_activity where company_id = ? and tenant_id = ? group by owner""")
                .params(company, tenant).query().listOfRows().forEach(r -> rep(reps, r).putAll(Map.of("done30", r.get("done30"), "overdue", r.get("overdue"))));
        Map<String, String> names = new HashMap<>();
        q("select email, full_name from app_user where tenant_id = ?").param(tenant).query().listOfRows()
                .forEach(r -> names.put(((String) r.get("email")).toLowerCase(Locale.ROOT), (String) r.get("full_name")));
        List<Map<String, Object>> people = new ArrayList<>();
        for (Map<String, Object> r : reps.values()) {
            Map<String, Object> m = new LinkedHashMap<>();
            String owner = (String) r.get("owner");
            m.put("owner", owner);
            m.put("name", owner == null ? "Nobody" : names.getOrDefault(owner.toLowerCase(Locale.ROOT), owner));
            for (String k : List.of("openDeals", "openValue", "wonDeals", "wonValue", "done30", "overdue")) {
                m.put(k, r.getOrDefault(k, 0));
            }
            people.add(m);
        }
        people.sort((a, b) -> num(b.get("wonValue")).add(num(b.get("openValue"))).compareTo(num(a.get("wonValue")).add(num(a.get("openValue")))));
        out.put("people", people);
        out.put("target", target(company, tenant, people, names));

        // deals that need a push
        out.put("atRisk", atRisk(company, tenant, 8));
        return out;
    }

    /** This month's targets against what has been won, for each person in view and in all. */
    private Map<String, Object> target(long company, long tenant, List<Map<String, Object>> people, Map<String, String> names) {
        String month = java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString().substring(0, 7);
        Map<String, BigDecimal> targets = new LinkedHashMap<>(), won = new LinkedHashMap<>();
        BigDecimal whole = null;
        for (Map<String, Object> r : jdbc.sql("select owner, amount from crm_target where company_id = ? and tenant_id = ? and month = ?").params(company, tenant, month).query().listOfRows()) {
            String owner = ((String) r.get("owner")).toLowerCase(Locale.ROOT);
            if (owner.isEmpty()) {
                whole = num(r.get("amount"));
            } else if (scope.sees(owner)) {
                targets.put(owner, num(r.get("amount")));
            }
        }
        for (Map<String, Object> r : q("select owner, coalesce(sum(amount), 0) value from crm_opportunity where company_id = ? and tenant_id = ? and stage = 'WON' and date_format(closed_at, '%Y-%m') = ? group by owner")
                .params(company, tenant, month).query().listOfRows()) {
            if (r.get("owner") != null) {
                won.merge(((String) r.get("owner")).toLowerCase(Locale.ROOT), num(r.get("value")), BigDecimal::add);
            }
        }
        Set<String> keys = new LinkedHashSet<>(targets.keySet());
        keys.addAll(won.keySet());
        List<Map<String, Object>> each = new ArrayList<>();
        BigDecimal sumTarget = BigDecimal.ZERO, sumWon = BigDecimal.ZERO;
        for (String k : keys) {
            BigDecimal t = targets.getOrDefault(k, BigDecimal.ZERO), w = won.getOrDefault(k, BigDecimal.ZERO);
            sumTarget = sumTarget.add(t);
            sumWon = sumWon.add(w);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("owner", k);
            m.put("name", names.getOrDefault(k, k));
            m.put("target", t);
            m.put("won", w);
            each.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("month", month);
        out.put("target", whole != null && scope.all() ? whole : sumTarget);
        out.put("won", sumWon);
        out.put("people", each);
        return out;
    }

    /** Open deals that nobody has touched for two weeks, or that are past the date they were due to close. Largest first. */
    List<Map<String, Object>> atRisk(long company, long tenant, int limit) {
        List<Map<String, Object>> found = q("""
                select * from (
                  select o.id, o.title, coalesce(p.name, l.name) who, o.stage, o.amount, o.owner, cast(o.expected_close as char) expectedClose, o.next_step nextStep,
                    datediff(utc_date(), cast(greatest(o.created_at,
                      coalesce((select max(h.changed_at) from crm_stage_history h where h.opportunity_id = o.id), o.created_at),
                      coalesce((select max(a.done_at) from crm_activity a where a.opportunity_id = o.id), o.created_at),
                      coalesce((select max(n.created_at) from crm_note n where n.opportunity_id = o.id), o.created_at)) as date)) idleDays,
                    o.expected_close is not null and o.expected_close < utc_date() pastDue
                  from crm_opportunity o left join party p on p.id = o.party_id left join crm_lead l on l.id = o.lead_id
                  where o.company_id = ? and o.tenant_id = ? and o.stage not in ('WON', 'LOST')) d
                where d.idleDays >= ? or d.pastDue order by d.amount desc limit ?""").params(company, tenant, COLD_DAYS, limit).query().listOfRows();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : found) {
            Map<String, Object> m = new LinkedHashMap<>(r);
            long idle = num(r.get("idleDays")).longValue();
            boolean late = r.get("pastDue") != null && num(r.get("pastDue")).intValue() == 1;
            m.put("reason", late && idle >= COLD_DAYS ? "Past its expected close date and untouched for " + idle + " days"
                    : late ? "Past its expected close date" : "Untouched for " + idle + " days");
            m.remove("pastDue");
            out.add(m);
        }
        return out;
    }

    private static Map<String, Object> rep(Map<String, Map<String, Object>> reps, Map<String, Object> row) {
        String owner = (String) row.get("owner");
        return reps.computeIfAbsent(owner == null ? "" : owner, k -> new LinkedHashMap<>(Collections.singletonMap("owner", owner)));
    }

    private static BigDecimal num(Object value) {
        return value == null ? BigDecimal.ZERO : value instanceof BigDecimal b ? b : new BigDecimal(value.toString());
    }
}
