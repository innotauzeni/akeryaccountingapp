package com.telaccount.accounting.inventory;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** Planning for production: what the planned orders need, what is in stock and on order, and so what still has to be bought. */
@RestController
@RequestMapping("/api/manufacturing")
class PlanningController {
    private final JdbcClient jdbc;

    PlanningController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Every planned order starting in the period (orders without a scheduled start count by their order date) is broken into its materials. */
    @GetMapping("/requirements")
    @PreAuthorize("hasAuthority('MFG.PLAN.VIEW')")
    Map<String, Object> requirements(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        if (to.isBefore(from) || from.plusYears(1).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to a year");
        }
        List<Map<String, Object>> rows = jdbc.sql("""
                        select p.id productId, p.code, p.name product, u.code unit, need.needed,
                          coalesce(stock.quantity, 0) onHand, coalesce(po.open_qty, 0) onOrder,
                          greatest(0, need.needed - coalesce(stock.quantity, 0) - coalesce(po.open_qty, 0)) toBuy,
                          need.orders
                        from (
                          select l.product_id, round(sum(o.quantity / b.quantity * l.quantity * (1 + l.scrap_percent / 100)), 4) needed, count(distinct o.id) orders
                          from mfg_order o join mfg_bom b on b.id = o.bom_id join mfg_bom_line l on l.bom_id = b.id
                          where o.tenant_id = :tenant and o.company_id = :company and o.status = 'PLANNED' and (:branch is null or o.branch_id = :branch)
                            and coalesce(o.scheduled_start, o.order_date) between :from and :to
                          group by l.product_id) need
                        join product p on p.id = need.product_id left join unit_of_measure u on u.id = p.unit_id
                        left join (select product_id, sum(quantity) quantity from stock_balance where tenant_id = :tenant and company_id = :company
                                     and (:branch is null or branch_id = :branch) group by product_id) stock on stock.product_id = p.id
                        left join (select l.product_id, sum(l.quantity - l.received) open_qty from purchase_order_line l join purchase_order h on h.id = l.order_id
                                   where h.tenant_id = :tenant and h.company_id = :company and h.status in ('OPEN','PARTIAL') and l.received < l.quantity
                                   group by l.product_id) po on po.product_id = p.id
                        order by p.name""")
                .param("tenant", c.tenantId()).param("company", c.companyId()).param("branch", c.branchId()).param("from", from).param("to", to)
                .query().listOfRows();
        long orders = jdbc.sql("""
                        select count(*) from mfg_order o where o.tenant_id = ? and o.company_id = ? and o.status = 'PLANNED'
                          and coalesce(o.scheduled_start, o.order_date) between ? and ?""")
                .params(c.tenantId(), c.companyId(), from, to).query(Long.class).single();
        return Map.of("from", from, "to", to, "orders", orders, "materials", rows);
    }

    /** Finished orders: what each unit really cost against the standard set on the recipe. */
    @GetMapping("/variances")
    @PreAuthorize("hasAuthority('MFG.PLAN.VIEW')")
    Map<String, Object> variances(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        if (to.isBefore(from) || from.plusYears(2).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to two years");
        }
        List<Map<String, Object>> rows = jdbc.sql("""
                        select o.order_number number, cast(o.completed_on as char) date, p.name product, coalesce(o.quantity_made, o.quantity) made,
                          b.standard_cost standardUnit,
                          round(coalesce((select x.cost from mfg_order_output x where x.order_id = o.id and x.role = 'MAIN'), o.material_cost + o.other_cost)
                                / coalesce(o.quantity_made, o.quantity), 4) actualUnit,
                          round(b.standard_cost * coalesce(o.quantity_made, o.quantity), 4) standardTotal,
                          round(coalesce((select x.cost from mfg_order_output x where x.order_id = o.id and x.role = 'MAIN'), o.material_cost + o.other_cost), 4) actualTotal
                        from mfg_order o join mfg_bom b on b.id = o.bom_id join product p on p.id = b.product_id
                        where o.tenant_id = :tenant and o.company_id = :company and o.status = 'COMPLETED' and o.completed_on between :from and :to
                          and b.standard_cost is not null and (:branch is null or o.branch_id = :branch)
                        order by o.completed_on, o.id""")
                .param("tenant", c.tenantId()).param("company", c.companyId()).param("branch", c.branchId()).param("from", from).param("to", to)
                .query().listOfRows();
        // variance = actual - standard: positive means it cost more than it should have
        java.math.BigDecimal total = java.math.BigDecimal.ZERO;
        for (Map<String, Object> r : rows) {
            java.math.BigDecimal v = ((java.math.BigDecimal) r.get("actualTotal")).subtract((java.math.BigDecimal) r.get("standardTotal"));
            r.put("variance", v);
            total = total.add(v);
        }
        return Map.of("from", from, "to", to, "orders", rows, "variance", total);
    }
}
