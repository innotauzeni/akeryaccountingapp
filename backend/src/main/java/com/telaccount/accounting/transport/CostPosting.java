package com.telaccount.accounting.transport;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import jakarta.persistence.EntityManager;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.List;

/**
 * How a cost of a vehicle or a trip reaches the books. Either it was paid from a bank, cash or payable account (a journal: the expense, tagged with the vehicle's cost centre, against
 * that account) or it is on a supplier's bill (a draft bill with the expense line tagged the same way, for the accountant to review and post). Fleet and Logistics both use this, so a
 * cost is posted the same way wherever it was entered, and one entered without either can be posted later.
 */
@Service
public class CostPosting {
    /** Where the money came from or who is owed it. Give one of the two. */
    public record Source(Long paidFromAccountId, Long supplierId, BigDecimal exchangeRate) {
        public boolean none() {
            return paidFromAccountId == null && supplierId == null;
        }
    }

    /** What was made: a journal (paid) or a draft bill (owed), or nothing. */
    public record Result(Long journalId, Long documentId) {
        public boolean posted() {
            return journalId != null || documentId != null;
        }
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final TradeService trade;
    private final EntityManager entities;

    CostPosting(JdbcClient jdbc, JournalService journals, PostingService posting, TradeService trade, EntityManager entities) {
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.trade = trade;
        this.entities = entities;
    }

    public Result post(String accountKey, Long costCentreId, Source source, BigDecimal amount, String currency, LocalDate date, String text, String reference) {
        if (source == null || source.none() || amount == null || amount.signum() <= 0) {
            return new Result(null, null);
        }
        if (source.paidFromAccountId() != null && source.supplierId() != null) {
            throw ApiException.bad("Choose where the money came from or the supplier who is owed, not both");
        }
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        if (source.supplierId() != null) {
            if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'SUPPLIER' and active and not is_deleted").params(source.supplierId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
                throw ApiException.bad("Choose the supplier from your suppliers");
            }
            var bill = trade.create(Kind.BILL, new TradeService.Draft(source.supplierId(), date, null, currency, null, false, reference, null, null,
                    List.of(new TradeService.Line(null, posting.account(accountKey), text.length() > 250 ? text.substring(0, 250) : text, BigDecimal.ONE, amount, null, null, costCentreId))));
            entities.flush();
            return new Result(null, bill.getId());
        }
        String base = jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single();
        BigDecimal rate = BigDecimal.ONE;
        if (!currency.equals(base)) {
            rate = source.exchangeRate() != null ? source.exchangeRate() : jdbc.sql("select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ? and rate_date <= ? and not is_deleted order by rate_date desc limit 1")
                    .params(c.companyId(), c.tenantId(), currency, date).query(BigDecimal.class).optional().orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + date + ": enter one"));
        }
        long paying = jdbc.sql("select id from account where id = ? and company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type in ('ASSET', 'LIABILITY')")
                .params(source.paidFromAccountId(), c.companyId(), c.tenantId()).query(Long.class).optional().orElseThrow(() -> ApiException.bad("Choose the bank, cash or payable account the money comes from"));
        BigDecimal inBase = amount.multiply(rate).setScale(posting.decimals(base), RoundingMode.HALF_UP);
        Long journal = journals.postSystem("COSTS", c.branchId(), date, currency, rate, text, reference, List.of(
                new SystemLine(posting.account(accountKey), text, amount, BigDecimal.ZERO, inBase, BigDecimal.ZERO, costCentreId),
                new SystemLine(paying, text, BigDecimal.ZERO, amount, BigDecimal.ZERO, inBase))).getId();
        entities.flush();
        return new Result(journal, null);
    }

    /** Takes a journal back (a reversal), for a cost that is deleted. A cost on a supplier bill is not deleted here: the bill has to be dealt with first. */
    public void reverse(Long journalId) {
        if (journalId != null) {
            journals.reverseSystem(journalId, LocalDate.now());
        }
    }
}
