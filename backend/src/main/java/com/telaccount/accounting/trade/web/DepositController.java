package com.telaccount.accounting.trade.web;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Money a customer pays before there is an invoice. It is held as a liability (customer deposits) and later applied to invoices, which
 * reduces what the customer owes without any money moving.
 */
@RestController
@RequestMapping("/api")
@Transactional
class DepositController {
    private static final BigDecimal ZERO = BigDecimal.ZERO;

    record NewDeposit(@NotNull Long partyId, @NotNull Long bankAccountId, @NotNull LocalDate depositDate, @NotBlank String currencyCode,
                      @Positive BigDecimal exchangeRate, @NotNull @Positive @Digits(integer = 14, fraction = 4) BigDecimal amount, @Size(max = 60) String reference) {
    }

    record Part(@NotNull Long documentId, @NotNull @Positive @Digits(integer = 14, fraction = 4) BigDecimal amount) {
    }

    record Apply(@NotNull LocalDate date, @NotEmpty @Size(max = 50) List<@Valid @NotNull Part> allocations) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final LogService logs;
    private final EntityManager entities;

    DepositController(JdbcClient jdbc, JournalService journals, PostingService posting, NumberingService numbering, LogService logs, EntityManager entities) {
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.logs = logs;
        this.entities = entities;
    }

