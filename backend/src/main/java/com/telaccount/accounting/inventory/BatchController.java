package com.telaccount.accounting.inventory;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Batches of products that have batch tracking switched on: what is left of each, when it expires, and where it came from
 * and went. The trace follows a batch back to what was made from or bought for it, and forward to every customer it reached.
 */
@RestController
@RequestMapping("/api/batches")
@Transactional
class BatchController {
    record Edit(@NotBlank @Size(max = 60) String batchNumber, LocalDate expiryDate, @Size(max = 250) String notes, Map<Long, String> fields) {
    }

    private record Found(long id, long productId, long branchId, String number, String product, String branch, String sourceType, long sourceId) {
    }

    private static final int DEEPEST = 6;

    private final JdbcClient jdbc;
    private final LogService logs;
    private final ProductionFieldController fieldValues;

    BatchController(JdbcClient jdbc, LogService logs, ProductionFieldController fieldValues) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.fieldValues = fieldValues;
    }

    /** status: stock (default, with goods left), expired, soon (within 30 days) or all. */
    @GetMapping
    @PreAuthorize("hasAuthority('PRD.BATCH.VIEW')")
    Map<String, Object> list(@RequestParam(defaultValue = "stock") String status, @RequestParam(required = false) Long productId, @RequestParam(required = false) String search) {
        RequestContext c = RequestContext.get();
        String filter = switch (status) {
            case "expired" -> "and b.quantity > 0 and b.expiry_date < curdate()";
            case "soon" -> "and b.quantity > 0 and b.expiry_date between curdate() and date_add(curdate(), interval 30 day)";
            case "all" -> "";
            default -> "and b.quantity > 0";
        };
        var items = jdbc.sql("""
                        select b.id, b.product_id productId, p.code, p.name product, br.name branch, b.batch_number batchNumber, cast(b.expiry_date as char) expiry,
                          cast(b.received_date as char) received, b.quantity_in quantityIn, b.quantity, b.source_type sourceType, b.notes,
                          datediff(b.expiry_date, curdate()) daysLeft
                        from stock_batch b join product p on p.id = b.product_id join branch br on br.id = b.branch_id
                        where b.company_id = :company and b.tenant_id = :tenant and (:branch is null or b.branch_id = :branch)
                          and (:product is null or b.product_id = :product) and (:search is null or b.batch_number like :like or p.name like :like or p.code like :like) %s
                        order by b.expiry_date is null, b.expiry_date, b.received_date, b.id limit 1000""".formatted(filter))
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("product", productId)
                .param("search", search == null || search.isBlank() ? null : search.trim()).param("like", "%" + (search == null ? "" : search.trim().replace("%", "")) + "%")
                .query().listOfRows();
        // Goods that were in stock before batch tracking began belong to no batch
        var unbatched = jdbc.sql("""
                        select p.id productId, p.code, p.name product, br.name branch, sb.quantity - coalesce(sum(b.quantity), 0) unbatchedQuantity
                        from stock_balance sb join product p on p.id = sb.product_id join branch br on br.id = sb.branch_id
                          left join stock_batch b on b.product_id = sb.product_id and b.branch_id = sb.branch_id
                        where sb.tenant_id = :tenant and sb.company_id = :company and p.track_batches and (:branch is null or sb.branch_id = :branch)
                        group by sb.product_id, sb.branch_id, p.id, p.code, p.name, br.name, sb.quantity having unbatchedQuantity > 0.0001 order by p.name""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows();
        return Map.of("items", items, "unbatched", unbatched);
    }

    /** The number a batch goes by (for example the supplier's lot number), its expiry date and a note. */
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('PRD.BATCH.EDIT')")
    void edit(@PathVariable long id, @Valid @RequestBody Edit r) {
        Found b = find(id);
        try {
            jdbc.sql("update stock_batch set batch_number = ?, expiry_date = ?, notes = ? where id = ?")
                    .params(Arrays.asList(r.batchNumber().trim(), r.expiryDate(), r.notes(), id)).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("Another batch of " + b.product() + " at " + b.branch() + " already has that number");
        }
        if (r.fields() != null) {
            fieldValues.save("BATCH", id, r.fields());
        }
        logs.audit("UPDATE", "StockBatch", id, b.number(), r);
    }

    @GetMapping("/{id}/trace")
    @PreAuthorize("hasAuthority('PRD.BATCH.VIEW')")
    Map<String, Object> trace(@PathVariable long id) {
        Found b = find(id);
        List<Map<String, Object>> back = new ArrayList<>(), forward = new ArrayList<>();
        backward(id, 1, back, new HashSet<>());
        onward(id, 1, forward, new HashSet<>());
        var origin = jdbc.sql("select source_type type, document_number number, cast(movement_date as char) date from batch_movement where batch_id = ? and quantity > 0 order by id limit 1")
                .param(id).query().listOfRows().stream().findFirst().orElse(Map.of());
        List<String> customers = forward.stream().filter(x -> "SOLD".equals(x.get("kind")) && x.get("party") != null).map(x -> String.valueOf(x.get("party"))).distinct().sorted().toList();
        return Map.of("batch", Map.of("id", b.id(), "product", b.product(), "number", b.number(), "branch", b.branch()), "origin", origin,
                "madeFrom", back, "wentTo", forward, "customers", customers);
    }

    /** What a batch was made from: the batches used up by the production order that made it, and theirs in turn. */
    private void backward(long batch, int level, List<Map<String, Object>> rows, Set<Long> seen) {
        if (level > DEEPEST || !seen.add(batch)) {
            return;
        }
        Found b = find(batch);
        if (!b.sourceType().equals("PRODUCTION")) {
            return;
        }
        for (Map<String, Object> in : jdbc.sql("""
                        select sb.id, p.name product, sb.batch_number batchNumber, -sum(m.quantity) quantity, max(m.document_number) document
                        from batch_movement m join stock_batch sb on sb.id = m.batch_id join product p on p.id = sb.product_id
                        where m.source_type = 'PRODUCTION' and m.source_id = ? group by sb.id, p.name, sb.batch_number having sum(m.quantity) < 0""")
                .param(b.sourceId()).query().listOfRows()) {
            Map<String, Object> row = new LinkedHashMap<>(in);
            row.put("level", level);
            rows.add(row);
            backward(((Number) in.get("id")).longValue(), level + 1, rows, seen);
        }
    }

    /** Where a batch went: sold, transferred, used in production (and then where those products went), or adjusted. */
    private void onward(long batch, int level, List<Map<String, Object>> rows, Set<Long> seen) {
        if (level > DEEPEST || !seen.add(batch)) {
            return;
        }
        record Left(String type, long id, String number, String date, BigDecimal quantity) {
        }
        for (Left l : jdbc.sql("""
                        select source_type type, source_id id, max(document_number) number, cast(min(movement_date) as char) date, -sum(quantity) quantity
                        from batch_movement where batch_id = ? group by source_type, source_id having sum(quantity) < 0 order by min(id)""")
                .param(batch).query(Left.class).list()) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("level", level);
            row.put("document", l.number());
            row.put("date", l.date());
            row.put("quantity", l.quantity());
            switch (l.type()) {
                case "PRODUCTION" -> {
                    row.put("kind", "MADE_INTO");
                    rows.add(row);
                    for (Map<String, Object> out : jdbc.sql("select sb.id, p.name product, sb.batch_number batchNumber from stock_batch sb join product p on p.id = sb.product_id where sb.source_type = 'PRODUCTION' and sb.source_id = ?")
                            .param(l.id()).query().listOfRows()) {
                        Map<String, Object> made = new LinkedHashMap<>(out);
                        made.put("level", level);
                        made.put("kind", "PRODUCT");
                        made.put("document", l.number());
                        rows.add(made);
                        onward(((Number) out.get("id")).longValue(), level + 1, rows, seen);
                    }
                    continue;
                }
                case "STOCK_TRANSFER" -> {
                    row.put("kind", "TRANSFERRED");
                    rows.add(row);
                    for (Number dest : jdbc.sql("select distinct batch_id from batch_movement where source_type = 'STOCK_TRANSFER' and source_id = ? and batch_id <> ? and quantity > 0")
                            .params(l.id(), batch).query(Long.class).list()) {
                        row.put("party", jdbc.sql("select br.name from stock_batch sb join branch br on br.id = sb.branch_id where sb.id = ?").param(dest).query(String.class).single());
                        onward(dest.longValue(), level + 1, rows, seen);
                    }
                    continue;
                }
                case "SALES_INVOICE" -> {
                    row.put("kind", "SOLD");
                    row.put("party", jdbc.sql("select p.name from trade_document t join party p on p.id = t.party_id where t.id = ?").param(l.id()).query(String.class).optional().orElse(null));
                }
                case "DELIVERY_NOTE" -> {
                    row.put("kind", "SOLD");
                    row.put("party", jdbc.sql("select p.name from delivery_note d join sales_order o on o.id = d.order_id join party p on p.id = o.customer_id where d.id = ?")
                            .param(l.id()).query(String.class).optional().orElse(null));
                }
                case "PURCHASE_DEBIT" -> {
                    row.put("kind", "RETURNED");
                    row.put("party", jdbc.sql("select p.name from trade_document t join party p on p.id = t.party_id where t.id = ?").param(l.id()).query(String.class).optional().orElse(null));
                }
                default -> row.put("kind", "ADJUSTED");
            }
            rows.add(row);
        }
    }

    private Found find(long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select b.id, b.product_id productId, b.branch_id branchId, b.batch_number number, p.name product, br.name branch, b.source_type sourceType, b.source_id sourceId
                        from stock_batch b join product p on p.id = b.product_id join branch br on br.id = b.branch_id
                        where b.id = ? and b.company_id = ? and b.tenant_id = ? and (? is null or b.branch_id = ?)""")
                .params(id, c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query(Found.class).optional().orElseThrow(ApiException::notFound);
    }
}
