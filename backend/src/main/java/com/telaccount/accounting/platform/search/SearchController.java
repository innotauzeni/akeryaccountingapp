package com.telaccount.accounting.platform.search;

import com.telaccount.accounting.identity.domain.AppUser;
import com.telaccount.accounting.identity.infrastructure.AppUserRepository;
import com.telaccount.accounting.identity.infrastructure.RoleRepository;
import com.telaccount.accounting.organisation.domain.Branch;
import com.telaccount.accounting.organisation.domain.Company;
import com.telaccount.accounting.organisation.domain.Tenant;
import com.telaccount.accounting.organisation.infrastructure.BranchRepository;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.organisation.infrastructure.TenantRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.SystemErrorLog;
import com.telaccount.accounting.platform.logging.SystemErrorLogRepository;
import com.telaccount.accounting.platform.query.Listing;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/**
 * Global search. Each source declares the permission needed to see it, so results never exceed the menu.
 * New modules add one source here.
 */
@RestController
class SearchController {
    record Hit(String type, String title, String subtitle, String route, String term) {
    }

    private interface Source {
        List<Hit> find(String term, Map<String, String> params);
    }

    private final Map<String, Source> sources = new LinkedHashMap<>();

    SearchController(AppUserRepository users, RoleRepository roles, CompanyRepository companies,
                     BranchRepository branches, TenantRepository tenants, SystemErrorLogRepository errors,
                     com.telaccount.accounting.ledger.infrastructure.JournalRepository journals,
                     com.telaccount.accounting.ledger.infrastructure.AccountRepository accounts,
                     com.telaccount.accounting.trade.infrastructure.PartyRepository parties,
                     com.telaccount.accounting.trade.infrastructure.TradeDocumentRepository trade) {
        Listing party = Listing.of("code,name,tin,vatNumber,email", "", "");
        for (String[] k : new String[][]{{"AR.CUSTOMER.VIEW", "CUSTOMER", "Customer", "/m/customers"},
                {"AP.SUPPLIER.VIEW", "SUPPLIER", "Supplier", "/m/suppliers"}}) {
            sources.put(k[0], (q, p) -> {
                Specification<com.telaccount.accounting.trade.domain.Party> scope = (root, query, cb) -> cb.and(
                        cb.equal(root.get("companyId"), RequestContext.get().companyId()), cb.equal(root.get("kind"), k[1]));
                return parties.findAll(party.<com.telaccount.accounting.trade.domain.Party>where(p).and(scope), party.page(p))
                        .map(x -> new Hit(k[2], x.getName(), x.getCode(), k[3], x.getCode())).getContent();
            });
        }
        Listing document = Listing.of("documentNumber,reference", "", "");
        for (var kind : com.telaccount.accounting.trade.application.Kind.values()) {
            sources.put(kind.permission + ".VIEW", (q, p) -> {
                RequestContext c = RequestContext.get();
                Specification<com.telaccount.accounting.trade.domain.TradeDocument> scope = (root, query, cb) -> cb.and(
                        cb.equal(root.get("companyId"), c.companyId()), cb.equal(root.get("documentType"), kind.documentType),
                        c.branchId() == null ? cb.conjunction() : cb.equal(root.get("branchId"), c.branchId()));
                return trade.findAll(document.<com.telaccount.accounting.trade.domain.TradeDocument>where(p).and(scope), document.page(p))
                        .map(d -> new Hit("Document", d.getDocumentNumber() == null ? "Draft " + d.getId() : d.getDocumentNumber(),
                                d.getStatus(), "/trade/" + kind.slug, d.getDocumentNumber())).getContent();
            });
        }
        Listing journal = Listing.of("journalNumber,description,reference", "", "");
        sources.put("FIN.JOURNAL.VIEW", (q, p) -> {
            RequestContext c = RequestContext.get();
            Specification<com.telaccount.accounting.ledger.domain.Journal> scope = (root, query, cb) -> cb.and(
                    cb.equal(root.get("companyId"), c.companyId()),
                    c.branchId() == null ? cb.conjunction() : cb.equal(root.get("branchId"), c.branchId()));
            return journals.findAll(journal.<com.telaccount.accounting.ledger.domain.Journal>where(p).and(scope), journal.page(p))
                    .map(j -> new Hit("Journal", j.getJournalNumber() == null ? "Draft " + j.getId() : j.getJournalNumber(),
                            j.getDescription(), "/journals", j.getJournalNumber() == null ? j.getDescription() : j.getJournalNumber()))
                    .getContent();
        });
        Listing account = Listing.of("code,name", "", "");
        sources.put("FIN.ACCOUNT.VIEW", (q, p) -> {
            Specification<com.telaccount.accounting.ledger.domain.Account> scope = (root, query, cb) ->
                    cb.equal(root.get("companyId"), RequestContext.get().companyId());
            return accounts.findAll(account.<com.telaccount.accounting.ledger.domain.Account>where(p).and(scope), account.page(p))
                    .map(a -> new Hit("Account", a.getCode() + " " + a.getName(), a.getAccountType(), "/m/accounts", a.getCode()))
                    .getContent();
        });
        Listing company = Listing.of("code,name,vatNumber,taxNumber", "", "");
        sources.put("ORG.COMPANY.VIEW", (q, p) -> companies.findAll(company.<Company>where(p), company.page(p))
                .map(c -> new Hit("Company", c.getName(), c.getCode(), "/m/companies", c.getCode())).getContent());
        Listing branch = Listing.of("code,name,address", "", "");
        sources.put("ORG.BRANCH.VIEW", (q, p) -> {
            Specification<Branch> inCompany = (root, query, cb) -> cb.equal(root.get("companyId"), RequestContext.get().companyId());
            return branches.findAll(branch.<Branch>where(p).and(inCompany), branch.page(p))
                    .map(b -> new Hit("Branch", b.getName(), b.getCode(), "/m/branches", b.getCode())).getContent();
        });
        Listing user = Listing.of("email,fullName,username", "", "");
        sources.put("SEC.USER.VIEW", (q, p) -> {
            RequestContext c = RequestContext.get();
            Specification<AppUser> members = (root, query, cb) -> cb.and(cb.equal(root.get("tenantId"), c.tenantId()),
                    c.owner() ? cb.conjunction() : cb.isFalse(root.get("systemOwner")));
            return users.findAll(user.<AppUser>where(p).and(members), user.page(p))
                    .map(u -> new Hit("User", u.getFullName(), u.getEmail(), "/m/users", u.getEmail())).getContent();
        });
        sources.put("SEC.ROLE.VIEW", (q, p) -> roles.findAllByOrderByName().stream()
                .filter(r -> r.getName().toLowerCase().contains(q.toLowerCase())).limit(5)
                .map(r -> new Hit("Role", r.getName(), r.getDescription(), "/roles", r.getName())).toList());
        Listing error = Listing.of("message,correlationId,endpoint", "", "");
        sources.put("LOG.ERROR.VIEW", (q, p) -> RequestContext.get().companyWide()
                ? errors.findAll(error.<SystemErrorLog>where(p), error.page(p))
                        .map(e -> new Hit("Error", e.getMessage(), e.getCorrelationId(), "/m/errors", e.getCorrelationId())).getContent()
                : List.of());
        Listing tenant = Listing.of("name", "", "");
        sources.put("PLT.TENANT.VIEW", (q, p) -> tenants.findAll(tenant.<Tenant>where(p), tenant.page(p))
                .map(t -> new Hit("Organisation", t.getName(), t.isActive() ? "Active" : "Suspended", "/m/tenants", t.getName())).getContent());
        sources.put("PLT.USER.VIEW", (q, p) -> users.findAll(user.<AppUser>where(p), user.page(p))
                .map(u -> new Hit("Any user", u.getFullName(), u.getEmail(), "/m/platform-users", u.getEmail())).getContent());
    }

    @GetMapping("/api/search")
    List<Hit> search(@RequestParam String q) {
        String term = q.trim();
        if (term.length() < 2) {
            return List.of();
        }
        Set<String> granted = RequestContext.get().permissions();
        Map<String, String> params = Map.of("q", term, "size", "5");
        return sources.entrySet().stream().filter(e -> granted.contains(e.getKey()))
                .flatMap(e -> e.getValue().find(term, params).stream()).toList();
    }
}