    @GetMapping("/deposits")
    @PreAuthorize("hasAuthority('AR.DEPOSIT.VIEW')")
    List<Map<String, Object>> list(@RequestParam(required = false) Long partyId, @RequestParam(defaultValue = "false") boolean openOnly) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select d.id, d.deposit_number number, cast(d.deposit_date as char) date, p.name customer, d.party_id partyId, d.currency_code currencyCode,
                          d.amount, d.applied, d.amount - d.applied remaining, d.reference, d.status
                        from customer_deposit d join party p on p.id = d.party_id
                        where d.company_id = ? and d.tenant_id = ? and (? is null or d.branch_id = ?) and (? is null or d.party_id = ?)
                          and (not ? or (d.status = 'POSTED' and d.amount > d.applied)) order by d.id desc limit 300""")
                .params(c.companyId(), c.tenantId(), c.branchId(), c.branchId(), partyId, partyId, openOnly).query().listOfRows();
    }

    @GetMapping("/deposits/{id}")
    @PreAuthorize("hasAuthority('AR.DEPOSIT.VIEW')")
    Map<String, Object> one(@PathVariable long id) {
        Map<String, Object> d = new LinkedHashMap<>(list(null, false).stream().filter(x -> ((Number) x.get("id")).longValue() == id).findFirst().orElseThrow(ApiException::notFound));
        d.put("applications", jdbc.sql("""
                        select a.id, cast(a.applied_on as char) date, a.amount, a.status, t.document_number invoice
                        from deposit_application a join trade_document t on t.id = a.document_id where a.deposit_id = ? order by a.id""").param(id).query().listOfRows());
        return d;
    }

    @PostMapping("/deposits")
    @PreAuthorize("hasAuthority('AR.DEPOSIT.CREATE')")
    Map<String, Object> receive(@Valid @RequestBody NewDeposit r) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        if (r.depositDate().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER'").params(r.partyId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a customer");
        }
        long control = posting.account("AR_CONTROL");
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and active and postable and account_type = 'ASSET' and id <> ? and (currency_code is null or currency_code = ?)")
                .params(r.bankAccountId(), c.companyId(), c.tenantId(), control, r.currencyCode()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a bank or cash account that accepts " + r.currencyCode());
        }
        String base = jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single();
        BigDecimal rate = r.currencyCode().equals(base) ? BigDecimal.ONE : r.exchangeRate() != null ? r.exchangeRate()
                : jdbc.sql("select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ? and rate_date <= ? and not is_deleted order by rate_date desc limit 1")
                        .params(c.companyId(), c.tenantId(), r.currencyCode(), r.depositDate()).query(BigDecimal.class).optional()
                        .orElseThrow(() -> ApiException.bad("No exchange rate for " + r.currencyCode() + " on " + r.depositDate()));
        int baseScale = posting.decimals(base);
        BigDecimal baseAmount = r.amount().multiply(rate).setScale(baseScale, RoundingMode.HALF_UP);
        String number = numbering.next(numbering.sequence(c.companyId(), c.branchId(), "RECEIPT"), c.branchId(), r.depositDate());
        String customer = jdbc.sql("select name from party where id = ?").param(r.partyId()).query(String.class).single();
        String text = "Deposit " + number + " " + customer;
        Long journal = journals.postSystem("AR", c.branchId(), r.depositDate(), r.currencyCode(), rate, text, r.reference(),
                List.of(side(r.bankAccountId(), text, true, r.amount(), baseAmount), side(posting.account("CUSTOMER_DEPOSITS"), text, false, r.amount(), baseAmount))).getId();
        entities.flush();
        jdbc.sql("""
                        insert into customer_deposit (tenant_id, company_id, branch_id, party_id, deposit_number, deposit_date, currency_code, exchange_rate, amount, base_amount,
                          reference, bank_account_id, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), c.branchId(), r.partyId(), number, r.depositDate(), r.currencyCode(), rate, r.amount(), baseAmount,
                        r.reference(), r.bankAccountId(), journal, c.actor())).update();
        long id = jdbc.sql("select max(id) from customer_deposit where company_id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(Long.class).single();
        logs.audit("CREATE", "CUSTOMER_DEPOSIT", id, null, Map.of("number", number, "amount", r.amount()));
        return Map.of("id", id, "number", number);
    }

    /** Uses some or all of a deposit to settle invoices of the same customer, in the same currency. */
    @PostMapping("/deposits/{id}/apply")
    @PreAuthorize("hasAuthority('AR.DEPOSIT.CREATE')")
    void apply(@PathVariable long id, @Valid @RequestBody Apply r) {
        RequestContext c = RequestContext.get();
        record Dep(long partyId, String currency, BigDecimal amount, BigDecimal applied, BigDecimal baseAmount, BigDecimal baseApplied, String status, long branchId, BigDecimal rate) {
        }
        Dep d = jdbc.sql("select party_id partyId, currency_code currency, amount, applied, base_amount baseAmount, base_applied baseApplied, status, branch_id branchId, exchange_rate rate from customer_deposit where id = ? and company_id = ? and tenant_id = ? for update")
                .params(id, c.companyId(), c.tenantId()).query(Dep.class).optional().orElseThrow(ApiException::notFound);
        if (c.branchId() != null && c.branchId() != d.branchId()) {
            throw ApiException.notFound();
        }
        if (!d.status().equals("POSTED")) {
            throw ApiException.bad("That deposit has been cancelled");
        }
        if (r.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be in the future");
        }
        String base = jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single();
        int baseScale = posting.decimals(base), scale = posting.decimals(d.currency());
        BigDecimal total = r.allocations().stream().map(Part::amount).reduce(ZERO, BigDecimal::add);
        BigDecimal left = d.amount().subtract(d.applied());
        if (total.compareTo(left) > 0) {
            throw ApiException.bad("Only " + left.setScale(scale, RoundingMode.HALF_UP) + " of the deposit is left");
        }
        BigDecimal depositBase = total.compareTo(left) == 0 ? d.baseAmount().subtract(d.baseApplied())
                : d.baseAmount().multiply(total).divide(d.amount(), baseScale, RoundingMode.HALF_UP);
        long control = posting.account("AR_CONTROL"), deposits = posting.account("CUSTOMER_DEPOSITS");
        String number = jdbc.sql("select deposit_number from customer_deposit where id = ?").param(id).query(String.class).single();
        String text = "Deposit " + number + " applied";
        List<SystemLine> lines = new ArrayList<>();
        lines.add(side(deposits, text, true, total, depositBase));
        BigDecimal documentBase = ZERO;
        record Doc(long id, String type, long partyId, String currency, String status, BigDecimal total, BigDecimal baseTotal, BigDecimal settled, BigDecimal baseSettled, String number) {
        }
        List<Object[]> rows = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        for (Part p : r.allocations().stream().sorted(Comparator.comparing(Part::documentId)).toList()) {
            Doc t = jdbc.sql("select id, document_type type, party_id partyId, currency_code currency, status, total, base_total baseTotal, settled, base_settled baseSettled, document_number number from trade_document where id = ? and company_id = ? and tenant_id = ? for update")
                    .params(p.documentId(), c.companyId(), c.tenantId()).query(Doc.class).optional().orElseThrow(() -> ApiException.bad("An allocated document was not found"));
            Kind kind = Kind.type(t.type());
            if (!seen.add(t.id()) || t.partyId() != d.partyId() || !t.currency().equals(d.currency()) || !t.status().equals("POSTED") || !kind.sales || kind.reducesBalance()) {
                throw ApiException.bad("A deposit can only settle open invoices of the same customer, in the same currency, once each");
            }
            BigDecimal open = t.total().subtract(t.settled());
            if (p.amount().compareTo(open) > 0) {
                throw ApiException.bad("Allocation of " + p.amount() + " exceeds what is open on " + t.number());
            }
            BigDecimal b = p.amount().compareTo(open) == 0 ? t.baseTotal().subtract(t.baseSettled())
                    : t.baseTotal().multiply(p.amount()).divide(t.total(), baseScale, RoundingMode.HALF_UP);
            documentBase = documentBase.add(b);
            lines.add(side(control, text + " / " + t.number(), false, p.amount(), b));
            rows.add(new Object[]{t.id(), p.amount(), b});
        }
        BigDecimal difference = depositBase.subtract(documentBase);
        if (difference.signum() != 0) {
            boolean gain = difference.signum() > 0;
            lines.add(side(posting.account(gain ? "FX_GAIN" : "FX_LOSS"), text + " exchange difference", !gain, ZERO, difference.abs()));
        }
        Long journal = journals.postSystem("AR", d.branchId(), r.date(), d.currency(), d.rate(), text, number, lines).getId();
        entities.flush();
        for (Object[] row : rows) {
            jdbc.sql("update trade_document set settled = settled + ?, base_settled = base_settled + ? where id = ?").params(row[1], row[2], row[0]).update();
            jdbc.sql("insert into deposit_application (tenant_id, deposit_id, document_id, applied_on, amount, base_amount, deposit_base, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), id, row[0], r.date(), row[1], row[2], depositBase.multiply((BigDecimal) row[1]).divide(total, baseScale, RoundingMode.HALF_UP), journal, c.actor()).update();
        }
        jdbc.sql("update customer_deposit set applied = applied + ?, base_applied = base_applied + ? where id = ?").params(total, depositBase, id).update();
        logs.audit("APPLY", "CUSTOMER_DEPOSIT", id, null, r);
    }

    /** Undoes one application: the invoice is open again and the money goes back to being a deposit. */
    @PostMapping("/deposit-applications/{id}/reverse")
    @PreAuthorize("hasAuthority('AR.DEPOSIT.REVERSE')")
    void reverseApplication(@PathVariable long id, @Valid @RequestBody OnDate body) {
        RequestContext c = RequestContext.get();
        record App(long depositId, long documentId, BigDecimal amount, BigDecimal baseAmount, BigDecimal depositBase, Long journalId, String status) {
        }
        App a = jdbc.sql("select a.deposit_id depositId, a.document_id documentId, a.amount, a.base_amount baseAmount, a.deposit_base depositBase, a.journal_id journalId, a.status from deposit_application a join customer_deposit d on d.id = a.deposit_id where a.id = ? and d.company_id = ? and d.tenant_id = ? for update")
                .params(id, c.companyId(), c.tenantId()).query(App.class).optional().orElseThrow(ApiException::notFound);
        if (!a.status().equals("APPLIED")) {
            throw ApiException.bad("Already reversed");
        }
        // one journal may cover several invoices: reverse it once, when its first application is undone, and put every part back
        List<Long> sameJournal = jdbc.sql("select id from deposit_application where journal_id = ? and status = 'APPLIED' order by id").param(a.journalId()).query(Long.class).list();
        for (long other : sameJournal) {
            jdbc.sql("""
                            update trade_document t join deposit_application x on x.document_id = t.id set t.settled = t.settled - x.amount, t.base_settled = t.base_settled - x.base_amount
                            where x.id = ?""").param(other).update();
            jdbc.sql("update customer_deposit d join deposit_application x on x.deposit_id = d.id set d.applied = d.applied - x.amount, d.base_applied = d.base_applied - x.deposit_base where x.id = ?").param(other).update();
            jdbc.sql("update deposit_application set status = 'REVERSED' where id = ?").param(other).update();
        }
        journals.reverseSystem(a.journalId(), body.date());
        logs.audit("REVERSE_APPLICATION", "CUSTOMER_DEPOSIT", a.depositId(), null, body);
    }

    @PostMapping("/deposits/{id}/cancel")
    @PreAuthorize("hasAuthority('AR.DEPOSIT.REVERSE')")
    void cancel(@PathVariable long id, @Valid @RequestBody OnDate body) {
        RequestContext c = RequestContext.get();
        record Dep(String status, BigDecimal applied, Long journalId) {
        }
        Dep d = jdbc.sql("select status, applied, journal_id journalId from customer_deposit where id = ? and company_id = ? and tenant_id = ? for update").params(id, c.companyId(), c.tenantId())
                .query(Dep.class).optional().orElseThrow(ApiException::notFound);
        if (!d.status().equals("POSTED") || d.applied().signum() != 0) {
            throw ApiException.bad("Only a deposit with nothing applied can be cancelled: reverse its applications first");
        }
        journals.reverseSystem(d.journalId(), body.date());
        jdbc.sql("update customer_deposit set status = 'CANCELLED' where id = ?").param(id).update();
        logs.audit("CANCEL", "CUSTOMER_DEPOSIT", id, null, body);
    }

    private static SystemLine side(long account, String text, boolean debit, BigDecimal amount, BigDecimal base) {
        return debit ? new SystemLine(account, text, amount, ZERO, base, ZERO) : new SystemLine(account, text, ZERO, amount, ZERO, base);
    }
}
