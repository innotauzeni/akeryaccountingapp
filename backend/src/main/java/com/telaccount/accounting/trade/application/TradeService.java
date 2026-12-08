package com.telaccount.accounting.trade.application;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.ledger.domain.Account;
import com.telaccount.accounting.ledger.domain.ExchangeRate;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.ledger.infrastructure.ExchangeRateRepository;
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
import com.telaccount.accounting.trade.domain.*;
import com.telaccount.accounting.trade.infrastructure.*;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/** Invoices, credit notes, bills and debit notes. Posting one raises its journal. */
@Service
@Transactional
public class TradeService {
    public static final String OPENING = "OPENING";
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    public record Line(Long productId, Long accountId, String description, BigDecimal quantity, BigDecimal unitPrice,
                       BigDecimal discountPercent, Long taxCodeId, Long costCentreId) {
        public Line(Long productId, Long accountId, String description, BigDecimal quantity, BigDecimal unitPrice,
                    BigDecimal discountPercent, Long taxCodeId) {
            this(productId, accountId, description, quantity, unitPrice, discountPercent, taxCodeId, null);
        }
    }

    public record Draft(Long partyId, LocalDate documentDate, LocalDate dueDate, String currencyCode,
                        BigDecimal exchangeRate, boolean taxInclusive, String reference, String notes, Long originalDocumentId,
                        List<Line> lines, Long warehouseId) {
        public Draft(Long partyId, LocalDate documentDate, LocalDate dueDate, String currencyCode, BigDecimal exchangeRate,
                     boolean taxInclusive, String reference, String notes, Long originalDocumentId, List<Line> lines) {
            this(partyId, documentDate, dueDate, currencyCode, exchangeRate, taxInclusive, reference, notes, originalDocumentId, lines, null);
        }
    }

    private final TradeDocumentRepository documents;
    private final PartyRepository parties;
    private final TaxCodeRepository taxes;
    private final AccountRepository accounts;
    private final CompanyRepository companies;
    private final ExchangeRateRepository rates;
    private final PostingService posting;
    private final JournalService journals;
    private final NumberingService numbering;
    private final ApprovalService approvals;
    private final LogService logs;
    private final com.telaccount.accounting.product.ProductRepository products;
    private final org.springframework.jdbc.core.simple.JdbcClient jdbc;
    private final com.telaccount.accounting.inventory.StockService stock;

    TradeService(TradeDocumentRepository documents, PartyRepository parties, TaxCodeRepository taxes,
                 AccountRepository accounts, CompanyRepository companies, ExchangeRateRepository rates,
                 PostingService posting, JournalService journals, NumberingService numbering,
                 ApprovalService approvals, LogService logs,
                 com.telaccount.accounting.product.ProductRepository products, org.springframework.jdbc.core.simple.JdbcClient jdbc,
                 com.telaccount.accounting.inventory.StockService stock) {
        this.stock = stock;
        this.documents = documents;
        this.parties = parties;
        this.taxes = taxes;
        this.accounts = accounts;
        this.companies = companies;
        this.rates = rates;
        this.posting = posting;
        this.journals = journals;
        this.numbering = numbering;
        this.approvals = approvals;
        this.logs = logs;
        this.products = products;
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public TradeDocument find(Kind kind, long id) {
        RequestContext c = RequestContext.get();
        return documents.findById(id)
                .filter(d -> d.getDocumentType().equals(kind.documentType) && d.getCompanyId().equals(c.companyId()))
                .filter(d -> c.branchId() == null ? c.companyWide() : c.branchId().equals(d.getBranchId()))
                .orElseThrow(ApiException::notFound);
    }

    @Transactional(readOnly = true)
    public Optional<ApprovalRule> rule(TradeDocument d) {
        return approvals.ruleFor(d.getDocumentType(), d.getCompanyId(), d.getBranchId(), d.getBaseTotal());
    }

    public TradeDocument create(Kind kind, Draft draft) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        TradeDocument d = new TradeDocument();
        d.setCompanyId(c.companyId());
        d.setBranchId(c.branchId());
        d.setDocumentType(kind.documentType);
        fill(kind, d, draft);
        documents.save(d);
        number(d, "SAVE");
        logs.audit("CREATE", kind.documentType, d.getId(), null, summary(d));
        return d;
    }

