package com.telaccount.accounting.inventory;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.product.Product;
import com.telaccount.accounting.product.ProductRepository;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Products from a spreadsheet. A row whose code or barcode is already known updates that product; others are added,
 * with their opening quantity if given. Every row is checked first: one mistake and nothing is imported.
 */
@RestController
@RequestMapping("/api/products-import")
@Transactional
class ProductImportController {
    record Row(String code, String name, String barcode, String hsCode, String category, BigDecimal salesPrice, BigDecimal costPrice,
               BigDecimal quantity, BigDecimal reorderLevel) {
    }

    record Request(@NotEmpty @Size(max = 3000) List<@NotNull Row> rows, Long taxCodeId, @NotNull LocalDate openingDate) {
    }

    private final JdbcClient jdbc;
    private final ProductRepository products;
    private final StockController stock;
    private final EntityManager entities;
    private final LogService logs;

    ProductImportController(JdbcClient jdbc, ProductRepository products, StockController stock, EntityManager entities, LogService logs) {
        this.jdbc = jdbc;
        this.products = products;
        this.stock = stock;
        this.entities = entities;
        this.logs = logs;
    }

    @PostMapping
    @PreAuthorize("hasAuthority('PRD.PRODUCT.CREATE')")
    Map<String, Integer> run(@Valid @RequestBody Request r) {
        RequestContext c = RequestContext.get();
        if (r.taxCodeId() != null && jdbc.sql("select count(*) from tax_code where id = ? and company_id = ? and tenant_id = ? and active")
                .params(r.taxCodeId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a tax code of this company");
        }
        check(r.rows());
        if (r.rows().stream().anyMatch(x -> x.quantity() != null && x.quantity().signum() > 0) && c.branchId() == null) {
            throw ApiException.bad("Choose a branch at the top right: the quantities are that branch's stock");
        }
        Map<String, Long> categories = new HashMap<>();
        int added = 0, updated = 0;
        List<StockController.Line> opening = new ArrayList<>();
        for (Row row : r.rows()) {
            String code = text(row.code()), barcode = text(row.barcode());
            Long found = jdbc.sql("""
                            select id from product where company_id = :company and tenant_id = :tenant and not is_deleted
                            and (code = :code or (:barcode is not null and barcode = :barcode)) order by code = :code desc limit 1""")
                    .param("company", c.companyId()).param("tenant", c.tenantId()).param("code", code == null ? "" : code).param("barcode", barcode)
                    .query(Long.class).optional().orElse(null);
            Product p = found == null ? new Product() : products.findById(found).orElseThrow();
            if (found == null) {
                p.setCompanyId(c.companyId());
                p.setCode(code != null ? code : barcode != null && barcode.length() <= 30 ? barcode : "IMP-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT));
                p.setProductType("GOODS");
                p.setTrackStock(true);
                p.setTaxCodeId(r.taxCodeId());
                p.setPurchasePrice(BigDecimal.ZERO);
            }
            p.setName(row.name().trim());
            p.setSalesPrice(row.salesPrice());
            if (row.costPrice() != null) {
                p.setPurchasePrice(row.costPrice());
            }
            if (barcode != null) {
                p.setBarcode(barcode);
            }
            if (text(row.hsCode()) != null) {
                p.setHsCode(text(row.hsCode()));
            }
            if (row.reorderLevel() != null) {
                p.setReorderLevel(row.reorderLevel());
            }
            if (text(row.category()) != null) {
                p.setCategoryId(categories.computeIfAbsent(text(row.category()), this::category));
            }
            products.saveAndFlush(p);
            if (found == null) {
                added++;
                // Quantities count only for new products, so loading the sheet twice cannot double the stock.
                if (row.quantity() != null && row.quantity().signum() > 0) {
                    opening.add(new StockController.Line(p.getId(), row.quantity(), p.getPurchasePrice()));
                }
            } else {
                updated++;
            }
        }
        entities.flush();
        for (int i = 0; i < opening.size(); i += 500) {
            stock.adjust(new StockController.Request(r.openingDate(), null, "Opening stock from import", true,
                    opening.subList(i, Math.min(i + 500, opening.size()))));
        }
        logs.audit("IMPORT", "Product", c.companyId(), null, Map.of("added", added, "updated", updated, "withStock", opening.size()));
        return Map.of("added", added, "updated", updated, "withStock", opening.size());
    }

    private static void check(List<Row> rows) {
        List<String> mistakes = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < rows.size() && mistakes.size() < 8; i++) {
            Row r = rows.get(i);
            String at = "Row " + (i + 2) + ": ";
            if (text(r.name()) == null || r.name().length() > 200) {
                mistakes.add(at + "a name of up to 200 letters is needed");
            }
            if (r.salesPrice() == null || r.salesPrice().signum() < 0) {
                mistakes.add(at + "the selling price is missing or negative");
            }
            if (negative(r.costPrice()) || negative(r.quantity()) || negative(r.reorderLevel())) {
                mistakes.add(at + "cost, quantity and reorder level cannot be negative");
            }
            if (text(r.hsCode()) != null && !r.hsCode().trim().matches("\\d{4}|\\d{6}|\\d{8}")) {
                mistakes.add(at + "an HS code has 4, 6 or 8 digits");
            }
            if (text(r.code()) != null && r.code().length() > 30 || text(r.barcode()) != null && r.barcode().length() > 60) {
                mistakes.add(at + "the code or barcode is too long");
            }
            String key = text(r.code()) != null ? "c:" + r.code().trim().toLowerCase(Locale.ROOT) : text(r.barcode()) != null ? "b:" + r.barcode().trim() : null;
            if (key != null && !seen.add(key)) {
                mistakes.add(at + "the same code or barcode appears twice");
            }
        }
        if (!mistakes.isEmpty()) {
            throw ApiException.bad("Nothing was imported. " + String.join("; ", mistakes));
        }
    }

    private Long category(String name) {
        RequestContext c = RequestContext.get();
        String sql = "select id from product_category where company_id = ? and tenant_id = ? and name = ? limit 1";
        return jdbc.sql(sql).params(c.companyId(), c.tenantId(), name).query(Long.class).optional().orElseGet(() -> {
            jdbc.sql("insert into product_category (tenant_id, company_id, name, uuid, created_at) values (?, ?, ?, uuid(), utc_timestamp(6))")
                    .params(c.tenantId(), c.companyId(), name.length() > 100 ? name.substring(0, 100) : name).update();
            return jdbc.sql(sql).params(c.companyId(), c.tenantId(), name).query(Long.class).single();
        });
    }

    private static boolean negative(BigDecimal value) {
        return value != null && value.signum() < 0;
    }

    private static String text(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
