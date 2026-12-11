package com.telaccount.accounting.inventory;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.approval.ApprovalDecided;
import com.telaccount.accounting.platform.approval.ApprovalRule;
import com.telaccount.accounting.platform.approval.ApprovalService;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberSequence;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Quotations, proforma invoices, sales orders and delivery notes. Only deliveries post anything. A delivery takes the goods out of
 * stock and posts their cost; the invoice raised from it posts the sale.
 */
@RestController
@RequestMapping("/api/sales")
@Transactional
public class SalesController {
    private static final String ORDER_TYPE = "SALES_ORDER";
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    /** The documents sharing one table, told apart by the address used. */
    enum Doc {
        quotations("QUOTE", "SALES_QUOTE", "AR.QUOTE"), orders("ORDER", ORDER_TYPE, "AR.ORDER"),
        proformas("PROFORMA", "SALES_PROFORMA", "AR.PROFORMA");

        final String kind, type, permission;

        Doc(String kind, String type, String permission) {
            this.kind = kind;
            this.type = type;
            this.permission = permission;
        }
    }

    record Line(Long productId, @NotBlank @Size(max = 250) String description,
                @NotNull @Positive @Digits(integer = 10, fraction = 4) BigDecimal quantity,
                @NotNull @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal unitPrice,
                @PositiveOrZero @Max(100) BigDecimal discountPercent, Long taxCodeId) {
    }

    record Request(@NotNull Long partyId, @NotNull LocalDate orderDate, LocalDate expectedDate, @NotBlank String currencyCode,
                   @Positive BigDecimal exchangeRate, @Size(max = 500) String notes, @NotEmpty @Size(max = 500) List<@Valid Line> lines) {
    }

    record Row(long id, String number, String date, String expectedDate, String party, String currencyCode, BigDecimal total, String status) {
    }

    record Order(long id, String number, long branchId, long partyId, String party, String orderDate, String expectedDate,
                 String currencyCode, BigDecimal exchangeRate, String notes, BigDecimal netTotal, BigDecimal taxTotal,
                 BigDecimal total, BigDecimal baseTotal, String status) {
    }

    record LineView(long id, Long productId, String description, BigDecimal quantity, BigDecimal unitPrice, BigDecimal discountPercent,
                    Long taxCodeId, BigDecimal net, BigDecimal tax, BigDecimal fulfilled) {
    }

    record Quantity(@NotNull Long lineId, @NotNull @PositiveOrZero BigDecimal quantity) {
    }

    record DeliverRequest(@NotNull LocalDate date, @Size(max = 60) String deliveryNote, @NotEmpty List<@Valid Quantity> lines, Long warehouseId) {
    }

    record DeliveryRow(long id, String number, String date, String orderNumber, String party, String reference, String status, String invoice) {
    }

    record InvoiceRequest(@NotNull LocalDate date) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    private final JdbcClient jdbc;
    private final StockService stock;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final ApprovalService approvals;
    private final TradeService trade;
    private final LogService logs;

    SalesController(JdbcClient jdbc, StockService stock, JournalService journals, PostingService posting, NumberingService numbering,
                    ApprovalService approvals, TradeService trade, LogService logs) {
        this.jdbc = jdbc;
        this.stock = stock;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.approvals = approvals;
        this.trade = trade;
        this.logs = logs;
    }