    public void update(Kind kind, long id, Draft draft) {
        TradeDocument d = find(kind, id);
        require(d, "DRAFT", "REJECTED");
        Map<String, Object> before = summary(d);
        fill(kind, d, draft);
        d.setStatus("DRAFT");
        logs.audit("UPDATE", kind.documentType, id, before, summary(d));
    }

    public void delete(Kind kind, long id) {
        TradeDocument d = find(kind, id);
        require(d, "DRAFT", "REJECTED");
        logs.audit("DELETE", kind.documentType, id, summary(d), null);
        d.softDelete();
    }

    public void submit(Kind kind, long id) {
        TradeDocument d = find(kind, id);
        require(d, "DRAFT", "REJECTED");
        ApprovalRule rule = rule(d).orElseThrow(() -> ApiException.bad("No approval rule applies, so post it directly"));
        String party = parties.findById(d.getPartyId()).map(Party::getName).orElse("");
        approvals.submit(rule, id, d.getBranchId(), label(d) + " - " + party, d.getBaseTotal());
        d.setStatus("SUBMITTED");
        logs.audit("SUBMIT", kind.documentType, id, null, Map.of("rule", rule.getName()));
    }

    public void withdraw(Kind kind, long id) {
        TradeDocument d = find(kind, id);
        require(d, "SUBMITTED", "APPROVED");
        approvals.cancel(kind.documentType, id);
        d.setStatus("DRAFT");
        logs.audit("WITHDRAW", kind.documentType, id, null, null);
    }

    @EventListener
    public void decided(ApprovalDecided event) {
        if (Kind.type(event.documentType()) != null) {
            documents.findById(event.documentId())
                    .ifPresent(d -> d.setStatus(event.approved() ? "APPROVED" : "REJECTED"));
        }
    }

    public void post(Kind kind, long id) {
        post(kind, id, true);
    }

    /** A balance brought forward: no tax, not limited by the credit limit, and left as a draft if it needs approval. */
    public void openingBalance(Kind kind, Long partyId, LocalDate date, String currency, BigDecimal rate, BigDecimal amount) {
        TradeDocument d = create(kind, new Draft(partyId, date, date, currency, rate, false, OPENING, "Opening balance", null,
                List.of(new Line(null, posting.account("OPENING_BALANCE"), "Opening balance", BigDecimal.ONE, amount, null, null))));
        if (rule(d).isEmpty()) {
            post(kind, d.getId(), false);
        }
    }

