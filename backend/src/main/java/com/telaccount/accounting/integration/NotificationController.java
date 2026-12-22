package com.telaccount.accounting.integration;

import com.telaccount.accounting.platform.context.RequestContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;

/**
 * What needs attention, worked out when asked, so nothing goes stale or needs marking as read. Each line appears only
 * to someone allowed to open the screen behind it.
 */
@RestController
class NotificationController {
    record Notice(String title, long count, String route, String tone) {
    }

    private final JdbcClient jdbc;
    private final com.telaccount.accounting.platform.backup.BackupService backups;

    NotificationController(JdbcClient jdbc, com.telaccount.accounting.platform.backup.BackupService backups) {
        this.jdbc = jdbc;
        this.backups = backups;
    }

    @GetMapping("/api/notifications")
    @Transactional(readOnly = true)
    public List<Notice> notices() {
        List<Notice> notices = new ArrayList<>();
        if (RequestContext.get().companyId() == null) {
            return notices;
        }
        add(notices, "AR.INVOICE.VIEW", "Overdue customer invoices", "/reports/customer-ageing", "red",
                "select count(*) from trade_document where document_type in ('SALES_INVOICE', 'SALES_DEBIT') and status = 'POSTED' and not is_deleted "
                        + "and total > settled and due_date < curdate() and tenant_id = :tenant and company_id = :company %s", "branch_id");
        add(notices, "AP.BILL.VIEW", "Supplier invoices due within 7 days", "/reports/supplier-ageing", "amber",
                "select count(*) from trade_document where document_type = 'PURCHASE_BILL' and status = 'POSTED' and not is_deleted "
                        + "and total > settled and due_date <= curdate() + interval 7 day and tenant_id = :tenant and company_id = :company %s", "branch_id");
        add(notices, "INV.STOCK.VIEW", "Products at or below reorder level", "/inventory/stock", "amber",
                "select count(*) from (select p.id from product p left join stock_balance b on b.product_id = p.id %s "
                        + "where p.tenant_id = :tenant and p.company_id = :company and p.track_stock and p.active and not p.is_deleted "
                        + "and p.reorder_level is not null group by p.id, p.reorder_level having coalesce(sum(b.quantity), 0) <= p.reorder_level) x", "b.branch_id");
        String own = "a.tenant_id = :tenant and a.company_id = :company and a.officer_id = :user";
        String unpaid = "s.principal + s.interest > s.principal_paid + s.interest_paid + s.interest_waived";
        addUser(notices, "LON.ACTIVITY.VIEW", "Your follow-up tasks due today or late", "/lending/my-work", "red",
                "select count(*) from loan_task where tenant_id = :tenant and company_id = :company and officer_id = :user and status = 'OPEN' and due_on <= curdate()");
        addUser(notices, "LON.ACTIVITY.VIEW", "Instalments due today on your loans", "/lending/my-work", "amber",
                "select count(*) from loan_schedule s join loan_application a on a.id = s.application_id where a.status = 'DISBURSED' and s.due_date = curdate() and " + unpaid + " and " + own);
        addUser(notices, "LON.ACTIVITY.VIEW", "Your loans with instalments overdue", "/lending/my-work", "red",
                "select count(distinct a.id) from loan_schedule s join loan_application a on a.id = s.application_id where a.status = 'DISBURSED' and s.due_date < curdate() and " + unpaid + " and " + own);
        addUser(notices, "LON.APPLICATION.EDIT", "Loans credit sent back to you", "/lending/pipeline", "red",
                "select count(*) from loan_application a where a.status = 'PENDING' and a.credit_status = 'RETURNED' and a.submitted_on is null and " + own);
        addUser(notices, "LON.CREDIT.VIEW", "Loans waiting for credit review", "/lending/credit-queue", "amber",
                "select count(*) from loan_application a join loan_product p on p.id = a.product_id where a.status = 'PENDING' and a.submitted_on is not null and p.require_credit_review and coalesce(a.credit_status, '') <> 'RECOMMENDED' and a.tenant_id = :tenant and a.company_id = :company");
        addUser(notices, "LON.APPLICATION.APPROVE", "Loans waiting for approval", "/lending/pipeline", "amber",
                "select count(*) from loan_application a join loan_product p on p.id = a.product_id where a.tenant_id = :tenant and a.company_id = :company and (a.status = 'SUBMITTED' or (a.status = 'PENDING' and a.submitted_on is not null and (not p.require_credit_review or a.credit_status = 'RECOMMENDED')))");
        addUser(notices, "LON.APPLICATION.VIEW", "Agreements waiting for the client's signature", "/lending/disbursements", "amber",
                "select count(*) from loan_agreement g join loan_application a on a.id = g.application_id where g.status <> 'SIGNED' and a.status = 'APPROVED' and a.tenant_id = :tenant and a.company_id = :company");
        addUser(notices, "LON.DISBURSE.POST", "Signed loans ready to pay out", "/lending/disbursements", "amber",
                "select count(*) from loan_agreement g join loan_application a on a.id = g.application_id where g.status = 'SIGNED' and a.status = 'APPROVED' and a.tenant_id = :tenant and a.company_id = :company");
        add(notices, "LON.PORTFOLIO.VIEW", "Client loans with instalments overdue", "/lending/portfolio", "red",
                "select count(distinct a.id) from loan_application a join loan_schedule s on s.application_id = a.id "
                        + "where a.status = 'DISBURSED' and s.due_date < curdate() and s.principal + s.interest > s.principal_paid + s.interest_paid + s.interest_waived "
                        + "and a.tenant_id = :tenant and a.company_id = :company %s", "a.branch_id");
        add(notices, "FIN.INVEST.VIEW", "Investments maturing within 30 days", "/investments", "amber",
                "select count(*) from investment where status = 'ACTIVE' and maturity_date <= curdate() + interval 30 day "
                        + "and tenant_id = :tenant and company_id = :company %s", "branch_id");
        add(notices, "AP.ORDER.VIEW", "Purchase orders past their expected date", "/purchasing/orders", "amber",
                "select count(*) from purchase_order where status in ('OPEN','PARTIAL') and not direct and expected_date < curdate() "
                        + "and tenant_id = :tenant and company_id = :company %s", "branch_id");
        add(notices, "REN.LEASE.VIEW", "Leases ending within 60 days", "/rentals/leases", "amber",
                "select count(*) from rental_lease where status = 'ACTIVE' and end_date is not null and end_date <= curdate() + interval 60 day "
                        + "and tenant_id = :tenant and company_id = :company %s", "branch_id");
        add(notices, "REN.MAINT.VIEW", "Urgent or high priority repairs still open", "/m/rental-maintenance", "red",
                "select count(*) from rental_maintenance where status in ('OPEN','ASSIGNED','IN_PROGRESS') and priority in ('URGENT','HIGH') "
                        + "and tenant_id = :tenant and company_id = :company %s", null);
        add(notices, "FLT.DOCUMENT.VIEW", "Vehicle papers expired or expiring within 30 days", "/m/fleet-documents", "red",
                "select count(*) from fleet_document d join fleet_vehicle v on v.id = d.vehicle_id where v.active and v.status <> 'SOLD' and d.expires_on <= curdate() + interval 30 day "
                        + "and d.expires_on = (select max(x.expires_on) from fleet_document x where x.vehicle_id = d.vehicle_id and x.kind = d.kind) "
                        + "and d.tenant_id = :tenant and d.company_id = :company %s", "v.branch_id");
        add(notices, "SET.WEBHOOK.VIEW", "Webhook messages that failed in the last week", "/integrations/webhooks", "red",
                "select count(*) from webhook_delivery d join webhook w on w.id = d.webhook_id where d.status = 'FAILED' "
                        + "and d.created_at > utc_timestamp() - interval 7 day and w.tenant_id = :tenant and w.company_id = :company %s", null);
        RequestContext c = RequestContext.get();
        if (c.permissions().contains("CRM.ACTIVITY.VIEW") && c.email() != null) {
            long mine = jdbc.sql("select count(*) from crm_activity where tenant_id = ? and company_id = ? and done_at is null and due_date < curdate() and lower(owner) = lower(?)")
                    .params(c.tenantId(), c.companyId(), c.email()).query(Long.class).single();
            if (mine > 0) {
                notices.add(new Notice("Your sales follow-ups that are overdue", mine, "/crm/activities", "red"));
            }
        }
        if (c.permissions().contains("DMS.DOCUMENT.VIEW") && c.userId() != null) {
            long tasks = jdbc.sql("""
                    select count(*) from dms_task t join dms_document d on d.id = t.document_id where t.status = 'OPEN' and d.deleted_at is null and d.tenant_id = ? and d.company_id = ?
                    and (lower(t.assignee_email) = lower(?) or t.role_id in (select role_id from user_branch_access where user_id = ? and company_id = ? and not is_deleted))""")
                    .params(c.tenantId(), c.companyId(), c.email(), c.userId(), c.companyId()).query(Long.class).single();
            if (tasks > 0) {
                notices.add(new Notice("Documents waiting for you to review, approve or sign", tasks, "/documents", "amber"));
            }
        }
        if (c.owner() && c.permissions().contains("LOG.BACKUP.VIEW") && backups.problem() != null) {
            notices.add(new Notice("Backups need attention", 1, "/m/backups", "red"));
        }
        add(notices, "CAR.BOOKING.VIEW", "Hire cars due back today or overdue", "/car-hire", "red",
                "select count(*) from car_booking where status = 'OUT' and return_due < curdate() + interval 1 day and tenant_id = :tenant and company_id = :company %s", "branch_id");
        if (c.permissions().contains("CRM.PIPELINE.APPROVE")) {
            long waiting = jdbc.sql("select count(*) from crm_opportunity where tenant_id = ? and company_id = ? and approval_status = 'PENDING'").params(c.tenantId(), c.companyId()).query(Long.class).single();
            if (waiting > 0) {
                notices.add(new Notice("Sales discounts waiting for your approval", waiting, "/crm", "amber"));
            }
        }
        return notices;
    }

    private void addUser(List<Notice> notices, String permission, String title, String route, String tone, String sql) {
        RequestContext c = RequestContext.get();
        if (!c.permissions().contains(permission) || c.userId() == null) {
            return;
        }
        long count = jdbc.sql(sql).param("tenant", c.tenantId()).param("company", c.companyId()).param("user", c.userId()).query(Long.class).single();
        if (count > 0) {
            notices.add(new Notice(title, count, route, tone));
        }
    }

    private void add(List<Notice> notices, String permission, String title, String route, String tone, String sql, String branchColumn) {
        RequestContext c = RequestContext.get();
        if (!c.permissions().contains(permission)) {
            return;
        }
        boolean byBranch = c.branchId() != null && branchColumn != null;
        var query = jdbc.sql(sql.formatted(byBranch ? "and " + branchColumn + " = :branch" : ""))
                .param("tenant", c.tenantId()).param("company", c.companyId());
        long count = (byBranch ? query.param("branch", c.branchId()) : query).query(Long.class).single();
        if (count > 0) {
            notices.add(new Notice(title, count, route, tone));
        }
    }
}