    @GetMapping("/options")
    public Map<String, Object> options() {
        allowAny("AR.QUOTE.VIEW", "AR.ORDER.VIEW", "AR.DELIVERY.VIEW", "AR.PROFORMA.VIEW");
        RequestContext c = RequestContext.get();
        return Map.of(
                "baseCurrency", baseCurrency(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "parties", jdbc.sql("""
                                select id, name, currency_code currencyCode from party where company_id = ? and tenant_id = ?
                                and kind = 'CUSTOMER' and active and not is_deleted order by name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "products", jdbc.sql("""
                                select id, concat(code, ' ', name) name, name description, sales_price price, tax_code_id taxCodeId
                                from product where company_id = ? and tenant_id = ? and active and not is_deleted order by name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "taxes", jdbc.sql("select id, concat(code, ' ', name) name, rate from tax_code where company_id = ? and tenant_id = ? and active order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @GetMapping("/{doc:quotations|orders|proformas}")
    public PageResult<Row> list(@PathVariable Doc doc, @RequestParam Map<String, String> params) {
        allow(doc, "VIEW");
        RequestContext c = RequestContext.get();
        List<Row> rows = jdbc.sql("""
                        select o.id, coalesce(o.order_number, concat('Draft ', o.id)) number, cast(o.order_date as char) date,
                               cast(o.expected_date as char) expected_date, p.name party, o.currency_code, o.total, o.status
                        from sales_order o join party p on p.id = o.customer_id
                        where o.kind = :kind and o.company_id = :company and o.tenant_id = :tenant and (:branch is null or o.branch_id = :branch)
                        order by o.id desc limit 2000""")
                .param("kind", doc.kind).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(Row.class).list();
        String status = params.getOrDefault("f_status", "");
        if (!status.isBlank()) {
            rows = rows.stream().filter(r -> r.status().equals(status)).toList();
        }
        return Listing.inMemory(rows, params, r -> r.number() + " " + r.party());
    }

    @GetMapping("/{doc:quotations|orders|proformas}/{id}")
    public Map<String, Object> one(@PathVariable Doc doc, @PathVariable long id) {
        allow(doc, "VIEW");
        Order o = find(doc, id);
        return Map.of("order", o, "lines", lines(id), "needsApproval", open(o) && rule(doc, o).isPresent());
    }

    @PostMapping("/{doc:quotations|orders|proformas}")
    public Map<String, Long> create(@PathVariable Doc doc, @Valid @RequestBody Request r) {
        allow(doc, "CREATE");
        long branch = branch();
        long id = insert(doc, branch, r.partyId(), r.orderDate(), r.currencyCode(), null);
        fill(id, r);
        number(doc, id, branch, r.orderDate(), "SAVE");
        logs.audit("CREATE", doc.type, id, null, r);
        return Map.of("id", id);
    }

    @PutMapping("/{doc:quotations|orders|proformas}/{id}")
    public void update(@PathVariable Doc doc, @PathVariable long id, @Valid @RequestBody Request r) {
        allow(doc, "EDIT");
        require(find(doc, id), "DRAFT", "REJECTED");
        fill(id, r);
        status(id, "DRAFT");
        logs.audit("UPDATE", doc.type, id, null, r);
    }

    @DeleteMapping("/{doc:quotations|orders|proformas}/{id}")
    public void delete(@PathVariable Doc doc, @PathVariable long id) {
        allow(doc, "DELETE");
        require(find(doc, id), "DRAFT", "REJECTED");
        jdbc.sql("delete from sales_order_line where order_id = ?").param(id).update();
        jdbc.sql("delete from sales_order where id = ?").param(id).update();
        logs.audit("DELETE", doc.type, id, null, null);
    }

    /** A quotation is sent to the customer; an order is confirmed and can be delivered. */
    @PostMapping("/{doc:quotations|orders|proformas}/{id}/issue")
    public void issue(@PathVariable Doc doc, @PathVariable long id) {
        allow(doc, "POST");
        Order o = find(doc, id);
        require(o, "DRAFT", "APPROVED");
        if (o.status().equals("DRAFT") && rule(doc, o).isPresent()) {
            throw ApiException.bad("This order needs approval before it can be confirmed");
        }
        if (doc == Doc.orders && stock.reserving()) {
            for (LineView l : lines(id)) {
                if (l.productId() == null || !stock.tracked(l.productId())) {
                    continue;
                }
                BigDecimal onHand = jdbc.sql("select coalesce(sum(quantity), 0) from stock_balance where branch_id = ? and product_id = ?")
                        .params(o.branchId(), l.productId()).query(BigDecimal.class).single();
                BigDecimal free = onHand.subtract(stock.reserved(o.branchId(), l.productId(), id));
                if (free.compareTo(l.quantity()) < 0) {
                    throw ApiException.bad("Only " + free.max(BigDecimal.ZERO).stripTrailingZeros().toPlainString() + " of " + l.description()
                            + " is free to promise: the rest is on hand but kept back for other confirmed orders, or not in stock. " + l.quantity().stripTrailingZeros().toPlainString() + " ordered");
                }
            }
        }
        number(doc, id, o.branchId(), LocalDate.parse(o.orderDate()), "POST");
        status(id, doc == Doc.orders ? "OPEN" : "SENT");
        logs.audit("POST", doc.type, id, null, null);
    }

    @PostMapping("/{doc:quotations|orders|proformas}/{id}/cancel")
    public void cancel(@PathVariable Doc doc, @PathVariable long id) {
        allow(doc, "REVERSE");
        Order o = find(doc, id);
        if (doc != Doc.orders) {
            require(o, "SENT");
            status(id, "DECLINED");
        } else {
            require(o, "OPEN", "APPROVED", "PARTIAL");
            approvals.cancel(ORDER_TYPE, id);
            status(id, o.status().equals("PARTIAL") ? "CLOSED" : "CANCELLED");
        }
        logs.audit("REVERSE", doc.type, id, null, null);
    }

    /** The customer said yes: the quotation becomes a draft sales order. */
    @PostMapping("/{doc:quotations|proformas}/{id}/accept")
    public Map<String, Long> accept(@PathVariable Doc doc, @PathVariable long id, @Valid @RequestBody OnDate body) {
        allow(Doc.orders, "CREATE");
        lock(id);
        Order quote = find(doc, id);
        require(quote, "SENT");
        long branch = branch();
        long order = insert(Doc.orders, branch, quote.partyId(), body.date(), quote.currencyCode(), id);
        fill(order, new Request(quote.partyId(), body.date(), null, quote.currencyCode(), quote.exchangeRate(), quote.notes(),
                lines(id).stream().map(l -> new Line(l.productId(), l.description(), l.quantity(), l.unitPrice(),
                        l.discountPercent(), l.taxCodeId())).toList()));
        number(Doc.orders, order, branch, body.date(), "SAVE");
        status(id, "ACCEPTED");
        logs.audit("ACCEPT", doc.type, id, null, Map.of("order", order));
        return Map.of("id", order);
    }

    @PostMapping("/orders/{id}/submit")
    public void submit(@PathVariable long id) {
        allow(Doc.orders, "SUBMIT");
        Order o = find(Doc.orders, id);
        require(o, "DRAFT", "REJECTED");
        ApprovalRule rule = rule(Doc.orders, o).orElseThrow(() -> ApiException.bad("No approval rule applies, so confirm it directly"));
        approvals.submit(rule, id, o.branchId(), o.number() + " - " + o.party(), o.baseTotal());
        status(id, "SUBMITTED");
        logs.audit("SUBMIT", ORDER_TYPE, id, null, null);
    }

    @PostMapping("/orders/{id}/withdraw")
    public void withdraw(@PathVariable long id) {
        allow(Doc.orders, "SUBMIT");
        require(find(Doc.orders, id), "SUBMITTED", "APPROVED");
        approvals.cancel(ORDER_TYPE, id);
        status(id, "DRAFT");
        logs.audit("WITHDRAW", ORDER_TYPE, id, null, null);
    }

    @EventListener
    public void decided(ApprovalDecided event) {
        if (event.documentType().equals(ORDER_TYPE)) {
            status(event.documentId(), event.approved() ? "APPROVED" : "REJECTED");
        }
    }

    // ---- delivery notes

    @PostMapping("/orders/{id}/deliver")
    public Map<String, Long> deliver(@PathVariable long id, @Valid @RequestBody DeliverRequest r) {
        require("AR.DELIVERY.CREATE");
        lock(id);
        Order o = find(Doc.orders, id);
        require(o, "OPEN", "PARTIAL");
        RequestContext c = RequestContext.get();
        long branch = branch();
        if (branch != o.branchId()) {
            throw ApiException.bad("Switch to the branch that took the order to deliver it");
        }
        Map<Long, LineView> ordered = new HashMap<>();
        lines(id).forEach(l -> ordered.put(l.id(), l));
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "DELIVERY_NOTE"), branch, r.date());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into delivery_note (tenant_id, company_id, branch_id, delivery_number, order_id, delivery_date, reference,
                          status, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, id, r.date(), r.deliveryNote(), c.actor()))
                .update(key);
        long delivery = key.getKey().longValue();
        var source = new StockService.Source("DELIVERY_NOTE", delivery, number, r.date(), r.warehouseId());
        BigDecimal cost = BigDecimal.ZERO;
        Set<Long> seen = new HashSet<>();
        for (Quantity in : r.lines()) {
            if (in.quantity().signum() == 0) {
                continue;
            }
            LineView line = ordered.get(in.lineId());
            if (line == null || !seen.add(in.lineId())) {
                throw ApiException.bad("Unknown order line");
            }
            if (line.fulfilled().add(in.quantity()).compareTo(line.quantity()) > 0) {
                throw ApiException.bad("More of " + line.description() + " than was ordered");
            }
            jdbc.sql("insert into delivery_note_line (delivery_id, order_line_id, quantity) values (?, ?, ?)")
                    .params(delivery, line.id(), in.quantity()).update();
            jdbc.sql("update sales_order_line set delivered = delivered + ? where id = ?").params(in.quantity(), line.id()).update();
            if (stock.tracked(line.productId())) {
                cost = cost.add(stock.issue(branch, line.productId(), in.quantity(), source));
            }
        }
        if (seen.isEmpty()) {
            throw ApiException.bad("Enter what is being delivered");
        }
        if (cost.signum() > 0) {
            BigDecimal zero = BigDecimal.ZERO;
            String text = o.party() + " " + number;
            Long journal = journals.postSystem("INV", branch, r.date(), baseCurrency(), BigDecimal.ONE, text, number, List.of(
                    new SystemLine(posting.account("COGS"), text, cost, zero, cost, zero),
                    new SystemLine(posting.account("INVENTORY"), text, zero, cost, zero, cost))).getId();
            // The journal row must exist before the note can point at it.
            entities.flush();
            jdbc.sql("update delivery_note set journal_id = ? where id = ?").params(journal, delivery).update();
        }
        progress(id);
        logs.audit("CREATE", "DELIVERY_NOTE", delivery, null, r);
        return Map.of("id", delivery);
    }

    @GetMapping("/deliveries")
    public PageResult<DeliveryRow> deliveries(@RequestParam Map<String, String> params) {
        require("AR.DELIVERY.VIEW");
        RequestContext c = RequestContext.get();
        List<DeliveryRow> rows = jdbc.sql("""
                        select n.id, n.delivery_number number, cast(n.delivery_date as char) date,
                               coalesce(o.order_number, concat('Draft ', o.id)) order_number, p.name party, n.reference, n.status,
                               (select coalesce(d.document_number, concat('Draft ', d.id)) from trade_document d
                                 where d.delivery_note_id = n.id and not d.is_deleted and d.status <> 'CANCELLED' limit 1) invoice
                        from delivery_note n join sales_order o on o.id = n.order_id join party p on p.id = o.customer_id
                        where n.company_id = :company and n.tenant_id = :tenant and (:branch is null or n.branch_id = :branch)
                        order by n.id desc limit 2000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(DeliveryRow.class).list();
        return Listing.inMemory(rows, params, r -> r.number() + " " + r.party() + " " + r.orderNumber());
    }

    @GetMapping("/deliveries/{id}")
    public Map<String, Object> deliverySheet(@PathVariable long id) {
        require("AR.DELIVERY.VIEW");
        RequestContext c = RequestContext.get();
        var header = jdbc.sql("""
                        select n.delivery_number number, cast(n.delivery_date as char) date, p.name party, n.reference,
                               o.order_number orderNumber, n.status
                        from delivery_note n join sales_order o on o.id = n.order_id join party p on p.id = o.customer_id
                        where n.id = ? and n.company_id = ? and n.tenant_id = ?""")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        return Map.of("header", header, "lines", jdbc.sql("""
                        select l.description, n.quantity from delivery_note_line n join sales_order_line l on l.id = n.order_line_id
                        where n.delivery_id = ? order by l.line_no""").param(id).query().listOfRows());
    }

    /** Raises a draft invoice for exactly what was delivered. */
    @PostMapping("/deliveries/{id}/invoice")
    public Map<String, Long> invoice(@PathVariable long id, @Valid @RequestBody InvoiceRequest r) {
        require("AR.INVOICE.CREATE");
        Delivery delivery = delivery(id);
        if (invoiced(id)) {
            throw ApiException.bad("This delivery already has an invoice");
        }
        Order o = find(Doc.orders, delivery.orderId());
        List<TradeService.Line> lines = jdbc.sql("""
                        select l.product_id, p.sales_account_id, l.description, n.quantity, l.unit_price, l.discount_percent, l.tax_code_id
                        from delivery_note_line n join sales_order_line l on l.id = n.order_line_id
                        left join product p on p.id = l.product_id where n.delivery_id = ? order by l.line_no""")
                .param(id)
                .query((rs, i) -> new TradeService.Line(rs.getObject("product_id", Long.class), rs.getObject("sales_account_id", Long.class),
                        rs.getString("description"), rs.getBigDecimal("quantity"), rs.getBigDecimal("unit_price"),
                        rs.getBigDecimal("discount_percent"), rs.getObject("tax_code_id", Long.class)))
                .list();
        // No rate is given, so a foreign currency invoice takes the rate of its own date.
        var document = trade.create(Kind.INVOICE, new TradeService.Draft(o.partyId(), r.date(), null, o.currencyCode(), null, false,
                delivery.number(), "Delivery " + delivery.number(), null, lines));
        document.setDeliveryNoteId(id);
        return Map.of("id", document.getId());
    }

    @PostMapping("/deliveries/{id}/cancel")
    public void cancelDelivery(@PathVariable long id, @Valid @RequestBody OnDate body) {
        require("AR.DELIVERY.REVERSE");
        Delivery delivery = delivery(id);
        if (invoiced(id)) {
            throw ApiException.bad("Delete or cancel its invoice first");
        }
        jdbc.sql("update delivery_note set status = 'CANCELLED' where id = ?").param(id).update();
        stock.reverse("DELIVERY_NOTE", id, body.date());
        if (delivery.journalId() != null) {
            journals.reverseSystem(delivery.journalId(), body.date());
        }
        jdbc.sql("""
                        update sales_order_line l join delivery_note_line n on n.order_line_id = l.id
                        set l.delivered = l.delivered - n.quantity where n.delivery_id = ?""").param(id).update();
        progress(delivery.orderId());
        logs.audit("REVERSE", "DELIVERY_NOTE", id, null, null);
    }

    // ---- helpers

    private record Delivery(String number, long orderId, Long journalId) {
    }

    @org.springframework.beans.factory.annotation.Autowired
    private jakarta.persistence.EntityManager entities;

    private Delivery delivery(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select delivery_number number, order_id, journal_id from delivery_note
                        where id = ? and company_id = ? and tenant_id = ? and branch_id = ? and status = 'POSTED' for update""")
                .params(id, c.companyId(), c.tenantId(), branch())
                .query((rs, i) -> new Delivery(rs.getString("number"), rs.getLong("order_id"), rs.getObject("journal_id", Long.class)))
                .optional().orElseThrow(() -> ApiException.bad("Select the branch that delivered it. A cancelled delivery cannot be used"));
    }

    private boolean invoiced(long delivery) {
        return jdbc.sql("select exists(select 1 from trade_document where delivery_note_id = ? and not is_deleted and status <> 'CANCELLED')")
                .param(delivery).query(Boolean.class).single();
    }

    private void lock(long order) {
        jdbc.sql("select id from sales_order where id = ? for update").param(order).query(Long.class).optional();
    }

    private void progress(long order) {
        jdbc.sql("""
                        update sales_order set status = (select case when sum(delivered) = 0 then 'OPEN'
                          when sum(quantity - delivered) = 0 then 'DELIVERED' else 'PARTIAL' end
                          from sales_order_line where order_id = ?) where id = ?""")
                .params(order, order).update();
    }

    private Order find(Doc doc, long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select o.id, coalesce(o.order_number, concat('Draft ', o.id)) number, o.branch_id, o.customer_id party_id, p.name party,
                               cast(o.order_date as char) order_date, cast(o.expected_date as char) expected_date, o.currency_code,
                               o.exchange_rate, o.notes, o.net_total, o.tax_total, o.total, o.base_total, o.status
                        from sales_order o join party p on p.id = o.customer_id
                        where o.id = :id and o.kind = :kind and o.company_id = :company and o.tenant_id = :tenant
                          and (:branch is null or o.branch_id = :branch)""")
                .param("id", id).param("kind", doc.kind).param("company", c.companyId()).param("tenant", c.tenantId())
                .param("branch", c.branchId()).query(Order.class).optional().orElseThrow(ApiException::notFound);
    }

    private List<LineView> lines(long order) {
        return jdbc.sql("""
                        select id, product_id, description, quantity, unit_price, discount_percent, tax_code_id, net, tax, delivered fulfilled
                        from sales_order_line where order_id = ? order by line_no""")
                .param(order).query(LineView.class).list();
    }

    private long insert(Doc doc, long branch, long customer, LocalDate date, String currency, Long quote) {
        RequestContext c = RequestContext.get();
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into sales_order (tenant_id, company_id, branch_id, kind, customer_id, order_date, currency_code, exchange_rate,
                          quote_id, net_total, tax_total, total, base_total, status, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, 1, ?, 0, 0, 0, 0, 'DRAFT', ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, doc.kind, customer(customer), date, currency, quote, c.actor()))
                .update(key);
        return key.getKey().longValue();
    }

    private void fill(long id, Request r) {
        RequestContext c = RequestContext.get();
        String base = baseCurrency();
        int scale = posting.decimals(r.currencyCode());
        BigDecimal rate = r.currencyCode().equals(base) ? BigDecimal.ONE : r.exchangeRate() != null ? r.exchangeRate()
                : jdbc.sql("""
                                select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ?
                                and rate_date <= ? and not is_deleted order by rate_date desc limit 1""")
                        .params(c.companyId(), c.tenantId(), r.currencyCode(), r.orderDate()).query(BigDecimal.class).optional()
                        .orElseThrow(() -> ApiException.bad("No exchange rate for " + r.currencyCode() + " on " + r.orderDate()));
        jdbc.sql("delete from sales_order_line where order_id = ?").param(id).update();
        BigDecimal net = BigDecimal.ZERO, tax = BigDecimal.ZERO;
        int no = 0;
        for (Line in : r.lines()) {
            if (in.productId() != null && jdbc.sql("select count(*) from product where id = ? and company_id = ? and tenant_id = ?")
                    .params(in.productId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
                throw ApiException.bad("Unknown product");
            }
            BigDecimal percent = in.taxCodeId() == null ? BigDecimal.ZERO
                    : jdbc.sql("select rate from tax_code where id = ? and company_id = ? and tenant_id = ? and active")
                            .params(in.taxCodeId(), c.companyId(), c.tenantId()).query(BigDecimal.class).optional()
                            .orElseThrow(() -> ApiException.bad("Unknown or inactive tax code"));
            BigDecimal discount = in.discountPercent() == null ? BigDecimal.ZERO : in.discountPercent();
            BigDecimal amount = in.quantity().multiply(in.unitPrice()).multiply(HUNDRED.subtract(discount))
                    .divide(HUNDRED, scale, RoundingMode.HALF_UP);
            BigDecimal lineTax = amount.multiply(percent).divide(HUNDRED, scale, RoundingMode.HALF_UP);
            jdbc.sql("""
                            insert into sales_order_line (order_id, line_no, product_id, description, quantity, unit_price, discount_percent,
                              tax_code_id, net, tax) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                    .params(Arrays.asList(id, ++no, in.productId(), in.description(), in.quantity(), in.unitPrice(), discount,
                            in.taxCodeId(), amount, lineTax))
                    .update();
            net = net.add(amount);
            tax = tax.add(lineTax);
        }
        BigDecimal total = net.add(tax);
        if (total.signum() <= 0 || total.precision() - total.scale() > 14) {
            throw ApiException.bad("The total is out of range");
        }
        jdbc.sql("""
                        update sales_order set customer_id = ?, order_date = ?, expected_date = ?, currency_code = ?, exchange_rate = ?,
                          notes = ?, net_total = ?, tax_total = ?, total = ?, base_total = ? where id = ?""")
                .params(Arrays.asList(customer(r.partyId()), r.orderDate(), r.expectedDate(), r.currencyCode(), rate, r.notes(),
                        net, tax, total, total.multiply(rate).setScale(posting.decimals(base), RoundingMode.HALF_UP), id))
                .update();
    }

    private long customer(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose an active customer");
        }
        return id;
    }

