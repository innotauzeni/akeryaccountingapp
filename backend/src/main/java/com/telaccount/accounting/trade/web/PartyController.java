package com.telaccount.accounting.trade.web;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.Party;
import com.telaccount.accounting.trade.infrastructure.PartyRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/** Customer and supplier profiles, and customer opening balances. */
@RestController
@RequestMapping("/api")
@Transactional
class PartyController {
    record Entry(Long id, String type, String number, LocalDate date, String currency, BigDecimal amount,
                 BigDecimal outstanding, String status) {
    }

    record Summary(BigDecimal outstanding, BigDecimal overdue, BigDecimal invoiced, BigDecimal received) {
    }

    record Profile(Party party, String baseCurrency, Summary summary, List<Entry> documents, List<Entry> payments) {
    }

    record Balance(String customerCode, String customerName, @NotNull BigDecimal balance, String currencyCode,
                   BigDecimal exchangeRate) {
    }

    record OpeningBalances(@NotNull LocalDate date, @NotEmpty @Size(max = 2000) List<@Valid Balance> rows) {
    }

    private final PartyRepository parties;
    private final TradeService trade;
    private final JdbcClient jdbc;

    PartyController(PartyRepository parties, TradeService trade, JdbcClient jdbc) {
        this.parties = parties;
        this.trade = trade;
        this.jdbc = jdbc;
    }

    @GetMapping("/customers/{id}/profile")
    @PreAuthorize("hasAuthority('AR.CUSTOMER.VIEW')")
    public Profile customer(@PathVariable long id) {
        return profile("CUSTOMER", id);
    }

    @GetMapping("/suppliers/{id}/profile")
    @PreAuthorize("hasAuthority('AP.SUPPLIER.VIEW')")
    public Profile supplier(@PathVariable long id) {
        return profile("SUPPLIER", id);
    }

