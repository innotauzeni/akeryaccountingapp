package com.telaccount.accounting.inventory;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;

/**
 * Quantities and values held per branch, at weighted average cost. Every change is a movement.
 * Stock never goes below zero. Costs follow the order in which documents are posted.
 */
@Service
@Transactional(propagation = Propagation.MANDATORY)
public class StockService {
    private final JdbcClient jdbc;

    StockService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** What is being moved and why. */
    public record Source(String type, long id, String number, LocalDate date, Long warehouse) {
        public Source(String type, long id, String number, LocalDate date) {
            this(type, id, number, date, null);
        }
    }

    private record Balance(BigDecimal quantity, BigDecimal stockValue) {
    }

    private record Item(String name, boolean trackStock, BigDecimal purchasePrice) {
    }

    public boolean tracked(Long productId) {
        return productId != null && item(productId).trackStock();
    }

    /** Brings stock in. A null value means "at what it currently costs". Returns the value added. */
    public BigDecimal receive(long branch, long product, BigDecimal quantity, BigDecimal value, Source source) {
        Balance b = lock(branch, product);
        BigDecimal added = value != null ? value : money(unitCost(branch, product, b).multiply(quantity));
        write(branch, product, b, quantity, added, source, false);
        return added;
    }

    /** Takes stock out at average cost. Returns the value removed, as a positive amount. */
    public BigDecimal issue(long branch, long product, BigDecimal quantity, Source source) {
        Balance b = lock(branch, product);
        if (b.quantity().compareTo(quantity) < 0) {
            throw ApiException.bad("Only " + plain(b.quantity()) + " of " + item(product).name() + " in stock at this branch, "
                    + plain(quantity) + " needed");
        }
        BigDecimal there = held(branch, product, source.warehouse(), b);
        if (there.compareTo(quantity) < 0) {
            throw ApiException.bad("Only " + plain(there) + " of " + item(product).name() + " in the " + (source.warehouse() == null ? "main store" : "chosen warehouse")
                    + ", " + plain(quantity) + " needed. Move goods under Product > Warehouses, or choose another");
        }
        // The last units take whatever value is left, so rounding never strands cents.
        BigDecimal value = b.quantity().compareTo(quantity) == 0 ? b.stockValue()
                : money(b.stockValue().multiply(quantity).divide(b.quantity(), 8, RoundingMode.HALF_UP));
        write(branch, product, b, quantity.negate(), value.negate(), source, false);
        return value;
    }

    /** Undoes everything a document did, at the same values. */
    public void reverse(String sourceType, long sourceId, LocalDate date) {
        record Movement(long branchId, long productId, BigDecimal quantity, BigDecimal stockValue, String documentNumber, Long warehouseId) {
        }
        List<Movement> done = jdbc.sql("""
                        select branch_id, product_id, quantity, stock_value, document_number, warehouse_id from stock_movement
                        where source_type = ? and source_id = ? and tenant_id = ? and not reversal order by id desc""")
                .params(sourceType, sourceId, RequestContext.get().tenantId()).query(Movement.class).list();
        for (Movement m : done) {
            Balance b = lock(m.branchId(), m.productId());
            BigDecimal quantity = b.quantity().subtract(m.quantity()), value = b.stockValue().subtract(m.stockValue());
            if (quantity.signum() < 0 || value.signum() < 0 || (quantity.signum() == 0 && value.signum() != 0)) {
                throw ApiException.bad("Stock of " + item(m.productId()).name() + " from this document has since been used. "
                        + "Correct it with a return or an adjustment instead");
            }
            write(m.branchId(), m.productId(), b, m.quantity().negate(), m.stockValue().negate(),
                    new Source(sourceType, sourceId, m.documentNumber(), date, m.warehouseId()), true);
        }
    }

