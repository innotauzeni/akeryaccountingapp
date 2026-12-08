package com.telaccount.accounting.ledger.application;

import com.telaccount.accounting.ledger.domain.*;
import com.telaccount.accounting.ledger.infrastructure.*;
import com.telaccount.accounting.lookup.CurrencyRepository;
import com.telaccount.accounting.organisation.domain.Company;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.platform.approval.ApprovalDecided;
import com.telaccount.accounting.platform.approval.ApprovalRule;
import com.telaccount.accounting.platform.approval.ApprovalService;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberSequence;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

/** The only writer of journals and balances. Posted entries are never changed, only reversed. */
@Service
@Transactional
public class JournalService {
    private static final String TYPE = "JOURNAL";

    public record Line(Long accountId, String description, BigDecimal debit, BigDecimal credit, Long costCentreId) {
    }

    public record Draft(LocalDate journalDate, String currencyCode, BigDecimal exchangeRate, String description,
                        String reference, List<Line> lines) {
    }

    private final JournalRepository journals;
    private final AccountRepository accounts;
    private final AccountingPeriodRepository periods;
    private final ExchangeRateRepository rates;
    private final CompanyRepository companies;
    private final CurrencyRepository currencies;
    private final NumberingService numbering;
    private final ApprovalService approvals;
    private final JdbcClient jdbc;
    private final LogService logs;

    @org.springframework.beans.factory.annotation.Autowired
    private com.telaccount.accounting.settings.SettingService settings;

    JournalService(JournalRepository journals, AccountRepository accounts, AccountingPeriodRepository periods,
                   ExchangeRateRepository rates, CompanyRepository companies, CurrencyRepository currencies,
                   NumberingService numbering, ApprovalService approvals, JdbcClient jdbc, LogService logs) {
        this.journals = journals;
        this.accounts = accounts;
        this.periods = periods;
        this.rates = rates;
        this.companies = companies;
        this.currencies = currencies;
        this.numbering = numbering;
        this.approvals = approvals;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    public Journal create(Draft draft) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        Journal journal = new Journal();
        journal.setCompanyId(c.companyId());
        journal.setBranchId(c.branchId());
        fill(journal, draft);
        journals.save(journal);
        number(journal, "SAVE");
        logs.audit("CREATE", "Journal", journal.getId(), null, summary(journal));
        return journal;
    }

    public Journal update(long id, Draft draft) {
        Journal journal = find(id);
        require(journal, "DRAFT", "REJECTED");
        if (journal.getReversalOfId() != null) {
            throw ApiException.bad("A reversal mirrors its original. Delete it to start again");
        }
        Map<String, Object> before = summary(journal);
        fill(journal, draft);
        journal.setStatus("DRAFT");
        logs.audit("UPDATE", "Journal", id, before, summary(journal));
        return journal;
    }

    public void delete(long id) {
        Journal journal = find(id);
        require(journal, "DRAFT", "REJECTED");
        logs.audit("DELETE", "Journal", id, summary(journal), null);
        journal.softDelete();
    }

    public void submit(long id) {
        Journal journal = find(id);
        require(journal, "DRAFT", "REJECTED");
        ApprovalRule rule = rule(journal)
                .orElseThrow(() -> ApiException.bad("No approval rule applies, so this journal can be posted directly"));
        approvals.submit(rule, id, journal.getBranchId(),
                label(journal) + " - " + journal.getDescription(), journal.getBaseTotal());
        journal.setStatus("SUBMITTED");
        logs.audit("SUBMIT", "Journal", id, null, Map.of("rule", rule.getName()));
    }

    /** Back to draft so it can be changed; approval starts over. */
    public void withdraw(long id) {
        Journal journal = find(id);
        require(journal, "SUBMITTED", "APPROVED");
        approvals.cancel(TYPE, id);
        journal.setStatus("DRAFT");
        logs.audit("WITHDRAW", "Journal", id, null, null);
    }

    @EventListener
    public void decided(ApprovalDecided event) {
        if (event.documentType().equals(TYPE)) {
            journals.findById(event.documentId())
                    .ifPresent(j -> j.setStatus(event.approved() ? "APPROVED" : "REJECTED"));
        }
    }

    public void post(long id) {
        Journal journal = find(id);
        require(journal, "DRAFT", "APPROVED");
        if (journal.getStatus().equals("DRAFT") && rule(journal).isPresent()) {
            throw ApiException.bad("This journal needs approval before it can be posted");
        }
        Map<Long, Account> chart = chart(journal.getCompanyId());
        journal.getLines().forEach(l -> usable(chart.get(l.getAccountId()), journal.getCurrencyCode()));
        write(journal);
        logs.audit("POST", "Journal", id, null, summary(journal));
    }

