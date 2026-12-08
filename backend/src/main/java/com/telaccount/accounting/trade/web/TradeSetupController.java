package com.telaccount.accounting.trade.web;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.ledger.domain.Account;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.lookup.CurrencyRepository;
import com.telaccount.accounting.organisation.domain.Company;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.domain.*;
import com.telaccount.accounting.trade.infrastructure.*;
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

/** Customers, suppliers, tax codes and posting accounts of the selected company. */
@RestController
@RequestMapping("/api")
@Transactional
class TradeSetupController {
    private static final Listing PARTIES = Listing.of("code,name,tradingAs,contactName,city,tin,vatNumber,bpNumber,email,phone", "active,customerType", "code,name");
    private static final Listing TAXES = Listing.of("code,name", "active", "code,name,rate");

    record PartyRequest(@NotBlank @Size(max = 150) String name, @Size(max = 30) String code, @Size(max = 40) String tin,
                        @Size(max = 40) String vatNumber, @Email @Size(max = 190) String email, @Size(max = 40) String phone,
                        @Size(max = 300) String address, @Min(0) @Max(3650) int paymentTermsDays,
                        @PositiveOrZero BigDecimal creditLimit, String currencyCode, boolean active,
                        @Pattern(regexp = "Business|Individual") String customerType, @Size(max = 150) String tradingAs,
                        @Size(max = 150) String contactName, @Size(max = 80) String contactTitle, @Size(max = 80) String city,
                        @Size(max = 80) String state, @Size(max = 20) String postalCode, @Size(max = 80) String country,
                        @Size(max = 40) String registrationNumber, @Size(max = 190) String website,
                        @Size(max = 80) String industry, @Size(max = 40) String bpNumber) {
    }