    private void post(Kind kind, long id, boolean checkLimit) {
        TradeDocument d = find(kind, id);
        require(d, "DRAFT", "APPROVED");
        if (d.getStatus().equals("DRAFT") && rule(d).isPresent()) {
            throw ApiException.bad("This document needs approval before it can be posted");
        }
        Party party = parties.findById(d.getPartyId()).orElseThrow(ApiException::notFound);
        if (checkLimit && (kind == Kind.INVOICE || kind == Kind.SALES_DEBIT)) {
            checkCreditLimit(party, d);
        }
        number(d, "POST");
        String text = party.getName() + " " + label(d);
        int baseScale = posting.decimals(companies.findById(d.getCompanyId()).orElseThrow().getBaseCurrency());

        // Amounts per ledger account and cost centre, on the side opposite to the control account.
        record Slot(Long account, Long centre) {
        }
        Map<Slot, BigDecimal> byAccount = new LinkedHashMap<>();
        Map<Long, TaxCode> codes = taxCodes(d.getCompanyId());
        for (TradeLine line : d.getLines()) {
            if (!kind.sales && d.getGoodsReceiptId() == null && stock.tracked(line.getProductId())) {
                line.setAccountId(posting.account("INVENTORY"));
            }
            byAccount.merge(new Slot(line.getAccountId(), line.getCostCentreId()), line.getNet(), BigDecimal::add);
            if (line.getTax().signum() != 0) {
                TaxCode code = codes.get(line.getTaxCodeId());
                Long own = kind.sales ? code.getOutputAccountId() : code.getInputAccountId();
                byAccount.merge(new Slot(own != null ? own : posting.account(kind.sales ? "TAX_OUTPUT" : "TAX_INPUT"), null),
                        line.getTax(), BigDecimal::add);
            }
        }
        List<SystemLine> entries = new ArrayList<>();
        BigDecimal baseTotal = BigDecimal.ZERO;
        for (var e : byAccount.entrySet()) {
            if (e.getValue().signum() == 0) {
                continue;
            }
            BigDecimal base = e.getValue().multiply(d.getExchangeRate()).setScale(baseScale, RoundingMode.HALF_UP);
            baseTotal = baseTotal.add(base);
            SystemLine entry = side(e.getKey().account(), text, !kind.controlDebit, e.getValue(), base);
            entries.add(new SystemLine(entry.accountId(), entry.description(), entry.debit(), entry.credit(), entry.baseDebit(),
                    entry.baseCredit(), e.getKey().centre()));
        }
        // The control line takes the sum of the converted lines, so the journal balances to the cent.
        entries.addFirst(side(posting.account(kind.sales ? "AR_CONTROL" : "AP_CONTROL"), text, kind.controlDebit,
                d.getTotal(), baseTotal));
        d.setBaseTotal(baseTotal);
        d.setJournalId(journals.postSystem(kind.sales ? "AR" : "AP", d.getBranchId(), d.getDocumentDate(),
                d.getCurrencyCode(), d.getExchangeRate(), text, d.getReference(), entries).getId());
        d.setStatus("POSTED");
        moveStock(kind, d, text, baseScale);
        logs.audit("POST", kind.documentType, id, null, summary(d));
    }

    /** Reverses the journal. Receipts or payments against the document must be cancelled first. */
    public void cancel(Kind kind, long id, LocalDate date) {
        find(kind, id);
        TradeDocument d = documents.lock(id).orElseThrow(ApiException::notFound);
        require(d, "POSTED");
        if (d.getSettled().signum() != 0) {
            throw ApiException.bad("Cancel its receipts or payments first");
        }
        if (jdbc.sql("select exists(select 1 from fiscal_receipt where document_id = ? and gateway_id is not null)")
                .param(id).query(Boolean.class).single()) {
            throw ApiException.bad("A fiscalised document cannot be cancelled. Raise a credit note instead");
        }
        stock.reverse(d.getDocumentType(), id, date);
        if (d.getStockJournalId() != null) {
            journals.reverseSystem(d.getStockJournalId(), date);
        }
        journals.reverseSystem(d.getJournalId(), date);
        d.setStatus("CANCELLED");
        logs.audit("REVERSE", kind.documentType, id, null, summary(d));
    }

