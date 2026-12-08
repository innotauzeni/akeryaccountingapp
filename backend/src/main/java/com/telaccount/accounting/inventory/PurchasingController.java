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
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Purchase orders and goods received. An order posts nothing; receiving goods brings them into stock and records
 * that they are owed for, and the supplier's bill later settles that.
 */
@RestController
@RequestMapping("/api/purchasing")
@Transactional
public class PurchasingController {
    private static final String TYPE = "PURCHASE_ORDER";
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    record OrderLine(Long productId, @NotBlank @Size(max = 250) String description,
                     @NotNull @Positive @Digits(integer = 10, fraction = 4) BigDecimal quantity,
                     @NotNull @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal unitPrice, Long taxCodeId) {
    }

    record OrderRequest(@NotNull Long partyId, @NotNull LocalDate orderDate, LocalDate expectedDate,
                        @NotBlank String currencyCode, @Positive BigDecimal exchangeRate, @Size(max = 500) String notes,
                        @NotEmpty @Size(max = 500) List<@Valid OrderLine> lines) {
    }

    record OrderRow(long id, String number, String date, String expectedDate, String party, String currencyCode,
                    BigDecimal total, String status) {
    }

    record Order(long id, String number, long branchId, long partyId, String party, String orderDate, String expectedDate,
                 String currencyCode, BigDecimal exchangeRate, String notes, BigDecimal netTotal, BigDecimal taxTotal,
                 BigDecimal total, BigDecimal baseTotal, String status) {
    }

    record LineView(long id, Long productId, String description, BigDecimal quantity, BigDecimal unitPrice, Long taxCodeId,
                    BigDecimal net, BigDecimal tax, BigDecimal fulfilled) {
    }

    record ReceiveLine(@NotNull Long lineId, @NotNull @PositiveOrZero BigDecimal quantity) {
    }

    record ReceiveRequest(@NotNull LocalDate date, @Size(max = 60) String deliveryNote, @Positive BigDecimal exchangeRate,
                          @NotEmpty List<@Valid ReceiveLine> lines, Long warehouseId) {
    }

    record ReceiptRow(long id, String number, String date, long orderId, String orderNumber, String party, String deliveryNote,
                      BigDecimal value, String status, String bill) {
    }

    record DirectRequest(@NotNull Long partyId, @NotNull LocalDate date, @NotBlank String currencyCode,
                         @Positive BigDecimal exchangeRate, @Size(max = 60) String deliveryNote,
                         @NotEmpty @Size(max = 500) List<@Valid OrderLine> lines, Long warehouseId) {
    }

    record BillRequest(@NotNull LocalDate date, @Size(max = 60) String reference) {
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
    private final jakarta.persistence.EntityManager entities;

    PurchasingController(JdbcClient jdbc, StockService stock, JournalService journals, PostingService posting,
                         NumberingService numbering, ApprovalService approvals, TradeService trade, LogService logs,
                         jakarta.persistence.EntityManager entities) {
        this.jdbc = jdbc;
        this.stock = stock;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.approvals = approvals;
        this.trade = trade;
        this.logs = logs;
        this.entities = entities;
    }

