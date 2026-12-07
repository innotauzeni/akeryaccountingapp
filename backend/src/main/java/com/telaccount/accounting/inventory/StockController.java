package com.telaccount.accounting.inventory;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.PostingService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/** Stock on hand, adjustments, and transfers between branches. */
@RestController
@RequestMapping("/api/stock")
@Transactional
class StockController {
    record OnHand(long productId, String code, String name, String unit, BigDecimal quantity, BigDecimal value,
                  BigDecimal reorderLevel) {
    }

    record Movement(String date, String branch, String type, String number, boolean reversal, BigDecimal quantity,
                    BigDecimal value, BigDecimal balance) {
    }

    record Line(@NotNull Long productId, @NotNull @Digits(integer = 12, fraction = 4) BigDecimal quantity,
                @PositiveOrZero @Digits(integer = 12, fraction = 4) BigDecimal unitCost) {
    }

    record Request(@NotNull LocalDate date, Long toBranchId, @NotBlank @Size(max = 250) String reason, Boolean opening,
                   @NotEmpty @Size(max = 500) List<@Valid Line> lines) {
    }

    record Row(long id, String number, String date, String branch, String toBranch, String reason, BigDecimal value, String status) {
    }

    record OnDate(@NotNull LocalDate date) {
    }

    private final JdbcClient jdbc;
    private final StockService stock;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final LogService logs;

    StockController(JdbcClient jdbc, StockService stock, JournalService journals, PostingService posting,
                    NumberingService numbering, LogService logs) {
        this.jdbc = jdbc;
        this.stock = stock;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.logs = logs;
    }

    /** Branches and stocked products, for the forms. */
    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('INV.STOCK.VIEW','INV.ADJUST.VIEW','INV.TRANSFER.VIEW')")
    public Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "branches", jdbc.sql("select id, name from branch where company_id = ? and tenant_id = ? and not is_deleted order by name")
                        .params(c.companyId(), c.tenantId()).query().listOfRows(),
                "products", jdbc.sql("""
                                select id, concat(code, ' ', name) name from product
                                where company_id = ? and tenant_id = ? and track_stock and active and not is_deleted order by name""")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    @GetMapping
    @PreAuthorize("hasAuthority('INV.STOCK.VIEW')")
    public PageResult<OnHand> onHand(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<OnHand> rows = jdbc.sql("""
                        select p.id product_id, p.code, p.name, u.code unit, coalesce(sum(b.quantity), 0) quantity,
                               coalesce(sum(b.stock_value), 0) value, p.reorder_level
                        from product p
                        left join unit_of_measure u on u.id = p.unit_id
                        left join stock_balance b on b.product_id = p.id and (:branch is null or b.branch_id = :branch)
                        where p.company_id = :company and p.tenant_id = :tenant and p.track_stock and not p.is_deleted
                        group by p.id, p.code, p.name, u.code, p.reorder_level order by p.name""")
                .param("branch", c.branchId()).param("company", c.companyId()).param("tenant", c.tenantId())
                .query(OnHand.class).list();
        if ("true".equals(params.get("f_low"))) {
            rows = rows.stream().filter(r -> r.reorderLevel() != null && r.quantity().compareTo(r.reorderLevel()) <= 0).toList();
        }
        return Listing.inMemory(rows, params, r -> r.code() + " " + r.name());
    }

