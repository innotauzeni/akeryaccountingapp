package com.telaccount.accounting.identity.web;

import com.telaccount.accounting.platform.context.RequestContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.*;

/**
 * Who can do two things that one person should not be able to do alone, such as enter a bill and approve it.
 * Each rule pairs two permissions. A person is flagged when the roles they hold in one branch (or company-wide) between them include both.
 */
@RestController
@RequestMapping("/api/security")
class SeparationController {
    record Rule(String code, String risk, String title, String first, String second) {
    }

    record Finding(String rule, String risk, String title, String firstPermission, String secondPermission, Long userId, String user, String email, String branch, List<String> roles, boolean singleRole) {
    }

    record Report(List<Rule> rules, List<Finding> findings, int people) {
    }

    static final List<Rule> RULES = List.of(
            new Rule("JNL", "HIGH", "Enters and approves journals", "FIN.JOURNAL.CREATE", "FIN.JOURNAL.APPROVE"),
            new Rule("INV", "HIGH", "Raises and approves sales invoices", "AR.INVOICE.CREATE", "AR.INVOICE.APPROVE"),
            new Rule("BIL", "HIGH", "Enters and approves supplier bills", "AP.BILL.CREATE", "AP.BILL.APPROVE"),
            new Rule("PO", "MEDIUM", "Raises and approves purchase orders", "AP.ORDER.CREATE", "AP.ORDER.APPROVE"),
            new Rule("SO", "MEDIUM", "Raises and approves sales orders", "AR.ORDER.CREATE", "AR.ORDER.APPROVE"),
            new Rule("CRN", "HIGH", "Raises and approves credit notes", "AR.CREDIT.CREATE", "AR.CREDIT.APPROVE"),
            new Rule("VEN", "HIGH", "Creates suppliers and pays them", "AP.SUPPLIER.CREATE", "AP.PAYMENT.CREATE"),
            new Rule("PAY", "HIGH", "Enters supplier bills and pays them", "AP.BILL.CREATE", "AP.PAYMENT.CREATE"),
            new Rule("RCP", "MEDIUM", "Takes receipts and writes them off with credit notes", "AR.RECEIPT.CREATE", "AR.CREDIT.CREATE"),
            new Rule("REC", "MEDIUM", "Spends cash and reconciles the bank", "CSH.SPEND.CREATE", "CSH.RECON.CREATE"),
            new Rule("WAG", "HIGH", "Adds employees and approves the pay run", "PAY.EMPLOYEE.CREATE", "PAY.RUN.APPROVE"),
            new Rule("RUN", "MEDIUM", "Prepares and approves the pay run", "PAY.RUN.CREATE", "PAY.RUN.APPROVE"),
            new Rule("LON", "HIGH", "Captures and approves loan applications", "LON.APPLICATION.CREATE", "LON.APPLICATION.APPROVE"),
            new Rule("DIS", "HIGH", "Approves loans and pays them out", "LON.APPLICATION.APPROVE", "LON.DISBURSE.POST"),
            new Rule("BUD", "LOW", "Sets and approves budgets", "FIN.BUDGET.CREATE", "FIN.BUDGET.APPROVE"),
            new Rule("SEC", "HIGH", "Manages users and posts journals", "SEC.USER.CREATE", "FIN.JOURNAL.POST"),
            new Rule("ACC", "HIGH", "Gives access and approves journals", "SEC.ACCESS.CREATE", "FIN.JOURNAL.APPROVE"));

    private final JdbcClient jdbc;

    SeparationController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/separation")
    @PreAuthorize("hasAuthority('SEC.SOD.VIEW')")
    Report report() {
        RequestContext c = RequestContext.get();
        record Held(long userId, String name, String email, Long branchId, String branch, String role, String permission) {
        }
        List<Held> held = jdbc.sql("""
                        select a.user_id, u.full_name, u.email, a.branch_id, b.name branch, r.name role, p.name permission
                        from user_branch_access a
                        join app_user u on u.id = a.user_id and u.active = 1 and u.is_deleted = 0 and u.system_owner = 0
                        join role r on r.id = a.role_id and r.is_deleted = 0
                        join role_permission rp on rp.role_id = r.id and rp.is_deleted = 0
                        join permission p on p.id = rp.permission_id
                        left join branch b on b.id = a.branch_id
                        where a.tenant_id = ? and a.company_id = ? and a.is_deleted = 0""")
                .params(c.tenantId(), c.companyId())
                .query((rs, n) -> new Held(rs.getLong(1), rs.getString(2), rs.getString(3), (Long) rs.getObject(4), rs.getString(5), rs.getString(6), rs.getString(7))).list();

        // A person with all-branch access holds those permissions in every branch, so they count against each branch too
        record Scope(long userId, Long branchId) {
        }
        Map<Scope, List<Held>> byScope = new LinkedHashMap<>();
        for (Held h : held) {
            byScope.computeIfAbsent(new Scope(h.userId(), h.branchId()), k -> new ArrayList<>()).add(h);
        }
        List<Finding> findings = new ArrayList<>();
        Set<Long> people = new HashSet<>();
        for (Map.Entry<Scope, List<Held>> e : byScope.entrySet()) {
            // everything this person holds here, plus what they hold company-wide
            List<Held> all = new ArrayList<>(e.getValue());
            if (e.getKey().branchId() != null) {
                all.addAll(byScope.getOrDefault(new Scope(e.getKey().userId(), null), List.of()));
            }
            Held any = e.getValue().getFirst();
            for (Rule r : RULES) {
                List<Held> one = all.stream().filter(h -> h.permission().equals(r.first())).toList();
                List<Held> two = all.stream().filter(h -> h.permission().equals(r.second())).toList();
                if (one.isEmpty() || two.isEmpty()) {
                    continue;
                }
                Set<String> roles = new TreeSet<>();
                one.forEach(h -> roles.add(h.role()));
                two.forEach(h -> roles.add(h.role()));
                boolean single = one.stream().anyMatch(a -> two.stream().anyMatch(b -> a.role().equals(b.role())));
                findings.add(new Finding(r.code(), r.risk(), r.title(), r.first(), r.second(), any.userId(), any.name(), any.email(),
                        any.branchId() == null ? "All branches" : any.branch(), List.copyOf(roles), single));
                people.add(any.userId());
            }
        }
        // A company-wide holder is already reported against "All branches": drop the duplicate branch rows for the same people and rule
        Set<String> wide = new HashSet<>();
        findings.stream().filter(f -> f.branch().equals("All branches")).forEach(f -> wide.add(f.userId() + f.rule()));
        findings.removeIf(f -> !f.branch().equals("All branches") && wide.contains(f.userId() + f.rule()));
        Comparator<String> risk = Comparator.comparingInt(s -> switch (s) { case "HIGH" -> 0; case "MEDIUM" -> 1; default -> 2; });
        findings.sort(Comparator.comparing(Finding::risk, risk).thenComparing(Finding::user).thenComparing(Finding::title));
        return new Report(RULES, findings, people.size());
    }
}
