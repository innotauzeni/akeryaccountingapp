package com.telaccount.accounting.inventory;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.*;

/**
 * Where a branch keeps its goods. Moving between warehouses changes neither quantity nor value of the branch, so nothing
 * is posted. Whatever is not recorded in a warehouse is in the main store, which is where receipts and sales happen.
 */
@RestController
@RequestMapping("/api/warehouses")
@Transactional
class WarehouseController {
    record Save(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 100) String name, Boolean active) {
    }

    /** A null warehouse is the main store. */
    record Move(@NotNull Long productId, Long fromId, Long toId, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal quantity,
                @Size(max = 200) String note, @Size(max = 40) String bin) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;

    WarehouseController(JdbcClient jdbc, LogService logs) {
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('PRD.WAREHOUSE.VIEW')")
    Map<String, Object> all() {
        RequestContext c = RequestContext.get();
        long branch = branch();
        return Map.of(
                "warehouses", jdbc.sql("select id, code, name, active from warehouse where branch_id = ? and tenant_id = ? order by code")
                        .params(branch, c.tenantId()).query().listOfRows(),
                "stock", jdbc.sql("""
                                select p.id productId, p.code, p.name, coalesce(b.quantity, 0) total,
                                  coalesce(b.quantity, 0) - coalesce((select sum(s.quantity) from warehouse_stock s join warehouse w on w.id = s.warehouse_id
                                    where s.product_id = p.id and w.branch_id = :branch), 0) main
                                from product p left join stock_balance b on b.product_id = p.id and b.branch_id = :branch
                                where p.company_id = :company and p.tenant_id = :tenant and p.track_stock and not p.is_deleted order by p.name limit 3000""")
                        .param("branch", branch).param("company", c.companyId()).param("tenant", c.tenantId()).query().listOfRows(),
                "places", jdbc.sql("""
                                select s.warehouse_id warehouseId, s.product_id productId, s.quantity, s.bin from warehouse_stock s
                                join warehouse w on w.id = s.warehouse_id where w.branch_id = ? and w.tenant_id = ?""")
                        .params(branch, c.tenantId()).query().listOfRows(),
                "moves", jdbc.sql("""
                                select cast(m.created_at as char) at, p.name product, coalesce(f.name, 'Main store') fromName, coalesce(t.name, 'Main store') toName,
                                  m.quantity, m.note, m.created_by createdBy
                                from warehouse_move m join product p on p.id = m.product_id left join warehouse f on f.id = m.from_warehouse_id
                                  left join warehouse t on t.id = m.to_warehouse_id
                                where m.branch_id = ? and m.tenant_id = ? order by m.id desc limit 100""")
                        .params(branch, c.tenantId()).query().listOfRows());
    }

    /** For the places documents are recorded, so open to anyone signed in. */
    @GetMapping("/choices")
    List<Map<String, Object>> choices() {
        RequestContext c = RequestContext.get();
        return c.branchId() == null ? List.of()
                : jdbc.sql("select id, name from warehouse where branch_id = ? and tenant_id = ? and active order by name")
                .params(c.branchId(), c.tenantId()).query().listOfRows();
    }

    @PostMapping
    @PreAuthorize("hasAuthority('PRD.WAREHOUSE.CREATE')")
    void create(@Valid @RequestBody Save r) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into warehouse (tenant_id, company_id, branch_id, code, name) values (?, ?, ?, ?, ?)")
                    .params(c.tenantId(), c.companyId(), branch(), r.code().trim(), r.name().trim()).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("This branch already has a warehouse with that code");
        }
        logs.audit("CREATE", "Warehouse", r.code(), null, r);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('PRD.WAREHOUSE.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody Save r) {
        own(id);
        boolean active = !Boolean.FALSE.equals(r.active());
        if (!active && jdbc.sql("select count(*) from warehouse_stock where warehouse_id = ? and quantity <> 0").param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("Move its goods out before switching it off");
        }
        jdbc.sql("update warehouse set code = ?, name = ?, active = ? where id = ?").params(r.code().trim(), r.name().trim(), active, id).update();
        logs.audit("UPDATE", "Warehouse", id, null, r);
    }

    @PostMapping("/move")
    @PreAuthorize("hasAuthority('PRD.WAREHOUSE.EDIT')")
    void move(@Valid @RequestBody Move r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        if (Objects.equals(r.fromId(), r.toId())) {
            throw ApiException.bad("Choose two different places");
        }
        if (r.fromId() != null) {
            own(r.fromId());
        }
        if (r.toId() != null) {
            own(r.toId());
        }
        // Holding the branch balance makes moves of one product wait for each other and for sales.
        BigDecimal total = jdbc.sql("select quantity from stock_balance where branch_id = ? and product_id = ? and tenant_id = ? for update")
                .params(branch, r.productId(), c.tenantId()).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO);
        BigDecimal available = r.fromId() == null
                ? total.subtract(jdbc.sql("select coalesce(sum(s.quantity), 0) from warehouse_stock s join warehouse w on w.id = s.warehouse_id "
                        + "where s.product_id = ? and w.branch_id = ?").params(r.productId(), branch).query(BigDecimal.class).single())
                : jdbc.sql("select quantity from warehouse_stock where warehouse_id = ? and product_id = ?")
                        .params(r.fromId(), r.productId()).query(BigDecimal.class).optional().orElse(BigDecimal.ZERO);
        if (available.compareTo(r.quantity()) < 0) {
            throw ApiException.bad("Only " + available.stripTrailingZeros().toPlainString() + " is there to move");
        }
        if (r.fromId() != null) {
            jdbc.sql("update warehouse_stock set quantity = quantity - ? where warehouse_id = ? and product_id = ?")
                    .params(r.quantity(), r.fromId(), r.productId()).update();
        }
        if (r.toId() != null) {
            jdbc.sql("insert into warehouse_stock (warehouse_id, product_id, quantity, bin) values (?, ?, ?, ?) "
                            + "on duplicate key update quantity = quantity + values(quantity), bin = coalesce(values(bin), bin)")
                    .params(Arrays.asList(r.toId(), r.productId(), r.quantity(), r.bin() == null || r.bin().isBlank() ? null : r.bin().trim())).update();
        }
        jdbc.sql("insert into warehouse_move (tenant_id, company_id, branch_id, product_id, from_warehouse_id, to_warehouse_id, quantity, note, created_by, created_at) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, r.productId(), r.fromId(), r.toId(), r.quantity(), r.note(), c.actor())).update();
    }

    private void own(long id) {
        if (jdbc.sql("select count(*) from warehouse where id = ? and branch_id = ? and tenant_id = ?")
                .params(id, branch(), RequestContext.get().tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Choose a branch at the top right first");
        }
        return branch;
    }
}