    record TaxRequest(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 100) String name,
                      @NotNull @DecimalMin("0") @DecimalMax("100") @Digits(integer = 3, fraction = 4) BigDecimal rate,
                      Long outputAccountId, Long inputAccountId, Integer fiscalTaxId, boolean active) {
    }

    record PostingView(String id, String name, Long accountId, String account) {
    }

    record PostingRequest(Long accountId) {
    }

    record Choice(Object id, String name) {
    }

    record ProductChoice(Long id, String name, String description, BigDecimal salesPrice, BigDecimal purchasePrice,
                         Long taxCodeId, Long salesAccountId, Long purchaseAccountId, String hsCode) {
    }

    record TaxChoice(Long id, String name, BigDecimal rate) {
    }

    record PartyChoice(Long id, String name, String currencyCode, int paymentTermsDays) {
    }

    private final PartyRepository parties;
    private final TaxCodeRepository taxes;
    private final AccountRepository accounts;
    private final CompanyRepository companies;
    private final CurrencyRepository currencies;
    private final NumberingService numbering;
    private final AccessGuard guard;
    private final JdbcClient jdbc;
    private final LogService logs;
    private final jakarta.validation.Validator validator;

    TradeSetupController(PartyRepository parties, TaxCodeRepository taxes, AccountRepository accounts,
                         CompanyRepository companies, CurrencyRepository currencies, NumberingService numbering,
                         AccessGuard guard, JdbcClient jdbc, LogService logs,
                         jakarta.validation.Validator validator) {
        this.parties = parties;
        this.taxes = taxes;
        this.accounts = accounts;
        this.companies = companies;
        this.currencies = currencies;
        this.numbering = numbering;
        this.guard = guard;
        this.jdbc = jdbc;
        this.logs = logs;
        this.validator = validator;
    }

    @org.springframework.beans.factory.annotation.Autowired
    private com.telaccount.accounting.banking.BankAccounts banks;

    /** Choices for the invoice and payment screens. */
    @GetMapping("/trade-options")
    @Transactional(readOnly = true)
    public Map<String, Object> options() {
        Long company = company();
        List<Account> chart = accounts.findByCompanyIdOrderByCode(company).stream()
                .filter(a -> a.isActive() && a.isPostable()).toList();
        return Map.ofEntries(
                Map.entry("products", jdbc.sql("""
                        select id, concat(code, ' ', name) name, coalesce(description, name) description, sales_price, purchase_price,
                               tax_code_id, sales_account_id, purchase_account_id, hs_code from product
                        where company_id = ? and tenant_id = ? and active and not is_deleted order by name""")
                        .params(company, RequestContext.get().tenantId()).query(ProductChoice.class).list()),
                Map.entry("baseCurrency", companies.findById(company).map(Company::getBaseCurrency).orElseThrow(ApiException::notFound)),
                Map.entry("currencies", currencies.findByActiveTrueOrderByCode().stream()
                        .map(c -> new Choice(c.getCode(), c.getCode())).toList()),
                Map.entry("accounts", chart.stream().map(a -> new Choice(a.getId(), a.getCode() + " " + a.getName())).toList()),
                Map.entry("moneyAccounts", banks.moneyAccounts()),
                Map.entry("invoiceBanks", banks.onInvoices()),
                Map.entry("taxes", taxes.findByCompanyIdOrderByCode(company).stream().filter(TaxCode::isActive)
                        .map(t -> new TaxChoice(t.getId(), t.getCode() + " (" + t.getRate().stripTrailingZeros().toPlainString() + "%)", t.getRate()))
                        .toList()),
                Map.entry("costCentres", jdbc.sql("select id, concat(code, ' ', name) name from cost_centre where company_id = ? and tenant_id = ? and active order by code")
                        .params(company, RequestContext.get().tenantId()).query().listOfRows()),
                Map.entry("customers", choices(company, "CUSTOMER")),
                Map.entry("suppliers", choices(company, "SUPPLIER")));
    }

    private List<PartyChoice> choices(Long company, String kind) {
        return parties.findByCompanyIdAndKindOrderByName(company, kind).stream().filter(Party::isActive)
                .map(p -> new PartyChoice(p.getId(), p.getName(), p.getCurrencyCode(), p.getPaymentTermsDays())).toList();
    }

    // ---- customers and suppliers

    @GetMapping("/customers")
    @PreAuthorize("hasAuthority('AR.CUSTOMER.VIEW')")
    public PageResult<Party> customers(@RequestParam Map<String, String> params) {
        return list("CUSTOMER", params);
    }

    @PostMapping("/customers")
    @PreAuthorize("hasAuthority('AR.CUSTOMER.CREATE')")
    public void createCustomer(@Valid @RequestBody PartyRequest r) {
        create("CUSTOMER", r);
    }

    @PutMapping("/customers/{id}")
    @PreAuthorize("hasAuthority('AR.CUSTOMER.EDIT')")
    public void updateCustomer(@PathVariable long id, @Valid @RequestBody PartyRequest r) {
        save(party("CUSTOMER", id), r);
    }

    @GetMapping("/suppliers")
    @PreAuthorize("hasAuthority('AP.SUPPLIER.VIEW')")
    public PageResult<Party> suppliers(@RequestParam Map<String, String> params) {
        return list("SUPPLIER", params);
    }

    @PostMapping("/suppliers")
    @PreAuthorize("hasAuthority('AP.SUPPLIER.CREATE')")
    public void createSupplier(@Valid @RequestBody PartyRequest r) {
        create("SUPPLIER", r);
    }

    @PutMapping("/suppliers/{id}")
    @PreAuthorize("hasAuthority('AP.SUPPLIER.EDIT')")
    public void updateSupplier(@PathVariable long id, @Valid @RequestBody PartyRequest r) {
        save(party("SUPPLIER", id), r);
    }

    private PageResult<Party> list(String kind, Map<String, String> params) {
        Specification<Party> own = this.<Party>inCompany().and((root, query, cb) -> cb.equal(root.get("kind"), kind));
        return PageResult.of(parties.findAll(PARTIES.<Party>where(params).and(own), PARTIES.page(params)), Function.identity());
    }

    private void create(String kind, PartyRequest r) {
        Party p = new Party();
        p.setCompanyId(company());
        p.setKind(kind);
        // A blank code takes the next number of the configurable sequence.
        Long branch = RequestContext.get().branchId();
        p.setCode(r.code() != null && !r.code().isBlank() ? r.code().trim() : numbering.next(
                numbering.sequence(p.getCompanyId(), branch == null ? 0 : branch, kind),
                branch == null ? headOffice() : branch, LocalDate.now()));
        save(p, r);
    }

    private Long headOffice() {
        return jdbc.sql("select id from branch where company_id = ? and tenant_id = ? order by head_office desc, id limit 1")
                .params(company(), RequestContext.get().tenantId()).query(Long.class).single();
    }

    private Party party(String kind, long id) {
        return parties.findById(id).filter(p -> p.getCompanyId().equals(company()) && p.getKind().equals(kind))
                .orElseThrow(ApiException::notFound);
    }

    private void save(Party p, PartyRequest r) {
        String currency = r.currencyCode() == null || r.currencyCode().isBlank() ? null : r.currencyCode();
        if (currency != null && !currencies.existsByCodeAndActiveTrue(currency)) {
            throw ApiException.bad("Unknown currency");
        }
        if (r.code() != null && !r.code().isBlank()) {
            p.setCode(r.code().trim());
        }
        p.setName(r.name());
        p.setTin(r.tin());
        p.setVatNumber(r.vatNumber());
        p.setEmail(r.email());
        p.setPhone(r.phone());
        p.setAddress(r.address());
        p.setCustomerType(r.customerType() == null ? "Business" : r.customerType());
        p.setTradingAs(r.tradingAs());
        p.setContactName(r.contactName());
        p.setContactTitle(r.contactTitle());
        p.setCity(r.city());
        p.setState(r.state());
        p.setPostalCode(r.postalCode());
        p.setCountry(r.country());
        p.setRegistrationNumber(r.registrationNumber());
        p.setWebsite(r.website());
        p.setIndustry(r.industry());
        p.setBpNumber(r.bpNumber());
        p.setPaymentTermsDays(r.paymentTermsDays());
        p.setCreditLimit(r.creditLimit());
        p.setCurrencyCode(currency);
        p.setActive(r.active());
        parties.save(p);
        logs.audit("SAVE", p.getKind(), p.getId(), null, r);
    }

    @PostMapping("/customers/import")
    @PreAuthorize("hasAuthority('AR.CUSTOMER.CREATE')")
    public Map<String, Integer> importCustomers(@RequestBody List<PartyRequest> rows) {
        if (rows.isEmpty() || rows.size() > 2000) {
            throw ApiException.bad("The file needs between 1 and 2000 customers");
        }
        Set<String> names = new HashSet<>();
        parties.findByCompanyIdAndKindOrderByName(company(), "CUSTOMER").forEach(p -> names.add(p.getName().toLowerCase(Locale.ROOT)));
        int line = 1;
        for (PartyRequest r : rows) {
            line++;
            var problems = validator.validate(r);
            if (!problems.isEmpty()) {
                var first = problems.iterator().next();
                throw ApiException.bad("Row " + line + ": " + first.getPropertyPath() + " " + first.getMessage());
            }
            if (!names.add(r.name().toLowerCase(Locale.ROOT))) {
                throw ApiException.bad("Row " + line + ": " + r.name() + " already exists");
            }
            create("CUSTOMER", r);
        }
        return Map.of("created", rows.size());
    }

    // ---- tax codes

    @GetMapping("/tax-codes")
    @PreAuthorize("hasAuthority('FIN.TAX.VIEW')")
    public PageResult<TaxCode> taxCodes(@RequestParam Map<String, String> params) {
        return PageResult.of(taxes.findAll(TAXES.<TaxCode>where(params).and(inCompany()), TAXES.page(params)), Function.identity());
    }

    @PostMapping("/tax-codes")
    @PreAuthorize("hasAuthority('FIN.TAX.CREATE')")
    public void createTax(@Valid @RequestBody TaxRequest r) {
        TaxCode t = new TaxCode();
        t.setCompanyId(company());
        save(t, r);
    }

    @PutMapping("/tax-codes/{id}")
    @PreAuthorize("hasAuthority('FIN.TAX.EDIT')")
    public void updateTax(@PathVariable long id, @Valid @RequestBody TaxRequest r) {
        TaxCode t = taxes.findById(id).filter(x -> x.getCompanyId().equals(company())).orElseThrow(ApiException::notFound);
        boolean used = jdbc.sql("select exists(select 1 from trade_line where tax_code_id = ?)").param(id)
                .query(Boolean.class).single();
        if (used && t.getRate().compareTo(r.rate()) != 0) {
            replace(t, r);
            return;
        }
        save(t, r);
    }

    /**
     * A new rate for a code already on documents: the old one is kept, renamed and switched off, so those documents keep
     * meaning what they said, and the new rate takes over its name, products, leases and unfinished orders.
     */
    private void replace(TaxCode old, TaxRequest r) {
        guard.requireCompanyWide();
        String suffix = "-" + old.getRate().stripTrailingZeros().toPlainString();
        String stem = old.getCode().substring(0, Math.min(old.getCode().length(), 20 - suffix.length() - 2));
        Set<String> taken = taxes.findByCompanyIdOrderByCode(company()).stream().map(TaxCode::getCode).collect(java.util.stream.Collectors.toSet());
        String retired = stem + suffix;
        for (int n = 2; taken.contains(retired); n++) {
            retired = stem + suffix + "-" + n;
        }
        old.setCode(retired);
        old.setActive(false);
        taxes.saveAndFlush(old);
        TaxCode next = new TaxCode();
        next.setCompanyId(company());
        save(next, r);
        taxes.flush();
        long tenant = RequestContext.get().tenantId();
        jdbc.sql("update product set tax_code_id = ? where tax_code_id = ? and tenant_id = ?").params(next.getId(), old.getId(), tenant).update();
        jdbc.sql("update rental_lease set tax_code_id = ? where tax_code_id = ? and tenant_id = ?").params(next.getId(), old.getId(), tenant).update();
        // Tax is charged at the rate in force when the invoice is raised.
        jdbc.sql("update sales_order_line l join sales_order o on o.id = l.order_id set l.tax_code_id = ? "
                        + "where l.tax_code_id = ? and o.tenant_id = ? and o.status in ('DRAFT', 'SENT', 'OPEN', 'PARTIAL', 'APPROVED')")
                .params(next.getId(), old.getId(), tenant).update();
        jdbc.sql("update purchase_order_line l join purchase_order o on o.id = l.order_id set l.tax_code_id = ? "
                        + "where l.tax_code_id = ? and o.tenant_id = ? and o.status in ('DRAFT', 'OPEN', 'PARTIAL', 'APPROVED')")
                .params(next.getId(), old.getId(), tenant).update();
    }

    private void save(TaxCode t, TaxRequest r) {
        guard.requireCompanyWide();
        requireAccount(r.outputAccountId());
        requireAccount(r.inputAccountId());
        requireTaxAccounts(r);
        t.setCode(r.code().trim());
        t.setName(r.name());
        t.setRate(r.rate());
        t.setOutputAccountId(r.outputAccountId());
        t.setInputAccountId(r.inputAccountId());
        t.setFiscalTaxId(r.fiscalTaxId());
        t.setActive(r.active());
        taxes.save(t);
        logs.audit("SAVE", "TaxCode", t.getId(), null, r);
    }

    /** VAT collected is owed to ZIMRA, and VAT paid is claimed back: neither is money in a till or bank. */
    private void requireTaxAccounts(TaxRequest r) {
        if (r.outputAccountId() != null && jdbc.sql("select count(*) from account where id = ? and account_type = 'LIABILITY'")
                .param(r.outputAccountId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Tax on sales is owed to ZIMRA: choose a liability account such as VAT output, or leave it empty for the default");
        }
        if (r.inputAccountId() != null && jdbc.sql("""
                        select count(*) from account a where a.id = ? and a.account_type in ('ASSET', 'LIABILITY')
                        and a.code not in ('1100', '1110', '1400') and not exists (select 1 from bank_account b where b.account_id = a.id)""")
                .param(r.inputAccountId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Tax on purchases cannot go to a cash or bank account: choose VAT input, or leave it empty for the default");
        }
    }

    // ---- posting accounts

    @GetMapping("/posting-accounts")
    @PreAuthorize("hasAuthority('FIN.POSTING.VIEW')")
    public PageResult<PostingView> postingAccounts(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<PostingView> rows = jdbc.sql("""
                        select k.code id, k.name, coalesce(p.account_id, d.id) account_id,
                               concat(a.code, ' ', a.name) account
                        from posting_key k
                        left join posting_account p on p.posting_key = k.code and p.company_id = ? and p.tenant_id = ?
                        left join account d on d.code = k.default_account_code and d.company_id = ? and d.tenant_id = ?
                        left join account a on a.id = coalesce(p.account_id, d.id)
                        order by k.sort_order""")
                .params(company(), c.tenantId(), company(), c.tenantId()).query(PostingView.class).list();
        return Listing.inMemory(rows, params, r -> r.id() + " " + r.name() + " " + r.account());
    }

    @PutMapping("/posting-accounts/{key}")
    @PreAuthorize("hasAuthority('FIN.POSTING.EDIT')")
    public void setPostingAccount(@PathVariable String key, @RequestBody PostingRequest r) {
        guard.requireCompanyWide();
        if (r.accountId() == null) {
            throw ApiException.bad("Choose an account");
        }
        requireAccount(r.accountId());
        jdbc.sql("""
                        insert into posting_account (tenant_id, company_id, posting_key, account_id) values (?, ?, ?, ?)
                        on duplicate key update account_id = ?""")
                .params(RequestContext.get().tenantId(), company(), key, r.accountId(), r.accountId()).update();
        logs.audit("SAVE", "PostingAccount", key, null, r);
    }

    private void requireAccount(Long id) {
        if (id != null && accounts.findById(id)
                .filter(a -> a.getCompanyId().equals(company()) && a.isPostable()).isEmpty()) {
            throw ApiException.bad("Choose a posting account of this company");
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