    private void write(Journal journal) {
        AccountingPeriod period = periods.findFirstByCompanyIdAndStartDateLessThanEqualAndEndDateGreaterThanEqual(
                        journal.getCompanyId(), journal.getJournalDate(), journal.getJournalDate())
                .orElseThrow(() -> ApiException.bad("No fiscal period covers " + journal.getJournalDate()));
        if (!period.isOpen()) {
            throw ApiException.bad("The period " + period.getName() + " is closed");
        }

        number(journal, "POST");
        journal.setStatus("POSTED");
        journal.setPostedAt(Instant.now());
        journal.setPostedBy(RequestContext.get().actor());
        // Same account order in every transaction avoids deadlocks between concurrent postings.
        journal.getLines().stream().sorted(Comparator.comparing(JournalLine::getAccountId)).forEach(l -> jdbc.sql("""
                        insert into account_daily_balance (company_id, branch_id, account_id, balance_date, tenant_id, debit, credit)
                        values (?, ?, ?, ?, ?, ?, ?)
                        on duplicate key update debit = debit + ?, credit = credit + ?""")
                .params(journal.getCompanyId(), journal.getBranchId(), l.getAccountId(), journal.getJournalDate(),
                        RequestContext.get().tenantId(), l.getBaseDebit(), l.getBaseCredit(), l.getBaseDebit(), l.getBaseCredit())
                .update());
        if (journal.getReversalOfId() != null) {
            journals.findById(journal.getReversalOfId()).orElseThrow().setStatus("REVERSED");
        }
    }

    /** A line of an automatic posting, with both currencies already worked out. */
    public record SystemLine(Long accountId, String description, BigDecimal debit, BigDecimal credit,
                             BigDecimal baseDebit, BigDecimal baseCredit, Long costCentreId) {
        public SystemLine(Long accountId, String description, BigDecimal debit, BigDecimal credit,
                          BigDecimal baseDebit, BigDecimal baseCredit) {
            this(accountId, description, debit, credit, baseDebit, baseCredit, null);
        }
    }

    /** Posts for another module, whose own document has already been approved. Must run inside its transaction. */
    public Journal postSystem(String source, Long branchId, LocalDate date, String currency, BigDecimal rate,
                              String description, String reference, List<SystemLine> lines) {
        RequestContext c = RequestContext.get();
        Journal journal = new Journal();
        journal.setCompanyId(c.companyId());
        journal.setBranchId(branchId);
        journal.setSource(source);
        journal.setJournalDate(date);
        journal.setCurrencyCode(currency);
        journal.setExchangeRate(rate);
        journal.setDescription(description.length() > 250 ? description.substring(0, 250) : description);
        journal.setReference(reference);
        BigDecimal difference = BigDecimal.ZERO, total = BigDecimal.ZERO, baseTotal = BigDecimal.ZERO;
        for (SystemLine in : lines) {
            JournalLine line = new JournalLine();
            line.setLineNo(journal.getLines().size() + 1);
            line.setAccountId(in.accountId());
            line.setDescription(in.description());
            line.setDebit(in.debit());
            line.setCredit(in.credit());
            line.setBaseDebit(in.baseDebit());
            line.setBaseCredit(in.baseCredit());
            line.setCostCentreId(in.costCentreId());
            journal.getLines().add(line);
            difference = difference.add(in.baseDebit()).subtract(in.baseCredit());
            total = total.add(in.debit());
            baseTotal = baseTotal.add(in.baseDebit());
        }
        if (difference.signum() != 0) {
            throw new IllegalStateException("Automatic posting does not balance by " + difference);
        }
        journal.setTotal(total);
        journal.setBaseTotal(baseTotal);
        journals.save(journal);
        number(journal, "SAVE");
        write(journal);
        return journal;
    }

    /** Undoes an automatic posting. */
    public void reverseSystem(Long journalId, LocalDate date) {
        Journal original = journals.findById(journalId).orElseThrow(ApiException::notFound);
        List<SystemLine> mirrored = original.getLines().stream().map(l -> new SystemLine(l.getAccountId(),
                l.getDescription(), l.getCredit(), l.getDebit(), l.getBaseCredit(), l.getBaseDebit(), l.getCostCentreId())).toList();
        Journal reversal = postSystem(original.getSource(), original.getBranchId(), date, original.getCurrencyCode(),
                original.getExchangeRate(), "Reversal of " + original.getJournalNumber() + ": " + original.getDescription(),
                original.getReference(), mirrored);
        reversal.setReversalOfId(journalId);
        original.setStatus("REVERSED");
    }