    // ---- orders

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('AP.ORDER.VIEW','AP.GRN.VIEW')")
    public Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "baseCurrency", baseCurrency(),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "suppliers", jdbc.sql("""
                                select id, name, currency_code currencyCode from party where company_id = ? and tenant_id = ?
                                and kind = 'SUPPLIER' and active and not is_deleted order by name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "products", jdbc.sql("""
                                select id, concat(code, ' ', name) name, name description, purchase_price price, tax_code_id taxCodeId
                                from product where company_id = ? and tenant_id = ? and active and not is_deleted order by name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "taxes", jdbc.sql("""
                                select id, concat(code, ' ', name) name, rate from tax_code where company_id = ? and tenant_id = ?
                                and active order by code""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @GetMapping("/orders")
    @PreAuthorize("hasAuthority('AP.ORDER.VIEW')")
    public PageResult<OrderRow> orders(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<OrderRow> rows = jdbc.sql("""
                        select o.id, coalesce(o.order_number, concat('Draft ', o.id)) number, cast(o.order_date as char) date,
                               cast(o.expected_date as char) expected_date, p.name party, o.currency_code, o.total, o.status
                        from purchase_order o join party p on p.id = o.supplier_id
                        where o.company_id = :company and o.tenant_id = :tenant and not o.direct and (:branch is null or o.branch_id = :branch)
                        order by o.id desc limit 2000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(OrderRow.class).list();
        String status = params.getOrDefault("f_status", "");
        if (!status.isBlank()) {
            rows = rows.stream().filter(r -> r.status().equals(status)).toList();
        }
        return Listing.inMemory(rows, params, r -> r.number() + " " + r.party());
    }

    @GetMapping("/orders/{id}")
    @PreAuthorize("hasAuthority('AP.ORDER.VIEW')")
    public Map<String, Object> order(@PathVariable long id) {
        Order o = find(id);
        boolean open = o.status().equals("DRAFT") || o.status().equals("REJECTED");
        return Map.of("order", o, "lines", lines(id), "needsApproval", open && rule(o).isPresent());
    }

    @PostMapping("/orders")
    @PreAuthorize("hasAuthority('AP.ORDER.CREATE')")
    public Map<String, Long> create(@Valid @RequestBody OrderRequest r) {
        long branch = branch(), id = insert(branch, r, false);
        fill(id, r);
        number(id, branch, r.orderDate(), "SAVE");
        logs.audit("CREATE", TYPE, id, null, r);
        return Map.of("id", id);
    }

    @PutMapping("/orders/{id}")
    @PreAuthorize("hasAuthority('AP.ORDER.EDIT')")
    public void update(@PathVariable long id, @Valid @RequestBody OrderRequest r) {
        require(find(id), "DRAFT", "REJECTED");
        fill(id, r);
        status(id, "DRAFT");
        logs.audit("UPDATE", TYPE, id, null, r);
    }

    @DeleteMapping("/orders/{id}")
    @PreAuthorize("hasAuthority('AP.ORDER.DELETE')")
    public void delete(@PathVariable long id) {
        require(find(id), "DRAFT", "REJECTED");
        jdbc.sql("delete from purchase_order_line where order_id = ?").param(id).update();
        jdbc.sql("delete from purchase_order where id = ?").param(id).update();
        logs.audit("DELETE", TYPE, id, null, null);
    }

    @PostMapping("/orders/{id}/submit")
    @PreAuthorize("hasAuthority('AP.ORDER.SUBMIT')")
    public void submit(@PathVariable long id) {
        Order o = find(id);
        require(o, "DRAFT", "REJECTED");
        ApprovalRule rule = rule(o).orElseThrow(() -> ApiException.bad("No approval rule applies, so issue it directly"));
        approvals.submit(rule, id, o.branchId(), o.number() + " - " + o.party(), o.baseTotal());
        status(id, "SUBMITTED");
        logs.audit("SUBMIT", TYPE, id, null, null);
    }

    @PostMapping("/orders/{id}/withdraw")
    @PreAuthorize("hasAuthority('AP.ORDER.SUBMIT')")
    public void withdraw(@PathVariable long id) {
        require(find(id), "SUBMITTED", "APPROVED");
        approvals.cancel(TYPE, id);
        status(id, "DRAFT");
        logs.audit("WITHDRAW", TYPE, id, null, null);
    }

    @EventListener
    public void decided(ApprovalDecided event) {
        if (event.documentType().equals(TYPE)) {
            status(event.documentId(), event.approved() ? "APPROVED" : "REJECTED");
        }
    }

    /** Sends the order to the supplier: goods can now be received against it. */
    @PostMapping("/orders/{id}/issue")
    @PreAuthorize("hasAuthority('AP.ORDER.POST')")
    public void issue(@PathVariable long id) {
        Order o = find(id);
        require(o, "DRAFT", "APPROVED");
        if (o.status().equals("DRAFT") && rule(o).isPresent()) {
            throw ApiException.bad("This order needs approval before it can be issued");
        }
        number(id, o.branchId(), LocalDate.parse(o.orderDate()), "POST");
        status(id, "OPEN");
        logs.audit("POST", TYPE, id, null, null);
    }

    /** Cancels an order nothing has arrived on, or closes a part-received one so nothing more is expected. */
    @PostMapping("/orders/{id}/cancel")
    @PreAuthorize("hasAuthority('AP.ORDER.REVERSE')")
    public void cancel(@PathVariable long id) {
        Order o = find(id);
        require(o, "OPEN", "APPROVED", "PARTIAL");
        approvals.cancel(TYPE, id);
        status(id, o.status().equals("PARTIAL") ? "CLOSED" : "CANCELLED");
        logs.audit("REVERSE", TYPE, id, null, null);
    }

    // ---- goods received

    @PostMapping("/orders/{id}/receive")
    @PreAuthorize("hasAuthority('AP.GRN.CREATE')")
    public Map<String, Long> receive(@PathVariable long id, @Valid @RequestBody ReceiveRequest r) {
        RequestContext c = RequestContext.get();
        // Holding the order row stops two people receiving the same goods at once.
        jdbc.sql("select id from purchase_order where id = ? for update").param(id).query(Long.class).optional();
        Order o = find(id);
        require(o, "OPEN", "PARTIAL");
        long branch = branch();
        if (branch != o.branchId()) {
            throw ApiException.bad("Switch to the branch that raised the order to receive it");
        }
        String base = baseCurrency();
        BigDecimal rate = o.currencyCode().equals(base) ? BigDecimal.ONE
                : r.exchangeRate() != null ? r.exchangeRate() : o.exchangeRate();
        Map<Long, LineView> ordered = new HashMap<>();
        lines(id).forEach(l -> ordered.put(l.id(), l));
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "GOODS_RECEIPT"), branch, r.date());
        var key = new GeneratedKeyHolder();
        List<Object[]> received = new ArrayList<>();
        List<SystemLine> entries = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO, baseTotal = BigDecimal.ZERO, zero = BigDecimal.ZERO;
        String text = o.party() + " " + number;
        Set<Long> seen = new HashSet<>();
        for (ReceiveLine in : r.lines()) {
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
            BigDecimal net = in.quantity().multiply(line.unitPrice()).setScale(posting.decimals(o.currencyCode()), RoundingMode.HALF_UP);
            BigDecimal value = net.multiply(rate).setScale(posting.decimals(base), RoundingMode.HALF_UP);
            Long account = stock.tracked(line.productId()) ? posting.account("INVENTORY") : expenseAccount(line.productId());
            if (net.signum() > 0) {
                entries.add(new SystemLine(account, text, net, zero, value, zero));
            }
            received.add(new Object[]{line, in.quantity(), value});
            total = total.add(net);
            baseTotal = baseTotal.add(value);
        }
        if (received.isEmpty() || total.signum() <= 0) {
            throw ApiException.bad("Enter what arrived");
        }
        entries.add(new SystemLine(posting.account("GRNI"), text, zero, total, zero, baseTotal));
        Long journal = journals.postSystem("INV", branch, r.date(), o.currencyCode(), rate, text, number, entries).getId();
        entities.flush();
        jdbc.sql("""
                        insert into goods_receipt (tenant_id, company_id, branch_id, receipt_number, order_id, receipt_date, delivery_note,
                          exchange_rate, base_total, status, journal_id, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, id, r.date(), r.deliveryNote(), rate, baseTotal,
                        journal, c.actor()))
                .update(key);
        long receipt = key.getKey().longValue();
        var source = new StockService.Source("GOODS_RECEIPT", receipt, number, r.date(), r.warehouseId());
        for (Object[] row : received) {
            LineView line = (LineView) row[0];
            BigDecimal quantity = (BigDecimal) row[1], value = (BigDecimal) row[2];
            jdbc.sql("insert into goods_receipt_line (receipt_id, order_line_id, quantity, base_value) values (?, ?, ?, ?)")
                    .params(receipt, line.id(), quantity, value).update();
            jdbc.sql("update purchase_order_line set received = received + ? where id = ?").params(quantity, line.id()).update();
            if (stock.tracked(line.productId())) {
                stock.receive(branch, line.productId(), quantity, value, source);
            }
        }
        progress(id);
        logs.audit("CREATE", "GOODS_RECEIPT", receipt, null, r);
        return Map.of("id", receipt);
    }

    /** Goods that arrived without a purchase order. Not allowed where the approval rules ask for an order. */
    @PostMapping("/receipts")
    @PreAuthorize("hasAuthority('AP.GRN.CREATE')")
    public Map<String, Long> direct(@Valid @RequestBody DirectRequest d) {
        OrderRequest r = new OrderRequest(d.partyId(), d.date(), null, d.currencyCode(), d.exchangeRate(), null, d.lines());
        long branch = branch(), id = insert(branch, r, true);
        fill(id, r);
        if (rule(find(id)).isPresent()) {
            throw ApiException.bad("Purchases of this size need an approved purchase order");
        }
        status(id, "OPEN");
        return receive(id, new ReceiveRequest(d.date(), d.deliveryNote(), d.exchangeRate(),
                lines(id).stream().map(l -> new ReceiveLine(l.id(), l.quantity())).toList(), d.warehouseId()));
    }

    @GetMapping("/receipts/{id}")
    @PreAuthorize("hasAuthority('AP.GRN.VIEW')")
    public Map<String, Object> receiptSheet(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        var header = jdbc.sql("""
                        select g.receipt_number number, cast(g.receipt_date as char) date, p.name party, g.delivery_note reference,
                               if(o.direct, null, o.order_number) orderNumber, g.status
                        from goods_receipt g join purchase_order o on o.id = g.order_id join party p on p.id = o.supplier_id
                        where g.id = ? and g.company_id = ? and g.tenant_id = ?""")
                .params(id, c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst().orElseThrow(ApiException::notFound);
        return Map.of("header", header, "lines", jdbc.sql("""
                        select l.description, g.quantity from goods_receipt_line g join purchase_order_line l on l.id = g.order_line_id
                        where g.receipt_id = ? order by l.line_no""").param(id).query().listOfRows());
    }

    @GetMapping("/receipts")
    @PreAuthorize("hasAuthority('AP.GRN.VIEW')")
    public PageResult<ReceiptRow> receipts(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<ReceiptRow> rows = jdbc.sql("""
                        select g.id, g.receipt_number number, cast(g.receipt_date as char) date, o.id order_id,
                               if(o.direct, 'No order', coalesce(o.order_number, concat('Draft ', o.id))) order_number, p.name party, g.delivery_note,
                               g.base_total value, g.status,
                               (select coalesce(d.document_number, concat('Draft ', d.id)) from trade_document d
                                 where d.goods_receipt_id = g.id and not d.is_deleted and d.status <> 'CANCELLED' limit 1) bill
                        from goods_receipt g join purchase_order o on o.id = g.order_id join party p on p.id = o.supplier_id
                        where g.company_id = :company and g.tenant_id = :tenant and (:branch is null or g.branch_id = :branch)
                        order by g.id desc limit 2000""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(ReceiptRow.class).list();
        return Listing.inMemory(rows, params, r -> r.number() + " " + r.party() + " " + r.orderNumber());
    }

