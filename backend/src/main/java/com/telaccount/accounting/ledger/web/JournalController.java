package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.domain.Journal;
import com.telaccount.accounting.ledger.infrastructure.JournalRepository;
import com.telaccount.accounting.platform.approval.*;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;

@RestController
@RequestMapping("/api")
class JournalController {
    private static final Listing JOURNALS = Listing.of("journalNumber,description,reference", "status,currencyCode",
            "journalNumber,journalDate,baseTotal,status");

    record LineRequest(@NotNull Long accountId, @Size(max = 250) String description, BigDecimal debit, BigDecimal credit, Long costCentreId) {
    }

    record JournalRequest(@NotNull LocalDate journalDate, @NotBlank String currencyCode, BigDecimal exchangeRate,
                          @NotBlank @Size(max = 250) String description, @Size(max = 60) String reference,
                          @NotNull @Size(max = 500) List<@Valid LineRequest> lines) {
        JournalService.Draft draft() {
            return new JournalService.Draft(journalDate, currencyCode, exchangeRate, description, reference,
                    lines.stream().map(l -> new JournalService.Line(l.accountId(), l.description(), l.debit(), l.credit(), l.costCentreId())).toList());
        }
    }

    record Row(Long id, String journalNumber, LocalDate journalDate, String description, String reference,
               String currencyCode, BigDecimal total, BigDecimal baseTotal, String status) {
        static Row of(Journal j) {
            return new Row(j.getId(), j.getJournalNumber(), j.getJournalDate(), j.getDescription(), j.getReference(),
                    j.getCurrencyCode(), j.getTotal(), j.getBaseTotal(), j.getStatus());
        }
    }

    record LineView(Long accountId, String description, BigDecimal debit, BigDecimal credit,
                    BigDecimal baseDebit, BigDecimal baseCredit, Long costCentreId) {
    }

    record Step(int level, String user, String action, String comment, Instant at) {
    }

    record Detail(Row journal, BigDecimal exchangeRate, Long branchId, Long reversalOfId, String createdBy,
                  String postedBy, boolean needsApproval, List<LineView> lines, List<Step> history) {
    }

    record Reversal(@NotNull LocalDate date) {
    }

    record Decision(boolean approve, @Size(max = 500) String comment) {
    }

    record Pending(Long id, Long documentId, String title, BigDecimal amount, String rule, int level,
                   String submittedBy, Instant submittedAt, boolean canDecide, String route) {
    }

    private final JournalService service;
    private final JournalRepository journals;
    private final ApprovalService approvals;
    private final ApprovalRequestRepository requests;
    private final ApprovalActionRepository actions;

    JournalController(JournalService service, JournalRepository journals, ApprovalService approvals,
                      ApprovalRequestRepository requests, ApprovalActionRepository actions) {
        this.service = service;
        this.journals = journals;
        this.approvals = approvals;
        this.requests = requests;
        this.actions = actions;
    }

    @GetMapping("/journals")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.VIEW')")
    PageResult<Row> list(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        Specification<Journal> scope = (root, query, cb) -> c.branchId() != null
                ? cb.and(cb.equal(root.get("companyId"), c.companyId()), cb.equal(root.get("branchId"), c.branchId()))
                : cb.equal(root.get("companyId"), c.companyId());
        return PageResult.of(journals.findAll(JOURNALS.<Journal>where(params).and(scope).and(dated(params)), JOURNALS.page(params)), Row::of);
    }

    /** dateFrom and dateTo apply to the journal date, not to when the row was typed. */
    private static Specification<Journal> dated(Map<String, String> params) {
        return (root, query, cb) -> {
            String from = params.getOrDefault("dateFrom", ""), to = params.getOrDefault("dateTo", "");
            var where = cb.conjunction();
            if (!from.isBlank()) {
                where = cb.and(where, cb.greaterThanOrEqualTo(root.get("journalDate"), LocalDate.parse(from)));
            }
            if (!to.isBlank()) {
                where = cb.and(where, cb.lessThanOrEqualTo(root.get("journalDate"), LocalDate.parse(to)));
            }
            return where;
        };
    }

    @GetMapping("/journals/{id}")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.VIEW')")
    @Transactional(readOnly = true)
    public Detail one(@PathVariable long id) {
        Journal j = service.find(id);
        List<Step> history = requests.findByDocumentTypeAndDocumentIdOrderById("JOURNAL", id).stream()
                .flatMap(r -> actions.findByRequestIdOrderById(r.getId()).stream())
                .map(a -> new Step(a.getLevelNo(), a.getUserName(), a.getAction(), a.getComment(), a.getCreatedAt()))
                .toList();
        boolean open = j.getStatus().equals("DRAFT") || j.getStatus().equals("REJECTED");
        return new Detail(Row.of(j), j.getExchangeRate(), j.getBranchId(), j.getReversalOfId(), j.getCreatedBy(),
                j.getPostedBy(), open && service.rule(j).isPresent(),
                j.getLines().stream().map(l -> new LineView(l.getAccountId(), l.getDescription(), l.getDebit(),
                        l.getCredit(), l.getBaseDebit(), l.getBaseCredit(), l.getCostCentreId())).toList(),
                history);
    }

    @PostMapping("/journals")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.CREATE')")
    Map<String, Long> create(@Valid @RequestBody JournalRequest r) {
        return Map.of("id", service.create(r.draft()).getId());
    }

    @PutMapping("/journals/{id}")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody JournalRequest r) {
        service.update(id, r.draft());
    }

    @DeleteMapping("/journals/{id}")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.DELETE')")
    void delete(@PathVariable long id) {
        service.delete(id);
    }

    @PostMapping("/journals/{id}/submit")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.SUBMIT')")
    void submit(@PathVariable long id) {
        service.submit(id);
    }

    @PostMapping("/journals/{id}/withdraw")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.SUBMIT')")
    void withdraw(@PathVariable long id) {
        service.withdraw(id);
    }

    @PostMapping("/journals/{id}/post")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.POST')")
    void post(@PathVariable long id) {
        service.post(id);
    }

    @PostMapping("/journals/{id}/reverse")
    @PreAuthorize("hasAuthority('FIN.JOURNAL.REVERSE')")
    Map<String, Long> reverse(@PathVariable long id, @Valid @RequestBody Reversal body) {
        return Map.of("id", service.reverse(id, body.date()).getId());
    }

    @GetMapping("/approvals")
    @PreAuthorize("hasAuthority('APR.INBOX.VIEW')")
    PageResult<Pending> pending(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Pending> rows = requests.findByCompanyIdAndStatusOrderById(c.companyId(), "PENDING").stream()
                .filter(r -> c.branchId() == null ? c.companyWide() : c.branchId().equals(r.getBranchId()))
                .map(r -> new Pending(r.getId(), r.getDocumentId(), r.getTitle(), r.getAmount(), r.getRuleName(),
                        r.getCurrentLevel(), r.getSubmittedByName(), r.getCreatedAt(), approvals.canDecide(r),
                        approvals.route(r.getDocumentType())))
                .toList();
        return Listing.inMemory(rows, params, r -> r.title() + " " + r.submittedBy() + " " + r.rule());
    }

    @PostMapping("/approvals/{id}")
    @PreAuthorize("hasAuthority('APR.INBOX.VIEW')")
    void decide(@PathVariable long id, @Valid @RequestBody Decision body) {
        if (!body.approve() && (body.comment() == null || body.comment().isBlank())) {
            throw ApiException.bad("Give a reason for rejecting");
        }
        approvals.decide(id, body.approve(), body.comment());
    }
}