    private BigDecimal unitCost(long branch, long product, Balance b) {
        if (b.quantity().signum() > 0) {
            return b.stockValue().divide(b.quantity(), 8, RoundingMode.HALF_UP);
        }
        return jdbc.sql("""
                        select abs(stock_value / quantity) from stock_movement
                        where product_id = ? and branch_id = ? and tenant_id = ? and quantity <> 0 order by id desc limit 1""")
                .params(product, branch, RequestContext.get().tenantId()).query(BigDecimal.class).optional()
                .orElse(item(product).purchasePrice());
    }

    private Balance lock(long branch, long product) {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert ignore into stock_balance (branch_id, product_id, tenant_id, company_id) values (?, ?, ?, ?)")
                .params(branch, product, c.tenantId(), c.companyId()).update();
        return jdbc.sql("select quantity, stock_value from stock_balance where branch_id = ? and product_id = ? and tenant_id = ? for update")
                .params(branch, product, c.tenantId()).query(Balance.class).single();
    }

    private void write(long branch, long product, Balance before, BigDecimal quantity, BigDecimal value, Source s, boolean reversal) {
        RequestContext c = RequestContext.get();
        BigDecimal newQuantity = before.quantity().add(quantity), newValue = before.stockValue().add(value);
        jdbc.sql("update stock_balance set quantity = ?, stock_value = ? where branch_id = ? and product_id = ?")
                .params(newQuantity, newValue, branch, product).update();
        jdbc.sql("""
                        insert into stock_movement (tenant_id, company_id, branch_id, product_id, movement_date, source_type, source_id,
                          document_number, reversal, quantity, stock_value, balance_quantity, balance_value, created_by, created_at, warehouse_id)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6), ?)""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, product, s.date(), s.type(), s.id(), s.number(), reversal,
                        quantity, value, newQuantity, newValue, c.actor(), s.warehouse()))
                .update();
        if (s.warehouse() != null) {
            place(branch, product, s.warehouse(), quantity);
        }
    }

    /** What is in one warehouse, or in the main store when none is named. */
    private BigDecimal held(long branch, long product, Long warehouse, Balance b) {
        if (warehouse != null) {
            return jdbc.sql("select s.quantity from warehouse_stock s join warehouse w on w.id = s.warehouse_id "
                            + "where s.warehouse_id = ? and s.product_id = ? and w.branch_id = ?")
                    .params(warehouse, product, branch).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO);
        }
        return b.quantity().subtract(jdbc.sql("select coalesce(sum(s.quantity), 0) from warehouse_stock s join warehouse w on w.id = s.warehouse_id "
                + "where s.product_id = ? and w.branch_id = ?").params(product, branch).query(BigDecimal.class).single());
    }

    private void place(long branch, long product, long warehouse, BigDecimal quantity) {
        if (jdbc.sql("select count(*) from warehouse where id = ? and branch_id = ? and tenant_id = ?")
                .params(warehouse, branch, RequestContext.get().tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("That warehouse belongs to another branch");
        }
        jdbc.sql("insert into warehouse_stock (warehouse_id, product_id, quantity) values (?, ?, ?) on duplicate key update quantity = quantity + values(quantity)")
                .params(warehouse, product, quantity).update();
        if (jdbc.sql("select quantity from warehouse_stock where warehouse_id = ? and product_id = ?").params(warehouse, product)
                .query(BigDecimal.class).single().signum() < 0) {
            throw ApiException.bad(item(product).name() + " is no longer in that warehouse");
        }
    }

    private Item item(long product) {
        return jdbc.sql("select name, track_stock, purchase_price from product where id = ? and tenant_id = ?")
                .params(product, RequestContext.get().tenantId()).query(Item.class).optional()
                .orElseThrow(() -> ApiException.bad("Unknown product"));
    }

    private BigDecimal money(BigDecimal amount) {
        int scale = jdbc.sql("select c.decimal_places from company o join currency c on c.code = o.base_currency where o.id = ?")
                .param(RequestContext.get().companyId()).query(Integer.class).single();
        return amount.setScale(scale, RoundingMode.HALF_UP);
    }

    private static String plain(BigDecimal n) {
        return n.stripTrailingZeros().toPlainString();
    }
}