    /** Raises a draft bill for exactly what arrived; it goes through the normal approval and posting. */
    @PostMapping("/receipts/{id}/bill")
    @PreAuthorize("hasAuthority('AP.BILL.CREATE')")
    public Map<String, Long> bill(@PathVariable long id, @Valid @RequestBody BillRequest r) {
        Receipt receipt = receipt(id);
        Order o = find(receipt.orderId());
        Long grni = posting.account("GRNI");
        List<TradeService.Line> lines = jdbc.sql("""
                        select l.product_id, l.description, g.quantity, l.unit_price, l.tax_code_id
                        from goods_receipt_line g join purchase_order_line l on l.id = g.order_line_id
                        where g.receipt_id = ? order by l.line_no""")
                .param(id)
                .query((rs, i) -> new TradeService.Line(rs.getObject("product_id", Long.class), grni, rs.getString("description"),
                        rs.getBigDecimal("quantity"), rs.getBigDecimal("unit_price"), null, rs.getObject("tax_code_id", Long.class)))
                .list();
        var document = trade.create(Kind.BILL, new TradeService.Draft(o.partyId(), r.date(), null, o.currencyCode(),
                receipt.exchangeRate(), false, r.reference(), "Goods received " + receipt.number(), null, lines));
        document.setGoodsReceiptId(id);
        return Map.of("id", document.getId());
    }

