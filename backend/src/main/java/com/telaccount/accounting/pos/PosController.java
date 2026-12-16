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
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Selling over the counter. A sale is an ordinary posted invoice and its receipts, so stock, tax, the ledger and ZIMRA
 * behave exactly as they do elsewhere. A sale is in one currency: the base one, or another the till takes, priced at
 * the latest exchange rate. Each currency has its own cash account and is counted on its own.
 */
@RestController
@RequestMapping("/api/pos")
class PosController {
    record Cash(@NotBlank @Size(min = 3, max = 3) String currencyCode, @NotNull Long accountId) {
    }

    /** cashAccountId is for the base currency; otherCash lists the further currencies the till takes. */
    record TillRequest(@NotBlank @Size(max = 60) String name, @NotNull Long cashAccountId, boolean pricesIncludeTax, Boolean active,
                       List<@Valid @NotNull Cash> otherCash, Long warehouseId) {
    }

    record Open(@NotNull @PositiveOrZero BigDecimal openingFloat, Map<String, @PositiveOrZero BigDecimal> otherFloats) {
    }

    record Close(@NotNull @PositiveOrZero BigDecimal counted, Map<String, @PositiveOrZero BigDecimal> otherCounted, @Size(max = 250) String note) {
    }

    record Item(@NotNull Long productId, @NotNull @Positive @Digits(integer = 8, fraction = 4) BigDecimal quantity,
                @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal unitPrice, @PositiveOrZero @Max(100) BigDecimal discountPercent) {
    }

    /** method is "Cash" or the name of one of the company's payment methods. */
    record Tender(@NotBlank @Size(max = 60) String method, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal amount) {
    }

    record SaleRequest(@NotNull Long tillId, @NotBlank @Size(max = 40) String clientRef, Long customerId, @Size(min = 3, max = 3) String currencyCode,
                       @NotEmpty @Size(max = 200) List<@Valid @NotNull Item> items, @NotEmpty @Size(max = 6) List<@Valid @NotNull Tender> tenders) {
    }

    record Till(long id, String name, long branchId, long cashAccountId, long customerId, boolean pricesIncludeTax, boolean active,
                Long shiftId, String openedBy, List<Cash> otherCash, Long warehouseId) {
    }

    private record TillRow(long id, String name, long branchId, long cashAccountId, long customerId, boolean pricesIncludeTax,
                           boolean active, Long shiftId, String openedBy, Long warehouseId) {
    }

    private record Drawer(String currencyCode, BigDecimal opening) {
    }

    private record Product(long id, String name, BigDecimal salesPrice, Long taxCodeId, Long salesAccountId, String hsCode) {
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
    private final TransactionTemplate transaction;

    PosController(JdbcClient jdbc, EntityManager entities, TradeService trade, PaymentService payments, PostingService posting,
                  JournalService journals, PartyRepository parties, FiscalController fiscal, LogService logs,
                  TransactionTemplate transaction) {
        this.jdbc = jdbc;
        this.entities = entities;
        this.trade = trade;
        this.payments = payments;
        this.posting = posting;
        this.journals = journals;
        this.parties = parties;
        this.fiscal = fiscal;
        this.logs = logs;
        this.transaction = transaction;
    }

    // ---- tills and shifts

