package com.telaccount.accounting.crm;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * Sales teams (who leads whom, which decides what a team leader may see), monthly sales targets, and the switch for the daily email.
 * Teams belong to a company. Nothing here touches the books.
 */
@RestController
@RequestMapping("/api/crm")
@Transactional
class CrmTeamController {
    record Name(@NotBlank @Size(max = 80) String name) {
    }

    record Member(@NotBlank @Size(max = 190) String email, boolean lead) {
    }

    record Members(@NotNull @Size(max = 200) List<@Valid Member> members) {
    }

    record Target(@NotBlank @Pattern(regexp = "\\d{4}-(0[1-9]|1[0-2])") String month, @Size(max = 190) String owner,
                  @NotNull @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal amount, @Min(1) @Max(24) Integer months) {
    }

    /** A switch left out is left as it is. The limit on AI and the largest discount are set as sent: leave them out (null) to take the limit away. */
    record Setting(Boolean digestEnabled, Boolean aiEnabled, @Min(1) @Max(10000) Integer aiPerHour, @DecimalMin("0") @DecimalMax("100") @Digits(integer = 3, fraction = 2) BigDecimal maxDiscount) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final CrmScope scope;
    private final CrmDigest digest;

    CrmTeamController(JdbcClient jdbc, LogService logs, CrmScope scope, CrmDigest digest) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.scope = scope;
        this.digest = digest;
    }

    // ---- teams

    @GetMapping("/teams")
    @PreAuthorize("hasAuthority('CRM.TEAM.VIEW')")
    Map<String, Object> teams() {
        RequestContext c = RequestContext.get();
        List<Map<String, Object>> teams = new ArrayList<>();
        for (Map<String, Object> t : jdbc.sql("select id, name from crm_team where company_id = ? and tenant_id = ? order by name").params(c.companyId(), c.tenantId()).query().listOfRows()) {
            Map<String, Object> m = new LinkedHashMap<>(t);
            m.put("members", jdbc.sql("select m.email, u.full_name name, m.is_lead isLead from crm_team_member m left join app_user u on u.tenant_id = m.tenant_id and lower(u.email) = lower(m.email) "
                    + "where m.team_id = ? order by m.is_lead desc, u.full_name").param(t.get("id")).query().listOfRows());
            teams.add(m);
        }
        return Map.of("teams", teams, "people", people(), "mode", scope.mode().name());
    }

    @PostMapping("/teams")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    Map<String, Object> addTeam(@Valid @RequestBody Name r) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into crm_team (tenant_id, company_id, name, created_at) values (?, ?, ?, utc_timestamp(6))").params(c.tenantId(), c.companyId(), r.name().trim()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("A team with that name already exists");
        }
        long id = jdbc.sql("select last_insert_id()").query(Long.class).single();
        logs.audit("CREATE", "CrmTeam", id, null, r);
        return Map.of("id", id);
    }

    @PutMapping("/teams/{id}")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    void rename(@PathVariable long id, @Valid @RequestBody Name r) {
        team(id);
        try {
            jdbc.sql("update crm_team set name = ? where id = ?").params(r.name().trim(), id).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("A team with that name already exists");
        }
        logs.audit("UPDATE", "CrmTeam", id, null, r);
    }

    @DeleteMapping("/teams/{id}")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    void remove(@PathVariable long id) {
        team(id);
        jdbc.sql("delete from crm_team where id = ?").param(id).update();
        logs.audit("DELETE", "CrmTeam", id, null, null);
    }

    /** Replaces the people in a team. A leader sees the work of everyone in the team if their role allows "See my team's". */
    @PutMapping("/teams/{id}/members")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    void members(@PathVariable long id, @Valid @RequestBody Members r) {
        team(id);
        RequestContext c = RequestContext.get();
        Map<String, Boolean> chosen = new LinkedHashMap<>();
        for (Member m : r.members()) {
            String email = jdbc.sql("select email from app_user where tenant_id = ? and lower(email) = lower(?) and active and not is_deleted and system_owner = 0")
                    .params(c.tenantId(), m.email().trim()).query(String.class).optional().orElseThrow(() -> ApiException.bad("Choose people from your own users"));
            chosen.merge(email, m.lead(), (a, b) -> a || b);
        }
        jdbc.sql("delete from crm_team_member where team_id = ?").param(id).update();
        for (Map.Entry<String, Boolean> e : chosen.entrySet()) {
            jdbc.sql("insert into crm_team_member (tenant_id, team_id, email, is_lead) values (?, ?, ?, ?)").params(c.tenantId(), id, e.getKey(), e.getValue()).update();
        }
        logs.audit("UPDATE", "CrmTeam", id, null, Map.of("members", chosen.size()));
    }

    // ---- targets

    /** Each person's target for a month, and what they have won in it. A person sees themselves, a team leader their team, an administrator everyone. */
    @GetMapping("/targets")
    @PreAuthorize("hasAuthority('CRM.TEAM.VIEW')")
    Map<String, Object> targets(@RequestParam(required = false) @Pattern(regexp = "\\d{4}-(0[1-9]|1[0-2])") String month) {
        RequestContext c = RequestContext.get();
        String m = month == null ? LocalDate.now().toString().substring(0, 7) : month;
        Map<String, BigDecimal> targets = new HashMap<>(), won = new HashMap<>();
        BigDecimal whole = null;
        for (Map<String, Object> r : jdbc.sql("select owner, amount from crm_target where company_id = ? and tenant_id = ? and month = ?").params(c.companyId(), c.tenantId(), m).query().listOfRows()) {
            String owner = ((String) r.get("owner")).toLowerCase(Locale.ROOT);
            if (owner.isEmpty()) {
                whole = (BigDecimal) r.get("amount");
            } else {
                targets.put(owner, (BigDecimal) r.get("amount"));
            }
        }
        for (Map<String, Object> r : jdbc.sql("select lower(owner) owner, coalesce(sum(amount), 0) value from crm_opportunity where company_id = ? and tenant_id = ? and stage = 'WON' "
                + "and date_format(closed_at, '%Y-%m') = ? group by lower(owner)").params(c.companyId(), c.tenantId(), m).query().listOfRows()) {
            won.put((String) r.get("owner"), (BigDecimal) r.get("value"));
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        BigDecimal sumTarget = BigDecimal.ZERO, sumWon = BigDecimal.ZERO;
        for (Map<String, Object> p : people()) {
            String email = ((String) p.get("email")).toLowerCase(Locale.ROOT);
            if (!scope.sees(email)) {
                continue;
            }
            BigDecimal t = targets.getOrDefault(email, BigDecimal.ZERO), w = won.getOrDefault(email, BigDecimal.ZERO);
            sumTarget = sumTarget.add(t);
            sumWon = sumWon.add(w);
            Map<String, Object> row = new LinkedHashMap<>(p);
            row.put("target", t);
            row.put("won", w);
            rows.add(row);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("month", m);
        out.put("people", rows);
        out.put("sumTarget", sumTarget);
        out.put("sumWon", sumWon);
        out.put("companyTarget", scope.all() ? whole : null);
        out.put("canEdit", c.permissions().contains("CRM.TEAM.EDIT"));
        return out;
    }

    /** Sets a target for one person (or, with no owner, for the whole company), for one month or for the next several. */
    @PutMapping("/targets")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    void setTarget(@Valid @RequestBody Target r) {
        RequestContext c = RequestContext.get();
        String owner = r.owner() == null ? "" : r.owner().trim();
        if (!owner.isEmpty()) {
            owner = jdbc.sql("select email from app_user where tenant_id = ? and lower(email) = lower(?) and active and not is_deleted and system_owner = 0")
                    .params(c.tenantId(), owner).query(String.class).optional().orElseThrow(() -> ApiException.bad("Choose one of your own users"));
        } else if (!scope.all()) {
            throw ApiException.forbidden("Only someone who can see everyone's work sets the company target");
        }
        if (!owner.isEmpty() && !scope.sees(owner)) {
            throw ApiException.forbidden("You can set targets for yourself and the people in your teams");
        }
        YearMonth start = YearMonth.parse(r.month());
        int months = r.months() == null ? 1 : r.months();
        for (int i = 0; i < months; i++) {
            jdbc.sql("insert into crm_target (tenant_id, company_id, owner, month, amount) values (?, ?, ?, ?, ?) on duplicate key update amount = values(amount)")
                    .params(c.tenantId(), c.companyId(), owner, start.plusMonths(i).toString(), r.amount()).update();
        }
        logs.audit("UPDATE", "CrmTarget", owner.isEmpty() ? "company" : owner, null, r);
    }

    // ---- the daily email

    @GetMapping("/settings")
    @PreAuthorize("hasAuthority('CRM.TEAM.VIEW')")
    Map<String, Object> settings() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("digestEnabled", false);
        out.put("aiEnabled", true);
        out.put("aiPerHour", null);
        out.put("maxDiscount", null);
        jdbc.sql("select digest_enabled digestEnabled, ai_enabled aiEnabled, ai_per_hour aiPerHour, max_discount maxDiscount from crm_setting where company_id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().ifPresent(out::putAll);
        out.put("canApprove", c.permissions().contains("CRM.PIPELINE.APPROVE"));
        return out;
    }

    @PutMapping("/settings")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    void setSettings(@Valid @RequestBody Setting r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> now = settings();
        boolean digest = r.digestEnabled() != null ? r.digestEnabled() : Boolean.TRUE.equals(now.get("digestEnabled")) || Integer.valueOf(1).equals(now.get("digestEnabled"));
        boolean ai = r.aiEnabled() != null ? r.aiEnabled() : !(Boolean.FALSE.equals(now.get("aiEnabled")) || Integer.valueOf(0).equals(now.get("aiEnabled")));
        jdbc.sql("insert into crm_setting (company_id, tenant_id, digest_enabled, ai_enabled, ai_per_hour, max_discount, updated_by, updated_at) values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6)) "
                        + "on duplicate key update digest_enabled = values(digest_enabled), ai_enabled = values(ai_enabled), ai_per_hour = values(ai_per_hour), max_discount = values(max_discount), "
                        + "updated_by = values(updated_by), updated_at = values(updated_at)")
                .params(Arrays.asList(c.companyId(), c.tenantId(), digest, ai, r.aiPerHour(), r.maxDiscount(), c.actor())).update();
        logs.audit("UPDATE", "CrmSetting", c.companyId(), null, r);
    }

    /** What the email to the signed-in person would say today. */
    @GetMapping("/digest/preview")
    @PreAuthorize("hasAuthority('CRM.ACTIVITY.VIEW')")
    Map<String, Object> preview() {
        RequestContext c = RequestContext.get();
        String name = jdbc.sql("select full_name from app_user where id = ?").param(c.userId()).query(String.class).optional().orElse("");
        String company = jdbc.sql("select name from company where id = ?").param(c.companyId()).query(String.class).optional().orElse("");
        String text = digest.compose(c.tenantId(), c.companyId(), c.email(), name, company, LocalDate.now());
        return Collections.singletonMap("text", text);
    }

    /** Sends today's email now to everyone who has something due (for trying it out, or after a quiet day). */
    @PostMapping("/digest/send")
    @PreAuthorize("hasAuthority('CRM.TEAM.EDIT')")
    Map<String, Object> sendNow() {
        RequestContext c = RequestContext.get();
        CrmDigest.Outcome o = digest.sendAll(c.tenantId(), c.companyId(), true);
        logs.audit("SEND", "CrmDigest", c.companyId(), null, Map.of("sent", o.sent()));
        return Map.of("sent", o.sent(), "nothingToSay", o.nothingToSay(), "failed", o.failed());
    }

    private List<Map<String, Object>> people() {
        return jdbc.sql("select email, full_name name from app_user where tenant_id = ? and active and not is_deleted and system_owner = 0 order by full_name")
                .param(RequestContext.get().tenantId()).query().listOfRows();
    }

    private void team(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from crm_team where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }
}
