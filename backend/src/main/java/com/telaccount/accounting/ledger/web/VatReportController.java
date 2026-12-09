package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * VAT for a period, from the documents that carry tax: invoices, credit and debit notes, bills, and the tax lines of
 * Spend Money and Receive Money. Credit notes count against sales; supplier debit notes against purchases. A check against
 * the VAT accounts in the ledger shows whether anything was posted to them by hand.
 */
@RestController
@RequestMapping("/api/reports/vat")
class VatReportController {
    record Summary(String side, String code, String name, BigDecimal rate, BigDecimal net, BigDecimal tax) {
    }

    record Detail(String side, String code, BigDecimal rate, String document, String number, LocalDate date, String party, String vatNumber,
                  BigDecimal net, BigDecimal tax) {
    }

    /** Every taxed line in base currency and with its sign, from both documents and the cash book. */
    private static final String LINES = """
            select if(d.document_type in ('SALES_INVOICE','SALES_CREDIT','SALES_DEBIT'), 'OUTPUT', 'INPUT') side,
                   t.code, t.name, t.rate, d.document_type document, d.document_number number, d.document_date date,
                   coalesce(p.name, '') party, coalesce(p.vat_number, '') vat_number,
                   round(l.net * d.exchange_rate * if(d.document_type in ('SALES_CREDIT','PURCHASE_DEBIT'), -1, 1), 2) net,
                   round(l.tax * d.exchange_rate * if(d.document_type in ('SALES_CREDIT','PURCHASE_DEBIT'), -1, 1), 2) tax
            from trade_line l join trade_document d on d.id = l.document_id join tax_code t on t.id = l.tax_code_id
              left join party p on p.id = d.party_id
            where d.company_id = :company and d.tenant_id = :tenant and d.status = 'POSTED' and not d.is_deleted
              and d.document_date between :from and :to and (:branch is null or d.branch_id = :branch)
            union all
            select if(c.kind = 'RECEIVE', 'OUTPUT', 'INPUT'), t.code, t.name, t.rate, concat('CASH_', c.kind), c.document_number, c.document_date,
                   coalesce(c.payee, ''), '', l.base_net, l.base_tax
            from cash_tax_line l join cash_document c on c.id = l.document_id join tax_code t on t.id = l.tax_code_id
            where c.company_id = :company and c.tenant_id = :tenant and c.status = 'POSTED' and not c.is_deleted and c.kind in ('RECEIVE','SPEND')
              and c.document_date between :from and :to and (:branch is null or c.branch_id = :branch)""";

    private final JdbcClient jdbc;
    private final PostingService posting;

    VatReportController(JdbcClient jdbc, PostingService posting) {
        this.jdbc = jdbc;
        this.posting = posting;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('RPT.VAT.VIEW')")
    Map<String, Object> vat(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        if (c.companyId() == null || c.branchId() == null && !c.companyWide()) {
            throw ApiException.forbidden("Select a company or branch");
        }
        if (to.isBefore(from) || from.plusYears(2).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to two years");
        }
        var summary = jdbc.sql("select side, code, name, rate, sum(net) net, sum(tax) tax from (" + LINES + ") x group by side, code, name, rate order by side desc, rate desc, code")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to)
                .query(Summary.class).list();
        List<Detail> details = jdbc.sql("select side, code, rate, document, number, date, party, vat_number vatNumber, net, tax from (" + LINES + ") x order by side desc, date, number limit 5001")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to)
                .query(Detail.class).list();
        boolean truncated = details.size() > 5000;
        // What the ledger holds on the VAT accounts: output as credits less debits, input as debits less credits.
        BigDecimal ledgerOutput = ledger("output_account_id", "TAX_OUTPUT", "credit - b.debit", c, from, to);
        BigDecimal ledgerInput = ledger("input_account_id", "TAX_INPUT", "debit - b.credit", c, from, to);
        return Map.of("from", from, "to", to, "summary", summary, "documents", truncated ? details.subList(0, 5000) : details, "truncated", truncated,
                "ledgerOutput", ledgerOutput, "ledgerInput", ledgerInput);
    }

    /** The company's default VAT account for the key, plus any account set on a tax code. */
    private BigDecimal ledger(String taxCodeColumn, String key, String sign, RequestContext c, LocalDate from, LocalDate to) {
        Set<Long> ids = new HashSet<>(jdbc.sql("select distinct " + taxCodeColumn + " from tax_code where company_id = ? and tenant_id = ? and " + taxCodeColumn + " is not null")
                .params(c.companyId(), c.tenantId()).query(Long.class).list());
        ids.add(posting.account(key));
        return jdbc.sql("select coalesce(sum(b." + sign + "), 0) from account_daily_balance b where b.tenant_id = :tenant and b.company_id = :company "
                        + "and b.balance_date between :from and :to and (:branch is null or b.branch_id = :branch) and b.account_id in (:ids)")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("from", from).param("to", to).param("ids", ids)
                .query(BigDecimal.class).single();
    }
}
