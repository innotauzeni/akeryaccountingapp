package com.telaccount.accounting.assets;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

@RestController
@RequestMapping("/api")
class AssetController {
    private static final Listing ASSETS = Listing.of("code,name,serialNumber", "active", "code,name,acquiredOn,cost");

    record AssetRequest(@Size(max = 30) String code, @NotBlank @Size(max = 150) String name, @Size(max = 60) String serialNumber,
                        @NotNull LocalDate acquiredOn, @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal cost,
                        @NotNull @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal residualValue,
                        @Min(1) @Max(1200) int usefulLifeMonths, @NotNull Long accumulatedAccountId,
                        @NotNull Long expenseAccountId, boolean active) {
    }

    record View(Long id, String code, String name, String serialNumber, LocalDate acquiredOn, BigDecimal cost,
                BigDecimal residualValue, int usefulLifeMonths, BigDecimal accumulated, BigDecimal bookValue,
                LocalDate depreciatedTo, Long accumulatedAccountId, Long expenseAccountId, boolean active) {
    }

    record Run(@NotNull @Pattern(regexp = "\\d{4}-(0[1-9]|1[0-2])") String month) {
    }

    record Choice(Long id, String name) {
    }

    private final AssetService service;
    private final FixedAssetRepository assets;
    private final DepreciationRunRepository runs;
    private final JdbcClient jdbc;

    AssetController(AssetService service, FixedAssetRepository assets, DepreciationRunRepository runs, JdbcClient jdbc) {
        this.service = service;
        this.assets = assets;
        this.runs = runs;
        this.jdbc = jdbc;
    }

    @GetMapping("/asset-options")
    @PreAuthorize("hasAuthority('FAS.ASSET.VIEW')")
    Map<String, List<Choice>> options() {
        return Map.of("assetAccounts", accounts("ASSET"), "expenseAccounts", accounts("EXPENSE"), "incomeAccounts", accounts("INCOME"));
    }

    @GetMapping("/assets")
    @PreAuthorize("hasAuthority('FAS.ASSET.VIEW')")
    PageResult<View> list(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        Specification<FixedAsset> scope = (root, query, cb) -> cb.and(cb.equal(root.get("companyId"), c.companyId()),
                c.branchId() == null ? (c.companyWide() ? cb.conjunction() : cb.disjunction()) : cb.equal(root.get("branchId"), c.branchId()));
        return PageResult.of(assets.findAll(ASSETS.<FixedAsset>where(params).and(scope), ASSETS.page(params)),
                a -> new View(a.getId(), a.getCode(), a.getName(), a.getSerialNumber(), a.getAcquiredOn(), a.getCost(),
                        a.getResidualValue(), a.getUsefulLifeMonths(), a.getAccumulated(), a.getCost().subtract(a.getAccumulated()),
                        a.getDepreciatedTo(), a.getAccumulatedAccountId(), a.getExpenseAccountId(), a.isActive()));
    }

    @PostMapping("/assets")
    @PreAuthorize("hasAuthority('FAS.ASSET.CREATE')")
    void create(@Valid @RequestBody AssetRequest r) {
        service.save(null, data(r));
    }

    @PutMapping("/assets/{id}")
    @PreAuthorize("hasAuthority('FAS.ASSET.EDIT')")
    void update(@PathVariable long id, @Valid @RequestBody AssetRequest r) {
        service.save(id, data(r));
    }

    @GetMapping("/depreciation")
    @PreAuthorize("hasAuthority('FAS.DEPRECIATION.VIEW')")
    List<DepreciationRun> history() {
        RequestContext c = RequestContext.get();
        return c.branchId() == null ? List.of() : runs.findByCompanyIdAndBranchIdOrderByIdDesc(c.companyId(), c.branchId());
    }

    record Dispose(@NotNull LocalDate date, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal proceeds, @NotNull Long costAccountId,
                   Long moneyAccountId, @NotNull Long resultAccountId) {
    }

    @PostMapping("/assets/{id}/dispose")
    @PreAuthorize("hasAuthority('FAS.DISPOSE.POST')")
    Map<String, Object> dispose(@PathVariable long id, @Valid @RequestBody Dispose r) {
        return service.dispose(id, new AssetService.DisposeData(r.date(), r.proceeds(), r.costAccountId(), r.moneyAccountId(), r.resultAccountId()));
    }

    record Move(@NotNull LocalDate date, @NotNull Long branchId, @NotNull Long costAccountId) {
    }

    @PostMapping("/assets/{id}/move")
    @PreAuthorize("hasAuthority('FAS.DISPOSE.POST')")
    Map<String, Object> move(@PathVariable long id, @Valid @RequestBody Move r) {
        return service.move(id, new AssetService.MoveData(r.date(), r.branchId(), r.costAccountId()));
    }

    @PostMapping("/assets/{id}/undo-disposal")
    @PreAuthorize("hasAuthority('FAS.DISPOSE.POST')")
    void undoDisposal(@PathVariable long id) {
        service.undoDisposal(id);
    }

    /** Assets disposed of in the branch, newest first. */
    @GetMapping("/asset-disposals")
    @PreAuthorize("hasAuthority('FAS.DISPOSE.VIEW')")
    List<Map<String, Object>> disposals() {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select id, code, name, cast(disposed_on as char) disposedOn, cost, accumulated, cost - accumulated bookValue, disposal_proceeds proceeds,
                               disposal_proceeds - (cost - accumulated) gainOrLoss
                        from fixed_asset where company_id = ? and tenant_id = ? and disposed_on is not null and (? is null or branch_id = ?) order by disposed_on desc, id desc""")
                .params(c.companyId(), c.tenantId(), c.branchId(), c.branchId()).query().listOfRows();
    }

    @PostMapping("/depreciation")
    @PreAuthorize("hasAuthority('FAS.DEPRECIATION.CREATE')")
    Map<String, Object> run(@Valid @RequestBody Run body) {
        return service.run(YearMonth.parse(body.month()));
    }

    @PostMapping("/depreciation/{id}/reverse")
    @PreAuthorize("hasAuthority('FAS.DEPRECIATION.REVERSE')")
    void reverse(@PathVariable long id) {
        service.reverse(id);
    }

    private List<Choice> accounts(String type) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? "
                        + "and account_type = ? and postable and active order by code")
                .params(c.companyId(), c.tenantId(), type).query(Choice.class).list();
    }

    private static AssetService.AssetData data(AssetRequest r) {
        return new AssetService.AssetData(r.code(), r.name(), r.serialNumber(), r.acquiredOn(), r.cost(), r.residualValue(),
                r.usefulLifeMonths(), r.accumulatedAccountId(), r.expenseAccountId(), r.active());
    }
}