    @GetMapping("/tills")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.TILL.VIEW')")
    Map<String, Object> tills() {
        RequestContext c = RequestContext.get();
        return Map.of("tills", tillRows(""), "baseCurrency", baseCurrency(),
                "currencies", jdbc.sql("select code from currency where active and code <> ? order by code").param(baseCurrency()).query(String.class).list(),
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
        cashAccount(r.cashAccountId(), baseCurrency());
        try {
            jdbc.sql("insert into pos_till (tenant_id, company_id, branch_id, name, cash_account_id, customer_id, prices_include_tax) values (?, ?, ?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), branch, r.name().trim(), r.cashAccountId(), walkIn(), r.pricesIncludeTax()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("This branch already has a till with that name");
        }
        warehouse(jdbc.sql("select id from pos_till where branch_id = ? and tenant_id = ? and name = ?")
                .params(branch, c.tenantId(), r.name().trim()).query(Long.class).single(), branch, r.warehouseId());
        otherCash(jdbc.sql("select id from pos_till where branch_id = ? and tenant_id = ? and name = ?")
                .params(branch, c.tenantId(), r.name().trim()).query(Long.class).single(), r.otherCash());
        logs.audit("CREATE", "Till", branch, null, r);
    }

    @PutMapping("/tills/{id}")
    @PreAuthorize("hasAuthority('POS.TILL.EDIT')")
    @Transactional
    void updateTill(@PathVariable long id, @Valid @RequestBody TillRequest r) {
        lock(id);
        Till till = till(id);
        cashAccount(r.cashAccountId(), baseCurrency());
        if (till.shiftId() != null && (till.cashAccountId() != r.cashAccountId()
                || !new HashSet<>(till.otherCash()).equals(new HashSet<>(r.otherCash() == null ? List.of() : r.otherCash())))) {
            throw ApiException.bad("Cash up before changing the cash accounts");
        }
        jdbc.sql("update pos_till set name = ?, cash_account_id = ?, prices_include_tax = ?, active = ? where id = ?")
                .params(r.name().trim(), r.cashAccountId(), r.pricesIncludeTax(), !Boolean.FALSE.equals(r.active()), id).update();
        if (till.shiftId() == null) {
            otherCash(id, r.otherCash());
        }
        warehouse(id, till.branchId(), r.warehouseId());
        logs.audit("UPDATE", "Till", id, null, r);
    }

    /** Where the till's goods come from; none means the main store. */
    private void warehouse(long till, long branch, Long warehouse) {
        if (warehouse != null && jdbc.sql("select count(*) from warehouse where id = ? and branch_id = ? and active")
                .params(warehouse, branch).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a warehouse of this branch");
        }
        jdbc.sql("update pos_till set warehouse_id = ? where id = ?").params(Arrays.asList(warehouse, till)).update();
    }

    private void otherCash(long till, List<Cash> cash) {
        jdbc.sql("delete from pos_till_cash where till_id = ?").param(till).update();
        Set<String> seen = new HashSet<>();
        for (Cash x : cash == null ? List.<Cash>of() : cash) {
            if (x.currencyCode().equals(baseCurrency()) || !seen.add(x.currencyCode())
                    || jdbc.sql("select count(*) from currency where code = ? and active").param(x.currencyCode()).query(Long.class).single() == 0) {
                throw ApiException.bad("List each other currency once");
            }
            cashAccount(x.accountId(), x.currencyCode());
            jdbc.sql("insert into pos_till_cash (till_id, currency_code, account_id) values (?, ?, ?)")
                    .params(till, x.currencyCode(), x.accountId()).update();
        }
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
        jdbc.sql("insert into pos_shift (tenant_id, till_id, status, opened_by, opened_at) values (?, ?, 'OPEN', ?, utc_timestamp(6))")
                .params(c.tenantId(), id, c.actor()).update();
        long shift = jdbc.sql("select id from pos_shift where till_id = ? and status = 'OPEN'").param(id).query(Long.class).single();
        float_(shift, baseCurrency(), r.openingFloat());
        for (Cash other : till.otherCash()) {
            float_(shift, other.currencyCode(), r.otherFloats() == null ? null : r.otherFloats().get(other.currencyCode()));
        }
        logs.audit("OPEN", "Till", id, null, Map.of("float", r.openingFloat()));
    }

    private void float_(long shift, String currency, BigDecimal opening) {
        jdbc.sql("insert into pos_shift_cash (shift_id, currency_code, opening) values (?, ?, ?)")
                .params(shift, currency, opening == null ? BigDecimal.ZERO : opening).update();
    }

    /** What each drawer should hold, and what was taken by each method. */
    @GetMapping("/tills/{id}/summary")
    @PreAuthorize("hasAnyAuthority('POS.SALE.VIEW', 'POS.TILL.VIEW')")
    Map<String, Object> summary(@PathVariable long id) {
        Till till = till(id);
        if (till.shiftId() == null) {
            throw ApiException.bad("This till is not open");
        }
        List<Map<String, Object>> cash = drawers(till).stream().map(d -> Map.<String, Object>of(
                "currency", d.currencyCode(), "opening", d.opening(), "expected", expected(till, d))).toList();
        List<Map<String, Object>> methods = jdbc.sql("""
                        select p.method, s.currency_code currency, sum(p.amount) amount from pos_sale_payment p join pos_sale s on s.id = p.sale_id
                        where s.shift_id = ? and not s.voided group by p.method, s.currency_code order by p.method, s.currency_code""")
                .param(till.shiftId()).query().listOfRows();
        List<Map<String, Object>> sales = jdbc.sql("""
                        select s.id, s.invoice_id invoiceId, d.document_number number, s.currency_code currency, s.total, s.voided,
                          cast(s.created_at as char) createdAt, s.created_by createdBy, f.gateway_id is not null fiscalised
                        from pos_sale s join trade_document d on d.id = s.invoice_id left join fiscal_receipt f on f.document_id = d.id
                        where s.shift_id = ? order by s.id desc limit 100""").param(till.shiftId()).query().listOfRows();
        return Map.of("cash", cash, "expected", cash.getFirst().get("expected"), "methods", methods, "sales", sales);
    }

    /** Cash-up: each counted drawer against what should be there. Any difference is posted in its currency. */
    @PostMapping("/tills/{id}/close")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    @Transactional
    Map<String, Object> close(@PathVariable long id, @Valid @RequestBody Close r) {
        lock(id);
        Till till = till(id);
        if (till.shiftId() == null) {
            throw ApiException.bad("This till is not open");
        }
        branchOf(till);
        String base = baseCurrency();
        List<Map<String, Object>> results = new ArrayList<>();
        for (Drawer d : drawers(till)) {
            BigDecimal counted = d.currencyCode().equals(base) ? r.counted() : r.otherCounted() == null ? null : r.otherCounted().get(d.currencyCode());
            if (counted == null) {
                throw ApiException.bad("Enter the " + d.currencyCode() + " counted, even if it is nothing");
            }
            BigDecimal expected = expected(till, d), difference = counted.subtract(expected);
            Long journal = null;
            if (difference.signum() != 0) {
                boolean over = difference.signum() > 0;
                BigDecimal rate = rate(d.currencyCode());
                BigDecimal amount = difference.abs(), zero = BigDecimal.ZERO;
                BigDecimal inBase = amount.multiply(rate).setScale(posting.decimals(base), RoundingMode.HALF_UP);
                long other = posting.account("POS_DIFFERENCE"), drawer = account(till, d.currencyCode());
                String text = till.name() + (over ? " over " : " short ") + d.currencyCode();
                journal = journals.postSystem("CASH", till.branchId(), LocalDate.now(), d.currencyCode(), rate, text, "Cash-up", List.of(
                        new SystemLine(over ? drawer : other, text, amount, zero, inBase, zero),
                        new SystemLine(over ? other : drawer, text, zero, amount, zero, inBase))).getId();
                entities.flush();
            }
            jdbc.sql("update pos_shift_cash set expected = ?, counted = ?, difference = ?, journal_id = ? where shift_id = ? and currency_code = ?")
                    .params(Arrays.asList(expected, counted, difference, journal, till.shiftId(), d.currencyCode())).update();
            results.add(Map.of("currency", d.currencyCode(), "expected", expected, "counted", counted, "difference", difference));
        }
        jdbc.sql("update pos_shift set status = 'CLOSED', note = ?, closed_by = ?, closed_at = utc_timestamp(6) where id = ?")
                .params(Arrays.asList(r.note(), RequestContext.get().actor(), till.shiftId())).update();
        logs.audit("CLOSE", "Till", id, null, results);
        return Map.of("expected", results.getFirst().get("expected"), "difference", results.getFirst().get("difference"), "currencies", results);
    }

    @GetMapping("/shifts")
    @PreAuthorize("hasAuthority('POS.TILL.VIEW')")
    List<Map<String, Object>> shifts() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select s.id, t.name till, s.status, cast(s.opened_at as char) openedAt, s.opened_by openedBy, cast(s.closed_at as char) closedAt,
                          k.currency_code currency, k.opening openingFloat, k.expected, k.counted, k.difference, s.note,
                          coalesce((select sum(x.total) from pos_sale x where x.shift_id = s.id and x.currency_code = k.currency_code and not x.voided), 0) sales
                        from pos_shift s join pos_till t on t.id = s.till_id join pos_shift_cash k on k.shift_id = s.id
                        where t.company_id = :company and t.tenant_id = :tenant and (:branch is null or t.branch_id = :branch)
                        order by s.id desc, k.currency_code limit 400""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows();
    }

    // ---- selling

    @GetMapping("/products")
    @PreAuthorize("hasAuthority('POS.SALE.VIEW')")
    Map<String, Object> products(@RequestParam(required = false) Long tillId) {
        RequestContext c = RequestContext.get();
        String base = baseCurrency();
        // What the chosen till can take today: a currency without an exchange rate cannot be priced.
        List<Map<String, Object>> currencies = new ArrayList<>(List.of(Map.of("code", base, "rate", BigDecimal.ONE)));
        if (tillId != null) {
            for (Cash other : till(tillId).otherCash()) {
                latestRate(other.currencyCode()).ifPresent(rate -> currencies.add(Map.of("code", other.currencyCode(), "rate", rate)));
            }
        }
        return Map.of("currencies", currencies, "fiscal", fiscal.onPointOfSale(c.branchId()), "needsHsCode", needsHsCode(),
                "products", jdbc.sql("""
                                select p.id, p.code, p.name, p.barcode, p.sales_price price, p.hs_code hsCode, p.track_stock trackStock, coalesce(t.rate, 0) taxRate,
                                  b.quantity, g.name category
                                from product p left join tax_code t on t.id = p.tax_code_id
                                  left join stock_balance b on b.product_id = p.id and b.branch_id = :branch
                                  left join product_category g on g.id = p.category_id
                                where p.company_id = :company and p.tenant_id = :tenant and p.active and not p.is_deleted order by p.name limit 3000""")
                        .param("branch", c.branchId()).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows(),
                // currency is null when the method's account takes any currency.
                "methods", jdbc.sql("select m.name, a.currency_code currency from payment_method m join account a on a.id = m.account_id "
                                + "where m.company_id = ? and m.tenant_id = ? and m.active order by m.name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "customers", jdbc.sql("select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active and not is_deleted order by name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    /**
     * Records the sale, then sends it to ZIMRA if the branch fiscalises at the till. A sale stands even when ZIMRA
     * cannot be reached: "fiscal" says OFF, DONE or FAILED.
     */
    @PostMapping("/sales")
    @PreAuthorize("hasAuthority('POS.SALE.CREATE')")
    Map<String, Object> sell(@Valid @RequestBody SaleRequest r) {
        Map<String, Object> out = new LinkedHashMap<>(transaction.execute(tx -> record(r)));
        if (!fiscal.onPointOfSale(RequestContext.get().branchId())) {
            out.put("fiscal", "OFF");
            return out;
        }
        try {
            fiscal.fiscaliseSale(((Number) out.get("invoiceId")).longValue());
            out.put("fiscal", "DONE");
        } catch (ApiException e) {
            out.put("fiscal", "FAILED");
            out.put("fiscalError", e.getMessage());
        }
        return out;
    }

    /** All or nothing: invoice, receipts and stock. The same clientRef sent twice returns the first sale. */
    private Map<String, Object> record(SaleRequest r) {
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
        String base = baseCurrency();
        String currency = r.currencyCode() == null ? base : r.currencyCode();
        if (!currency.equals(base) && till.otherCash().stream().noneMatch(x -> x.currencyCode().equals(currency))) {
            throw ApiException.bad("This till does not take " + currency);
        }
        BigDecimal rate = rate(currency);
        int scale = posting.decimals(currency);
        boolean mayPrice = c.permissions().contains("POS.SALE.EDIT");
        boolean needsHsCode = needsHsCode();
        List<TradeService.Line> lines = new ArrayList<>();
        for (Item item : r.items()) {
            Product p = jdbc.sql("select id, name, sales_price, tax_code_id, sales_account_id, hs_code from product "
                            + "where id = ? and company_id = ? and tenant_id = ? and active and not is_deleted")
                    .params(item.productId(), c.companyId(), c.tenantId()).query(Product.class).optional()
                    .orElseThrow(() -> ApiException.bad("A product on this sale is no longer sold"));
            if (needsHsCode && (p.hsCode() == null || p.hsCode().isBlank())) {
                throw ApiException.bad(p.name() + " has no HS code, and ZIMRA refuses a sale without one. Add it on the product, then sell it");
            }
            // Prices are kept in the base currency; in another they are converted at the latest rate.
            BigDecimal listed = currency.equals(base) ? p.salesPrice() : p.salesPrice().divide(rate, scale, RoundingMode.HALF_UP);
            BigDecimal price = item.unitPrice() == null ? listed : item.unitPrice();
            BigDecimal discount = item.discountPercent() == null ? BigDecimal.ZERO : item.discountPercent();
            if (!mayPrice && (price.compareTo(listed) != 0 || discount.signum() != 0)) {
                throw ApiException.forbidden("You may not change prices or give discounts");
            }
            lines.add(new TradeService.Line(p.id(), p.salesAccountId(), p.name(), item.quantity(), price, discount, p.taxCodeId()));
        }
        long customer = r.customerId() == null ? till.customerId() : r.customerId();
        LocalDate today = LocalDate.now();
        TradeDocument invoice = trade.create(Kind.INVOICE, new TradeService.Draft(customer, today, today, currency, currency.equals(base) ? null : rate,
                till.pricesIncludeTax(), "POS " + till.name(), null, null, lines, till.warehouseId()));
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
        jdbc.sql("insert into pos_sale (tenant_id, shift_id, invoice_id, client_ref, currency_code, total, tendered, change_given, created_by, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(c.tenantId(), till.shiftId(), invoice.getId(), r.clientRef(), currency, total, tendered, change, c.actor()).update();
        long sale = jdbc.sql("select id from pos_sale where tenant_id = ? and client_ref = ?").params(c.tenantId(), r.clientRef()).query(Long.class).single();

        BigDecimal owing = total;
        // Other methods first; cash makes up the rest, and what is over goes back as change.
        for (Tender t : r.tenders().stream().sorted(Comparator.comparing((Tender x) -> x.method().equals("Cash"))).toList()) {
            BigDecimal amount = t.amount().min(owing);
            if (amount.signum() == 0) {
                continue;
            }
            boolean isCash = t.method().equals("Cash");
            long account = isCash ? account(till, currency) : jdbc.sql(
                            "select account_id from payment_method where company_id = ? and tenant_id = ? and name = ? and active and account_id is not null")
                    .params(c.companyId(), c.tenantId(), t.method()).query(Long.class).optional()
                    .orElseThrow(() -> ApiException.bad("Unknown payment method: " + t.method()));
            var receipt = payments.record(true, new PaymentService.Request(customer, account, today, currency, currency.equals(base) ? null : rate, amount,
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
        out.put("fiscalExpected", fiscal.onPointOfSale(RequestContext.get().branchId()));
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
        long invoice = invoiceOf(id);
        if (!fiscal.onPointOfSale(RequestContext.get().branchId())) {
            throw ApiException.bad("Fiscalisation is not switched on for the point of sale in this branch");
        }
        return fiscal.fiscaliseSale(invoice);
    }

    /** Undoes a sale of the open shift that ZIMRA has not received. */
    @PostMapping("/sales/{id}/void")
    @PreAuthorize("hasAuthority('POS.SALE.REVERSE')")
    @Transactional
    void voidSale(@PathVariable long id, @RequestParam(required = false) String reason) {
        long invoice = invoiceOf(id);
        if (reason == null || reason.isBlank()) {
            throw ApiException.bad("Give a reason for the void");
        }
        if (jdbc.sql("select count(*) from pos_return where sale_id = ?").param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("This sale has returns against it, so it cannot be voided");
        }
        if (jdbc.sql("select count(*) from pos_sale s join pos_shift h on h.id = s.shift_id where s.id = ? and not s.voided and h.status = 'OPEN'")
                .param(id).query(Long.class).single() == 0) {
            throw ApiException.bad("Only a sale of the open till can be voided");
        }
        for (Long payment : jdbc.sql("select payment_id from pos_sale_payment where sale_id = ?").param(id).query(Long.class).list()) {
            payments.cancel(true, payment, LocalDate.now());
        }
        entities.flush();
        trade.cancel(Kind.INVOICE, invoice, LocalDate.now());
        jdbc.sql("update pos_sale set voided = true, void_reason = ? where id = ?").params(reason.trim(), id).update();
        logs.audit("VOID", "PosSale", id, null, Map.of("reason", reason.trim()));
    }

    // ---- helpers

    private long invoiceOf(long sale) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select s.invoice_id from pos_sale s join trade_document d on d.id = s.invoice_id "
                        + "where s.id = ? and s.tenant_id = ? and d.company_id = ? and d.branch_id = ?")
                .params(sale, c.tenantId(), c.companyId(), branch()).query(Long.class).optional().orElseThrow(ApiException::notFound);
    }

    private List<Drawer> drawers(Till till) {
        // The base currency first.
        return jdbc.sql("select currency_code, opening from pos_shift_cash where shift_id = ? order by currency_code <> ?, currency_code")
                .params(till.shiftId(), baseCurrency()).query(Drawer.class).list();
    }

    private BigDecimal expected(Till till, Drawer drawer) {
        return drawer.opening().add(jdbc.sql("""
                        select coalesce(sum(p.amount), 0) from pos_sale_payment p join pos_sale s on s.id = p.sale_id
                        where s.shift_id = ? and s.currency_code = ? and p.cash and not s.voided""")
                .params(till.shiftId(), drawer.currencyCode()).query(BigDecimal.class).single())
                // Refunds, paid-outs, drops and top-ups move cash too.
                .add(jdbc.sql("select coalesce(sum(amount), 0) from pos_cash_movement where shift_id = ? and currency_code = ?")
                        .params(till.shiftId(), drawer.currencyCode()).query(BigDecimal.class).single());
    }

    private long account(Till till, String currency) {
        return currency.equals(baseCurrency()) ? till.cashAccountId()
                : till.otherCash().stream().filter(x -> x.currencyCode().equals(currency)).map(Cash::accountId).findFirst()
                .orElseThrow(() -> ApiException.bad("This till does not take " + currency));
    }

    private Optional<BigDecimal> latestRate(String currency) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ? and rate_date <= ? order by rate_date desc limit 1")
                .params(c.companyId(), c.tenantId(), currency, LocalDate.now()).query(BigDecimal.class).optional();
    }

    private BigDecimal rate(String currency) {
        return currency.equals(baseCurrency()) ? BigDecimal.ONE
                : latestRate(currency).orElseThrow(() -> ApiException.bad("Enter an exchange rate for " + currency + " first"));
    }

    private List<Till> tillRows(String extra) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select t.id, t.name, t.branch_id, t.cash_account_id, t.customer_id, t.prices_include_tax, t.active,
                          s.id shift_id, s.opened_by, t.warehouse_id
                        from pos_till t left join pos_shift s on s.till_id = t.id and s.status = 'OPEN'
                        where t.company_id = :company and t.tenant_id = :tenant and (:branch is null or t.branch_id = :branch)""" + extra + " order by t.name")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query(TillRow.class).list().stream()
                .map(t -> new Till(t.id(), t.name(), t.branchId(), t.cashAccountId(), t.customerId(), t.pricesIncludeTax(), t.active(),
                        t.shiftId(), t.openedBy(), jdbc.sql("select currency_code, account_id from pos_till_cash where till_id = ? order by currency_code")
                        .param(t.id()).query(Cash.class).list(), t.warehouseId()))
                .toList();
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

    private void cashAccount(long id, String currency) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active "
                        + "and (currency_code is null or currency_code = ?)")
                .params(id, c.companyId(), c.tenantId(), currency).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a cash account that takes " + currency);
        }
    }

    /** ZIMRA wants an HS code on every line from a VAT registered business. */
    private boolean needsHsCode() {
        RequestContext c = RequestContext.get();
        return fiscal.onPointOfSale(c.branchId()) && jdbc.sql("select count(*) from company where id = ? and tenant_id = ? and coalesce(vat_number, '') <> ''")
                .params(c.companyId(), c.tenantId()).query(Long.class).single() > 0;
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
