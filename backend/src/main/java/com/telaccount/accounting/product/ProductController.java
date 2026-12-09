package com.telaccount.accounting.product;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;

@RestController
@RequestMapping("/api")
@Transactional
class ProductController {
    private static final Listing PRODUCTS = Listing.of("code,name,barcode,hsCode", "active,categoryId,productType", "code,name,salesPrice");
    private static final Listing CATEGORIES = Listing.of("name,description", "active", "name");
    private static final Listing UNITS = Listing.of("code,name", "active", "code,name");

    record ProductRequest(@Size(max = 30) String code, @NotBlank @Size(max = 200) String name, @Size(max = 500) String description,
                          @NotBlank @Pattern(regexp = "GOODS|SERVICE") String productType, Long categoryId, Long unitId,
                          @Size(max = 60) String barcode, @Pattern(regexp = "|\\d{4}|\\d{6}|\\d{8}", message = "must be 4, 6 or 8 digits") String hsCode,
                          @NotNull @PositiveOrZero BigDecimal salesPrice, @NotNull @PositiveOrZero BigDecimal purchasePrice,
                          Long taxCodeId, Long salesAccountId, Long purchaseAccountId, boolean active,
                          @Size(max = 60) String countryOfOrigin, Boolean trackStock, @PositiveOrZero BigDecimal reorderLevel, Boolean trackBatches) {
    }

    record CategoryRequest(@NotBlank @Size(max = 100) String name, @Size(max = 250) String description, Long parentId, boolean active) {
    }

    record UnitRequest(@NotBlank @Size(max = 10) String code, @NotBlank @Size(max = 60) String name, boolean active) {
    }

    record Category(Long id, String name, Long parentId) {
    }

    record Choice(Long id, String name) {
    }

    private final ProductRepository products;
    private final ProductCategoryRepository categories;
    private final UnitOfMeasureRepository units;
    private final NumberingService numbering;
    private final JdbcClient jdbc;
    private final LogService logs;

