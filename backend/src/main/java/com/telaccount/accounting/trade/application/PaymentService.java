package com.telaccount.accounting.trade.application;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.ledger.domain.ExchangeRate;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.ledger.infrastructure.ExchangeRateRepository;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.domain.*;
import com.telaccount.accounting.trade.infrastructure.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Customer receipts and supplier payments. Every cent is allocated to documents; credit and debit notes may be
 * offset in the same entry. A rate that moved since the invoice posts an exchange gain or loss.
 */
@Service
@Transactional
public class PaymentService {
    public record Allocation(Long documentId, BigDecimal amount) {
    }

    public record Request(Long partyId, Long bankAccountId, LocalDate paymentDate, String currencyCode,
                          BigDecimal exchangeRate, BigDecimal amount, String reference, List<Allocation> allocations) {
    }

    private final PaymentRepository payments;
    private final TradeDocumentRepository documents;
    private final PartyRepository parties;
    private final AccountRepository accounts;
    private final CompanyRepository companies;
    private final ExchangeRateRepository rates;
    private final PostingService posting;
    private final JournalService journals;
    private final NumberingService numbering;
    private final LogService logs;

    PaymentService(PaymentRepository payments, TradeDocumentRepository documents, PartyRepository parties,
                   AccountRepository accounts, CompanyRepository companies, ExchangeRateRepository rates,
                   PostingService posting, JournalService journals, NumberingService numbering, LogService logs) {
        this.payments = payments;
        this.documents = documents;
        this.parties = parties;
        this.accounts = accounts;
        this.companies = companies;
        this.rates = rates;
        this.posting = posting;
        this.journals = journals;
        this.numbering = numbering;
        this.logs = logs;
    }

    public Payment record(boolean receipt, Request r) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        String partyKind = receipt ? "CUSTOMER" : "SUPPLIER";
        Party party = parties.findById(r.partyId())
                .filter(p -> p.getCompanyId().equals(c.companyId()) && p.getKind().equals(partyKind))
                .orElseThrow(() -> ApiException.bad("Choose a " + partyKind.toLowerCase()));
        Long control = posting.account(receipt ? "AR_CONTROL" : "AP_CONTROL");
        accounts.findById(r.bankAccountId())
                .filter(a -> a.getCompanyId().equals(c.companyId()) && a.isActive() && a.isPostable()
                        && a.getAccountType().equals("ASSET") && !a.getId().equals(control)
                        && (a.getCurrencyCode() == null || a.getCurrencyCode().equals(r.currencyCode())))
                .orElseThrow(() -> ApiException.bad("Choose a bank or cash account that accepts " + r.currencyCode()));
        String baseCurrency = companies.findById(c.companyId()).orElseThrow().getBaseCurrency();
        int scale = posting.decimals(r.currencyCode()), baseScale = posting.decimals(baseCurrency);
        BigDecimal rate = r.currencyCode().equals(baseCurrency) ? BigDecimal.ONE
                : r.exchangeRate() != null ? r.exchangeRate()
                : rates.findFirstByCompanyIdAndCurrencyCodeAndRateDateLessThanEqualOrderByRateDateDesc(
                        c.companyId(), r.currencyCode(), r.paymentDate()).map(ExchangeRate::getRate)
                        .orElseThrow(() -> ApiException.bad("No exchange rate for " + r.currencyCode() + " on " + r.paymentDate()));
        if (rate.signum() <= 0 || r.allocations().isEmpty()) {
            throw ApiException.bad(rate.signum() <= 0 ? "The exchange rate must be above zero" : "Allocate to at least one document");
        }
        BigDecimal amount = money(r.amount(), scale);

        Payment payment = new Payment();
        payment.setCompanyId(c.companyId());
        payment.setBranchId(c.branchId());
        payment.setKind(receipt ? "RECEIPT" : "PAYMENT");
        payment.setPaymentDate(r.paymentDate());
        payment.setPartyId(party.getId());
        payment.setBankAccountId(r.bankAccountId());
        payment.setCurrencyCode(r.currencyCode());
        payment.setExchangeRate(rate);
        payment.setAmount(amount);
        payment.setReference(r.reference());
        payment.setPaymentNumber(numbering.next(
                numbering.sequence(c.companyId(), c.branchId(), payment.getKind()), c.branchId(), r.paymentDate()));
        String text = party.getName() + " " + payment.getPaymentNumber();

