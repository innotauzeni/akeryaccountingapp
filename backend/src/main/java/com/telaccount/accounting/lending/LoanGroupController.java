package com.telaccount.accounting.lending;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.*;

/** Groups of borrowers who meet together, with one officer, and whose loans are followed as a group. */
@RestController
@RequestMapping("/api/lending")
@Transactional
class LoanGroupController {
    record GroupRequest(@NotBlank @Size(max = 120) String name, Long officerId,
                        @Pattern(regexp = "MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY") String meetingDay, @Size(max = 250) String notes,
                        @Pattern(regexp = "ACTIVE|CLOSED") String status) {
    }

    record MemberRequest(@NotNull Long clientId, @Pattern(regexp = "MEMBER|CHAIR|TREASURER") String role) {
    }

    record GroupOfLoan(Long groupId) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    LoanGroupController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping("/groups")
    @PreAuthorize("hasAuthority('LON.GROUP.VIEW')")
    List<Map<String, Object>> list() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select g.id, g.name, g.status, g.meeting_day meetingDay, g.branch_id branchId, b.name branch, g.officer_id officerId, u.full_name officer,
                          (select count(*) from loan_group_member m where m.group_id = g.id) members,
                          (select count(*) from loan_application a where a.group_id = g.id and a.status = 'DISBURSED') loans,
                          (select coalesce(sum(a.base_outstanding), 0) from loan_application a where a.group_id = g.id and a.status = 'DISBURSED') principal,
                          (select coalesce(sum(s.base_arrears), 0) from loan_snapshot s join loan_application a on a.id = s.application_id where a.group_id = g.id) arrears
                        from loan_group g join branch b on b.id = g.branch_id left join app_user u on u.id = g.officer_id
                        where g.company_id = ? and g.tenant_id = ? and (? is null or g.branch_id = ?) order by g.name""")
                .params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query().listOfRows();
    }

    @GetMapping("/groups/{id}")
    @PreAuthorize("hasAuthority('LON.GROUP.VIEW')")
    Map<String, Object> one(@PathVariable long id) {
        Map<String, Object> g = find(id);
        Map<String, Object> out = new LinkedHashMap<>(g);
        out.put("members", jdbc.sql("""
                        select k.id clientId, k.full_name name, k.phone, m.role, cast(m.joined_on as char) joined,
                          (select coalesce(sum(a.base_outstanding), 0) from loan_application a where a.client_id = k.id and a.status = 'DISBURSED') owed
                        from loan_group_member m join loan_client k on k.id = m.client_id where m.group_id = ? order by k.full_name""").param(id).query().listOfRows());
        out.put("loans", jdbc.sql("""
                        select a.id, a.number, k.full_name client, a.status, a.amount, a.currency_code currencyCode, a.base_outstanding principal,
                          coalesce(s.days_in_arrears, 0) days, coalesce(s.arrears, 0) arrears
                        from loan_application a join loan_client k on k.id = a.client_id left join loan_snapshot s on s.application_id = a.id
                        where a.group_id = ? order by a.id desc""").param(id).query().listOfRows());
        return out;
    }

    @PostMapping("/groups")
    @PreAuthorize("hasAuthority('LON.GROUP.CREATE')")
    Map<String, Long> create(@Valid @RequestBody GroupRequest r) {
        RequestContext c = RequestContext.get();
        long branch = Lending.branch();
        officer(r.officerId());
        if (jdbc.sql("select count(*) from loan_group where company_id = ? and tenant_id = ? and name = ?").params(c.companyId(), c.tenantId(), r.name().trim())
                .query(Long.class).single() > 0) {
            throw ApiException.bad("There is already a group with that name");
        }
        jdbc.sql("insert into loan_group (tenant_id, company_id, branch_id, name, officer_id, meeting_day, notes, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, r.name().trim(), r.officerId() == null ? c.userId() : r.officerId(), r.meetingDay(), r.notes(), c.actor())).update();
        long id = jdbc.sql("select max(id) from loan_group where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single();
        logs.audit("CREATE", "LOAN_GROUP", id, null, r);
        return Map.of("id", id);
    }

    @PutMapping("/groups/{id}")
    @PreAuthorize("hasAuthority('LON.GROUP.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody GroupRequest r) {
        RequestContext c = RequestContext.get();
        find(id);
        officer(r.officerId());
        if (jdbc.sql("select count(*) from loan_group where company_id = ? and tenant_id = ? and name = ? and id <> ?").params(c.companyId(), c.tenantId(), r.name().trim(), id)
                .query(Long.class).single() > 0) {
            throw ApiException.bad("There is already a group with that name");
        }
        jdbc.sql("update loan_group set name = ?, officer_id = ?, meeting_day = ?, notes = ?, status = ? where id = ?")
                .params(Arrays.asList(r.name().trim(), r.officerId(), r.meetingDay(), r.notes(), r.status() == null ? "ACTIVE" : r.status(), id)).update();
        logs.audit("UPDATE", "LOAN_GROUP", id, null, r);
    }

    @DeleteMapping("/groups/{id}")
    @PreAuthorize("hasAuthority('LON.GROUP.DELETE')")
    void delete(@PathVariable long id) {
        find(id);
        if (jdbc.sql("select count(*) from loan_application where group_id = ?").param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("The group has loans: close it instead");
        }
        jdbc.sql("delete from loan_group_member where group_id = ?").param(id).update();
        jdbc.sql("delete from loan_group where id = ?").param(id).update();
        logs.audit("DELETE", "LOAN_GROUP", id, null, null);
    }

    @PostMapping("/groups/{id}/members")
    @PreAuthorize("hasAuthority('LON.GROUP.EDIT')")
    void addMember(@PathVariable long id, @Valid @RequestBody MemberRequest r) {
        RequestContext c = RequestContext.get();
        if (!"ACTIVE".equals(find(id).get("status"))) {
            throw ApiException.bad("The group is closed");
        }
        if (jdbc.sql("select count(*) from loan_client where id = ? and company_id = ? and tenant_id = ? and status = 'APPROVED'").params(r.clientId(), c.companyId(), c.tenantId())
                .query(Long.class).single() == 0) {
            throw ApiException.bad("Only an approved client can join a group");
        }
        if (jdbc.sql("select count(*) from loan_group_member where group_id = ? and client_id = ?").params(id, r.clientId()).query(Long.class).single() > 0) {
            throw ApiException.bad("The client is already in this group");
        }
        jdbc.sql("insert into loan_group_member (group_id, client_id, tenant_id, role, joined_on) values (?, ?, ?, ?, ?)")
                .params(id, r.clientId(), c.tenantId(), r.role() == null ? "MEMBER" : r.role(), LocalDate.now()).update();
        logs.audit("ADD_MEMBER", "LOAN_GROUP", id, null, r);
    }

    @DeleteMapping("/groups/{id}/members/{clientId}")
    @PreAuthorize("hasAuthority('LON.GROUP.EDIT')")
    void removeMember(@PathVariable long id, @PathVariable long clientId) {
        find(id);
        if (jdbc.sql("select count(*) from loan_application where group_id = ? and client_id = ? and status in ('PENDING','SUBMITTED','REFERRED','APPROVED','DISBURSED')").params(id, clientId)
                .query(Long.class).single() > 0) {
            throw ApiException.bad("The client has a loan in this group that is not finished");
        }
        jdbc.sql("delete from loan_group_member where group_id = ? and client_id = ?").params(id, clientId).update();
        logs.audit("REMOVE_MEMBER", "LOAN_GROUP", id, null, clientId);
    }

    /** Puts a loan in a group, or takes it out. The borrower must be a member. */
    @PutMapping("/applications/{id}/group")
    @PreAuthorize("hasAuthority('LON.APPLICATION.EDIT')")
    void place(@PathVariable long id, @RequestBody GroupOfLoan body) {
        RequestContext c = RequestContext.get();
        Long client = jdbc.sql("select client_id from loan_application where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        if (body.groupId() != null) {
            find(body.groupId());
            if (jdbc.sql("select count(*) from loan_group_member where group_id = ? and client_id = ?").params(body.groupId(), client).query(Long.class).single() == 0) {
                throw ApiException.bad("The borrower is not a member of that group");
            }
        }
        jdbc.sql("update loan_application set group_id = ? where id = ?").params(body.groupId(), id).update();
        logs.audit("GROUP", "LOAN_APPLICATION", id, null, body);
    }

    private Map<String, Object> find(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select g.id, g.name, g.status, g.meeting_day meetingDay, g.notes, g.branch_id branchId, b.name branch, g.officer_id officerId, u.full_name officer
                        from loan_group g join branch b on b.id = g.branch_id left join app_user u on u.id = g.officer_id
                        where g.id = ? and g.company_id = ? and g.tenant_id = ? and (? is null or g.branch_id = ?)""")
                .params(id, c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private void officer(Long id) {
        RequestContext c = RequestContext.get();
        if (id != null && jdbc.sql("select count(*) from user_branch_access where user_id = ? and company_id = ? and tenant_id = ? and not is_deleted").params(id, c.companyId(), c.tenantId())
                .query(Long.class).single() == 0) {
            throw ApiException.bad("That person has no access to this company");
        }
    }
}