    ProductController(ProductRepository products, ProductCategoryRepository categories, UnitOfMeasureRepository units,
                      NumberingService numbering, JdbcClient jdbc, LogService logs) {
        this.products = products;
        this.categories = categories;
        this.units = units;
        this.numbering = numbering;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    @GetMapping("/product-options")
    public Map<String, Object> options() {
        seedUnits();
        return Map.of(
                "categories", jdbc.sql("select id, name, parent_id from product_category where company_id = ? and tenant_id = ? and not is_deleted order by name")
                        .params(company(), RequestContext.get().tenantId()).query(Category.class).list(),
                "units", choices("select id, name from unit_of_measure where company_id = ? and tenant_id = ? and active order by name"),
                "taxes", choices("select id, concat(code, ' ', name) name from tax_code where company_id = ? and tenant_id = ? and active order by code"),
                "accounts", choices("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and active and postable order by code"));
    }

    @GetMapping("/products")
    @PreAuthorize("hasAuthority('PRD.PRODUCT.VIEW')")
    public PageResult<Product> products(@RequestParam Map<String, String> params) {
        return PageResult.of(products.findAll(PRODUCTS.<Product>where(params).and(inCompany()), PRODUCTS.page(params)), Function.identity());
    }

    @GetMapping("/products/{id}")
    @PreAuthorize("hasAuthority('PRD.PRODUCT.VIEW')")
    public Product product(@PathVariable long id) {
        return products.findById(id).filter(p -> p.getCompanyId().equals(company())).orElseThrow(ApiException::notFound);
    }

    @PostMapping("/products")
    @PreAuthorize("hasAuthority('PRD.PRODUCT.CREATE')")
    public void createProduct(@Valid @RequestBody ProductRequest r) {
        Product p = new Product();
        p.setCompanyId(company());
        if (r.code() == null || r.code().isBlank()) {
            Long branch = RequestContext.get().branchId() != null ? RequestContext.get().branchId()
                    : jdbc.sql("select id from branch where company_id = ? and tenant_id = ? order by head_office desc, id limit 1")
                            .params(company(), RequestContext.get().tenantId()).query(Long.class).single();
            p.setCode(numbering.next(numbering.sequence(company(), branch, "PRODUCT"), branch, LocalDate.now()));
        }
        save(p, r);
    }

    @PutMapping("/products/{id}")
    @PreAuthorize("hasAuthority('PRD.PRODUCT.EDIT')")
    public void updateProduct(@PathVariable long id, @Valid @RequestBody ProductRequest r) {
        save(products.findById(id).filter(p -> p.getCompanyId().equals(company())).orElseThrow(ApiException::notFound), r);
    }

    private void save(Product p, ProductRequest r) {
        own("product_category", r.categoryId());
        own("unit_of_measure", r.unitId());
        own("tax_code", r.taxCodeId());
        own("account", r.salesAccountId());
        own("account", r.purchaseAccountId());
        if (r.code() != null && !r.code().isBlank()) {
            p.setCode(r.code().trim());
        }
        p.setName(r.name());
        p.setDescription(r.description());
        p.setProductType(r.productType());
        p.setCategoryId(r.categoryId());
        p.setUnitId(r.unitId());
        p.setBarcode(r.barcode());
        p.setHsCode(r.hsCode() == null || r.hsCode().isBlank() ? null : r.hsCode());
        p.setCountryOfOrigin(r.countryOfOrigin());
        p.setSalesPrice(r.salesPrice());
        p.setPurchasePrice(r.purchasePrice());
        p.setTaxCodeId(r.taxCodeId());
        p.setSalesAccountId(r.salesAccountId());
        p.setPurchaseAccountId(r.purchaseAccountId());
        boolean track = Boolean.TRUE.equals(r.trackStock()) && "GOODS".equals(r.productType());
        if (!track && p.isTrackStock() && jdbc.sql("select exists(select 1 from stock_balance where product_id = ? and quantity <> 0)")
                .param(p.getId()).query(Boolean.class).single()) {
            throw ApiException.bad("Bring the stock of this product to zero before you stop tracking it");
        }
        p.setTrackStock(track);
        p.setTrackBatches(track && Boolean.TRUE.equals(r.trackBatches()));
        p.setReorderLevel(r.reorderLevel());
        p.setActive(r.active());
        products.save(p);
        logs.audit("SAVE", "Product", p.getId(), null, r);
    }

    @GetMapping("/product-categories")
    @PreAuthorize("hasAuthority('PRD.CATEGORY.VIEW')")
    public PageResult<ProductCategory> categories(@RequestParam Map<String, String> params) {
        return PageResult.of(categories.findAll(CATEGORIES.<ProductCategory>where(params).and(inCompany()), CATEGORIES.page(params)), Function.identity());
    }

    @PostMapping("/product-categories")
    @PreAuthorize("hasAuthority('PRD.CATEGORY.CREATE')")
    public void createCategory(@Valid @RequestBody CategoryRequest r) {
        ProductCategory c = new ProductCategory();
        c.setCompanyId(company());
        save(c, r);
    }

    @PutMapping("/product-categories/{id}")
    @PreAuthorize("hasAuthority('PRD.CATEGORY.EDIT')")
    public void updateCategory(@PathVariable long id, @Valid @RequestBody CategoryRequest r) {
        save(categories.findById(id).filter(c -> c.getCompanyId().equals(company())).orElseThrow(ApiException::notFound), r);
    }

    private void save(ProductCategory c, CategoryRequest r) {
        own("product_category", r.parentId());
        if (r.parentId() != null && r.parentId().equals(c.getId())) {
            throw ApiException.bad("A category cannot sit under itself");
        }
        c.setName(r.name());
        c.setDescription(r.description());
        c.setParentId(r.parentId());
        c.setActive(r.active());
        categories.save(c);
        logs.audit("SAVE", "ProductCategory", c.getId(), null, r);
    }

    @GetMapping("/units")
    @PreAuthorize("hasAuthority('PRD.UNIT.VIEW')")
    public PageResult<UnitOfMeasure> units(@RequestParam Map<String, String> params) {
        seedUnits();
        return PageResult.of(units.findAll(UNITS.<UnitOfMeasure>where(params).and(inCompany()), UNITS.page(params)), Function.identity());
    }

    @PostMapping("/units")
    @PreAuthorize("hasAuthority('PRD.UNIT.CREATE')")
    public void createUnit(@Valid @RequestBody UnitRequest r) {
        UnitOfMeasure u = new UnitOfMeasure();
        u.setCompanyId(company());
        save(u, r);
    }

    @PutMapping("/units/{id}")
    @PreAuthorize("hasAuthority('PRD.UNIT.EDIT')")
    public void updateUnit(@PathVariable long id, @Valid @RequestBody UnitRequest r) {
        save(units.findById(id).filter(u -> u.getCompanyId().equals(company())).orElseThrow(ApiException::notFound), r);
    }

    private void save(UnitOfMeasure u, UnitRequest r) {
        u.setCode(r.code().trim());
        u.setName(r.name());
        u.setActive(r.active());
        units.save(u);
        logs.audit("SAVE", "Unit", u.getId(), null, r);
    }

    /** A company starts with the units of the template table. */
    private void seedUnits() {
        jdbc.sql("""
                        insert into unit_of_measure (tenant_id, company_id, code, name, uuid, created_at)
                        select ?, ?, t.code, t.name, uuid(), now(6) from unit_template t
                        where not exists (select 1 from unit_of_measure u where u.company_id = ?)""")
                .params(RequestContext.get().tenantId(), company(), company()).update();
    }

    private List<Choice> choices(String sql) {
        return jdbc.sql(sql).params(company(), RequestContext.get().tenantId()).query(Choice.class).list();
    }

    /** The referenced row must belong to this company. The table names are constants above. */
    private void own(String table, Long id) {
        if (id != null && jdbc.sql("select count(*) from " + table + " where id = ? and company_id = ? and tenant_id = ?")
                .params(id, company(), RequestContext.get().tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("A selected value does not belong to this company");
        }
    }

    private <T> Specification<T> inCompany() {
        Long company = company();
        return (root, query, cb) -> cb.equal(root.get("companyId"), company);
    }

    private static Long company() {
        Long id = RequestContext.get().companyId();
        if (id == null) {
            throw ApiException.bad("Select a company first");
        }
        return id;
    }
}