    /** Creates a mirrored draft that goes through the same approval and posting steps. */
    public Journal reverse(long id, LocalDate date) {
        Journal original = find(id);
        require(original, "POSTED");
        if (!original.getSource().equals("MANUAL")) {
            throw ApiException.bad("Cancel the document that raised this journal instead");
        }
        if (journals.existsByReversalOfId(id)) {
            throw ApiException.bad("A reversal of this journal already exists");
        }
        Journal reversal = new Journal();
        reversal.setCompanyId(original.getCompanyId());
        reversal.setBranchId(original.getBranchId());
        reversal.setJournalDate(date);
        reversal.setCurrencyCode(original.getCurrencyCode());
        reversal.setExchangeRate(original.getExchangeRate());
        String text = "Reversal of " + original.getJournalNumber() + ": " + original.getDescription();
        reversal.setDescription(text.length() > 250 ? text.substring(0, 250) : text);
        reversal.setReference(original.getReference());
        reversal.setReversalOfId(id);
        reversal.setTotal(original.getTotal());
        reversal.setBaseTotal(original.getBaseTotal());
        for (JournalLine from : original.getLines()) {
            JournalLine to = new JournalLine();
            to.setLineNo(from.getLineNo());
            to.setAccountId(from.getAccountId());
            to.setDescription(from.getDescription());
            to.setCostCentreId(from.getCostCentreId());
            to.setDebit(from.getCredit());
            to.setCredit(from.getDebit());
            to.setBaseDebit(from.getBaseCredit());
            to.setBaseCredit(from.getBaseDebit());
            reversal.getLines().add(to);
        }
        journals.save(reversal);
        number(reversal, "SAVE");
        logs.audit("REVERSE", "Journal", id, null, summary(reversal));
        return reversal;
    }

    /** Only journals of the selected company, and of the selected branch when one is selected. */
    @Transactional(readOnly = true)
    public Journal find(long id) {
        RequestContext c = RequestContext.get();
        return journals.findById(id)
                .filter(j -> j.getCompanyId().equals(c.companyId()))
                .filter(j -> c.branchId() == null ? c.companyWide() : c.branchId().equals(j.getBranchId()))
                .orElseThrow(ApiException::notFound);
    }

    @Transactional(readOnly = true)
    public Optional<ApprovalRule> rule(Journal j) {
        return approvals.ruleFor(TYPE, j.getCompanyId(), j.getBranchId(), j.getBaseTotal());
    }

    /** Where the company insists, an income or expense line must name a cost centre. */
    public void demandCentre(Long companyId, Long accountId, Long costCentreId) {
        if (costCentreId == null && "true".equals(settings.effective(companyId, RequestContext.get().branchId()).get("accounting.requireCostCentre"))
                && jdbc.sql("""
                        select count(*) from account a where a.id = ? and a.company_id = ? and a.account_type in ('INCOME','EXPENSE')
                        and exists (select 1 from cost_centre k where k.company_id = a.company_id and k.active)""")
                .params(accountId, companyId).query(Long.class).single() > 0) {
            throw ApiException.bad("Choose a cost centre on every income and expense line");
        }
    }