    @GetMapping("/{productId}/movements")
    @PreAuthorize("hasAuthority('INV.STOCK.VIEW')")
    public List<Movement> movements(@PathVariable long productId) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select cast(m.movement_date as char) date, b.name branch, m.source_type type, m.document_number number,
                               m.reversal, m.quantity, m.stock_value value, m.balance_quantity balance
                        from stock_movement m join branch b on b.id = m.branch_id
                        where m.product_id = :product and m.company_id = :company and m.tenant_id = :tenant
                          and (:branch is null or m.branch_id = :branch)
                        order by m.id desc limit 200""")
                .param("product", productId).param("company", c.companyId()).param("tenant", c.tenantId())
                .param("branch", c.branchId()).query(Movement.class).list();
    }

    @GetMapping("/adjustments")
    @PreAuthorize("hasAuthority('INV.ADJUST.VIEW')")
    public PageResult<Row> adjustments(@RequestParam Map<String, String> params) {
        return list("ADJUST", params);
    }

    @GetMapping("/transfers")
    @PreAuthorize("hasAuthority('INV.TRANSFER.VIEW')")
    public PageResult<Row> transfers(@RequestParam Map<String, String> params) {
        return list("TRANSFER", params);
    }

    @PostMapping("/adjustments")
    @PreAuthorize("hasAuthority('INV.ADJUST.CREATE')")
    public void adjust(@Valid @RequestBody Request r) {
        long branch = branch();
        boolean opening = Boolean.TRUE.equals(r.opening());
        String number = number(branch, "STOCK_ADJUST", r.date());
        long id = insert("ADJUST", branch, number, r, null, opening);
        var source = new StockService.Source("STOCK_ADJUST", id, number, r.date());
        BigDecimal net = BigDecimal.ZERO;
        for (Line line : r.lines()) {
            requireStocked(line.productId());
            if (line.quantity().signum() == 0) {
                throw ApiException.bad("A quantity cannot be zero");
            }
            if (line.quantity().signum() > 0) {
                BigDecimal value = line.unitCost() == null ? null
                        : line.unitCost().multiply(line.quantity()).setScale(baseScale(), RoundingMode.HALF_UP);
                net = net.add(stock.receive(branch, line.productId(), line.quantity(), value, source));
            } else {
                net = net.subtract(stock.issue(branch, line.productId(), line.quantity().negate(), source));
            }
        }
        String other = opening ? "OPENING_BALANCE" : "STOCK_ADJUSTMENT";
        Long journal = journal(branch, r.date(), number + " " + r.reason(), number,
                net.signum() >= 0 ? "INVENTORY" : other, net.signum() >= 0 ? other : "INVENTORY", net.abs());
        jdbc.sql("update stock_document set base_total = ?, journal_id = ? where id = ?").params(Arrays.asList(net, journal, id)).update();
        logs.audit("CREATE", "STOCK_ADJUST", id, null, r);
    }

    @PostMapping("/transfers")
    @PreAuthorize("hasAuthority('INV.TRANSFER.CREATE')")
    public void transfer(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        long from = branch();
        if (r.toBranchId() == null || r.toBranchId() == from
                || jdbc.sql("select count(*) from branch where id = ? and company_id = ? and tenant_id = ? and not is_deleted")
                .params(r.toBranchId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose another branch to send the stock to");
        }
        String number = number(from, "STOCK_TRANSFER", r.date());
        long id = insert("TRANSFER", from, number, r, r.toBranchId(), false);
        var source = new StockService.Source("STOCK_TRANSFER", id, number, r.date());
        BigDecimal total = BigDecimal.ZERO;
        for (Line line : r.lines()) {
            requireStocked(line.productId());
            if (line.quantity().signum() <= 0) {
                throw ApiException.bad("Quantities to transfer must be above zero");
            }
            BigDecimal value = stock.issue(from, line.productId(), line.quantity(), source);
            stock.receive(r.toBranchId(), line.productId(), line.quantity(), value, source);
            total = total.add(value);
        }
        // Each branch gets its own journal, meeting in the in-transit account.
        Long out = journal(from, r.date(), number + " " + r.reason(), number, "STOCK_TRANSFER", "INVENTORY", total);
        Long in = journal(r.toBranchId(), r.date(), number + " " + r.reason(), number, "INVENTORY", "STOCK_TRANSFER", total);
        jdbc.sql("update stock_document set base_total = ?, journal_id = ?, to_journal_id = ? where id = ?")
                .params(Arrays.asList(total, out, in, id)).update();
        logs.audit("CREATE", "STOCK_TRANSFER", id, null, r);
    }

    @PostMapping("/adjustments/{id}/cancel")
    @PreAuthorize("hasAuthority('INV.ADJUST.REVERSE')")
    public void cancelAdjustment(@PathVariable long id, @Valid @RequestBody OnDate body) {
        cancel("ADJUST", id, body.date());
    }

    @PostMapping("/transfers/{id}/cancel")
    @PreAuthorize("hasAuthority('INV.TRANSFER.REVERSE')")
    public void cancelTransfer(@PathVariable long id, @Valid @RequestBody OnDate body) {
        cancel("TRANSFER", id, body.date());
    }

    private void cancel(String kind, long id, LocalDate date) {
        RequestContext c = RequestContext.get();
        record Document(Long journalId, Long toJournalId) {
        }
        // Marking it first means a second request finds nothing to cancel.
        if (jdbc.sql("""
                        update stock_document set status = 'CANCELLED'
                        where id = ? and kind = ? and company_id = ? and tenant_id = ? and branch_id = ? and status = 'POSTED'""")
                .params(id, kind, c.companyId(), c.tenantId(), branch()).update() == 0) {
            throw ApiException.bad("Select the branch that raised it. Only a posted document can be cancelled");
        }
        Document d = jdbc.sql("select journal_id, to_journal_id from stock_document where id = ?").param(id).query(Document.class).single();
        stock.reverse(kind.equals("ADJUST") ? "STOCK_ADJUST" : "STOCK_TRANSFER", id, date);
        for (Long journal : Arrays.asList(d.journalId(), d.toJournalId())) {
            if (journal != null) {
                journals.reverseSystem(journal, date);
            }
        }
        logs.audit("REVERSE", "STOCK_" + kind, id, null, null);
    }

    private PageResult<Row> list(String kind, Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<Row> rows = jdbc.sql("""
                        select d.id, d.document_number number, cast(d.document_date as char) date, b.name branch, t.name to_branch,
                               d.reason, d.base_total value, d.status
                        from stock_document d join branch b on b.id = d.branch_id left join branch t on t.id = d.to_branch_id
                        where d.kind = :kind and d.company_id = :company and d.tenant_id = :tenant
                          and (:branch is null or d.branch_id = :branch or d.to_branch_id = :branch)
                        order by d.id desc limit 2000""")
                .param("kind", kind).param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId())
                .query(Row.class).list();
        return Listing.inMemory(rows, params, r -> r.number() + " " + r.reason() + " " + r.branch());
    }

    private long insert(String kind, long branch, String number, Request r, Long toBranch, boolean opening) {
        RequestContext c = RequestContext.get();
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into stock_document (tenant_id, company_id, branch_id, kind, document_number, document_date, to_branch_id,
                          reason, opening, status, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, kind, number, r.date(), toBranch, r.reason(), opening, c.actor()))
                .update(key);
        return key.getKey().longValue();
    }

    private Long journal(long branch, LocalDate date, String text, String reference, String debit, String credit, BigDecimal value) {
        if (value.signum() == 0) {
            return null;
        }
        BigDecimal zero = BigDecimal.ZERO;
        String currency = jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single();
        String line = text.length() > 250 ? text.substring(0, 250) : text;
        return journals.postSystem("INV", branch, date, currency, BigDecimal.ONE, line, reference, List.of(
                new SystemLine(posting.account(debit), line, value, zero, value, zero),
                new SystemLine(posting.account(credit), line, zero, value, zero, value))).getId();
    }

    private String number(long branch, String type, LocalDate date) {
        return numbering.next(numbering.sequence(RequestContext.get().companyId(), branch, type), branch, date);
    }

    private int baseScale() {
        return posting.decimals(jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single());
    }

    private void requireStocked(long product) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from product where id = ? and company_id = ? and tenant_id = ? and track_stock and not is_deleted")
                .params(product, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose products that have stock tracking on");
        }
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
