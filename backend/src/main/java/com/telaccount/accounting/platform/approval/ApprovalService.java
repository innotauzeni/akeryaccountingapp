package com.telaccount.accounting.platform.approval;

import com.telaccount.accounting.identity.domain.UserBranchAccess;
import com.telaccount.accounting.identity.infrastructure.UserBranchAccessRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.*;

/** One approval matrix for every module. Documents are referred to only by type and id. */
@Service
@Transactional
public class ApprovalService {
    private final ApprovalRuleRepository rules;
    private final ApprovalLevelRepository levels;
    private final ApprovalRequestRepository requests;
    private final ApprovalStepRepository steps;
    private final ApprovalActionRepository actions;
    private final UserBranchAccessRepository access;
    private final ApplicationEventPublisher events;
    private final LogService logs;
    private final org.springframework.jdbc.core.simple.JdbcClient jdbc;

    ApprovalService(ApprovalRuleRepository rules, ApprovalLevelRepository levels, ApprovalRequestRepository requests,
                    ApprovalStepRepository steps, ApprovalActionRepository actions, UserBranchAccessRepository access,
                    ApplicationEventPublisher events, LogService logs,
                    org.springframework.jdbc.core.simple.JdbcClient jdbc) {
        this.rules = rules;
        this.levels = levels;
        this.requests = requests;
        this.steps = steps;
        this.actions = actions;
        this.access = access;
        this.events = events;
        this.logs = logs;
        this.jdbc = jdbc;
    }

    /**
     * Highest priority first; then a branch rule beats a company rule, which beats an organisation rule; then the
     * highest starting amount. A default rule only applies when nothing else matches.
     */
    @Transactional(readOnly = true)
    public Optional<ApprovalRule> ruleFor(String documentType, Long companyId, Long branchId, BigDecimal amount) {
        return rules.findByDocumentTypeAndActiveTrue(documentType).stream()
                .filter(r -> r.getCompanyId() == null || r.getCompanyId().equals(companyId))
                .filter(r -> r.getBranchId() == null || r.getBranchId().equals(branchId))
                .filter(r -> amount.compareTo(r.getMinAmount()) >= 0
                        && (r.getMaxAmount() == null || amount.compareTo(r.getMaxAmount()) <= 0))
                .max(Comparator.comparing((ApprovalRule r) -> !r.isDefaultRule())
                        .thenComparingInt(ApprovalRule::getPriority)
                        .thenComparing(r -> r.getBranchId() != null)
                        .thenComparing(r -> r.getCompanyId() != null)
                        .thenComparing(ApprovalRule::getMinAmount).thenComparing(ApprovalRule::getId));
    }

    public void submit(ApprovalRule rule, Long documentId, Long branchId, String title, BigDecimal amount) {
        RequestContext c = RequestContext.get();
        ApprovalRequest request = new ApprovalRequest();
        request.setCompanyId(c.companyId());
        request.setBranchId(branchId);
        request.setDocumentType(rule.getDocumentType());
        request.setDocumentId(documentId);
        request.setTitle(title.length() > 250 ? title.substring(0, 250) : title);
        request.setAmount(amount);
        request.setRuleName(rule.getName());
        request.setSubmittedBy(c.userId());
        request.setSubmittedByName(c.actor());
        requests.save(request);
        List<ApprovalStep> created = new ArrayList<>();
        for (ApprovalLevel level : levels.findByRuleIdOrderByLevelNo(rule.getId())) {
            ApprovalStep step = new ApprovalStep();
            step.setRequestId(request.getId());
            step.setLevelNo(level.getLevelNo());
            step.setName(level.getName());
            step.setApproverType(level.getApproverType());
            step.setApproverIds(new HashSet<>(level.getApproverIds()));
            step.setAllowSelf(level.isAllowSelf());
            step.setRequiredCount(level.getRequiredCount());
            created.add(steps.save(step));
        }
        if (created.isEmpty()) {
            throw ApiException.bad("The approval rule has no steps");
        }
        announce(request, created.getFirst());
    }

    private void announce(ApprovalRequest request, ApprovalStep step) {
        events.publishEvent(new ApprovalStepOpened(RequestContext.get(), request.getCompanyId(), request.getBranchId(),
                request.getTitle(), step.getName(), step.getApproverType(), Set.copyOf(step.getApproverIds()), step.isAllowSelf()));
    }