    @PostMapping("/receipts/{id}/cancel")
    @PreAuthorize("hasAuthority('AP.GRN.REVERSE')")
    public void cancelReceipt(@PathVariable long id, @Valid @RequestBody OnDate body) {
        Receipt receipt = receipt(id);
        if (jdbc.sql("select exists(select 1 from trade_document where goods_receipt_id = ? and not is_deleted and status <> 'CANCELLED')")
                .param(id).query(Boolean.class).single()) {
            throw ApiException.bad("Delete or cancel its supplier bill first");
        }
        jdbc.sql("update goods_receipt set status = 'CANCELLED' where id = ?").param(id).update();
        stock.reverse("GOODS_RECEIPT", id, body.date());
        journals.reverseSystem(receipt.journalId(), body.date());
        jdbc.sql("""
                        update purchase_order_line l join goods_receipt_line g on g.order_line_id = l.id
                        set l.received = l.received - g.quantity where g.receipt_id = ?""")
                .param(id).update();
        progress(receipt.orderId());
        jdbc.sql("update purchase_order set status = 'CANCELLED' where id = ? and direct").param(receipt.orderId()).update();
        logs.audit("REVERSE", "GOODS_RECEIPT", id, null, null);
    }

    // ---- helpers

    private record Receipt(String number, long orderId, BigDecimal exchangeRate, long journalId) {
    }

