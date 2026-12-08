package com.telaccount.accounting.pos;

import com.telaccount.accounting.fiscal.FiscalController;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PaymentService;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.trade.domain.Party;
import com.telaccount.accounting.trade.domain.TradeDocument;
import com.telaccount.accounting.trade.infrastructure.PartyRepository;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Selling over the counter. A sale is an ordinary posted invoice and its receipts, so stock, tax, the ledger and ZIMRA
 * behave exactly as they do elsewhere. Sales are in the company's base currency.
 */
@RestController
@RequestMapping("/api/pos")
class PosController {
    record TillRequest(@NotBlank @Size(max = 60) String name, @NotNull Long cashAccountId, boolean pricesIncludeTax, Boolean active) {
    }

    record Open(@NotNull @PositiveOrZero BigDecimal openingFloat) {
    }

    record Close(@NotNull @PositiveOrZero BigDecimal counted, @Size(max = 250) String note) {
    }

    record Item(@NotNull Long productId, @NotNull @Positive @Digits(integer = 8, fraction = 4) BigDecimal quantity,
                @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal unitPrice, @PositiveOrZero @Max(100) BigDecimal discountPercent) {
    }

    /** method is "Cash" or the name of one of the company's payment methods. */
    record Tender(@NotBlank @Size(max = 60) String method, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal amount) {
    }

    record SaleRequest(@NotNull Long tillId, @NotBlank @Size(max = 40) String clientRef, Long customerId,
                       @NotEmpty @Size(max = 200) List<@Valid @NotNull Item> items, @NotEmpty @Size(max = 6) List<@Valid @NotNull Tender> tenders) {
    }

    record Till(long id, String name, long branchId, long cashAccountId, long customerId, boolean pricesIncludeTax, boolean active,
                Long shiftId, String openedBy, BigDecimal openingFloat) {
    }

    private record Product(long id, String name, BigDecimal salesPrice, Long taxCodeId, Long salesAccountId) {
    }

    private final JdbcClient jdbc;
    private final EntityManager entities;
    private final TradeService trade;
    private final PaymentService payments;
    private final PostingService posting;
    private final JournalService journals;
    private final PartyRepository parties;
    private final FiscalController fiscal;
    private final LogService logs;

    PosController(JdbcClient jdbc, EntityManager entities, TradeService trade, PaymentService payments, PostingService posting,
                  JournalService journals, PartyRepository parties, FiscalController fiscal, LogService logs) {
        this.jdbc = jdbc;
        this.entities = entities;
        this.trade = trade;
        this.payments = payments;
        this.posting = posting;
        this.journals = journals;
        this.parties = parties;
        this.fiscal = fiscal;
        this.logs = logs;
    }

    // ---- tills and shifts

