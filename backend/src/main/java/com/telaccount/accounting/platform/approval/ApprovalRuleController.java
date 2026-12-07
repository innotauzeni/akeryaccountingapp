package com.telaccount.accounting.platform.approval;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.*;
import java.util.stream.Collectors;

/** The approval matrix: rules for the selected company, or for every company of the organisation. */
@RestController
@RequestMapping("/api/approval-rules")
@Transactional
class ApprovalRuleController {
    record StepRequest(@NotBlank @Size(max = 80) String name, @NotBlank @Pattern(regexp = "ROLE|USER") String approverType,
                       @NotEmpty Set<Long> approverIds, @Min(1) @Max(20) int requiredCount, boolean allowSelf) {
    }

    record RuleRequest(@NotBlank @Size(max = 100) String name, @NotBlank String documentType, @Min(0) @Max(100000) int priority,
                       @Size(max = 250) String description, @NotBlank @Pattern(regexp = "ORGANISATION|COMPANY") String scope,
                       Long branchId, @NotNull @PositiveOrZero BigDecimal minAmount, @PositiveOrZero BigDecimal maxAmount,
                       boolean active, boolean defaultRule, @NotEmpty @Size(max = 20) List<@Valid StepRequest> steps) {
    }

    record Detail(Long id, String name, String documentType, int priority, String description, String scope, Long branchId,
                  BigDecimal minAmount, BigDecimal maxAmount, boolean active, boolean defaultRule, List<StepRequest> steps) {
    }

    record Row(Long id, String name, String documentType, int priority, String appliesTo, BigDecimal minAmount,
               BigDecimal maxAmount, String levels, boolean defaultRule, boolean active) {
    }

    record Choice(Object id, String name) {
    }

    private final ApprovalRuleRepository rules;
    private final ApprovalLevelRepository levels;
    private final AccessGuard guard;
    private final JdbcClient jdbc;
    private final LogService logs;