    private Receipt receipt(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select receipt_number number, order_id, exchange_rate, journal_id from goods_receipt
                        where id = ? and company_id = ? and tenant_id = ? and branch_id = ? and status = 'POSTED' for update""")
                .params(id, c.companyId(), c.tenantId(), branch()).query(Receipt.class).optional()
                .orElseThrow(() -> ApiException.bad("Select the branch that received it. A cancelled receipt cannot be used"));
    }

    private void progress(long order) {
        jdbc.sql("""
                        update purchase_order set status = (select case when sum(received) = 0 then 'OPEN'
                          when sum(quantity - received) = 0 then 'RECEIVED' else 'PARTIAL' end
                          from purchase_order_line where order_id = ?) where id = ?""")
                .params(order, order).update();
    }

    private Order find(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select o.id, coalesce(o.order_number, concat('Draft ', o.id)) number, o.branch_id, o.supplier_id party_id, p.name party,
                               cast(o.order_date as char) order_date, cast(o.expected_date as char) expected_date, o.currency_code,
                               o.exchange_rate, o.notes, o.net_total, o.tax_total, o.total, o.base_total, o.status
                        from purchase_order o join party p on p.id = o.supplier_id
                        where o.id = :id and o.company_id = :company and o.tenant_id = :tenant and (:branch is null or o.branch_id = :branch)""")
                .param("id", id).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(Order.class).optional().orElseThrow(ApiException::notFound);
    }

    private List<LineView> lines(long order) {
        return jdbc.sql("""
                        select id, product_id, description, quantity, unit_price, tax_code_id, net, tax, received fulfilled
                        from purchase_order_line where order_id = ? order by line_no""")
                .param(order).query(LineView.class).list();
    }