    /** A centre named on a document must be one of the company's, and still in use. */
    public void requireCentre(Long companyId, Long costCentreId) {
        if (costCentreId != null && jdbc.sql("select count(*) from cost_centre where id = ? and company_id = ? and tenant_id = ? and active")
                .params(costCentreId, companyId, RequestContext.get().tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown or inactive cost centre");
        }
    }

    private void fill(Journal journal, Draft draft) {
        Company company = companies.findById(journal.getCompanyId()).orElseThrow(ApiException::notFound);
        String currency = draft.currencyCode();
        if (!currencies.existsByCodeAndActiveTrue(currency)) {
            throw ApiException.bad("Unknown currency");
        }
        BigDecimal rate = currency.equals(company.getBaseCurrency()) ? BigDecimal.ONE
                : draft.exchangeRate() != null ? draft.exchangeRate()
                : rates.findFirstByCompanyIdAndCurrencyCodeAndRateDateLessThanEqualOrderByRateDateDesc(
                        company.getId(), currency, draft.journalDate())
                        .map(ExchangeRate::getRate)
                        .orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + draft.journalDate()));
        if (rate.signum() <= 0) {
            throw ApiException.bad("The exchange rate must be above zero");
        }
        int baseScale = decimals(company.getBaseCurrency()), scale = decimals(currency);
        if (draft.lines().size() < 2) {
            throw ApiException.bad("A journal needs at least two lines");
        }
        Map<Long, Account> chart = chart(company.getId());
        List<JournalLine> lines = new ArrayList<>();
        BigDecimal debit = BigDecimal.ZERO, credit = BigDecimal.ZERO, baseDebit = BigDecimal.ZERO, baseCredit = BigDecimal.ZERO;
        for (Line in : draft.lines()) {
            usable(chart.get(in.accountId()), currency);
            requireCentre(company.getId(), in.costCentreId());
            demandCentre(company.getId(), in.accountId(), in.costCentreId());
            BigDecimal dr = amount(in.debit(), scale), cr = amount(in.credit(), scale);
            if (dr.signum() > 0 == cr.signum() > 0) {
                throw ApiException.bad("Each line needs either a debit or a credit");
            }
            JournalLine line = new JournalLine();
            line.setLineNo(lines.size() + 1);
            line.setAccountId(in.accountId());
            line.setCostCentreId(in.costCentreId());
            line.setDescription(in.description());
            line.setDebit(dr);
            line.setCredit(cr);
            line.setBaseDebit(dr.multiply(rate).setScale(baseScale, RoundingMode.HALF_UP));
            line.setBaseCredit(cr.multiply(rate).setScale(baseScale, RoundingMode.HALF_UP));
            lines.add(line);
            debit = debit.add(dr);
            credit = credit.add(cr);
            baseDebit = baseDebit.add(line.getBaseDebit());
            baseCredit = baseCredit.add(line.getBaseCredit());
        }
        if (debit.compareTo(credit) != 0) {
            throw ApiException.bad("Debits (" + debit + ") and credits (" + credit + ") do not balance");
        }
        // Converting line by line can leave cents over; put them on the largest line of the short side.
        BigDecimal difference = baseDebit.subtract(baseCredit);
        if (difference.signum() > 0) {
            JournalLine largest = lines.stream().max(Comparator.comparing(JournalLine::getCredit)).orElseThrow();
            largest.setBaseCredit(largest.getBaseCredit().add(difference));
        } else if (difference.signum() < 0) {
            JournalLine largest = lines.stream().max(Comparator.comparing(JournalLine::getDebit)).orElseThrow();
            largest.setBaseDebit(largest.getBaseDebit().subtract(difference));
        }
        journal.setJournalDate(draft.journalDate());
        journal.setCurrencyCode(currency);
        journal.setExchangeRate(rate);
        journal.setDescription(draft.description());
        journal.setReference(draft.reference());
        journal.setTotal(debit);
        journal.setBaseTotal(lines.stream().map(JournalLine::getBaseDebit).reduce(BigDecimal.ZERO, BigDecimal::add));
        journal.getLines().clear();
        journal.getLines().addAll(lines);
    }

    private void number(Journal journal, String moment) {
        if (journal.getJournalNumber() != null) {
            return;
        }
        NumberSequence sequence = numbering.sequence(journal.getCompanyId(), journal.getBranchId(), TYPE);
        if (sequence.getAssignOn().equals(moment)) {
            journal.setJournalNumber(numbering.next(sequence, journal.getBranchId(), journal.getJournalDate()));
        }
    }

    private Map<Long, Account> chart(Long companyId) {
        Map<Long, Account> chart = new HashMap<>();
        accounts.findByCompanyIdOrderByCode(companyId).forEach(a -> chart.put(a.getId(), a));
        return chart;
    }

    private static void usable(Account account, String currency) {
        if (account == null || !account.isActive() || !account.isPostable()) {
            throw ApiException.bad("A line uses a missing, inactive or heading account");
        }
        if (account.getCurrencyCode() != null && !account.getCurrencyCode().equals(currency)) {
            throw ApiException.bad("Account " + account.getCode() + " only accepts " + account.getCurrencyCode());
        }
    }

    private int decimals(String currency) {
        return jdbc.sql("select decimal_places from currency where code = ?").param(currency).query(Integer.class).single();
    }

    private static BigDecimal amount(BigDecimal value, int scale) {
        if (value == null) {
            return BigDecimal.ZERO;
        }
        if (value.signum() < 0 || value.stripTrailingZeros().scale() > scale || value.precision() - value.scale() > 14) {
            throw ApiException.bad("Invalid amount " + value.toPlainString());
        }
        return value.setScale(scale, RoundingMode.UNNECESSARY);
    }

    private static void require(Journal journal, String... statuses) {
        if (!List.of(statuses).contains(journal.getStatus())) {
            throw ApiException.bad("Not possible while the journal is " + journal.getStatus().toLowerCase());
        }
    }

    private static String label(Journal j) {
        return j.getJournalNumber() == null ? "Draft " + j.getId() : j.getJournalNumber();
    }

    private static Map<String, Object> summary(Journal j) {
        return Map.of("number", label(j), "date", j.getJournalDate().toString(), "currency", j.getCurrencyCode(),
                "total", j.getTotal(), "status", j.getStatus());
    }
}