        List<SystemLine> lines = new ArrayList<>();
        BigDecimal allocated = BigDecimal.ZERO;
        Set<Long> seen = new HashSet<>();
        // Locking in id order stops two receipts from settling the same invoice twice, without deadlocks.
        for (Allocation a : r.allocations().stream().sorted(Comparator.comparing(Allocation::documentId)).toList()) {
            TradeDocument d = documents.lock(a.documentId())
                    .filter(x -> x.getCompanyId().equals(c.companyId()) && x.getPartyId().equals(party.getId())
                            && x.getStatus().equals("POSTED"))
                    .orElseThrow(() -> ApiException.bad("An allocated document is not an open one of this " + partyKind.toLowerCase()));
            Kind kind = Kind.type(d.getDocumentType());
            if (!seen.add(d.getId()) || !d.getCurrencyCode().equals(r.currencyCode())) {
                throw ApiException.bad("Allocate each document once, in the currency of the payment");
            }
            BigDecimal part = money(a.amount(), scale);
            BigDecimal open = d.getTotal().subtract(d.getSettled());
            if (part.signum() <= 0 || part.compareTo(open) > 0) {
                throw ApiException.bad("Allocation of " + part + " exceeds what is open on " + TradeService.label(d));
            }
            BigDecimal base = part.compareTo(open) == 0 ? d.getBaseTotal().subtract(d.getBaseSettled())
                    : d.getBaseTotal().multiply(part).divide(d.getTotal(), baseScale, RoundingMode.HALF_UP);
            d.setSettled(d.getSettled().add(part));
            d.setBaseSettled(d.getBaseSettled().add(base));
            PaymentAllocation row = new PaymentAllocation();
            row.setDocumentId(d.getId());
            row.setAmount(part);
            row.setBaseAmount(base);
            payment.getAllocations().add(row);
            allocated = allocated.add(kind.reducesBalance() ? part.negate() : part);
            lines.add(TradeService.side(control, text + " / " + TradeService.label(d), !kind.controlDebit, part, base));
        }
        if (allocated.compareTo(amount) != 0) {
            throw ApiException.bad("The amount (" + amount + ") must equal the allocations (" + allocated + ")");
        }
        if (amount.signum() > 0) {
            lines.addFirst(TradeService.side(r.bankAccountId(), text, receipt, amount,
                    amount.multiply(rate).setScale(baseScale, RoundingMode.HALF_UP)));
        }
        BigDecimal difference = lines.stream().map(l -> l.baseDebit().subtract(l.baseCredit()))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        if (difference.signum() != 0) {
            boolean gain = difference.signum() > 0;
            lines.add(TradeService.side(posting.account(gain ? "FX_GAIN" : "FX_LOSS"), text + " exchange difference",
                    !gain, BigDecimal.ZERO, difference.abs()));
        }
        payment.setJournalId(journals.postSystem(receipt ? "AR" : "AP", c.branchId(), r.paymentDate(),
                r.currencyCode(), rate, text, r.reference(), lines).getId());
        payments.save(payment);
        logs.audit("CREATE", payment.getKind(), payment.getId(), null,
                Map.of("number", payment.getPaymentNumber(), "amount", amount, "currency", r.currencyCode()));
        return payment;
    }

    public void cancel(boolean receipt, long id, LocalDate date) {
        Payment payment = find(receipt, id);
        if (!payment.getStatus().equals("POSTED")) {
            throw ApiException.bad("Already cancelled");
        }
        payment.getAllocations().stream().sorted(Comparator.comparing(PaymentAllocation::getDocumentId)).forEach(a -> {
            TradeDocument d = documents.lock(a.getDocumentId()).orElseThrow(ApiException::notFound);
            d.setSettled(d.getSettled().subtract(a.getAmount()));
            d.setBaseSettled(d.getBaseSettled().subtract(a.getBaseAmount()));
        });
        journals.reverseSystem(payment.getJournalId(), date);
        payment.setStatus("CANCELLED");
        logs.audit("REVERSE", payment.getKind(), id, null, Map.of("number", payment.getPaymentNumber()));
    }

    @Transactional(readOnly = true)
    public Payment find(boolean receipt, long id) {
        RequestContext c = RequestContext.get();
        return payments.findById(id)
                .filter(p -> p.getKind().equals(receipt ? "RECEIPT" : "PAYMENT") && p.getCompanyId().equals(c.companyId()))
                .filter(p -> c.branchId() == null ? c.companyWide() : c.branchId().equals(p.getBranchId()))
                .orElseThrow(ApiException::notFound);
    }

    private static BigDecimal money(BigDecimal value, int scale) {
        if (value == null || value.signum() < 0 || value.stripTrailingZeros().scale() > scale
                || value.precision() - value.scale() > 14) {
            throw ApiException.bad("Invalid amount");
        }
        return value.setScale(scale, RoundingMode.UNNECESSARY);
    }
}