    private long insert(long branch, OrderRequest r, boolean direct) {
        RequestContext c = RequestContext.get();
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into purchase_order (tenant_id, company_id, branch_id, supplier_id, order_date, currency_code, exchange_rate,
                          net_total, tax_total, total, base_total, status, direct, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, 0, 'DRAFT', ?, ?, utc_timestamp(6))""")
                .params(c.tenantId(), c.companyId(), branch, supplier(r.partyId()), r.orderDate(), r.currencyCode(), direct, c.actor())
                .update(key);
        return key.getKey().longValue();
    }

    private void fill(long id, OrderRequest r) {
        RequestContext c = RequestContext.get();
        String base = baseCurrency();
        int scale = posting.decimals(r.currencyCode());
        BigDecimal rate = r.currencyCode().equals(base) ? BigDecimal.ONE : r.exchangeRate() != null ? r.exchangeRate()
                : jdbc.sql("""
                                select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ?
                                and rate_date <= ? and not is_deleted order by rate_date desc limit 1""")
                        .params(c.companyId(), c.tenantId(), r.currencyCode(), r.orderDate()).query(BigDecimal.class).optional()
                        .orElseThrow(() -> ApiException.bad("No exchange rate for " + r.currencyCode() + " on " + r.orderDate()));
        jdbc.sql("delete from purchase_order_line where order_id = ?").param(id).update();
        BigDecimal net = BigDecimal.ZERO, tax = BigDecimal.ZERO;
        int no = 0;
        for (OrderLine in : r.lines()) {
            if (in.productId() != null && jdbc.sql("select count(*) from product where id = ? and company_id = ? and tenant_id = ?")
                    .params(in.productId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
                throw ApiException.bad("Unknown product");
            }
            BigDecimal percent = in.taxCodeId() == null ? BigDecimal.ZERO
                    : jdbc.sql("select rate from tax_code where id = ? and company_id = ? and tenant_id = ? and active")
                            .params(in.taxCodeId(), c.companyId(), c.tenantId()).query(BigDecimal.class).optional()
                            .orElseThrow(() -> ApiException.bad("Unknown or inactive tax code"));
            BigDecimal amount = in.quantity().multiply(in.unitPrice()).setScale(scale, RoundingMode.HALF_UP);
            BigDecimal lineTax = amount.multiply(percent).divide(HUNDRED, scale, RoundingMode.HALF_UP);
            jdbc.sql("""
                            insert into purchase_order_line (order_id, line_no, product_id, description, quantity, unit_price, tax_code_id, net, tax)
                            values (?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                    .params(Arrays.asList(id, ++no, in.productId(), in.description(), in.quantity(), in.unitPrice(), in.taxCodeId(), amount, lineTax))
                    .update();
            net = net.add(amount);
            tax = tax.add(lineTax);
        }
        BigDecimal total = net.add(tax);
        if (total.signum() <= 0 || total.precision() - total.scale() > 14) {
            throw ApiException.bad("The order total is out of range");
        }
        jdbc.sql("""
                        update purchase_order set supplier_id = ?, order_date = ?, expected_date = ?, currency_code = ?, exchange_rate = ?,
                          notes = ?, net_total = ?, tax_total = ?, total = ?, base_total = ? where id = ?""")
                .params(Arrays.asList(supplier(r.partyId()), r.orderDate(), r.expectedDate(), r.currencyCode(), rate, r.notes(),
                        net, tax, total, total.multiply(rate).setScale(posting.decimals(base), RoundingMode.HALF_UP), id))
                .update();
    }

    private long supplier(long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'SUPPLIER' and active")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose an active supplier");
        }
        return id;
    }

    private Long expenseAccount(Long product) {
        if (product != null) {
            Long own = jdbc.sql("select purchase_account_id from product where id = ? and tenant_id = ?")
                    .params(product, RequestContext.get().tenantId())
                    .query((rs, i) -> rs.getObject(1, Long.class)).list().stream().filter(Objects::nonNull).findFirst().orElse(null);
            if (own != null) {
                return own;
            }
        }
        return posting.account("PURCHASES");
    }

    private Optional<ApprovalRule> rule(Order o) {
        return approvals.ruleFor(TYPE, RequestContext.get().companyId(), o.branchId(), o.baseTotal());
    }

    private void number(long id, long branch, LocalDate date, String moment) {
        if (jdbc.sql("select order_number is null from purchase_order where id = ?").param(id).query(Boolean.class).single()) {
            NumberSequence sequence = numbering.sequence(RequestContext.get().companyId(), branch, TYPE);
            if (sequence.getAssignOn().equals(moment)) {
                jdbc.sql("update purchase_order set order_number = ? where id = ?")
                        .params(numbering.next(sequence, branch, date), id).update();
            }
        }
    }

    private void status(long id, String status) {
        jdbc.sql("update purchase_order set status = ? where id = ? and tenant_id = ?")
                .params(status, id, RequestContext.get().tenantId()).update();
    }

    private static void require(Order o, String... statuses) {
        if (!List.of(statuses).contains(o.status())) {
            throw ApiException.bad("Not possible while the order is " + o.status().toLowerCase(Locale.ROOT));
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