    /** Moves the stock behind a posted document and posts what that does to cost of sales. */
    private void moveStock(Kind kind, TradeDocument d, String text, int baseScale) {
        if (d.getDeliveryNoteId() != null) {
            return;
        }
        if (d.getGoodsReceiptId() != null) {
            clearReceived(d, text, baseScale);
            return;
        }
        var source = new com.telaccount.accounting.inventory.StockService.Source(d.getDocumentType(), d.getId(),
                d.getDocumentNumber(), d.getDocumentDate(), d.getWarehouseId());
        BigDecimal cost = BigDecimal.ZERO, billed = BigDecimal.ZERO;
        Map<Long, BigDecimal> costByCentre = new HashMap<>();
        for (TradeLine line : d.getLines()) {
            // A customer debit note puts a price right; no goods move.
            if (kind == Kind.SALES_DEBIT || !stock.tracked(line.getProductId())) {
                continue;
            }
            BigDecimal base = line.getNet().multiply(d.getExchangeRate()).setScale(baseScale, RoundingMode.HALF_UP);
            billed = billed.add(base);
            BigDecimal moved = switch (kind) {
                case BILL -> stock.receive(d.getBranchId(), line.getProductId(), line.getQuantity(), base, source);
                case CREDIT_NOTE -> stock.receive(d.getBranchId(), line.getProductId(), line.getQuantity(), null, source);
                case INVOICE, DEBIT_NOTE -> stock.issue(d.getBranchId(), line.getProductId(), line.getQuantity(), source);
                case SALES_DEBIT -> BigDecimal.ZERO;
            };
            cost = cost.add(moved);
            costByCentre.merge(line.getCostCentreId(), moved, BigDecimal::add);
        }
        switch (kind) {
            case INVOICE -> d.setStockJournalId(costOfSales(d, text, costByCentre, true));
            case CREDIT_NOTE -> d.setStockJournalId(costOfSales(d, text, costByCentre, false));
            // The supplier credits the price, stock leaves at cost: the difference is a price variance.
            case DEBIT_NOTE -> d.setStockJournalId(stockJournal(d, text, "INVENTORY", "STOCK_ADJUSTMENT", billed.subtract(cost)));
            case BILL, SALES_DEBIT -> {
            }
        }
    }

    /** Cost of sales leaving (or, for a credit note, returning to) stock, kept against each line's cost centre. */
    private Long costOfSales(TradeDocument d, String text, Map<Long, BigDecimal> byCentre, boolean sold) {
        List<SystemLine> entries = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO, zero = BigDecimal.ZERO;
        for (var e : byCentre.entrySet()) {
            BigDecimal value = e.getValue();
            if (value.signum() == 0) {
                continue;
            }
            total = total.add(value);
            entries.add(new SystemLine(posting.account("COGS"), text, sold ? value : zero, sold ? zero : value,
                    sold ? value : zero, sold ? zero : value, e.getKey()));
        }
        if (total.signum() == 0) {
            return null;
        }
        entries.add(side(posting.account("INVENTORY"), text, !sold, total, total));
        String currency = companies.findById(d.getCompanyId()).orElseThrow().getBaseCurrency();
        return journals.postSystem("INV", d.getBranchId(), d.getDocumentDate(), currency, BigDecimal.ONE, text,
                d.getReference(), entries).getId();
    }

    /** A bill for goods already received: anything it charges differently from the receipt is a price variance. */
    private void clearReceived(TradeDocument d, String text, int baseScale) {
        if (d.getStatus().equals("POSTED")) {
            Long grni = posting.account("GRNI");
            BigDecimal billed = d.getLines().stream().filter(l -> l.getAccountId().equals(grni))
                    .map(l -> l.getNet().multiply(d.getExchangeRate()).setScale(baseScale, RoundingMode.HALF_UP))
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal received = jdbc.sql("select base_total from goods_receipt where id = ? and tenant_id = ?")
                    .params(d.getGoodsReceiptId(), RequestContext.get().tenantId()).query(BigDecimal.class).single();
            d.setStockJournalId(stockJournal(d, text, "STOCK_ADJUSTMENT", "GRNI", billed.subtract(received)));
        }
    }

    /** Debit one account and credit another in base currency; a negative amount goes the other way. */
    private Long stockJournal(TradeDocument d, String text, String debit, String credit, BigDecimal amount) {
        if (amount.signum() == 0) {
            return null;
        }
        BigDecimal value = amount.abs();
        String currency = companies.findById(d.getCompanyId()).orElseThrow().getBaseCurrency();
        return journals.postSystem("INV", d.getBranchId(), d.getDocumentDate(), currency, BigDecimal.ONE, text, d.getReference(),
                List.of(side(posting.account(amount.signum() > 0 ? debit : credit), text, true, value, value),
                        side(posting.account(amount.signum() > 0 ? credit : debit), text, false, value, value))).getId();
    }

    static SystemLine side(Long account, String text, boolean debit, BigDecimal amount, BigDecimal base) {
        BigDecimal zero = BigDecimal.ZERO;
        return debit ? new SystemLine(account, text, amount, zero, base, zero)
                : new SystemLine(account, text, zero, amount, zero, base);
    }