    private Profile profile(String kind, long id) {
        RequestContext c = RequestContext.get();
        Party party = parties.findById(id).filter(p -> p.getCompanyId().equals(c.companyId()) && p.getKind().equals(kind))
                .orElseThrow(ApiException::notFound);
        boolean sales = kind.equals("CUSTOMER");
        // Someone limited to one branch sees only that branch's transactions.
        String branch = c.branchId() == null ? (c.companyWide() ? "" : " and false") : " and branch_id = " + c.branchId().longValue();
        String reducing = sales ? "SALES_CREDIT" : "PURCHASE_DEBIT";
        String open = "(base_total - base_settled) * if(document_type = '" + reducing + "', -1, 1)";
        String from = " from trade_document where tenant_id = ? and party_id = ? and not is_deleted" + branch;
        boolean seesDocuments = c.permissions().contains(sales ? "AR.INVOICE.VIEW" : "AP.BILL.VIEW");
        boolean seesPayments = c.permissions().contains(sales ? "AR.RECEIPT.VIEW" : "AP.PAYMENT.VIEW");

        BigDecimal received = jdbc.sql("select coalesce(sum(round(amount * exchange_rate, 2)), 0) from payment "
                        + "where tenant_id = ? and party_id = ? and status = 'POSTED' and not is_deleted" + branch)
                .params(c.tenantId(), id).query(BigDecimal.class).single();
        Summary summary = jdbc.sql("select coalesce(sum(" + open + "), 0) outstanding, "
                        + "coalesce(sum(if(due_date < curdate(), " + open + ", 0)), 0) overdue, "
                        + "coalesce(sum(base_total * if(document_type = '" + reducing + "', -1, 1)), 0) invoiced, 0 received"
                        + from + " and status = 'POSTED'")
                .params(c.tenantId(), id).query(Summary.class).single();

        List<Entry> documents = !seesDocuments ? List.of() : jdbc.sql("select id, document_type type, document_number number, "
                        + "document_date date, currency_code currency, total amount, "
                        + "if(status = 'POSTED', total - settled, 0) outstanding, status" + from
                        + " order by document_date desc, id desc limit 200")
                .params(c.tenantId(), id).query(Entry.class).list();
        List<Entry> payments = !seesPayments ? List.of() : jdbc.sql("select id, kind type, payment_number number, payment_date date, "
                        + "currency_code currency, amount, 0 outstanding, status from payment "
                        + "where tenant_id = ? and party_id = ? and not is_deleted" + branch + " order by payment_date desc, id desc limit 200")
                .params(c.tenantId(), id).query(Entry.class).list();
        String base = jdbc.sql("select base_currency from company where id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query(String.class).single();
        return new Profile(party, base,
                new Summary(summary.outstanding(), summary.overdue(), summary.invoiced(), received), documents, payments);
    }

    /**
     * Each balance becomes a posted invoice (or credit note when negative) against the opening balance account, so it
     * ages and can be settled like any other. All rows are saved, or none.
     */
    @PostMapping("/customers/opening-balances")
    @PreAuthorize("hasAuthority('AR.INVOICE.POST') and hasAuthority('AR.INVOICE.CREATE')")
    public Map<String, Integer> openingBalances(@Valid @RequestBody OpeningBalances request) {
        return load("CUSTOMER", Kind.INVOICE, Kind.CREDIT_NOTE, request);
    }

    record SupplierBalance(String supplierCode, String supplierName, @NotNull BigDecimal balance, String currencyCode, BigDecimal exchangeRate) {
    }

    record SupplierOpeningBalances(@NotNull LocalDate date, @NotEmpty @Size(max = 2000) List<@Valid SupplierBalance> rows) {
    }

    /** What is owed to each supplier at the start: a posted supplier bill (or a debit note when negative) against the opening balance account. All rows are saved, or none. */
    @PostMapping("/suppliers/opening-balances")
    @PreAuthorize("hasAuthority('AP.BILL.POST') and hasAuthority('AP.BILL.CREATE')")
    public Map<String, Integer> supplierOpeningBalances(@Valid @RequestBody SupplierOpeningBalances request) {
        return load("SUPPLIER", Kind.BILL, Kind.DEBIT_NOTE, new OpeningBalances(request.date(), request.rows().stream()
                .map(r -> new Balance(r.supplierCode(), r.supplierName(), r.balance(), r.currencyCode(), r.exchangeRate())).toList()));
    }

    private Map<String, Integer> load(String partyKind, Kind owed, Kind credit, OpeningBalances request) {
        RequestContext c = RequestContext.get();
        List<Party> customers = parties.findByCompanyIdAndKindOrderByName(c.companyId(), partyKind);
        String base = jdbc.sql("select base_currency from company where id = ? and tenant_id = ?")
                .params(c.companyId(), c.tenantId()).query(String.class).single();
        int line = 1, posted = 0;
        for (Balance row : request.rows()) {
            line++;
            if (row.balance().signum() == 0) {
                continue;
            }
            String code = row.customerCode() == null ? "" : row.customerCode().trim();
            String name = row.customerName() == null ? "" : row.customerName().trim();
            Party customer = customers.stream()
                    .filter(p -> code.isEmpty() ? p.getName().equalsIgnoreCase(name) : p.getCode().equalsIgnoreCase(code))
                    .findFirst().orElse(null);
            if (customer == null) {
                throw ApiException.bad("Row " + line + ": " + partyKind.toLowerCase() + " " + (code.isEmpty() ? name : code) + " was not found");
            }
            if (jdbc.sql("select count(*) from trade_document where tenant_id = ? and party_id = ? and reference = ? "
                            + "and not is_deleted and status <> 'CANCELLED'")
                    .params(c.tenantId(), customer.getId(), TradeService.OPENING).query(Long.class).single() > 0) {
                throw ApiException.bad("Row " + line + ": " + customer.getName() + " already has an opening balance");
            }
            String currency = row.currencyCode() == null || row.currencyCode().isBlank() ? base : row.currencyCode().trim().toUpperCase(Locale.ROOT);
            try {
                trade.openingBalance(row.balance().signum() > 0 ? owed : credit, customer.getId(),
                        request.date(), currency, row.exchangeRate(), row.balance().abs());
            } catch (ApiException e) {
                throw ApiException.bad("Row " + line + ": " + e.getMessage());
            }
            posted++;
        }
        return Map.of("posted", posted);
    }
}
