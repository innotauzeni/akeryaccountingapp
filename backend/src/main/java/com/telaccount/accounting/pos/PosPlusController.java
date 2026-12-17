package com.telaccount.accounting.pos;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.TradeDocument;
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
 * What a till needs beyond selling: taking goods back and paying the customer, cash paid out of or added to the
 * drawer, sales parked while a customer fetches something, finding an old slip, and the X and Z reports of a shift.
 * A return is a posted credit note against the sale's invoice, so stock, tax and the ledger follow on their own; the
 * refund then settles that credit note out of the drawer (or a payment method) and counts against the cash-up.
 */
@RestController
@RequestMapping("/api/pos")
class PosPlusController {
    record ReturnItem(@NotNull Long productId, @NotNull @Positive @Digits(integer = 8, fraction = 4) BigDecimal quantity) {
    }

    record ReturnRequest(@NotNull Long tillId, @NotEmpty @Size(max = 100) List<@Valid @NotNull ReturnItem> items,
                         @NotBlank @Size(max = 60) String method, @NotBlank @Size(max = 160) String reason) {
    }

    record CashRequest(@NotBlank @Pattern(regexp = "PAID_OUT|DROP|TOP_UP") String kind,
                       @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal amount,
                       @Size(min = 3, max = 3) String currencyCode, @NotNull Long accountId,
                       @NotBlank @Size(max = 160) String reason) {
    }

    record HoldRequest(@NotNull Long tillId, @NotBlank @Size(max = 60) String label, @NotBlank @Size(max = 20000) String cart) {
    }

    private record SoldLine(long productId, Long accountId, String description, BigDecimal quantity, BigDecimal unitPrice,
                            BigDecimal discount, Long taxCodeId) {
    }

    private final JdbcClient jdbc;
    private final EntityManager entities;
    private final TradeService trade;
    private final PostingService posting;
    private final JournalService journals;
    private final LogService logs;
    private final PosRetail retail;

    PosPlusController(JdbcClient jdbc, EntityManager entities, TradeService trade, PostingService posting,
                      JournalService journals, LogService logs, PosRetail retail) {
        this.retail = retail;
        this.jdbc = jdbc;
        this.entities = entities;
        this.trade = trade;
        this.posting = posting;
        this.journals = journals;
        this.logs = logs;
    }