    private Optional<ApprovalRule> rule(Doc doc, Order o) {
        return doc == Doc.orders ? approvals.ruleFor(ORDER_TYPE, RequestContext.get().companyId(), o.branchId(), o.baseTotal())
                : Optional.empty();
    }

    private void number(Doc doc, long id, long branch, LocalDate date, String moment) {
        if (jdbc.sql("select order_number is null from sales_order where id = ?").param(id).query(Boolean.class).single()) {
            NumberSequence sequence = numbering.sequence(RequestContext.get().companyId(), branch, doc.type);
            if (sequence.getAssignOn().equals(moment)) {
                jdbc.sql("update sales_order set order_number = ? where id = ?").params(numbering.next(sequence, branch, date), id).update();
            }
        }
    }

    private void status(long id, String status) {
        jdbc.sql("update sales_order set status = ? where id = ? and tenant_id = ?")
                .params(status, id, RequestContext.get().tenantId()).update();
    }

    private static boolean open(Order o) {
        return o.status().equals("DRAFT") || o.status().equals("REJECTED");
    }

    private static void require(Order o, String... statuses) {
        if (!List.of(statuses).contains(o.status())) {
            throw ApiException.bad("Not possible while it is " + o.status().toLowerCase(Locale.ROOT));
        }
    }

    private static void allow(Doc doc, String action) {
        require(doc.permission + "." + action);
    }

    private static void require(String permission) {
        allowAny(permission);
    }

    private static void allowAny(String... permissions) {
        if (Arrays.stream(permissions).noneMatch(RequestContext.get().permissions()::contains)) {
            throw ApiException.forbidden("You do not have permission for this action");
        }
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single();
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
