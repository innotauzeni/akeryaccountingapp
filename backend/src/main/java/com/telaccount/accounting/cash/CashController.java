package com.telaccount.accounting.cash;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.ledger.domain.Account;
import com.telaccount.accounting.ledger.domain.ExchangeRate;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.ledger.infrastructure.ExchangeRateRepository;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.domain.TaxCode;
import com.telaccount.accounting.trade.infrastructure.TaxCodeRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;

/** Cashbook: money spent, money received and transfers between bank accounts. Each posts its journal at once. */
@RestController
@RequestMapping("/api/cash")
@Transactional
class CashController {
    private static final Listing LIST = Listing.of("documentNumber,payee,reference,description", "status", "documentNumber,documentDate,total");
    private static final Map<String, String> KINDS = Map.of("spend", "SPEND", "receive", "RECEIVE", "transfer", "TRANSFER");

    record LineRequest(@NotNull Long accountId, @Size(max = 250) String description, @NotNull @Positive BigDecimal amount, Long taxCodeId, Long costCentreId) {
    }

    record CashRequest(@NotNull Long accountId, Long toAccountId, @NotNull LocalDate documentDate, @NotBlank String currencyCode,
                       BigDecimal exchangeRate, @Size(max = 150) String payee, @Size(max = 60) String reference,
                       @NotBlank @Size(max = 250) String description, BigDecimal amount, @Size(max = 200) List<@Valid LineRequest> lines) {
    }

    record Reversal(@NotNull LocalDate date) {
    }

    private final CashDocumentRepository documents;
    private final AccountRepository accounts;
    private final TaxCodeRepository taxes;
    private final CompanyRepository companies;
    private final ExchangeRateRepository rates;
    private final PostingService posting;
    private final JournalService journals;
    private final NumberingService numbering;
    private final LogService logs;
    private final org.springframework.jdbc.core.simple.JdbcClient jdbc;

    CashController(CashDocumentRepository documents, AccountRepository accounts, TaxCodeRepository taxes,
                   CompanyRepository companies, ExchangeRateRepository rates, PostingService posting,
                   JournalService journals, NumberingService numbering, LogService logs,
                   org.springframework.jdbc.core.simple.JdbcClient jdbc) {
        this.documents = documents;
        this.accounts = accounts;
        this.taxes = taxes;
        this.companies = companies;
        this.rates = rates;
        this.posting = posting;
        this.journals = journals;
        this.numbering = numbering;
        this.logs = logs;
        this.jdbc = jdbc;
    }

    @GetMapping("/{slug}")
    public PageResult<CashDocument> list(@PathVariable String slug, @RequestParam Map<String, String> params) {
        String kind = kind(slug, "VIEW");
        RequestContext c = RequestContext.get();
        Specification<CashDocument> scope = (root, query, cb) -> cb.and(cb.equal(root.get("companyId"), c.companyId()),
                cb.equal(root.get("kind"), kind),
                c.branchId() == null ? cb.conjunction() : cb.equal(root.get("branchId"), c.branchId()));
        return PageResult.of(documents.findAll(LIST.<CashDocument>where(params).and(scope), LIST.page(params)), Function.identity());
    }

    record Details(String title, List<List<String>> fields, List<String> headings, List<List<String>> rows) {
    }

    @GetMapping("/{slug}/{id}")
    public Details one(@PathVariable String slug, @PathVariable long id) {
        CashDocument d = find(kind(slug, "VIEW"), id);
        List<List<String>> rows = jdbc.sql("select concat(a.code, ' ', a.name), coalesce(l.description, ''), l.debit, l.credit "
                        + "from journal_line l join account a on a.id = l.account_id where l.journal_id = ? and l.tenant_id = ? order by l.line_no")
                .params(d.getJournalId(), RequestContext.get().tenantId())
                .query((rs, i) -> List.of(rs.getString(1), rs.getString(2), money(rs.getBigDecimal(3)), money(rs.getBigDecimal(4)))).list();
        return new Details(d.getDocumentNumber(), List.of(
                List.of("Date", d.getDocumentDate().toString()), List.of("Description", d.getDescription()),
                List.of("Payee", Objects.toString(d.getPayee(), "")), List.of("Reference", Objects.toString(d.getReference(), "")),
                List.of("Amount", money(d.getTotal()) + " " + d.getCurrencyCode()), List.of("Status", d.getStatus()),
                List.of("Recorded by", Objects.toString(d.getCreatedBy(), ""))),
                List.of("Account", "Description", "Debit", "Credit"), rows);
    }