    @GetMapping("/tills")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.TILL.VIEW')")
    Map<String, Object> tills() {
        RequestContext c = RequestContext.get();
        return Map.of("tills", tillRows(""),
                "accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? "
                                + "and account_type = 'ASSET' and postable and active and not is_deleted order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @PostMapping("/tills")
    @PreAuthorize("hasAuthority('POS.TILL.CREATE')")
    @Transactional
    void createTill(@Valid @RequestBody TillRequest r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        cashAccount(r.cashAccountId());
        try {
            jdbc.sql("insert into pos_till (tenant_id, company_id, branch_id, name, cash_account_id, customer_id, prices_include_tax) values (?, ?, ?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), branch, r.name().trim(), r.cashAccountId(), walkIn(), r.pricesIncludeTax()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("This branch already has a till with that name");
        }
        logs.audit("CREATE", "Till", branch, null, r);
    }

    @PutMapping("/tills/{id}")
    @PreAuthorize("hasAuthority('POS.TILL.EDIT')")
    @Transactional
    void updateTill(@PathVariable long id, @Valid @RequestBody TillRequest r) {
        Till till = till(id);
        cashAccount(r.cashAccountId());
        if (till.shiftId() != null && till.cashAccountId() != r.cashAccountId()) {
            throw ApiException.bad("Cash up before changing the cash account");
        }
        jdbc.sql("update pos_till set name = ?, cash_account_id = ?, prices_include_tax = ?, active = ? where id = ?")
                .params(r.name().trim(), r.cashAccountId(), r.pricesIncludeTax(), !Boolean.FALSE.equals(r.active()), id).update();
        logs.audit("UPDATE", "Till", id, null, r);
    }

    @PostMapping("/tills/{id}/open")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    @Transactional
    void open(@PathVariable long id, @Valid @RequestBody Open r) {
        lock(id);
        Till till = till(id);
        if (!till.active() || till.shiftId() != null) {
            throw ApiException.bad(till.active() ? "This till is already open" : "This till is switched off");
        }
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into pos_shift (tenant_id, till_id, status, opening_float, opened_by, opened_at) values (?, ?, 'OPEN', ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), id, r.openingFloat(), c.actor()).update();
        logs.audit("OPEN", "Till", id, null, Map.of("float", r.openingFloat()));
    }

    /** What the drawer should hold, and what was taken by each method. */
    @GetMapping("/tills/{id}/summary")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.TILL.VIEW')")
    Map<String, Object> summary(@PathVariable long id) {
        Till till = till(id);
        if (till.shiftId() == null) {
            throw ApiException.bad("This till is not open");
        }
        List<Map<String, Object>> methods = jdbc.sql("""
                        select p.method, sum(p.amount) amount from pos_sale_payment p join pos_sale s on s.id = p.sale_id
                        where s.shift_id = ? and not s.voided group by p.method order by p.method""").param(till.shiftId()).query().listOfRows();
        List<Map<String, Object>> sales = jdbc.sql("""
                        select s.id, s.invoice_id invoiceId, d.document_number number, s.total, s.voided, cast(s.created_at as char) createdAt,
                          s.created_by createdBy, f.gateway_id is not null fiscalised
                        from pos_sale s join trade_document d on d.id = s.invoice_id left join fiscal_receipt f on f.document_id = d.id
                        where s.shift_id = ? order by s.id desc limit 100""").param(till.shiftId()).query().listOfRows();
        return Map.of("expected", expected(till), "openingFloat", till.openingFloat(), "methods", methods, "sales", sales);
    }

    /** Cash-up: the counted drawer against what should be there. Any difference is posted. */
    @PostMapping("/tills/{id}/close")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    @Transactional
    Map<String, BigDecimal> close(@PathVariable long id, @Valid @RequestBody Close r) {
        lock(id);
        Till till = till(id);
        if (till.shiftId() == null) {
            throw ApiException.bad("This till is not open");
        }
        branchOf(till);
        BigDecimal expected = expected(till), difference = r.counted().subtract(expected);
        Long journal = null;
        if (difference.signum() != 0) {
            boolean over = difference.signum() > 0;
            BigDecimal amount = difference.abs(), zero = BigDecimal.ZERO;
            long other = posting.account("POS_DIFFERENCE");
            String text = till.name() + (over ? " over" : " short");
            journal = journals.postSystem("CASH", till.branchId(), LocalDate.now(), baseCurrency(), BigDecimal.ONE, text, "Cash-up", List.of(
                    new SystemLine(over ? till.cashAccountId() : other, text, amount, zero, amount, zero),
                    new SystemLine(over ? other : till.cashAccountId(), text, zero, amount, zero, amount))).getId();
            entities.flush();
        }
        jdbc.sql("update pos_shift set status = 'CLOSED', counted = ?, expected = ?, difference = ?, journal_id = ?, note = ?, closed_by = ?, "
                        + "closed_at = utc_timestamp(6) where id = ?")
                .params(Arrays.asList(r.counted(), expected, difference, journal, r.note(), RequestContext.get().actor(), till.shiftId())).update();
        logs.audit("CLOSE", "Till", id, null, Map.of("expected", expected, "counted", r.counted()));
        return Map.of("expected", expected, "difference", difference);
    }

    @GetMapping("/shifts")
    @PreAuthorize("hasAuthority('POS.TILL.VIEW')")
    List<Map<String, Object>> shifts() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select s.id, t.name till, s.status, cast(s.opened_at as char) openedAt, s.opened_by openedBy, cast(s.closed_at as char) closedAt,
                          s.opening_float openingFloat, s.expected, s.counted, s.difference, s.note,
                          coalesce((select sum(x.total) from pos_sale x where x.shift_id = s.id and not x.voided), 0) sales
                        from pos_shift s join pos_till t on t.id = s.till_id
                        where t.company_id = :company and t.tenant_id = :tenant and (:branch is null or t.branch_id = :branch)
                        order by s.id desc limit 200""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows();
    }

    // ---- selling

    @GetMapping("/products")
    @PreAuthorize("hasAuthority('POS.SALE.VIEW')")
    Map<String, Object> products() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "products", jdbc.sql("""
                                select p.id, p.code, p.name, p.barcode, p.sales_price price, p.track_stock trackStock, coalesce(t.rate, 0) taxRate,
                                  b.quantity, g.name category
                                from product p left join tax_code t on t.id = p.tax_code_id
                                  left join stock_balance b on b.product_id = p.id and b.branch_id = :branch
                                  left join product_category g on g.id = p.category_id
                                where p.company_id = :company and p.tenant_id = :tenant and p.active and not p.is_deleted order by p.name limit 3000""")
                        .param("branch", c.branchId()).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows(),
                "methods", jdbc.sql("select name from payment_method where company_id = ? and tenant_id = ? and active and account_id is not null order by name")
                        .params(c.companyId(), c.tenantId()).query(String.class).list(),
                "customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    /** All or nothing: invoice, receipts and stock. The same clientRef sent twice returns the first sale. */
    @PostMapping("/sales")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    @Transactional
    Map<String, Object> sell(@Valid @RequestBody SaleRequest r) {
        RequestContext c = RequestContext.get();
        lock(r.tillId());
        Optional<Map<String, Object>> done = jdbc.sql("select id, invoice_id invoiceId, total, change_given changeGiven from pos_sale where tenant_id = ? and client_ref = ?")
                .params(c.tenantId(), r.clientRef()).query().listOfRows().stream().findFirst();
        if (done.isPresent()) {
            return done.get();
        }
        Till till = till(r.tillId());
        branchOf(till);
        if (till.shiftId() == null) {
            throw ApiException.bad("Open the till first");
        }
        boolean mayPrice = c.permissions().contains("POS.SALE.EDIT");
        List<TradeService.Line> lines = new ArrayList<>();
        for (Item item : r.items()) {
            Product p = jdbc.sql("select id, name, sales_price, tax_code_id, sales_account_id from product "
                            + "where id = ? and company_id = ? and tenant_id = ? and active and not is_deleted")
                    .params(item.productId(), c.companyId(), c.tenantId()).query(Product.class).optional()
                    .orElseThrow(() -> ApiException.bad("A product on this sale is no longer sold"));
            BigDecimal price = item.unitPrice() == null ? p.salesPrice() : item.unitPrice();
            BigDecimal discount = item.discountPercent() == null ? BigDecimal.ZERO : item.discountPercent();
            if (!mayPrice && (price.compareTo(p.salesPrice()) != 0 || discount.signum() != 0)) {
                throw ApiException.forbidden("You may not change prices or give discounts");
            }
            lines.add(new TradeService.Line(p.id(), p.salesAccountId(), p.name(), item.quantity(), price, discount, p.taxCodeId()));
        }
        String currency = baseCurrency();
        long customer = r.customerId() == null ? till.customerId() : r.customerId();
        LocalDate today = LocalDate.now();
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(customer, today, today, currency, null,
                till.pricesIncludeTax(), "POS " + till.name(), null, null, lines));
        trade.post(Kind.INVOICE, invoice.getId());

        BigDecimal total = invoice.getTotal();
        BigDecimal tendered = r.tenders().stream().map(Tender::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal cash = r.tenders().stream().filter(t -> t.method().equals("Cash")).map(Tender::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal change = tendered.subtract(total);
        if (change.signum() < 0) {
            throw ApiException.bad("Not enough: " + total.setScale(2, RoundingMode.HALF_UP) + " is due");
        }
        if (change.compareTo(cash) > 0) {
            throw ApiException.bad("Change can only be given from cash. Lower the other amounts");
        }
        jdbc.sql("insert into pos_sale (tenant_id, shift_id, invoice_id, client_ref, total, tendered, change_given, created_by, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), till.shiftId(), invoice.getId(), r.clientRef(), total, tendered, change, c.actor()).update();
        long sale = jdbc.sql("select id from pos_sale where tenant_id = ? and client_ref = ?").params(c.tenantId(), r.clientRef()).query(Long.class).single();

        BigDecimal owing = total;
        // Other methods first; cash makes up the rest, and what is over goes back as change.
        for (Tender t : r.tenders().stream().sorted(Comparator.comparing((Tender x) -> x.method().equals("Cash"))).toList()) {
            BigDecimal amount = t.amount().min(owing);
            if (amount.signum() == 0) {
                continue;
            }
            boolean isCash = t.method().equals("Cash");
            long account = isCash ? till.cashAccountId() : jdbc.sql(
                            "select account_id from payment_method where company_id = ? and tenant_id = ? and name = ? and active and account_id is not null")
                    .params(c.companyId(), c.tenantId(), t.method()).query(Long.class).optional()
                    .orElseThrow(() -> ApiException.bad("Unknown payment method: " + t.method()));
            var receipt = payments.record(true, new PaymentService.Request(customer, account, today, currency, null, amount,
                    "POS " + t.method(), List.of(new PaymentService.Allocation(invoice.getId(), amount))));
            entities.flush();
            jdbc.sql("insert into pos_sale_payment (sale_id, method, cash, amount, payment_id) values (?, ?, ?, ?, ?)")
                    .params(sale, t.method(), isCash, amount, receipt.getId()).update();
            owing = owing.subtract(amount);
        }
        return Map.of("id", sale, "invoiceId", invoice.getId(), "total", total, "changeGiven", change);
    }

    /** Everything a till slip needs, so a cashier needs no access to invoices. */
    @GetMapping("/sales/{id}")
    @PreAuthorize("hasAuthority('POS.SALE.VIEW')")
    Map<String, Object> sale(@PathVariable long id) {
        long invoice = invoiceOf(id);
        long tenant = RequestContext.get().tenantId();
        Map<String, Object> out = new LinkedHashMap<>(jdbc.sql("""
                        select d.document_number number, cast(d.document_date as char) date, d.net_total netTotal, d.tax_total taxTotal, d.total,
                          d.currency_code currency, d.tax_inclusive taxInclusive, p.name customer, p.tin, s.tendered, s.change_given changeGiven,
                          s.voided, s.created_by cashier
                        from pos_sale s join trade_document d on d.id = s.invoice_id join party p on p.id = d.party_id where s.id = ?""")
                .param(id).query().singleRow());
        out.put("lines", jdbc.sql("""
                        select l.description, l.quantity, l.unit_price unitPrice, l.discount_percent discountPercent, l.net, l.tax,
                          t.rate taxRate, r.hs_code hsCode
                        from trade_line l left join tax_code t on t.id = l.tax_code_id left join product r on r.id = l.product_id
                        where l.document_id = ? order by l.line_no""").param(invoice).query().listOfRows());
        out.put("payments", jdbc.sql("select method, amount from pos_sale_payment where sale_id = ?").param(id).query().listOfRows());
        out.put("fiscal", jdbc.sql("""
                        select f.receipt_global_no receiptGlobalNo, f.fiscal_day_no fiscalDayNo, f.gateway_id receiptId, f.qr_url qrUrl, v.device_id deviceId
                        from fiscal_receipt f join trade_document d on d.id = f.document_id
                          left join fiscal_device v on v.branch_id = d.branch_id and v.tenant_id = f.tenant_id
                        where f.document_id = ? and f.tenant_id = ? and f.gateway_id is not null""")
                .params(invoice, tenant).query().listOfRows().stream().findFirst().orElse(null));
        return out;
    }

    /** Sends the sale to ZIMRA. Part of selling, so it needs no separate right over invoices. */
    @PostMapping("/sales/{id}/fiscalise")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    Object fiscalise(@PathVariable long id) {
        return fiscal.fiscaliseSale(invoiceOf(id));
    }

    /** Undoes a sale of the open shift that ZIMRA has not received. */
    @PostMapping("/sales/{id}/void")
    @PreAuthorize("hasAuthority('POS.SALE.REVERSE')")
    @Transactional
    void voidSale(@PathVariable long id) {
        long invoice = invoiceOf(id);
        if (jdbc.sql("select count(*) from pos_sale s join pos_shift h on h.id = s.shift_id where s.id = ? and not s.voided and h.status = 'OPEN'")
                .param(id).query(Long.class).single() == 0) {
            throw ApiException.bad("Only a sale of the open till can be voided");
        }
        for (Long payment : jdbc.sql("select payment_id from pos_sale_payment where sale_id = ?").param(id).query(Long.class).list()) {
            payments.cancel(true, payment, LocalDate.now());
        }
        entities.flush();
        trade.cancel(Kind.INVOICE, invoice, LocalDate.now());
        jdbc.sql("update pos_sale set voided = true where id = ?").param(id).update();
        logs.audit("VOID", "PosSale", id, null, null);
    }

    // ---- helpers

    private long invoiceOf(long sale) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select s.invoice_id from pos_sale s join trade_document d on d.id = s.invoice_id "
                        + "where s.id = ? and s.tenant_id = ? and d.company_id = ? and d.branch_id = ?")
                .params(sale, c.tenantId(), c.companyId(), branch()).query(Long.class).optional().orElseThrow(ApiException::notFound);
    }

    private BigDecimal expected(Till till) {
        return till.openingFloat().add(jdbc.sql("""
                        select coalesce(sum(p.amount), 0) from pos_sale_payment p join pos_sale s on s.id = p.sale_id
                        where s.shift_id = ? and p.cash and not s.voided""").param(till.shiftId()).query(BigDecimal.class).single());
    }

    private List<Till> tillRows(String extra) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select t.id, t.name, t.branch_id, t.cash_account_id, t.customer_id, t.prices_include_tax, t.active,
                          s.id shift_id, s.opened_by, s.opening_float
                        from pos_till t left join pos_shift s on s.till_id = t.id and s.status = 'OPEN'
                        where t.company_id = :company and t.tenant_id = :tenant and (:branch is null or t.branch_id = :branch)""" + extra + " order by t.name")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query(Till.class).list();
    }

    private Till till(long id) {
        return tillRows(" and t.id = " + id).stream().findFirst().orElseThrow(ApiException::notFound);
    }

    /** One sale or cash-up at a time on a till. */
    private void lock(long id) {
        jdbc.sql("select id from pos_till where id = ? and tenant_id = ? for update").params(id, RequestContext.get().tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
    }

    private long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Choose a branch at the top right first");
        }
        return branch;
    }

    private void branchOf(Till till) {
        if (till.branchId() != branch()) {
            throw ApiException.bad("This till belongs to another branch");
        }
    }

    private void cashAccount(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active "
                        + "and (currency_code is null or currency_code = ?)")
                .params(id, c.companyId(), c.tenantId(), baseCurrency()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a cash account in " + baseCurrency());
        }
    }

    private String baseCurrency() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select base_currency from company where id = ? and tenant_id = ?").params(c.companyId(), c.tenantId()).query(String.class).single();
    }

    /** The customer for people who give no name. */
    private long walkIn() {
        RequestContext c = RequestContext.get();
        Optional<Long> found = jdbc.sql("select id from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and name = 'Walk-in customer' and not is_deleted limit 1")
                .params(c.companyId(), c.tenantId()).query(Long.class).optional();
        if (found.isPresent()) {
            return found.get();
        }
        Party party = new Party();
        party.setCompanyId(c.companyId());
        party.setKind("CUSTOMER");
        party.setCode("WALKIN");
        party.setName("Walk-in customer");
        party.setPaymentTermsDays(0);
        parties.saveAndFlush(party);
        return party.getId();
    }
}