    /** The accounts the other side of a paid-out, drop or top-up can go to. */
    @GetMapping("/cash-accounts")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.SALE.CREATE')")
    List<Map<String, Object>> cashAccounts() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and active and postable and not is_deleted order by code")
                .params(c.companyId(), c.tenantId()).query().listOfRows();
    }

    // ---- finding sales

    /** Recent sales of this branch, by slip number: for a reprint or a return, whichever shift they were made in. */
    @GetMapping("/sales/search")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.SALE.CREATE')")
    List<Map<String, Object>> search(@RequestParam(defaultValue = "") String q) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select s.id, d.document_number number, s.currency_code currency, s.total, s.voided, s.void_reason voidReason,
                          cast(s.created_at as char) createdAt, s.created_by createdBy, h.status = 'OPEN' shiftOpen,
                          coalesce((select sum(r.amount) from pos_return r where r.sale_id = s.id), 0) returned
                        from pos_sale s join trade_document d on d.id = s.invoice_id join pos_shift h on h.id = s.shift_id
                        where s.tenant_id = ? and d.company_id = ? and d.branch_id = ? and (? = '' or d.document_number like ?)
                        order by s.id desc limit 30""")
                .params(c.tenantId(), c.companyId(), branch(), q.trim(), "%" + q.trim() + "%").query().listOfRows();
    }

    /** What was sold on a sale and how much of it can still come back. */
    @GetMapping("/sales/{id}/returnable")
    @PreAuthorize("hasAuthority('POS.SALE.REVERSE')")
    Map<String, Object> returnable(@PathVariable long id) {
        long invoice = invoiceOf(id);
        Map<Long, BigDecimal> back = returned(invoice);
        List<Map<String, Object>> lines = new ArrayList<>();
        for (Map.Entry<Long, BigDecimal> sold : soldByProduct(invoice).entrySet()) {
            String name = jdbc.sql("select description from trade_line where document_id = ? and product_id = ? order by line_no limit 1")
                    .params(invoice, sold.getKey()).query(String.class).single();
            BigDecimal already = back.getOrDefault(sold.getKey(), BigDecimal.ZERO);
            lines.add(Map.of("productId", sold.getKey(), "description", name, "sold", sold.getValue(), "returned", already,
                    "remaining", sold.getValue().subtract(already)));
        }
        Map<String, Object> sale = jdbc.sql("""
                        select s.id, d.document_number number, s.currency_code currency, s.total, s.voided
                        from pos_sale s join trade_document d on d.id = s.invoice_id where s.id = ?""").param(id).query().singleRow();
        return Map.of("sale", sale, "lines", lines,
                "methods", jdbc.sql("select name from payment_method where company_id = ? and tenant_id = ? and active and account_id is not null order by name")
                        .params(RequestContext.get().companyId(), RequestContext.get().tenantId()).query(String.class).list());
    }

    // ---- returns

    @PostMapping("/sales/{id}/return")
    @PreAuthorize("hasAuthority('POS.SALE.REVERSE')")
    @Transactional
    Map<String, Object> giveBack(@PathVariable long id, @Valid @RequestBody ReturnRequest r) {
        RequestContext c = RequestContext.get();
        long invoice = invoiceOf(id);
        Map<String, Object> till = till(r.tillId());
        Long shift = openShift(r.tillId());
        if (shift == null) {
            throw ApiException.bad("Open the till first: a refund is paid out of its drawer");
        }
        Map<String, Object> sale = jdbc.sql("select voided, currency_code currency from pos_sale where id = ?").param(id).query().singleRow();
        if ((Boolean) sale.get("voided")) {
            throw ApiException.bad("This sale was voided, so there is nothing to return");
        }
        String currency = (String) sale.get("currency");
        TradeDocument original = entities.find(TradeDocument.class, invoice);
        boolean cash = r.method().equals("Cash"), asVoucher = r.method().equals("Gift voucher"), offAccount = r.method().equals("On account");
        if (asVoucher && !currency.equals(baseCurrency())) {
            throw ApiException.bad("Gift vouchers are in " + baseCurrency() + ": refund this sale another way");
        }
        long refundAccount = offAccount ? posting.account("AR_CONTROL") : asVoucher ? retail.voucherLiability() : cash ? drawerAccount(till, currency) : jdbc.sql(
                        "select account_id from payment_method where company_id = ? and tenant_id = ? and name = ? and active and account_id is not null")
                .params(c.companyId(), c.tenantId(), r.method()).query(Long.class).optional()
                .orElseThrow(() -> ApiException.bad("Unknown payment method: " + r.method()));

        // Take each wanted product back from the lines it was sold on, after what has already come back.
        Map<Long, BigDecimal> back = new HashMap<>(returned(invoice));
        List<SoldLine> sold = jdbc.sql("""
                        select product_id productId, account_id accountId, description, quantity, unit_price unitPrice,
                          discount_percent discount, tax_code_id taxCodeId from trade_line
                        where document_id = ? and product_id is not null order by line_no""").param(invoice).query(SoldLine.class).list();
        Map<Long, BigDecimal> wanted = new LinkedHashMap<>();
        for (ReturnItem item : r.items()) {
            wanted.merge(item.productId(), item.quantity(), BigDecimal::add);
        }
        List<TradeService.Line> lines = new ArrayList<>();
        for (Map.Entry<Long, BigDecimal> w : wanted.entrySet()) {
            BigDecimal left = w.getValue();
            for (SoldLine line : sold) {
                if (line.productId() != w.getKey() || left.signum() == 0) {
                    continue;
                }
                BigDecimal used = back.getOrDefault(line.productId(), BigDecimal.ZERO);
                BigDecimal free = line.quantity().subtract(used.min(line.quantity()));
                back.put(line.productId(), used.subtract(line.quantity()).max(BigDecimal.ZERO));
                BigDecimal take = free.min(left);
                if (take.signum() > 0) {
                    lines.add(new TradeService.Line(line.productId(), line.accountId(), line.description(), take, line.unitPrice(),
                            line.discount(), line.taxCodeId()));
                    left = left.subtract(take);
                }
            }
            if (left.signum() > 0) {
                throw ApiException.bad("More of a product was asked back than was sold and not yet returned");
            }
        }
        LocalDate today = LocalDate.now();
        BigDecimal saleTotal = original.getTotal();
        TradeDocument note = trade.create(Kind.CREDIT_NOTE, new TradeService.Draft(original.getPartyId(), today, today, currency,
                currency.equals(baseCurrency()) ? null : original.getExchangeRate(), original.isTaxInclusive(), "POS return",
                r.reason().trim(), invoice, lines, original.getWarehouseId()));
        trade.post(Kind.CREDIT_NOTE, note.getId());
        entities.flush();

        BigDecimal total = note.getTotal(), base = note.getBaseTotal(), zero = BigDecimal.ZERO;
        String text = "POS return " + original.getDocumentNumber() + " (" + r.reason().trim() + ")";
        // Money only goes back to someone who paid money: points, vouchers and account sales come back as a voucher or off the account.
        if (!asVoucher && !offAccount) {
            BigDecimal paid = jdbc.sql("select coalesce(sum(amount), 0) from pos_sale_payment where sale_id = ? and kind = 'MONEY'").param(id).query(BigDecimal.class).single();
            BigDecimal given = jdbc.sql("select coalesce(sum(amount), 0) from pos_return where sale_id = ? and method not in ('Gift voucher', 'On account')").param(id).query(BigDecimal.class).single();
            if (total.compareTo(paid.subtract(given)) > 0) {
                throw ApiException.bad("Only " + paid.subtract(given).setScale(2, RoundingMode.HALF_UP) + " was paid in money. Give the rest back as a gift voucher, or take it off the account");
            }
        }
        TradeDocument sold_ = entities.find(TradeDocument.class, invoice);
        if (offAccount) {
            if (total.compareTo(sold_.getTotal().subtract(sold_.getSettled())) > 0) {
                throw ApiException.bad("Less than that is still owed on this sale");
            }
            sold_.setSettled(sold_.getSettled().add(total));
            sold_.setBaseSettled(sold_.getSettled().compareTo(sold_.getTotal()) == 0 ? sold_.getBaseTotal() : sold_.getBaseSettled().add(base));
        }
        Long journal = offAccount ? null : journals.postSystem("AR", branch(), today, currency, note.getExchangeRate(), text, note.getDocumentNumber(), List.of(
                new SystemLine(posting.account("AR_CONTROL"), text, total, zero, base, zero),
                new SystemLine(refundAccount, text, zero, total, zero, base))).getId();
        Map<String, Object> voucher = asVoucher ? retail.newVoucher(total, currency, today.plusYears(1), journal) : null;
        retail.takeBackPoints(id, total, saleTotal);
        note.setSettled(total);
        note.setBaseSettled(base);
        entities.flush();
        jdbc.sql("insert into pos_return (tenant_id, sale_id, shift_id, credit_note_id, currency_code, amount, method, reason, created_by, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), id, shift, note.getId(), currency, total, r.method(), r.reason().trim(), c.actor()).update();
        if (cash) {
            jdbc.sql("insert into pos_cash_movement (tenant_id, shift_id, currency_code, kind, amount, account_id, sale_id, reason, journal_id, created_by, created_at) "
                            + "values (?, ?, ?, 'REFUND', ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                    .params(c.tenantId(), shift, currency, total.negate(), refundAccount, id, r.reason().trim(), journal, c.actor()).update();
        }
        boolean fiscalised = jdbc.sql("select count(*) from fiscal_receipt where document_id = ? and gateway_id is not null")
                .param(invoice).query(Long.class).single() > 0;
        logs.audit("RETURN", "PosSale", id, null, Map.of("creditNote", note.getDocumentNumber(), "amount", total, "method", r.method()));
        return Map.of("creditNoteId", note.getId(), "number", note.getDocumentNumber(), "refunded", total, "method", r.method(),
                "currency", currency, "fiscalised", fiscalised, "voucherCode", voucher == null ? "" : voucher.get("code"));
    }

    // ---- cash in and out of the drawer

    @PostMapping("/tills/{id}/cash")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    @Transactional
    Map<String, Object> moveCash(@PathVariable long id, @Valid @RequestBody CashRequest r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> till = till(id);
        Long shift = openShift(id);
        if (shift == null) {
            throw ApiException.bad("Open the till first");
        }
        String base = baseCurrency();
        String currency = r.currencyCode() == null ? base : r.currencyCode();
        long drawer = drawerAccount(till, currency);
        if (jdbc.sql("select count(*) from pos_shift_cash where shift_id = ? and currency_code = ?").params(shift, currency).query(Long.class).single() == 0) {
            throw ApiException.bad("This till is not holding " + currency);
        }
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and active and postable and id <> ?")
                .params(r.accountId(), c.companyId(), c.tenantId(), drawer).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose an account to post the other side to (not the drawer itself)");
        }
        boolean in = r.kind().equals("TOP_UP");
        BigDecimal amount = r.amount().setScale(posting.decimals(currency), RoundingMode.HALF_UP);
        if (!in && amount.compareTo(drawerCash(shift, currency)) > 0) {
            throw ApiException.bad("There is only " + drawerCash(shift, currency).setScale(2, RoundingMode.HALF_UP) + " " + currency + " in the drawer");
        }
        BigDecimal rate = currency.equals(base) ? BigDecimal.ONE : jdbc.sql(
                        "select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ? and rate_date <= ? order by rate_date desc limit 1")
                .params(c.companyId(), c.tenantId(), currency, LocalDate.now()).query(BigDecimal.class).optional()
                .orElseThrow(() -> ApiException.bad("Enter an exchange rate for " + currency + " first"));
        BigDecimal inBase = amount.multiply(rate).setScale(posting.decimals(base), RoundingMode.HALF_UP), zero = BigDecimal.ZERO;
        String label = switch (r.kind()) {
            case "PAID_OUT" -> "paid out";
            case "DROP" -> "dropped to the safe";
            default -> "added";
        };
        String text = till.get("name") + " cash " + label + ": " + r.reason().trim();
        long journal = journals.postSystem("CASH", branch(), LocalDate.now(), currency, rate, text, "Till " + r.kind().toLowerCase().replace('_', ' '), List.of(
                new SystemLine(in ? drawer : r.accountId(), text, amount, zero, inBase, zero),
                new SystemLine(in ? r.accountId() : drawer, text, zero, amount, zero, inBase))).getId();
        entities.flush();
        jdbc.sql("insert into pos_cash_movement (tenant_id, shift_id, currency_code, kind, amount, account_id, reason, journal_id, created_by, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), shift, currency, r.kind(), in ? amount : amount.negate(), r.accountId(), r.reason().trim(), journal, c.actor()).update();
        logs.audit("CASH", "Till", id, null, Map.of("kind", r.kind(), "amount", amount, "currency", currency, "reason", r.reason().trim()));
        return Map.of("expected", drawerCash(shift, currency), "currency", currency);
    }

    @GetMapping("/tills/{id}/cash")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.TILL.VIEW')")
    List<Map<String, Object>> movements(@PathVariable long id) {
        till(id);
        Long shift = openShift(id);
        if (shift == null) {
            return List.of();
        }
        return jdbc.sql("""
                        select id, kind, currency_code currency, amount, reason, created_by createdBy, cast(created_at as char) createdAt
                        from pos_cash_movement where shift_id = ? order by id desc""").param(shift).query().listOfRows();
    }

    // ---- parked sales

    @PostMapping("/holds")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    Map<String, Object> park(@Valid @RequestBody HoldRequest r) {
        RequestContext c = RequestContext.get();
        till(r.tillId());
        if (jdbc.sql("select count(*) from pos_hold where till_id = ?").param(r.tillId()).query(Long.class).single() >= 30) {
            throw ApiException.bad("There are 30 parked sales on this till. Recall or delete some first");
        }
        jdbc.sql("insert into pos_hold (tenant_id, till_id, label, cart, created_by, created_at) values (?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), r.tillId(), r.label().trim(), r.cart(), c.actor()).update();
        return Map.of("id", jdbc.sql("select max(id) from pos_hold where till_id = ?").param(r.tillId()).query(Long.class).single());
    }

    @GetMapping("/holds")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.SALE.CREATE')")
    List<Map<String, Object>> holds(@RequestParam long tillId) {
        till(tillId);
        return jdbc.sql("select id, label, cart, created_by createdBy, cast(created_at as char) createdAt from pos_hold where till_id = ? order by id")
                .param(tillId).query().listOfRows();
    }

    @DeleteMapping("/holds/{id}")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    void unpark(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        jdbc.sql("delete h from pos_hold h join pos_till t on t.id = h.till_id where h.id = ? and h.tenant_id = ? and t.company_id = ? and t.branch_id = ?")
                .params(id, c.tenantId(), c.companyId(), branch()).update();
    }

    // ---- X and Z reports

    /** The shift so far (an X report) or in full once it is closed (a Z report): the same figures. */
    @GetMapping("/shifts/{id}/report")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.TILL.VIEW')")
    Map<String, Object> report(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Map<String, Object> shift = jdbc.sql("""
                        select h.id, h.status, t.name till, h.opened_by openedBy, cast(h.opened_at as char) openedAt,
                          h.closed_by closedBy, cast(h.closed_at as char) closedAt, h.note
                        from pos_shift h join pos_till t on t.id = h.till_id
                        where h.id = ? and h.tenant_id = ? and t.company_id = ? and t.branch_id = ?""")
                .params(id, c.tenantId(), c.companyId(), branch()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        boolean open = "OPEN".equals(shift.get("status"));
        List<Map<String, Object>> drawers = new ArrayList<>();
        for (Map<String, Object> d : jdbc.sql("select currency_code currency, opening, expected, counted, difference from pos_shift_cash where shift_id = ? order by currency_code")
                .param(id).query().listOfRows()) {
            Map<String, Object> row = new LinkedHashMap<>(d);
            if (open) {
                row.put("expected", drawerCash(id, (String) d.get("currency")));
            }
            drawers.add(row);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("shift", shift);
        out.put("kind", open ? "X" : "Z");
        out.put("sales", jdbc.sql("select currency_code currency, count(*) count, coalesce(sum(total), 0) total from pos_sale where shift_id = ? and not voided group by currency_code")
                .param(id).query().listOfRows());
        out.put("voids", jdbc.sql("""
                        select s.id, d.document_number number, s.currency_code currency, s.total, s.void_reason reason, s.created_by createdBy
                        from pos_sale s join trade_document d on d.id = s.invoice_id where s.shift_id = ? and s.voided order by s.id""")
                .param(id).query().listOfRows());
        out.put("returns", jdbc.sql("""
                        select r.currency_code currency, r.amount, r.method, r.reason, d.document_number number, r.created_by createdBy
                        from pos_return r join trade_document d on d.id = r.credit_note_id where r.shift_id = ? order by r.id""")
                .param(id).query().listOfRows());
        out.put("tax", jdbc.sql("""
                        select s.currency_code currency, coalesce(sum(l.tax), 0) tax,
                          coalesce(sum(l.quantity * l.unit_price * coalesce(l.discount_percent, 0) / 100), 0) discounts
                        from pos_sale s join trade_line l on l.document_id = s.invoice_id where s.shift_id = ? and not s.voided group by s.currency_code""")
                .param(id).query().listOfRows());
        out.put("tenders", jdbc.sql("""
                        select p.method, s.currency_code currency, sum(p.amount) amount from pos_sale_payment p join pos_sale s on s.id = p.sale_id
                        where s.shift_id = ? and not s.voided group by p.method, s.currency_code order by p.method, s.currency_code""")
                .param(id).query().listOfRows());
        out.put("cashiers", jdbc.sql("select created_by cashier, count(*) count, sum(total) total from pos_sale where shift_id = ? and not voided group by created_by order by sum(total) desc")
                .param(id).query().listOfRows());
        out.put("products", jdbc.sql("""
                        select l.description, sum(l.quantity) quantity, sum(l.net) net from pos_sale s join trade_line l on l.document_id = s.invoice_id
                        where s.shift_id = ? and not s.voided group by l.description order by sum(l.net) desc limit 10""")
                .param(id).query().listOfRows());
        out.put("movements", jdbc.sql("select kind, currency_code currency, amount, reason, created_by createdBy from pos_cash_movement where shift_id = ? order by id")
                .param(id).query().listOfRows());
        out.put("drawers", drawers);
        return out;
    }

    // ---- helpers

    private long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }

    private Map<String, Object> till(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, name, cash_account_id cashAccountId from pos_till where id = ? and tenant_id = ? and company_id = ? and branch_id = ?")
                .params(id, c.tenantId(), c.companyId(), branch()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private Long openShift(long till) {
        return jdbc.sql("select id from pos_shift where till_id = ? and status = 'OPEN'").param(till).query(Long.class).optional().orElse(null);
    }

    private long invoiceOf(long sale) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select s.invoice_id from pos_sale s join trade_document d on d.id = s.invoice_id "
                        + "where s.id = ? and s.tenant_id = ? and d.company_id = ? and d.branch_id = ?")
                .params(sale, c.tenantId(), c.companyId(), branch()).query(Long.class).optional().orElseThrow(ApiException::notFound);
    }

    private long drawerAccount(Map<String, Object> till, String currency) {
        if (currency.equals(baseCurrency())) {
            return ((Number) till.get("cashAccountId")).longValue();
        }
        return jdbc.sql("select account_id from pos_till_cash where till_id = ? and currency_code = ?").params(till.get("id"), currency)
                .query(Long.class).optional().orElseThrow(() -> ApiException.bad("This till does not take " + currency));
    }

    /** What should be in the drawer now: the float, cash sales, and every refund, paid-out, drop and top-up. */
    private BigDecimal drawerCash(long shift, String currency) {
        return jdbc.sql("select opening from pos_shift_cash where shift_id = ? and currency_code = ?").params(shift, currency).query(BigDecimal.class).single()
                .add(jdbc.sql("""
                                select coalesce(sum(p.amount), 0) from pos_sale_payment p join pos_sale s on s.id = p.sale_id
                                where s.shift_id = ? and s.currency_code = ? and p.cash and not s.voided""")
                        .params(shift, currency).query(BigDecimal.class).single())
                .add(jdbc.sql("select coalesce(sum(amount), 0) from pos_cash_movement where shift_id = ? and currency_code = ?")
                        .params(shift, currency).query(BigDecimal.class).single());
    }

    private Map<Long, BigDecimal> soldByProduct(long invoice) {
        Map<Long, BigDecimal> sold = new LinkedHashMap<>();
        jdbc.sql("select product_id, sum(quantity) from trade_line where document_id = ? and product_id is not null group by product_id order by min(line_no)")
                .param(invoice).query((rs, n) -> {
                    sold.put(rs.getLong(1), rs.getBigDecimal(2));
                    return null;
                }).list();
        return sold;
    }

    private Map<Long, BigDecimal> returned(long invoice) {
        Map<Long, BigDecimal> back = new HashMap<>();
        jdbc.sql("""
                        select l.product_id, sum(l.quantity) from trade_document n join trade_line l on l.document_id = n.id
                        where n.original_document_id = ? and n.document_type = 'SALES_CREDIT' and n.status = 'POSTED' and l.product_id is not null
                        group by l.product_id""").param(invoice).query((rs, n) -> {
            back.put(rs.getLong(1), rs.getBigDecimal(2));
            return null;
        }).list();
        return back;
    }

    private String baseCurrency() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select base_currency from company where id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(String.class).single();
    }
}