    /** A withdrawn or edited document must be approved again from the start. */
    public void cancel(String documentType, Long documentId) {
        requests.findByDocumentTypeAndDocumentIdOrderById(documentType, documentId).stream()
                .filter(r -> r.getStatus().equals("PENDING") || r.getStatus().equals("APPROVED"))
                .forEach(r -> r.setStatus("CANCELLED"));
    }

    public void decide(Long requestId, boolean approve, String comment) {
        RequestContext c = RequestContext.get();
        ApprovalRequest request = requests.lock(requestId).orElseThrow(ApiException::notFound);
        if (!canDecide(request)) {
            throw ApiException.forbidden("You cannot decide this approval");
        }
        ApprovalAction action = new ApprovalAction();
        action.setRequestId(requestId);
        action.setLevelNo(request.getCurrentLevel());
        action.setUserId(c.userId());
        action.setUserName(c.actor());
        action.setAction(approve ? "APPROVED" : "REJECTED");
        action.setComment(comment);
        actions.save(action);
        logs.audit(approve ? "APPROVE" : "REJECT", request.getDocumentType(), request.getDocumentId(), null,
                Map.of("level", request.getCurrentLevel(), "comment", comment == null ? "" : comment));

        if (!approve) {
            request.setStatus("REJECTED");
            events.publishEvent(new ApprovalDecided(request.getDocumentType(), request.getDocumentId(), false));
            return;
        }
        List<ApprovalStep> all = steps.findByRequestIdOrderByLevelNo(requestId);
        ApprovalStep current = step(all, request.getCurrentLevel());
        long approvals = actions.findByRequestIdOrderById(requestId).stream()
                .filter(a -> a.getLevelNo() == request.getCurrentLevel() && a.getAction().equals("APPROVED")).count();
        if (approvals < current.getRequiredCount()) {
            return;
        }
        OptionalInt next = all.stream().mapToInt(ApprovalStep::getLevelNo).filter(n -> n > request.getCurrentLevel()).min();
        if (next.isPresent()) {
            request.setCurrentLevel(next.getAsInt());
            announce(request, step(all, next.getAsInt()));
        } else {
            request.setStatus("APPROVED");
            events.publishEvent(new ApprovalDecided(request.getDocumentType(), request.getDocumentId(), true));
        }
    }

    @Transactional(readOnly = true)
    public boolean canDecide(ApprovalRequest request) {
        RequestContext c = RequestContext.get();
        boolean visible = request.getCompanyId().equals(c.companyId())
                && (c.branchId() == null ? c.companyWide() : c.branchId().equals(request.getBranchId()));
        if (!visible || !request.getStatus().equals("PENDING")
                || !c.permissions().contains(approvePermission(request.getDocumentType()))) {
            return false;
        }
        boolean acted = actions.findByRequestIdOrderById(request.getId()).stream()
                .anyMatch(a -> a.getLevelNo() == request.getCurrentLevel() && a.getUserId().equals(c.userId()));
        if (acted) {
            return false;
        }
        ApprovalStep step = step(steps.findByRequestIdOrderByLevelNo(request.getId()), request.getCurrentLevel());
        if (!step.isAllowSelf() && request.getSubmittedBy().equals(c.userId())) {
            return false;
        }
        if (c.owner()) {
            return true;
        }
        if (step.getApproverType().equals("USER")) {
            return step.getApproverIds().contains(c.userId());
        }
        return access.findByUserId(c.userId()).stream().anyMatch((UserBranchAccess g) ->
                step.getApproverIds().contains(g.getRoleId()) && g.getCompanyId().equals(request.getCompanyId())
                        && (g.getBranchId() == null || g.getBranchId().equals(request.getBranchId())));
    }

    private String approvePermission(String documentType) {
        return jdbc.sql("select approve_permission from document_type where code = ?").param(documentType)
                .query(String.class).single();
    }

    public String route(String documentType) {
        return jdbc.sql("select route from document_type where code = ?").param(documentType).query(String.class).single();
    }

    private static ApprovalStep step(List<ApprovalStep> all, int level) {
        return all.stream().filter(s -> s.getLevelNo() == level).findFirst()
                .orElseThrow(() -> ApiException.bad("The approval rule has no levels"));
    }
}