    ApprovalRuleController(ApprovalRuleRepository rules, ApprovalLevelRepository levels, AccessGuard guard,
                           JdbcClient jdbc, LogService logs) {
        this.rules = rules;
        this.levels = levels;
        this.guard = guard;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('APR.RULE.VIEW')")
    public PageResult<Row> list(@RequestParam Map<String, String> params) {
        Map<Object, String> branches = names("branches");
        List<Row> rows = rules.findAll().stream().filter(this::visible)
                .sorted(Comparator.comparingInt(ApprovalRule::getPriority).reversed().thenComparing(ApprovalRule::getName))
                .map(r -> new Row(r.getId(), r.getName(), r.getDocumentType(), r.getPriority(),
                        r.getCompanyId() == null ? "All companies" : r.getBranchId() == null ? "All branches" : branches.get(r.getBranchId()),
                        r.getMinAmount(), r.getMaxAmount(),
                        levels.findByRuleIdOrderByLevelNo(r.getId()).stream()
                                .map(l -> l.getName() + " (" + l.getRequiredCount() + ")").collect(Collectors.joining(" → ")),
                        r.isDefaultRule(), r.isActive()))
                .toList();
        return Listing.inMemory(rows, params, r -> r.name() + " " + r.documentType() + " " + r.appliesTo() + " " + r.levels());
    }

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('APR.RULE.VIEW')")
    public Map<String, List<Choice>> options() {
        return Map.of("documentTypes", choices("documentTypes"), "branches", choices("branches"),
                "roles", choices("roles"), "users", choices("users"));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('APR.RULE.VIEW')")
    public Detail one(@PathVariable long id) {
        ApprovalRule r = find(id);
        return new Detail(r.getId(), r.getName(), r.getDocumentType(), r.getPriority(), r.getDescription(),
                r.getCompanyId() == null ? "ORGANISATION" : "COMPANY", r.getBranchId(), r.getMinAmount(), r.getMaxAmount(),
                r.isActive(), r.isDefaultRule(),
                levels.findByRuleIdOrderByLevelNo(id).stream().map(l -> new StepRequest(l.getName(), l.getApproverType(),
                        Set.copyOf(l.getApproverIds()), l.getRequiredCount(), l.isAllowSelf())).toList());
    }

    @PostMapping
    @PreAuthorize("hasAuthority('APR.RULE.CREATE')")
    public Map<String, Long> create(@Valid @RequestBody RuleRequest r) {
        return Map.of("id", save(new ApprovalRule(), r));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('APR.RULE.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody RuleRequest r) {
        ApprovalRule rule = find(id);
        if (rule.getCompanyId() == null) {
            requireEveryCompany();
        }
        save(rule, r);
    }

    private Long save(ApprovalRule rule, RuleRequest r) {
        guard.requireCompanyWide();
        boolean organisation = r.scope().equals("ORGANISATION");
        if (organisation) {
            requireEveryCompany();
        }
        if (r.maxAmount() != null && r.maxAmount().compareTo(r.minAmount()) < 0) {
            throw ApiException.bad("The maximum amount is below the minimum");
        }
        Set<Object> types = names("documentTypes").keySet(), roles = names("roles").keySet(), users = names("users").keySet();
        if (!types.contains(r.documentType())) {
            throw ApiException.bad("Unknown document type");
        }
        if (!organisation && r.branchId() != null && !names("branches").containsKey(r.branchId())) {
            throw ApiException.bad("That branch is not part of the company");
        }
        for (StepRequest s : r.steps()) {
            if (!(s.approverType().equals("ROLE") ? roles : users).containsAll(s.approverIds())) {
                throw ApiException.bad("Step \"" + s.name() + "\" has an unknown approver");
            }
            if (s.approverType().equals("USER") && s.requiredCount() > s.approverIds().size()) {
                throw ApiException.bad("Step \"" + s.name() + "\" needs more approvals than the people chosen");
            }
        }
        rule.setName(r.name());
        rule.setDocumentType(r.documentType());
        rule.setPriority(r.priority());
        rule.setDescription(r.description());
        rule.setCompanyId(organisation ? null : company());
        rule.setBranchId(organisation ? null : r.branchId());
        rule.setMinAmount(r.minAmount());
        rule.setMaxAmount(r.maxAmount());
        rule.setActive(r.active());
        rule.setDefaultRule(r.defaultRule());
        rules.save(rule);
        // Documents already submitted keep their own copy of the steps.
        levels.deleteAll(levels.findByRuleIdOrderByLevelNo(rule.getId()));
        levels.flush();
        int number = 0;
        for (StepRequest s : r.steps()) {
            ApprovalLevel level = new ApprovalLevel();
            level.setRuleId(rule.getId());
            level.setLevelNo(++number);
            level.setName(s.name());
            level.setApproverType(s.approverType());
            level.setApproverIds(new HashSet<>(s.approverIds()));
            level.setRequiredCount(s.requiredCount());
            level.setAllowSelf(s.allowSelf());
            levels.save(level);
        }
        logs.audit("SAVE", "ApprovalRule", rule.getId(), null, r);
        return rule.getId();
    }

    private ApprovalRule find(long id) {
        return rules.findById(id).filter(this::visible).orElseThrow(ApiException::notFound);
    }

    private boolean visible(ApprovalRule r) {
        return r.getCompanyId() == null || r.getCompanyId().equals(RequestContext.get().companyId());
    }

    /** A rule for the whole organisation affects every company, so its author must run every company. */
    private void requireEveryCompany() {
        RequestContext c = RequestContext.get();
        if (!c.owner() && jdbc.sql("""
                        select count(*) from company co where co.tenant_id = ? and not exists (select 1 from user_branch_access a
                          where a.company_id = co.id and a.user_id = ? and a.branch_id is null and not a.is_deleted)""")
                .params(c.tenantId(), c.userId()).query(Long.class).single() > 0) {
            throw ApiException.forbidden("Only someone with access to every company can set an organisation-wide rule");
        }
    }

    private Map<Object, String> names(String list) {
        return choices(list).stream().collect(Collectors.toMap(Choice::id, Choice::name));
    }

    private List<Choice> choices(String list) {
        RequestContext c = RequestContext.get();
        var query = switch (list) {
            case "documentTypes" -> jdbc.sql("select code id, name from document_type where approve_permission is not null order by name");
            case "branches" -> jdbc.sql("select id, name from branch where company_id = ? and tenant_id = ? order by name")
                    .params(company(), c.tenantId());
            case "roles" -> jdbc.sql("select id, name from role where tenant_id = ? and not is_deleted and (company_id is null or company_id = ?) order by name")
                    .params(c.tenantId(), company());
            default -> jdbc.sql("select id, concat(full_name, ' (', email, ')') name from app_user "
                    + "where tenant_id = ? and active and not system_owner order by full_name").param(c.tenantId());
        };
        boolean text = list.equals("documentTypes");
        return query.query((rs, i) -> new Choice(text ? rs.getString("id") : (Object) rs.getLong("id"), rs.getString("name"))).list();
    }

    private static Long company() {
        return RequestContext.get().companyId();
    }
}