    private static String money(BigDecimal value) {
        return value.setScale(2, RoundingMode.HALF_UP).toPlainString();
    }

    private CashDocument find(String kind, long id) {
        RequestContext c = RequestContext.get();
        return documents.findById(id)
                .filter(x -> x.getKind().equals(kind) && x.getCompanyId().equals(c.companyId()))
                .filter(x -> c.branchId() == null ? c.companyWide() : c.branchId().equals(x.getBranchId()))
                .orElseThrow(ApiException::notFound);
    }

    @PostMapping("/{slug}")
    public Map<String, Object> create(@PathVariable String slug, @Valid @RequestBody CashRequest r) {
        String kind = kind(slug, "CREATE");
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        String base = companies.findById(c.companyId()).orElseThrow().getBaseCurrency();
        int scale = posting.decimals(r.currencyCode()), baseScale = posting.decimals(base);
        BigDecimal rate = r.currencyCode().equals(base) ? BigDecimal.ONE
                : r.exchangeRate() != null ? r.exchangeRate()
                : rates.findFirstByCompanyIdAndCurrencyCodeAndRateDateLessThanEqualOrderByRateDateDesc(
                        c.companyId(), r.currencyCode(), r.documentDate()).map(ExchangeRate::getRate)
                        .orElseThrow(() -> ApiException.bad("No exchange rate for " + r.currencyCode() + " on " + r.documentDate()));
        if (rate.signum() <= 0) {
            throw ApiException.bad("The exchange rate must be above zero");
        }
        money(r.accountId(), r.currencyCode());

        CashDocument d = new CashDocument();
        d.setCompanyId(c.companyId());
        d.setBranchId(c.branchId());
        d.setKind(kind);
        d.setDocumentDate(r.documentDate());
        d.setAccountId(r.accountId());
        d.setCurrencyCode(r.currencyCode());
        d.setExchangeRate(rate);
        d.setPayee(r.payee());
        d.setReference(r.reference());
        d.setDescription(r.description());
        d.setDocumentNumber(numbering.next(numbering.sequence(c.companyId(), c.branchId(), kind), c.branchId(), r.documentDate()));
        String text = d.getDocumentNumber() + " " + (r.payee() == null || r.payee().isBlank() ? r.description() : r.payee());

        List<SystemLine> lines = new ArrayList<>();
        // Net and tax per line, kept so the VAT return can list the cash book too
        List<Object[]> taxed = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO, baseTotal = BigDecimal.ZERO;
        boolean spending = kind.equals("SPEND");
        if (kind.equals("TRANSFER")) {
            money(r.toAccountId(), r.currencyCode());
            if (r.accountId().equals(r.toAccountId())) {
                throw ApiException.bad("Choose two different accounts");
            }
            total = amount(r.amount(), scale);
            baseTotal = total.multiply(rate).setScale(baseScale, RoundingMode.HALF_UP);
            d.setToAccountId(r.toAccountId());
            lines.add(side(r.toAccountId(), text, true, total, baseTotal));
            lines.add(side(r.accountId(), text, false, total, baseTotal));
        } else {
            if (r.lines() == null || r.lines().isEmpty()) {
                throw ApiException.bad("Add at least one line");
            }
            Long receivables = posting.account("AR_CONTROL"), payables = posting.account("AP_CONTROL");
            Map<Long, TaxCode> codes = new HashMap<>();
            taxes.findByCompanyIdOrderByCode(c.companyId()).forEach(t -> codes.put(t.getId(), t));
            for (LineRequest in : r.lines()) {
                Account account = own(in.accountId());
                if (account.getId().equals(r.accountId()) || account.getId().equals(receivables) || account.getId().equals(payables)) {
                    throw ApiException.bad("Use Receipts or Payments for customers and suppliers, and Bank Transfers between accounts");
                }
                // Amounts include tax, as on a till slip.
                BigDecimal gross = amount(in.amount(), scale), tax = BigDecimal.ZERO;
                TaxCode code = null;
                if (in.taxCodeId() != null) {
                    code = codes.get(in.taxCodeId());
                    if (code == null || !code.isActive()) {
                        throw ApiException.bad("Unknown or inactive tax code");
                    }
                    tax = gross.multiply(code.getRate()).divide(code.getRate().add(BigDecimal.valueOf(100)), scale, RoundingMode.HALF_UP);
                }
                String note = in.description() == null || in.description().isBlank() ? text : in.description();
                BigDecimal net = gross.subtract(tax), netBase = net.multiply(rate).setScale(baseScale, RoundingMode.HALF_UP);
                journals.requireCentre(c.companyId(), in.costCentreId());
                journals.demandCentre(c.companyId(), account.getId(), in.costCentreId());
                SystemLine entry = side(account.getId(), note, spending, net, netBase);
                lines.add(new SystemLine(entry.accountId(), entry.description(), entry.debit(), entry.credit(), entry.baseDebit(),
                        entry.baseCredit(), in.costCentreId()));
                baseTotal = baseTotal.add(netBase);
                if (code != null) {
                    taxed.add(new Object[]{code.getId(), net, tax, netBase, tax.multiply(rate).setScale(baseScale, RoundingMode.HALF_UP)});
                }
                if (tax.signum() > 0) {
                    Long own = spending ? code.getInputAccountId() : code.getOutputAccountId();
                    BigDecimal taxBase = tax.multiply(rate).setScale(baseScale, RoundingMode.HALF_UP);
                    lines.add(side(own != null ? own : posting.account(spending ? "TAX_INPUT" : "TAX_OUTPUT"), note, spending, tax, taxBase));
                    baseTotal = baseTotal.add(taxBase);
                }
                total = total.add(gross);
            }
            lines.addFirst(side(r.accountId(), text, !spending, total, baseTotal));
        }
        d.setTotal(total);
        d.setJournalId(journals.postSystem("CASH", c.branchId(), r.documentDate(), r.currencyCode(), rate, text,
                r.reference(), lines).getId());
        documents.save(d);
        for (Object[] t : taxed) {
            jdbc.sql("insert into cash_tax_line (document_id, tax_code_id, net, tax, base_net, base_tax) values (?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(d.getId(), t[0], t[1], t[2], t[3], t[4])).update();
        }
        logs.audit("CREATE", kind, d.getId(), null, Map.of("number", d.getDocumentNumber(), "total", total, "currency", r.currencyCode()));
        return Map.of("id", d.getId(), "number", d.getDocumentNumber());
    }

    @PostMapping("/{slug}/{id}/cancel")
    public void cancel(@PathVariable String slug, @PathVariable long id, @Valid @RequestBody Reversal body) {
        String kind = kind(slug, "REVERSE");
        CashDocument d = find(kind, id);
        if (!d.getStatus().equals("POSTED")) {
            throw ApiException.bad("Already cancelled");
        }
        journals.reverseSystem(d.getJournalId(), body.date());
        d.setStatus("CANCELLED");
        logs.audit("REVERSE", kind, id, null, Map.of("number", d.getDocumentNumber()));
    }

    private static String kind(String slug, String action) {
        String kind = KINDS.get(slug);
        if (kind == null) {
            throw ApiException.notFound();
        }
        if (!RequestContext.get().permissions().contains("CSH." + kind + "." + action)) {
            throw ApiException.forbidden("You do not have permission for this action");
        }
        return kind;
    }

    private Account own(Long id) {
        return accounts.findById(id == null ? 0 : id)
                .filter(a -> a.getCompanyId().equals(RequestContext.get().companyId()) && a.isActive() && a.isPostable())
                .orElseThrow(() -> ApiException.bad("Choose a posting account of this company"));
    }

    private void money(Long id, String currency) {
        Account a = own(id);
        if (!a.getAccountType().equals("ASSET") || a.getCurrencyCode() != null && !a.getCurrencyCode().equals(currency)) {
            throw ApiException.bad("Choose a bank or cash account that accepts " + currency);
        }
    }

    private static BigDecimal amount(BigDecimal value, int scale) {
        if (value == null || value.signum() <= 0 || value.stripTrailingZeros().scale() > scale || value.precision() - value.scale() > 14) {
            throw ApiException.bad("Invalid amount");
        }
        return value.setScale(scale, RoundingMode.UNNECESSARY);
    }

    private static SystemLine side(Long account, String text, boolean debit, BigDecimal amount, BigDecimal base) {
        BigDecimal zero = BigDecimal.ZERO;
        return debit ? new SystemLine(account, text, amount, zero, base, zero) : new SystemLine(account, text, zero, amount, zero, base);
    }
}
