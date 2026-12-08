package com.telaccount.accounting.ledger.web;

import com.telaccount.accounting.identity.application.AccessGuard;
import com.telaccount.accounting.identity.infrastructure.RoleRepository;
import com.telaccount.accounting.ledger.domain.*;
import com.telaccount.accounting.ledger.infrastructure.*;
import com.telaccount.accounting.lookup.CurrencyRepository;
import com.telaccount.accounting.organisation.domain.Company;
import com.telaccount.accounting.organisation.infrastructure.BranchRepository;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.*;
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
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Company-level ledger master data. Anyone allowed may read; changing it needs company-wide access. */
@RestController
@RequestMapping("/api")
@Transactional
class LedgerSetupController {
    private static final Listing ACCOUNTS = Listing.of("code,name", "accountType,active,postable", "code,name,accountType");
    private static final Listing RATES = Listing.of("currencyCode", "currencyCode", "rateDate,currencyCode");
    private static final Listing PERIODS = Listing.of("name", "open,fiscalYearId", "startDate,name");

    record AccountRequest(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 150) String name,
                          @NotBlank @Pattern(regexp = "ASSET|LIABILITY|EQUITY|INCOME|EXPENSE") String accountType,
                          Long parentId, boolean postable, String currencyCode, boolean active,
                          @Size(max = 250) String description, Long categoryId) {
    }

    record Flag(boolean value) {
    }

    record Category(Long id, String accountType, String name) {
    }

    record ImportRow(@NotBlank String code, @NotBlank String name, @NotBlank String accountType, String parentCode,
                     Boolean postable, String category, String description) {
    }

    record RateRequest(@NotBlank String currencyCode, @NotNull LocalDate rateDate,
                       @NotNull @DecimalMin(value = "0", inclusive = false) @Digits(integer = 9, fraction = 10) BigDecimal rate) {
    }

    record YearRequest(@NotBlank @Size(max = 40) String name, @NotNull LocalDate startDate) {
    }

    record Active(boolean active) {
    }

    record PeriodView(Long id, String year, String name, LocalDate startDate, LocalDate endDate, boolean active) {
    }

    record SequenceView(Long id, String documentType, Long branchId, String branch, String pattern, String resetPeriod,
                        String assignOn, long startNumber, String preview) {
    }

    record SequenceRequest(@NotBlank String documentType, Long branchId, @NotBlank String pattern,
                           @NotBlank @Pattern(regexp = "NEVER|YEAR|MONTH") String resetPeriod,
                           @NotBlank @Pattern(regexp = "SAVE|POST") String assignOn, @Min(1) long startNumber) {
    }

    record Choice(Object id, String name) {
    }

    private final AccountRepository accounts;
    private final ExchangeRateRepository rates;
    private final FiscalYearRepository years;
    private final AccountingPeriodRepository periods;
    private final NumberSequenceRepository sequences;
    private final RoleRepository roles;
    private final BranchRepository branches;
    private final CompanyRepository companies;
    private final CurrencyRepository currencies;
    private final AccessGuard guard;
    private final JdbcClient jdbc;
    private final LogService logs;

    LedgerSetupController(AccountRepository accounts, ExchangeRateRepository rates, FiscalYearRepository years,
                          AccountingPeriodRepository periods, NumberSequenceRepository sequences,
                          RoleRepository roles,
                          BranchRepository branches, CompanyRepository companies, CurrencyRepository currencies,
                          AccessGuard guard, JdbcClient jdbc, LogService logs) {
        this.accounts = accounts;
        this.rates = rates;
        this.years = years;
        this.periods = periods;
        this.sequences = sequences;
        this.roles = roles;
        this.branches = branches;
        this.companies = companies;
        this.currencies = currencies;
        this.guard = guard;
        this.jdbc = jdbc;
        this.logs = logs;
    }

    /** Choices for the ledger screens of the selected company. */
    @GetMapping("/ledger/options")
    @Transactional(readOnly = true)
    public Map<String, Object> options() {
        Long company = company();
        List<Account> chart = accounts.findByCompanyIdOrderByCode(company);
        return Map.of(
                "baseCurrency", companies.findById(company).map(Company::getBaseCurrency).orElseThrow(ApiException::notFound),
                "currencies", currencies.findByActiveTrueOrderByCode().stream()
                        .map(c -> new Choice(c.getCode(), c.getCode())).toList(),
                "accounts", chart.stream().filter(a -> a.isActive() && a.isPostable())
                        .map(a -> new Choice(a.getId(), a.getCode() + " " + a.getName())).toList(),
                "parents", chart.stream().filter(a -> !a.isPostable())
                        .map(a -> new Choice(a.getId(), a.getCode() + " " + a.getName())).toList(),
                "branches", branches.findByCompanyIdOrderByName(company).stream()
                        .map(b -> new Choice(b.getId(), b.getName())).toList(),
                "costCentres", jdbc.sql("select id, concat(code, ' ', name) name from cost_centre where company_id = ? and tenant_id = ? and active order by code")
                        .params(company, RequestContext.get().tenantId()).query().listOfRows(),
                "roles", roles.findAllByOrderByName().stream().map(r -> new Choice(r.getId(), r.getName())).toList(),
                "numberedTypes", jdbc.sql("select code id, name from document_type order by name")
                        .query((rs, i) -> new Choice(rs.getString("id"), rs.getString("name"))).list(),
                "documentTypes", jdbc.sql("select code id, name from document_type where " + "approve_permission is not null order by name")
                        .query((rs, i) -> new Choice(rs.getString("id"), rs.getString("name"))).list());
    }

    // ---- chart of accounts

    @GetMapping("/accounts")
    @PreAuthorize("hasAuthority('FIN.ACCOUNT.VIEW')")
    public PageResult<Account> accounts(@RequestParam Map<String, String> params) {
        return PageResult.of(accounts.findAll(ACCOUNTS.<Account>where(params).and(inCompany()), ACCOUNTS.page(params)),
                Function.identity());
    }

    /** The whole chart at once, for the chart of accounts screen. */
    @GetMapping("/accounts/all")
    @PreAuthorize("hasAuthority('FIN.ACCOUNT.VIEW')")
    public Map<String, Object> chart() {
        return Map.of("accounts", accounts.findByCompanyIdOrderByCode(company()), "categories", categories(),
                "baseCurrency", companies.findById(company()).map(Company::getBaseCurrency).orElseThrow(ApiException::notFound));
    }

    /** A locked account cannot be edited or deactivated until it is unlocked. */
    @PutMapping("/accounts/{id}/lock")
    @PreAuthorize("hasAuthority('FIN.ACCOUNT.EDIT')")
    public void lock(@PathVariable long id, @RequestBody Flag body) {
        guard.requireCompanyWide();
        Account a = own(id);
        a.setLocked(body.value());
        logs.audit(body.value() ? "LOCK" : "UNLOCK", "Account", id, null, Map.of("code", a.getCode()));
    }

    @PutMapping("/accounts/{id}/active")
    @PreAuthorize("hasAuthority('FIN.ACCOUNT.EDIT')")
    public void activate(@PathVariable long id, @RequestBody Flag body) {
        guard.requireCompanyWide();
        Account a = unlocked(own(id));
        if (!body.value() && jdbc.sql("select coalesce(sum(debit - credit), 0) <> 0 from account_daily_balance where account_id = ?")
                .param(id).query(Boolean.class).single()) {
            throw ApiException.bad("An account with a balance cannot be deactivated");
        }
        a.setActive(body.value());
        logs.audit(body.value() ? "ACTIVATE" : "DEACTIVATE", "Account", id, null, Map.of("code", a.getCode()));
    }

    /** All rows are saved, or none: the first problem is reported with its row number. */
    @PostMapping("/accounts/import")
    @PreAuthorize("hasAuthority('FIN.ACCOUNT.CREATE')")
    public Map<String, Integer> importAccounts(@RequestBody List<ImportRow> rows) {
        guard.requireCompanyWide();
        if (rows.isEmpty() || rows.size() > 2000) {
            throw ApiException.bad("The file needs between 1 and 2000 accounts");
        }
        Map<String, Account> known = new HashMap<>();
        accounts.findByCompanyIdOrderByCode(company()).forEach(a -> known.put(a.getCode(), a));
        Map<String, Category> byName = new HashMap<>();
        categories().forEach(c -> byName.put(c.name().toLowerCase(Locale.ROOT), c));
        Set<String> headings = rows.stream().map(ImportRow::parentCode).filter(Objects::nonNull).map(String::trim).collect(Collectors.toSet());
        List<ImportRow> pending = new ArrayList<>(rows);
        int created = 0;
        // Parents may appear after their children in the file, so take what can be placed on each pass.
        while (!pending.isEmpty()) {
            boolean progressed = false;
            for (Iterator<ImportRow> it = pending.iterator(); it.hasNext(); ) {
                ImportRow row = it.next();
                int line = rows.indexOf(row) + 2;
                String code = row.code() == null ? "" : row.code().trim();
                String parent = blankToNull(row.parentCode());
                if (parent != null && !known.containsKey(parent.trim())) {
                    continue;
                }
                String type = String.valueOf(row.accountType()).trim().toUpperCase(Locale.ROOT);
                if (code.isEmpty() || code.length() > 20 || row.name() == null || row.name().isBlank() || row.name().length() > 150
                        || !List.of("ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE").contains(type)) {
                    throw ApiException.bad("Row " + line + ": check the code, name and type");
                }
                if (known.containsKey(code)) {
                    throw ApiException.bad("Row " + line + ": account " + code + " already exists");
                }
                String categoryName = blankToNull(row.category());
                Category category = categoryName == null ? null : byName.get(categoryName.trim().toLowerCase(Locale.ROOT));
                if (categoryName != null && category == null) {
                    throw ApiException.bad("Row " + line + ": unknown sub-type " + categoryName);
                }
                Account a = new Account();
                a.setCompanyId(company());
                boolean postable = !headings.contains(code) && (row.postable() == null || row.postable());
                try {
                    save(a, new AccountRequest(code, row.name().trim(), type, parent == null ? null : known.get(parent.trim()).getId(),
                            postable, null, true, row.description(), category == null ? null : category.id()));
                } catch (ApiException e) {
                    throw ApiException.bad("Row " + line + ": " + e.getMessage());
                }
                known.put(code, a);
                it.remove();
                created++;
                progressed = true;
            }
            if (!progressed) {
                throw ApiException.bad("Unknown parent code " + pending.getFirst().parentCode());
            }
        }
        return Map.of("created", created);
    }

    private List<Category> categories() {
        return jdbc.sql("select id, account_type, name from account_category order by sort_order").query(Category.class).list();
    }

    private Account own(long id) {
        return accounts.findById(id).filter(x -> x.getCompanyId().equals(company())).orElseThrow(ApiException::notFound);
    }

    private static Account unlocked(Account a) {
        if (a.isLocked()) {
            throw ApiException.bad("Account " + a.getCode() + " is locked");
        }
        return a;
    }

    @PostMapping("/accounts")
    @PreAuthorize("hasAuthority('FIN.ACCOUNT.CREATE')")
    public void createAccount(@Valid @RequestBody AccountRequest r) {
        guard.requireCompanyWide();
        Account a = new Account();
        a.setCompanyId(company());
        save(a, r);
    }

    @PutMapping("/accounts/{id}")
    @PreAuthorize("hasAuthority('FIN.ACCOUNT.EDIT')")
    public void updateAccount(@PathVariable long id, @Valid @RequestBody AccountRequest r) {
        guard.requireCompanyWide();
        Account a = unlocked(own(id));
        boolean used = jdbc.sql("select exists(select 1 from journal_line where account_id = ?)").param(id)
                .query(Boolean.class).single();
        if (used && (!a.getAccountType().equals(r.accountType()) || !r.postable())) {
            throw ApiException.bad("The type of an account with entries cannot change, and it cannot become a heading");
        }
        if (r.postable() && accounts.existsByParentId(id)) {
            throw ApiException.bad("An account with sub-accounts must stay a heading");
        }
        save(a, r);
    }

    @PostMapping("/accounts/standard")
    @PreAuthorize("hasAuthority('FIN.ACCOUNT.CREATE')")
    public Map<String, Integer> standardChart() {
        guard.requireCompanyWide();
        Long company = company();
        if (!accounts.findByCompanyIdOrderByCode(company).isEmpty()) {
            throw ApiException.bad("This company already has accounts");
        }
        record Template(String code, String name, String accountType, String parentCode, boolean postable, Long categoryId) {
        }
        Map<String, Long> ids = new HashMap<>();
        // Parents sort before their children by code.
        jdbc.sql("select t.code, t.name, t.account_type, t.parent_code, t.postable, c.id category_id from account_template t "
                + "left join account_category c on c.name = t.category order by t.code")
                .query(Template.class).list().forEach(t -> {
                    Account a = new Account();
                    a.setCompanyId(company);
                    a.setCode(t.code());
                    a.setName(t.name());
                    a.setAccountType(t.accountType());
                    a.setParentId(ids.get(t.parentCode()));
                    a.setPostable(t.postable());
                    a.setCategoryId(t.categoryId());
                    ids.put(t.code(), accounts.save(a).getId());
                });
        logs.audit("CREATE", "ChartOfAccounts", company, null, Map.of("accounts", ids.size()));
        return Map.of("created", ids.size());
    }

    private void save(Account a, AccountRequest r) {
        if (r.parentId() != null) {
            Account parent = accounts.findById(r.parentId()).filter(p -> p.getCompanyId().equals(a.getCompanyId()))
                    .orElseThrow(() -> ApiException.bad("Unknown parent account"));
            if (parent.isPostable() || !parent.getAccountType().equals(r.accountType()) || parent.getId().equals(a.getId())) {
                throw ApiException.bad("The parent must be a heading account of the same type");
            }
            for (Account p = parent; p.getParentId() != null; p = accounts.findById(p.getParentId()).orElseThrow()) {
                if (p.getParentId().equals(a.getId())) {
                    throw ApiException.bad("An account cannot sit under itself");
                }
            }
        }
        String currency = blankToNull(r.currencyCode());
        if (r.categoryId() != null && categories().stream()
                .noneMatch(x -> x.id().equals(r.categoryId()) && x.accountType().equals(r.accountType()))) {
            throw ApiException.bad("That sub-type belongs to another account type");
        }
        a.setDescription(blankToNull(r.description()));
        a.setCategoryId(r.categoryId());
        a.setCode(r.code().trim());
        a.setName(r.name());
        a.setAccountType(r.accountType());
        a.setParentId(r.parentId());
        a.setPostable(r.postable());
        a.setCurrencyCode(currency);
        a.setActive(r.active());
        accounts.save(a);
        logs.audit("SAVE", "Account", a.getId(), null, r);
    }

    // ---- exchange rates

    @GetMapping("/rates")
    @PreAuthorize("hasAuthority('FIN.RATE.VIEW')")
    public PageResult<ExchangeRate> rates(@RequestParam Map<String, String> params) {
        return PageResult.of(rates.findAll(RATES.<ExchangeRate>where(params).and(inCompany()), RATES.page(params)),
                Function.identity());
    }

    @PostMapping("/rates")
    @PreAuthorize("hasAuthority('FIN.RATE.CREATE')")
    public void createRate(@Valid @RequestBody RateRequest r) {
        ExchangeRate rate = new ExchangeRate();
        rate.setCompanyId(company());
        save(rate, r);
    }

    @PutMapping("/rates/{id}")
    @PreAuthorize("hasAuthority('FIN.RATE.EDIT')")
    public void updateRate(@PathVariable long id, @Valid @RequestBody RateRequest r) {
        save(rates.findById(id).filter(x -> x.getCompanyId().equals(company())).orElseThrow(ApiException::notFound), r);
    }

    private void save(ExchangeRate rate, RateRequest r) {
        guard.requireCompanyWide();
        if (!currencies.existsByCodeAndActiveTrue(r.currencyCode())) {
            throw ApiException.bad("Unknown currency");
        }
        rate.setCurrencyCode(r.currencyCode());
        rate.setRateDate(r.rateDate());
        rate.setRate(r.rate());
        rates.save(rate);
        logs.audit("SAVE", "ExchangeRate", rate.getId(), null, r);
    }

    // ---- fiscal years and periods

    @GetMapping("/periods")
    @PreAuthorize("hasAuthority('FIN.PERIOD.VIEW')")
    public PageResult<PeriodView> periods(@RequestParam Map<String, String> params) {
        Map<Long, String> names = years.findByCompanyId(company()).stream()
                .collect(Collectors.toMap(FiscalYear::getId, FiscalYear::getName));
        return PageResult.of(periods.findAll(PERIODS.<AccountingPeriod>where(params).and(inCompany()), PERIODS.page(params)),
                p -> new PeriodView(p.getId(), names.get(p.getFiscalYearId()), p.getName(), p.getStartDate(), p.getEndDate(), p.isOpen()));
    }

    /** A fiscal year of twelve monthly periods. */
    @PostMapping("/periods")
    @PreAuthorize("hasAuthority('FIN.PERIOD.CREATE')")
    public void createYear(@Valid @RequestBody YearRequest r) {
        guard.requireCompanyWide();
        if (r.startDate().getDayOfMonth() != 1) {
            throw ApiException.bad("A fiscal year starts on the first day of a month");
        }
        LocalDate end = r.startDate().plusYears(1).minusDays(1);
        if (years.findByCompanyId(company()).stream()
                .anyMatch(y -> !y.getStartDate().isAfter(end) && !y.getEndDate().isBefore(r.startDate()))) {
            throw ApiException.bad("These dates overlap another fiscal year");
        }
        FiscalYear year = new FiscalYear();
        year.setCompanyId(company());
        year.setName(r.name());
        year.setStartDate(r.startDate());
        year.setEndDate(end);
        years.save(year);
        DateTimeFormatter month = DateTimeFormatter.ofPattern("MMM yyyy", Locale.ENGLISH);
        for (int i = 0; i < 12; i++) {
            AccountingPeriod p = new AccountingPeriod();
            p.setCompanyId(company());
            p.setFiscalYearId(year.getId());
            p.setStartDate(r.startDate().plusMonths(i));
            p.setEndDate(r.startDate().plusMonths(i + 1L).minusDays(1));
            p.setName(month.format(p.getStartDate()));
            periods.save(p);
        }
        logs.audit("CREATE", "FiscalYear", year.getId(), null, r);
    }

    /** active = open for posting. */
    @PutMapping("/periods/{id}")
    @PreAuthorize("hasAuthority('FIN.PERIOD.EDIT')")
    public void openOrClose(@PathVariable long id, @RequestBody Active body) {
        guard.requireCompanyWide();
        if (body.active() && jdbc.sql("select count(*) from accounting_period p join fiscal_year y on y.id = p.fiscal_year_id where p.id = ? and y.closed_at is not null")
                .param(id).query(Long.class).single() > 0) {
            throw ApiException.bad("That year is closed. Reopen it under Year End first");
        }
        AccountingPeriod p = periods.findById(id).filter(x -> x.getCompanyId().equals(company()))
                .orElseThrow(ApiException::notFound);
        p.setOpen(body.active());
        logs.audit(body.active() ? "OPEN" : "CLOSE", "Period", id, null, Map.of("period", p.getName()));
    }

    // ---- document numbering

    @GetMapping("/numbering")
    @PreAuthorize("hasAuthority('SET.NUMBERING.VIEW')")
    public PageResult<SequenceView> numbering(@RequestParam Map<String, String> params) {
        Long company = company();
        // Show every document type, creating the default company sequence where none exists yet.
        jdbc.sql("""
                        insert ignore into number_sequence (tenant_id, company_id, document_type, pattern, reset_period, uuid, created_at)
                        select ?, ?, code, default_pattern, default_reset, uuid(), now(6) from document_type""")
                .params(RequestContext.get().tenantId(), company).update();
        Map<Long, String> names = branches.findByCompanyIdOrderByName(company).stream()
                .collect(Collectors.toMap(b -> b.getId(), b -> b.getName()));
        String companyCode = companies.findById(company).map(Company::getCode).orElse("");
        List<SequenceView> rows = sequences.findAll(this.<NumberSequence>inCompany()).stream()
                .map(s -> new SequenceView(s.getId(), s.getDocumentType(), s.getBranchId() == 0 ? null : s.getBranchId(),
                        s.getBranchId() == 0 ? "All branches" : names.get(s.getBranchId()), s.getPattern(), s.getResetPeriod(),
                        s.getAssignOn(), s.getStartNumber(),
                        NumberingService.format(s.getPattern(), "HO", companyCode, LocalDate.now(), s.getStartNumber())))
                .toList();
        return Listing.inMemory(rows, params, r -> r.documentType() + " " + r.branch() + " " + r.pattern());
    }

    @PostMapping("/numbering")
    @PreAuthorize("hasAuthority('SET.NUMBERING.EDIT')")
    public void createSequence(@Valid @RequestBody SequenceRequest r) {
        NumberSequence s = new NumberSequence();
        s.setCompanyId(company());
        s.setDocumentType(r.documentType());
        s.setBranchId(r.branchId() == null ? 0 : requireBranch(r.branchId()));
        save(s, r);
    }

    @PutMapping("/numbering/{id}")
    @PreAuthorize("hasAuthority('SET.NUMBERING.EDIT')")
    public void updateSequence(@PathVariable long id, @Valid @RequestBody SequenceRequest r) {
        save(sequences.findById(id).filter(x -> x.getCompanyId().equals(company())).orElseThrow(ApiException::notFound), r);
    }

    private void save(NumberSequence s, SequenceRequest r) {
        guard.requireCompanyWide();
        NumberingService.validate(r.pattern(), r.resetPeriod());
        s.setPattern(r.pattern());
        s.setResetPeriod(r.resetPeriod());
        s.setAssignOn(r.assignOn());
        s.setStartNumber(r.startNumber());
        sequences.save(s);
        logs.audit("SAVE", "NumberSequence", s.getId(), null, r);
    }

    private Long requireBranch(Long id) {
        return branches.findById(id).filter(b -> b.getCompanyId().equals(company()))
                .orElseThrow(() -> ApiException.bad("That branch is not part of the company")).getId();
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

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s;
    }
}
