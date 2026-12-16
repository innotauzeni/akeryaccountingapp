package com.telaccount.accounting.transport;

import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.web.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Fleet and Logistics against the accounts. The books check lists everything the two modules have recorded that has not yet reached the books (costs entered without being paid
 * from an account or put on a supplier bill, bills and invoices still waiting to be posted, delivered jobs not invoiced, a hired-in carrier whose charge has no bill, vehicles bought
 * but not on the asset register). The profitability report reads each vehicle's income and costs from the ledger by its cost centre, so it is what the accounts say, whatever way the
 * money was entered.
 */
@RestController
@RequestMapping("/api/transport")
@Transactional(readOnly = true)
class TransportBooksController {
    private final JdbcClient jdbc;

    TransportBooksController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    private static Map<String, Object> item(String kind, String label, long count, List<Map<String, Object>> amounts, String route) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("kind", kind);
        m.put("label", label);
        m.put("count", count);
        m.put("amounts", amounts);
        m.put("route", route);
        return m;
    }

    @GetMapping("/books-check")
    @PreAuthorize("hasAnyAuthority('FLT.OVERVIEW.VIEW','TRN.OVERVIEW.VIEW')")
    List<Map<String, Object>> booksCheck() {
        RequestContext c = RequestContext.get();
        long company = c.companyId(), tenant = c.tenantId();
        List<Map<String, Object>> out = new ArrayList<>();
        Set<String> have = c.permissions();
        if (have.contains("FLT.FUEL.VIEW")) {
            add(out, item("FUEL", "Fill-ups not in the books", 0, null, "/m/fleet-fuel"), "select currency_code currency, count(*) n, sum(amount) amount from fleet_fuel where company_id = ? and tenant_id = ? and journal_id is null and document_id is null group by currency_code", company, tenant);
        }
        if (have.contains("FLT.SERVICE.VIEW")) {
            add(out, item("SERVICE", "Repairs and services not in the books", 0, null, "/m/fleet-service"), "select currency_code currency, count(*) n, sum(cost) amount from fleet_service where company_id = ? and tenant_id = ? and cost > 0 and journal_id is null and document_id is null group by currency_code", company, tenant);
        }
        if (have.contains("TRN.EXPENSE.VIEW")) {
            add(out, item("EXPENSE", "Trip expenses not in the books", 0, null, "/m/logistics-expenses"), "select currency_code currency, count(*) n, sum(amount) amount from logistics_expense where company_id = ? and tenant_id = ? and journal_id is null and document_id is null group by currency_code", company, tenant);
            add(out, item("DRAFT_COSTS", "Supplier bills for costs, waiting to be posted", 0, null, "/trade/bills"), """
                    select d.currency_code currency, count(*) n, sum(d.total) amount from trade_document d where d.company_id = ? and d.tenant_id = ? and d.status = 'DRAFT' and not d.is_deleted and d.id in (
                      select document_id from logistics_expense where document_id is not null union select document_id from fleet_fuel where document_id is not null
                      union select document_id from fleet_service where document_id is not null union select carrier_document_id from logistics_job where carrier_document_id is not null) group by d.currency_code""", company, tenant);
        }
        if (have.contains("TRN.JOB.VIEW")) {
            add(out, item("INVOICE", "Delivered jobs not invoiced", 0, null, "/logistics/jobs"), "select currency_code currency, count(*) n, sum(price) amount from logistics_job where company_id = ? and tenant_id = ? and status = 'DELIVERED' and document_id is null and price > 0 group by currency_code", company, tenant);
            add(out, item("DRAFT_INVOICE", "Freight invoices waiting to be posted", 0, null, "/trade/invoices"), "select d.currency_code currency, count(*) n, sum(d.total) amount from trade_document d where d.company_id = ? and d.tenant_id = ? and d.status = 'DRAFT' and not d.is_deleted and d.id in (select document_id from logistics_job where document_id is not null) group by d.currency_code", company, tenant);
            add(out, item("CARRIER", "Hired-in jobs whose carrier's charge has no bill", 0, null, "/logistics/jobs"), "select currency_code currency, count(*) n, sum(carrier_cost) amount from logistics_job where company_id = ? and tenant_id = ? and carrier_party_id is not null and carrier_cost > 0 and carrier_document_id is null group by currency_code", company, tenant);
        }
        if (have.contains("FLT.VEHICLE.VIEW")) {
            add(out, item("ASSET", "Vehicles bought but not on the asset register", 0, null, "/m/fleet-vehicles"), "select 'USD' currency, count(*) n, sum(purchase_cost) amount from fleet_vehicle where company_id = ? and tenant_id = ? and asset_id is null and purchase_cost > 0 and status <> 'SOLD' having count(*) > 0", company, tenant);
        }
        return out;
    }

    private void add(List<Map<String, Object>> out, Map<String, Object> item, String sql, long company, long tenant) {
        List<Map<String, Object>> rows = jdbc.sql(sql).params(company, tenant).query().listOfRows();
        long n = rows.stream().mapToLong(r -> ((Number) r.get("n")).longValue()).sum();
        if (n > 0) {
            item.put("count", n);
            item.put("amounts", rows.stream().map(r -> Map.of("currency", r.get("currency"), "amount", r.get("amount") == null ? BigDecimal.ZERO : r.get("amount"))).toList());
            out.add(item);
        }
    }

    /** Each vehicle's income and costs for the period, read from the ledger by its cost centre: fuel, repairs, road costs, depreciation and anything else posted to it. */
    @GetMapping("/profitability")
    @PreAuthorize("hasAnyAuthority('FLT.VEHICLE.VIEW','TRN.OVERVIEW.VIEW')")
    List<Map<String, Object>> profitability(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        if (to.isBefore(from) || from.plusYears(5).isBefore(to)) {
            throw ApiException.bad("Choose a period of up to five years, with the end after the start");
        }
        RequestContext c = RequestContext.get();
        Map<Long, Map<String, Object>> byVehicle = new LinkedHashMap<>();
        for (Map<String, Object> v : jdbc.sql("select id, concat(code, ' ', reg_number) vehicle, cost_centre_id centre from fleet_vehicle where company_id = ? and tenant_id = ? and status <> 'SOLD' order by code").params(c.companyId(), c.tenantId()).query().listOfRows()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("vehicle", v.get("vehicle"));
            m.put("income", BigDecimal.ZERO);
            m.put("costs", new ArrayList<Map<String, Object>>());
            m.put("expenses", BigDecimal.ZERO);
            byVehicle.put(((Number) v.get("centre")).longValue(), m);
        }
        for (Map<String, Object> r : jdbc.sql("""
                select l.cost_centre_id centre, a.account_type type, concat(a.code, ' ', a.name) account, sum(case when a.account_type = 'INCOME' then l.base_credit - l.base_debit else l.base_debit - l.base_credit end) amount
                from journal_line l join journal j on j.id = l.journal_id join account a on a.id = l.account_id
                where l.cost_centre_id in (select cost_centre_id from fleet_vehicle where company_id = ? and tenant_id = ?) and j.status in ('POSTED', 'REVERSED') and j.journal_date between ? and ? and a.account_type in ('INCOME', 'EXPENSE')
                group by l.cost_centre_id, a.account_type, a.code, a.name having sum(case when a.account_type = 'INCOME' then l.base_credit - l.base_debit else l.base_debit - l.base_credit end) <> 0 order by a.code""")
                .params(c.companyId(), c.tenantId(), from, to).query().listOfRows()) {
            Map<String, Object> m = byVehicle.get(((Number) r.get("centre")).longValue());
            if (m == null) {
                continue;
            }
            BigDecimal amount = (BigDecimal) r.get("amount");
            if ("INCOME".equals(r.get("type"))) {
                m.put("income", ((BigDecimal) m.get("income")).add(amount));
            } else {
                m.put("expenses", ((BigDecimal) m.get("expenses")).add(amount));
                @SuppressWarnings("unchecked") List<Map<String, Object>> costs = (List<Map<String, Object>>) m.get("costs");
                costs.add(Map.of("account", r.get("account"), "amount", amount));
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> m : byVehicle.values()) {
            m.put("profit", ((BigDecimal) m.get("income")).subtract((BigDecimal) m.get("expenses")));
            out.add(m);
        }
        return out;
    }
}
