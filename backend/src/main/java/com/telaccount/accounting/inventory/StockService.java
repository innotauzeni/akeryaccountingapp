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
    private final com.telaccount.accounting.settings.SettingService settings;

    StockService(JdbcClient jdbc, com.telaccount.accounting.settings.SettingService settings) {
        this.jdbc = jdbc;
        this.settings = settings;
    }

    /** Whether this company keeps stock back for confirmed customer orders. */
    public boolean reserving() {
        RequestContext c = RequestContext.get();
        return "true".equals(settings.effective(c.companyId(), c.branchId()).get("inventory.reserveForOrders"));
    }

    /** What confirmed sales orders at a branch still have to deliver of a product, leaving one order out if asked. */
    public BigDecimal reserved(long branch, long product, Long exceptOrder) {
        BigDecimal r = jdbc.sql("""
                        select coalesce(sum(l.quantity - l.delivered), 0) from sales_order_line l join sales_order o on o.id = l.order_id
                        where o.branch_id = ? and l.product_id = ? and o.tenant_id = ? and o.kind = 'ORDER' and o.status in ('OPEN', 'PARTIAL')
                          and l.quantity > l.delivered and (? is null or o.id <> ?)""")
                .params(branch, product, RequestContext.get().tenantId(), exceptOrder, exceptOrder).query(BigDecimal.class).single();
        return r;
    }

    /** Refuses a movement that would eat into goods promised to other customers. Adjustments (damage, theft, counts) are never refused. */
    private void keepReserved(long branch, long product, BigDecimal onHand, BigDecimal quantity, Source source) {
        if (source.type().equals("STOCK_ADJUST") || !reserving()) {
            return;
        }
        Long own = source.type().equals("DELIVERY_NOTE")
                ? jdbc.sql("select order_id from delivery_note where id = ?").param(source.id()).query(Long.class).list().stream().findFirst().orElse(null) : null;
        BigDecimal held = reserved(branch, product, own);
        if (onHand.subtract(held).compareTo(quantity) < 0) {
            throw ApiException.bad("Only " + plain(onHand.subtract(held).max(BigDecimal.ZERO)) + " of " + item(product).name() + " is free at this branch: "
                    + plain(held) + " are kept back for confirmed customer orders, " + plain(quantity) + " needed");
        }
    }

    /** What is being moved and why. */
    public record Source(String type, long id, String number, LocalDate date, Long warehouse) {
        public Source(String type, long id, String number, LocalDate date) {
            this(type, id, number, date, null);
        }
    }

    private record Balance(BigDecimal quantity, BigDecimal stockValue) {
    }

    private record Item(String name, boolean trackStock, BigDecimal purchasePrice, boolean trackBatches) {
    }

    /** A named batch (lot) the goods belong to. Without one, a batch is named after the document that brought the goods in. */
    public record Lot(String number, LocalDate expiry) {
    }

    public boolean tracked(Long productId) {
        return productId != null && item(productId).trackStock();
    }

    /** Brings stock in. A null value means "at what it currently costs". Returns the value added. */
    public BigDecimal receive(long branch, long product, BigDecimal quantity, BigDecimal value, Source source) {
        return receive(branch, product, quantity, value, source, null);
    }

    public BigDecimal receive(long branch, long product, BigDecimal quantity, BigDecimal value, Source source, Lot lot) {
        Balance b = lock(branch, product);
        BigDecimal added = value != null ? value : money(unitCost(branch, product, b).multiply(quantity));
        boolean layered = fifo();
        if (layered) {
            syncLayers(branch, product, b);
        }
        write(branch, product, b, quantity, added, source, false);
        if (layered && quantity.signum() > 0) {
            jdbc.sql("""
                            insert into stock_layer (tenant_id, company_id, branch_id, product_id, received_on, source_type, source_id, quantity_in, quantity_left,
                              value_in, value_left, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                    .params(Arrays.asList(RequestContext.get().tenantId(), RequestContext.get().companyId(), branch, product, source.date(), source.type(),
                            source.id(), quantity, quantity, added, added)).update();
        }
        if (quantity.signum() > 0 && item(product).trackBatches()) {
            batchIn(branch, product, quantity, source, lot);
        }
        return added;
    }

    /** Takes stock out at average cost, or at the cost of the oldest stock first when the company costs that way. Returns the value removed, as a positive amount. */
    public BigDecimal issue(long branch, long product, BigDecimal quantity, Source source) {
        Balance b = lock(branch, product);
        if (b.quantity().compareTo(quantity) < 0) {
            throw ApiException.bad("Only " + plain(b.quantity()) + " of " + item(product).name() + " in stock at this branch, "
                    + plain(quantity) + " needed");
        }
        keepReserved(branch, product, b.quantity(), quantity, source);
        BigDecimal there = held(branch, product, source.warehouse(), b);
        if (there.compareTo(quantity) < 0) {
            throw ApiException.bad("Only " + plain(there) + " of " + item(product).name() + " in the " + (source.warehouse() == null ? "main store" : "chosen warehouse")
                    + ", " + plain(quantity) + " needed. Move goods under Product > Warehouses, or choose another");
        }
        BigDecimal value;
        if (fifo()) {
            // the oldest stock goes first, at what it cost
            syncLayers(branch, product, b);
            value = consume(branch, product, quantity, source);
        } else {
            // The last units take whatever value is left, so rounding never strands cents.
            value = b.quantity().compareTo(quantity) == 0 ? b.stockValue()
                    : money(b.stockValue().multiply(quantity).divide(b.quantity(), 8, RoundingMode.HALF_UP));
        }
        write(branch, product, b, quantity.negate(), value.negate(), source, false);
        if (item(product).trackBatches()) {
            batchOut(branch, product, quantity, source);
        }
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
        boolean layered = fifo();
        for (Movement m : done) {
            Balance b = lock(m.branchId(), m.productId());
            BigDecimal quantity = b.quantity().subtract(m.quantity()), value = b.stockValue().subtract(m.stockValue());
            if (quantity.signum() < 0 || value.signum() < 0 || (quantity.signum() == 0 && value.signum() != 0)) {
                throw ApiException.bad("Stock of " + item(m.productId()).name() + " from this document has since been used. "
                        + "Correct it with a return or an adjustment instead");
            }
            if (layered) {
                putBack(sourceType, sourceId, m.branchId(), m.productId(), m.quantity());
            }
            write(m.branchId(), m.productId(), b, m.quantity().negate(), m.stockValue().negate(),
                    new Source(sourceType, sourceId, m.documentNumber(), date, m.warehouseId()), true);
        }
        reverseBatches(sourceType, sourceId, date);
    }

    // ---- first in, first out: only for companies that cost stock that way

    /** Whether this company costs stock first in, first out. */
    public boolean fifo() {
        RequestContext c = RequestContext.get();
        return "FIFO".equals(settings.effective(c.companyId(), c.branchId()).get("inventory.costMethod"));
    }

    /**
     * Layers are the receipts still on the shelf, oldest first. If they no longer add up to the balance (the company has just
     * switched method, or stock was valued without moving), they are rebuilt as one layer at the average cost.
     */
    private void syncLayers(long branch, long product, Balance b) {
        var sums = jdbc.sql("select coalesce(sum(quantity_left), 0), coalesce(sum(value_left), 0) from stock_layer where branch_id = ? and product_id = ? and tenant_id = ?")
                .params(branch, product, RequestContext.get().tenantId()).query((rs, i) -> new BigDecimal[]{rs.getBigDecimal(1), rs.getBigDecimal(2)}).single();
        if (sums[0].compareTo(b.quantity()) == 0 && sums[1].compareTo(b.stockValue()) == 0) {
            return;
        }
        jdbc.sql("delete from stock_layer where branch_id = ? and product_id = ? and tenant_id = ?").params(branch, product, RequestContext.get().tenantId()).update();
        if (b.quantity().signum() > 0) {
            RequestContext c = RequestContext.get();
            jdbc.sql("""
                            insert into stock_layer (tenant_id, company_id, branch_id, product_id, received_on, source_type, source_id, quantity_in, quantity_left,
                              value_in, value_left, created_at) values (?, ?, ?, ?, '2000-01-01', 'CARRIED', 0, ?, ?, ?, ?, utc_timestamp(6))""")
                    .params(c.tenantId(), c.companyId(), branch, product, b.quantity(), b.quantity(), b.stockValue(), b.stockValue()).update();
        }
    }

    /** Takes the quantity from the oldest layers, remembering which, and returns what it cost. */
    private BigDecimal consume(long branch, long product, BigDecimal quantity, Source source) {
        record Layer(long id, BigDecimal remaining, BigDecimal worth) {
        }
        List<Layer> layers = jdbc.sql("""
                        select id, quantity_left remaining, value_left worth from stock_layer where branch_id = ? and product_id = ? and tenant_id = ? and quantity_left > 0
                        order by received_on, id for update""").params(branch, product, RequestContext.get().tenantId()).query(Layer.class).list();
        BigDecimal need = quantity, total = BigDecimal.ZERO;
        for (Layer l : layers) {
            if (need.signum() <= 0) {
                break;
            }
            BigDecimal take = need.min(l.remaining());
            BigDecimal cost = take.compareTo(l.remaining()) == 0 ? l.worth() : money(l.worth().multiply(take).divide(l.remaining(), 8, RoundingMode.HALF_UP));
            jdbc.sql("update stock_layer set quantity_left = quantity_left - ?, value_left = value_left - ? where id = ?").params(take, cost, l.id()).update();
            jdbc.sql("insert into stock_layer_use (tenant_id, source_type, source_id, layer_id, quantity, value) values (?, ?, ?, ?, ?, ?)")
                    .params(RequestContext.get().tenantId(), source.type(), source.id(), l.id(), take, cost).update();
            total = total.add(cost);
            need = need.subtract(take);
        }
        return total;
    }

    /** Cancelling a document: stock it took returns to the layers it came from; a layer it created goes, if none of it has been used. */
    private void putBack(String sourceType, long sourceId, long branch, long product, BigDecimal movementQuantity) {
        if (movementQuantity.signum() > 0) {
            var layer = jdbc.sql("select id, quantity_in, quantity_left from stock_layer where source_type = ? and source_id = ? and branch_id = ? and product_id = ?")
                    .params(sourceType, sourceId, branch, product).query((rs, i) -> new BigDecimal[]{BigDecimal.valueOf(rs.getLong(1)), rs.getBigDecimal(2), rs.getBigDecimal(3)}).list();
            for (BigDecimal[] l : layer) {
                if (l[1].compareTo(l[2]) != 0) {
                    throw ApiException.bad("Stock of " + item(product).name() + " from this document has since been used. Correct it with a return or an adjustment instead");
                }
                jdbc.sql("delete from stock_layer where id = ?").param(l[0].longValue()).update();
            }
            return;
        }
        record Use(long id, long layerId, BigDecimal quantity, BigDecimal value) {
        }
        for (Use u : jdbc.sql("""
                        select u.id, u.layer_id, u.quantity, u.value from stock_layer_use u join stock_layer l on l.id = u.layer_id
                        where u.source_type = ? and u.source_id = ? and l.branch_id = ? and l.product_id = ? and u.tenant_id = ?""")
                .params(sourceType, sourceId, branch, product, RequestContext.get().tenantId()).query(Use.class).list()) {
            jdbc.sql("update stock_layer set quantity_left = quantity_left + ?, value_left = value_left + ? where id = ?").params(u.quantity(), u.value(), u.layerId()).update();
            jdbc.sql("delete from stock_layer_use where id = ?").param(u.id()).update();
        }
    }

    // ---- batches: only for products that have batch tracking switched on

    private record Piece(long batchId, BigDecimal quantity) {
    }

    /** Puts goods into a batch, creating it if needed. A transfer keeps the batches the goods left in. */
    private void batchIn(long branch, long product, BigDecimal quantity, Source s, Lot lot) {
        BigDecimal left = quantity;
        if (lot == null && s.type().equals("STOCK_TRANSFER")) {
            record Sent(String number, LocalDate expiry, BigDecimal quantity) {
            }
            for (Sent sent : jdbc.sql("""
                            select b.batch_number number, b.expiry_date expiry, -sum(m.quantity) quantity from batch_movement m join stock_batch b on b.id = m.batch_id
                            where m.source_type = ? and m.source_id = ? and b.product_id = ? and m.quantity < 0 and not m.reversal
                            group by b.batch_number, b.expiry_date order by min(m.id)""")
                    .params(s.type(), s.id(), product).query(Sent.class).list()) {
                BigDecimal take = left.min(sent.quantity());
                if (take.signum() > 0) {
                    addToBatch(branch, product, take, s, new Lot(sent.number(), sent.expiry()));
                    left = left.subtract(take);
                }
            }
        }
        if (left.signum() > 0) {
            addToBatch(branch, product, left, s, lot);
        }
    }

    private void addToBatch(long branch, long product, BigDecimal quantity, Source s, Lot lot) {
        RequestContext c = RequestContext.get();
        String number = lot == null || lot.number() == null || lot.number().isBlank() ? s.number() : lot.number();
        jdbc.sql("""
                        insert into stock_batch (tenant_id, company_id, branch_id, product_id, batch_number, expiry_date, received_date, quantity_in, quantity,
                          source_type, source_id, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))
                        on duplicate key update quantity = quantity + values(quantity), quantity_in = quantity_in + values(quantity_in),
                          expiry_date = coalesce(expiry_date, values(expiry_date))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, product, number, lot == null ? null : lot.expiry(), s.date(), quantity, quantity, s.type(), s.id()))
                .update();
        long id = jdbc.sql("select id from stock_batch where tenant_id = ? and branch_id = ? and product_id = ? and batch_number = ?")
                .params(c.tenantId(), branch, product, number).query(Long.class).single();
        batchMove(id, s, quantity, false);
    }

    /** Takes goods from the batches that expire first, then the oldest. Goods held before tracking began belong to no batch. */
    private void batchOut(long branch, long product, BigDecimal quantity, Source s) {
        BigDecimal left = quantity;
        for (Piece p : jdbc.sql("""
                        select id batchId, quantity from stock_batch where tenant_id = ? and branch_id = ? and product_id = ? and quantity > 0
                        order by expiry_date is null, expiry_date, received_date, id for update""")
                .params(RequestContext.get().tenantId(), branch, product).query(Piece.class).list()) {
            if (left.signum() <= 0) {
                break;
            }
            BigDecimal take = left.min(p.quantity());
            jdbc.sql("update stock_batch set quantity = quantity - ? where id = ?").params(take, p.batchId()).update();
            batchMove(p.batchId(), s, take.negate(), false);
            left = left.subtract(take);
        }
    }

    private void reverseBatches(String type, long id, LocalDate date) {
        record Done(long batchId, BigDecimal quantity, String number) {
        }
        for (Done d : jdbc.sql("""
                        select batch_id batchId, sum(quantity) quantity, max(document_number) number from batch_movement
                        where source_type = ? and source_id = ? and not reversal group by batch_id""")
                .params(type, id).query(Done.class).list()) {
            if (jdbc.sql("select quantity from stock_batch where id = ? for update").param(d.batchId()).query(BigDecimal.class).single().subtract(d.quantity()).signum() < 0) {
                throw ApiException.bad("Goods of a batch from this document have since been used. Correct it with a return or an adjustment instead");
            }
            jdbc.sql("update stock_batch set quantity = quantity - ? where id = ?").params(d.quantity(), d.batchId()).update();
            batchMove(d.batchId(), new Source(type, id, d.number(), date), d.quantity().negate(), true);
        }
    }

    private void batchMove(long batch, Source s, BigDecimal quantity, boolean reversal) {
        jdbc.sql("insert into batch_movement (batch_id, source_type, source_id, document_number, movement_date, quantity, reversal) values (?, ?, ?, ?, ?, ?, ?)")
                .params(batch, s.type(), s.id(), s.number(), s.date(), quantity, reversal).update();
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
        return jdbc.sql("select name, track_stock, purchase_price, track_batches from product where id = ? and tenant_id = ?")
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
