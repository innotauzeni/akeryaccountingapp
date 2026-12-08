package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.platform.context.RequestContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

@RestController
class DashboardController {
    record Card(String key, String label, BigDecimal value, boolean money, String hint, String icon, String tone, String route) {
    }

    record Month(String month, BigDecimal sales, BigDecimal purchases) {
    }

    record Dashboard(List<Card> cards, List<Card> counts, List<Month> trend) {
    }

    private final JdbcClient jdbc;

    DashboardController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/api/dashboard")
    Dashboard dashboard(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        List<Card> cards = new ArrayList<>(), counts = new ArrayList<>();
        boolean visible = c.companyId() != null && (c.branchId() != null || c.companyWide());
        if (!visible) {
            return new Dashboard(cards, counts, List.of());
        }
        String open = "select coalesce(sum((base_total - base_settled) * if(document_type = '%s', -1, 1)), 0) from trade_document "
                + "where tenant_id = :tenant and company_id = :company and status = 'POSTED' and not is_deleted and document_type in ('%s','%s','%s') %%s";
        String period = "select coalesce(sum(base_total * if(document_type = '%s', -1, 1)), 0) from trade_document "
                + "where tenant_id = :tenant and company_id = :company and status = 'POSTED' and not is_deleted and document_type in ('%s','%s','%s') "
                + "and document_date between :from and :to %%s";
        if (can("AR.INVOICE.VIEW")) {
            cards.add(new Card("receivable", "Accounts receivable", value(open.formatted("SALES_CREDIT", "SALES_INVOICE", "SALES_CREDIT", "SALES_DEBIT"), from, to), true, "Outstanding customer balances", "cash", "emerald", "/reports/customer-ageing"));
            cards.add(new Card("sales", "Sales", value(period.formatted("SALES_CREDIT", "SALES_INVOICE", "SALES_CREDIT", "SALES_DEBIT"), from, to), true, "Posted in the period", "cart", "indigo", "/trade/invoices"));
        }
        if (can("AP.BILL.VIEW")) {
            cards.add(new Card("payable", "Accounts payable", value(open.formatted("PURCHASE_DEBIT", "PURCHASE_BILL", "PURCHASE_DEBIT", "PURCHASE_BILL"), from, to), true, "Outstanding supplier balances", "receipt", "violet", "/reports/supplier-ageing"));
            cards.add(new Card("purchases", "Purchases", value(period.formatted("PURCHASE_DEBIT", "PURCHASE_BILL", "PURCHASE_DEBIT", "PURCHASE_BILL"), from, to), true, "Posted in the period", "truck", "amber", "/trade/bills"));
        }
        if (can("APR.INBOX.VIEW")) {
            cards.add(new Card("approvals", "Awaiting approval", value("select count(*) from approval_request where tenant_id = :tenant and company_id = :company and status = 'PENDING' %s", from, to), false, "Documents in the queue", "check", "rose", "/approvals"));
        }
        count(counts, "PRD.PRODUCT.VIEW", "Products", "select count(*) from product where tenant_id = :tenant and company_id = :company and active", "box", "/m/products");
        count(counts, "AP.SUPPLIER.VIEW", "Active suppliers", "select count(*) from party where tenant_id = :tenant and company_id = :company and kind = 'SUPPLIER' and active", "truck", "/m/suppliers");
        count(counts, "AR.CUSTOMER.VIEW", "Customers", "select count(*) from party where tenant_id = :tenant and company_id = :company and kind = 'CUSTOMER' and active", "users", "/m/customers");
        count(counts, "SEC.USER.VIEW", "Users", "select count(*) from app_user where tenant_id = :tenant and :company > 0 and active and not system_owner", "user", "/m/users");

        List<Month> trend = new ArrayList<>();
        if (can("AR.INVOICE.VIEW") && can("AP.BILL.VIEW")) {
            LocalDate start = to.withDayOfMonth(1).minusMonths(5);
            for (int i = 0; i < 6; i++) {
                LocalDate first = start.plusMonths(i), last = first.plusMonths(1).minusDays(1);
                trend.add(new Month(first.getMonth().name().substring(0, 3),
                        value(period.formatted("SALES_CREDIT", "SALES_INVOICE", "SALES_CREDIT", "SALES_DEBIT"), first, last),
                        value(period.formatted("PURCHASE_DEBIT", "PURCHASE_BILL", "PURCHASE_DEBIT", "PURCHASE_BILL"), first, last)));
            }
        }
        return new Dashboard(cards, counts, trend);
    }

    private void count(List<Card> into, String permission, String label, String sql, String icon, String route) {
        if (can(permission)) {
            RequestContext c = RequestContext.get();
            into.add(new Card(label, label, jdbc.sql(sql).param("tenant", c.tenantId()).param("company", c.companyId())
                    .query(BigDecimal.class).single(), false, "", icon, "indigo", route));
        }
    }

    private BigDecimal value(String sql, LocalDate from, LocalDate to) {
        RequestContext c = RequestContext.get();
        var query = jdbc.sql(sql.formatted(c.branchId() == null ? "" : "and branch_id = :branch"))
                .param("tenant", c.tenantId()).param("company", c.companyId()).param("from", from).param("to", to);
        return (c.branchId() == null ? query : query.param("branch", c.branchId())).query(BigDecimal.class).single();
    }

    private static boolean can(String permission) {
        return RequestContext.get().permissions().contains(permission);
    }
}