    private void checkCreditLimit(Party party, TradeDocument d) {
        if (party.getCreditLimit() == null) {
            return;
        }
        BigDecimal owed = documents.findAll((root, query, cb) -> cb.and(cb.equal(root.get("partyId"), party.getId()),
                        cb.equal(root.get("status"), "POSTED"))).stream()
                .map(x -> {
                    BigDecimal open = x.getBaseTotal().subtract(x.getBaseSettled());
                    return Kind.type(x.getDocumentType()).reducesBalance() ? open.negate() : open;
                }).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (owed.add(d.getBaseTotal()).compareTo(party.getCreditLimit()) > 0) {
            throw ApiException.bad("This would exceed the credit limit of " + party.getName());
        }
    }

    private void fill(Kind kind, TradeDocument d, Draft draft) {
        Company company = companies.findById(d.getCompanyId()).orElseThrow(ApiException::notFound);
        Party party = parties.findById(draft.partyId())
                .filter(p -> p.getCompanyId().equals(company.getId()) && p.getKind().equals(kind.partyKind()) && p.isActive())
                .orElseThrow(() -> ApiException.bad("Choose an active " + kind.partyKind().toLowerCase()));
        String currency = draft.currencyCode();
        int scale = posting.decimals(currency);
        BigDecimal rate = currency.equals(company.getBaseCurrency()) ? BigDecimal.ONE
                : draft.exchangeRate() != null ? draft.exchangeRate()
                : rates.findFirstByCompanyIdAndCurrencyCodeAndRateDateLessThanEqualOrderByRateDateDesc(
                        company.getId(), currency, draft.documentDate()).map(ExchangeRate::getRate)
                        .orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + draft.documentDate()));
        if (rate.signum() <= 0) {
            throw ApiException.bad("The exchange rate must be above zero");
        }
        if (draft.lines().isEmpty()) {
            throw ApiException.bad("Add at least one line");
        }
        Map<Long, TaxCode> codes = taxCodes(company.getId());
        Map<Long, Account> chart = new HashMap<>();
        accounts.findByCompanyIdOrderByCode(company.getId()).forEach(a -> chart.put(a.getId(), a));
        Long fallback = null;
        List<TradeLine> lines = new ArrayList<>();
        BigDecimal net = BigDecimal.ZERO, tax = BigDecimal.ZERO;
        for (Line in : draft.lines()) {
            Long accountId = in.accountId();
            if (accountId == null) {
                fallback = fallback != null ? fallback : posting.account(kind.sales ? "SALES" : "PURCHASES");
                accountId = fallback;
            }
            Account account = chart.get(accountId);
            if (account == null || !account.isActive() || !account.isPostable()) {
                throw ApiException.bad("A line uses a missing, inactive or heading account");
            }
            BigDecimal quantity = in.quantity(), price = in.unitPrice();
            BigDecimal discount = in.discountPercent() == null ? BigDecimal.ZERO : in.discountPercent();
            if (quantity.signum() <= 0 || price.signum() < 0 || discount.signum() < 0 || discount.compareTo(HUNDRED) > 0) {
                throw ApiException.bad("Check quantity, price and discount");
            }
            BigDecimal amount = quantity.multiply(price).multiply(HUNDRED.subtract(discount))
                    .divide(HUNDRED, scale, RoundingMode.HALF_UP);
            TaxCode code = null;
            if (in.taxCodeId() != null) {
                code = codes.get(in.taxCodeId());
                if (code == null || !code.isActive()) {
                    throw ApiException.bad("Unknown or inactive tax code");
                }
            }
            BigDecimal percent = code == null ? BigDecimal.ZERO : code.getRate();
            BigDecimal lineTax = draft.taxInclusive()
                    ? amount.multiply(percent).divide(HUNDRED.add(percent), scale, RoundingMode.HALF_UP)
                    : amount.multiply(percent).divide(HUNDRED, scale, RoundingMode.HALF_UP);
            TradeLine line = new TradeLine();
            line.setLineNo(lines.size() + 1);
            if (in.productId() != null && products.findById(in.productId()).filter(x -> x.getCompanyId().equals(company.getId())).isEmpty()) {
                throw ApiException.bad("Unknown product");
            }
            line.setProductId(in.productId());
            journals.requireCentre(company.getId(), in.costCentreId());
            // Documents raised by the system from receipts and deliveries are completed by hand before posting.
            if (d.getGoodsReceiptId() == null && d.getDeliveryNoteId() == null && !OPENING.equals(draft.reference())) {
                journals.demandCentre(company.getId(), accountId, in.costCentreId());
            }
            line.setCostCentreId(in.costCentreId());
            line.setAccountId(accountId);
            line.setDescription(in.description());
            line.setQuantity(quantity);
            line.setUnitPrice(price);
            line.setDiscountPercent(discount);
            line.setTaxCodeId(in.taxCodeId());
            line.setTax(lineTax);
            line.setNet(draft.taxInclusive() ? amount.subtract(lineTax) : amount);
            lines.add(line);
            net = net.add(line.getNet());
            tax = tax.add(lineTax);
        }
        BigDecimal total = net.add(tax);
        if (total.signum() <= 0 || total.precision() - total.scale() > 14) {
            throw ApiException.bad("The document total is out of range");
        }
        if (draft.originalDocumentId() != null) {
            documents.findById(draft.originalDocumentId())
                    .filter(o -> o.getPartyId().equals(party.getId()) && o.getStatus().equals("POSTED") && o.getDocumentType()
                            .equals(kind.sales ? "SALES_INVOICE" : "PURCHASE_BILL") && o.getCurrencyCode().equals(currency))
                    .orElseThrow(() -> ApiException.bad("The original must be a posted document of the same party and currency"));
        }
        d.setOriginalDocumentId(kind.reducesBalance() || kind == Kind.SALES_DEBIT ? draft.originalDocumentId() : null);
        d.setPartyId(party.getId());
        d.setWarehouseId(draft.warehouseId());
        d.setDocumentDate(draft.documentDate());
        d.setDueDate(draft.dueDate() != null ? draft.dueDate() : draft.documentDate().plusDays(party.getPaymentTermsDays()));
        d.setCurrencyCode(currency);
        d.setExchangeRate(rate);
        d.setTaxInclusive(draft.taxInclusive());
        d.setReference(draft.reference());
        d.setNotes(draft.notes());
        d.setNetTotal(net);
        d.setTaxTotal(tax);
        d.setTotal(total);
        d.setBaseTotal(total.multiply(rate).setScale(posting.decimals(company.getBaseCurrency()), RoundingMode.HALF_UP));
        d.getLines().clear();
        d.getLines().addAll(lines);
    }

    private Map<Long, TaxCode> taxCodes(Long companyId) {
        Map<Long, TaxCode> codes = new HashMap<>();
        taxes.findByCompanyIdOrderByCode(companyId).forEach(t -> codes.put(t.getId(), t));
        return codes;
    }

    private void number(TradeDocument d, String moment) {
        if (d.getDocumentNumber() != null) {
            return;
        }
        NumberSequence sequence = numbering.sequence(d.getCompanyId(), d.getBranchId(), d.getDocumentType());
        if (sequence.getAssignOn().equals(moment)) {
            d.setDocumentNumber(numbering.next(sequence, d.getBranchId(), d.getDocumentDate()));
        }
    }

    private static void require(TradeDocument d, String... statuses) {
        if (!List.of(statuses).contains(d.getStatus())) {
            throw ApiException.bad("Not possible while the document is " + d.getStatus().toLowerCase());
        }
    }

    static String label(TradeDocument d) {
        return d.getDocumentNumber() == null ? "Draft " + d.getId() : d.getDocumentNumber();
    }

    private static Map<String, Object> summary(TradeDocument d) {
        return Map.of("number", label(d), "date", d.getDocumentDate().toString(), "currency", d.getCurrencyCode(),
                "total", d.getTotal(), "status", d.getStatus());
    }
}
