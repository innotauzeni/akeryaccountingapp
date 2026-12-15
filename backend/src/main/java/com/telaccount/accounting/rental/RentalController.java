package com.telaccount.accounting.rental;

import com.telaccount.accounting.banking.BankAccounts;
import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.Kind;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.trade.application.TradeService;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Properties, leases, tenants' deposits and rent billing. Tenants are customers and rent is raised as ordinary sales
 * invoices, so receipts, ageing, statements and fiscalisation work as for any sale.
 */
@RestController
@RequestMapping("/api/rentals")
@Transactional
class RentalController {
    private static final BigDecimal ZERO = BigDecimal.ZERO;
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH);

    record PropertyRequest(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 120) String name, @Size(max = 250) String address) {
    }

    record UnitRequest(@NotBlank @Size(max = 30) String code, @Size(max = 150) String description, @NotBlank String currencyCode,
                       @NotNull @PositiveOrZero BigDecimal askingRent, @Size(max = 40) String unitType) {
    }

    record LeaseRequest(@NotNull Long unitId, @NotNull Long customerId, @NotNull LocalDate startDate, LocalDate endDate,
                        @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal rent,
                        @NotBlank @Pattern(regexp = "MONTHLY|QUARTERLY|ANNUAL") String frequency,
                        @NotNull @PositiveOrZero @Max(100) BigDecimal escalationPercent, Long taxCodeId,
                        @NotNull @PositiveOrZero BigDecimal depositRequired, @Size(max = 500) String notes) {
    }

    record Lease(long id, long branchId, String number, long unitId, String unit, long customerId, String customer, String startDate,
                 String endDate, BigDecimal rent, String currencyCode, String frequency, BigDecimal escalationPercent, Long taxCodeId,
                 BigDecimal depositRequired, BigDecimal depositHeld, BigDecimal depositBase, String status, String notes,
                 BigDecimal arrears, BigDecimal billed) {
    }

    record DepositRequest(@NotBlank @Pattern(regexp = "RECEIVE|REFUND|DEDUCT") String kind, @NotNull LocalDate date,
                          @NotNull @Positive BigDecimal amount, Long accountId, @Size(max = 250) String note) {
    }

    record EndRequest(@NotNull LocalDate date) {
    }

    record Due(long leaseId, String number, String unit, String customer, LocalDate periodStart, LocalDate periodEnd, String currencyCode,
               BigDecimal amount, BigDecimal extras) {
    }

    record Pick(@NotNull Long leaseId, @NotNull LocalDate periodStart) {
    }

    record BillRequest(@NotNull LocalDate upTo, @NotEmpty @Size(max = 500) List<@Valid Pick> periods, boolean post) {
    }

    private final JdbcClient jdbc;
    private final JournalService journals;
    private final PostingService posting;
    private final NumberingService numbering;
    private final TradeService trade;
    private final BankAccounts banks;
    private final LogService logs;
    private final EntityManager entities;
    private final TransportLists lists;

    RentalController(JdbcClient jdbc, JournalService journals, PostingService posting, NumberingService numbering, TradeService trade,
                     BankAccounts banks, LogService logs, EntityManager entities, TransportLists lists) {
        this.lists = lists;
        this.jdbc = jdbc;
        this.journals = journals;
        this.posting = posting;
        this.numbering = numbering;
        this.trade = trade;
        this.banks = banks;
        this.logs = logs;
        this.entities = entities;
    }

    @GetMapping("/options")
    @PreAuthorize("hasAnyAuthority('REN.PROPERTY.VIEW','REN.LEASE.VIEW','REN.BILLING.VIEW')")
    public Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "unitTypes", lists.options("UNIT_TYPE"),
                "currencies", jdbc.sql("select code id, code name from currency where active order by code").query().listOfRows(),
                "baseCurrency", baseCurrency(),
                "accounts", banks.moneyAccounts(),
                "tenants", jdbc.sql("""
                                select id, name from party where company_id = ? and tenant_id = ? and kind = 'CUSTOMER'
                                and active and not is_deleted order by name""").params(c.companyId(), c.tenantId()).query().listOfRows(),
                "taxes", jdbc.sql("select id, concat(code, ' ', name) name from tax_code where company_id = ? and tenant_id = ? and active order by code")
                        .params(c.companyId(), c.tenantId()).query().listOfRows());
    }

    // ---- properties and units

    @GetMapping("/properties")
    @PreAuthorize("hasAnyAuthority('REN.PROPERTY.VIEW','REN.LEASE.CREATE')")
    public Map<String, Object> properties() {
        RequestContext c = RequestContext.get();
        return Map.of(
                "properties", jdbc.sql("""
                                select id, code, name, address, owner_id ownerId from rental_property
                                where company_id = :company and tenant_id = :tenant and (:branch is null or branch_id = :branch) order by code""")
                        .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows(),
                "units", jdbc.sql("""
                                select u.id, u.property_id propertyId, u.code, u.description, u.currency_code currencyCode, u.asking_rent askingRent, u.unit_type unitType, ut.name unitTypeName,
                                       l.number leaseNumber, k.name occupant
                                from rental_unit u join rental_property p on p.id = u.property_id
                                left join transport_list ut on ut.company_id = p.company_id and ut.list_key = 'UNIT_TYPE' and ut.code = u.unit_type
                                left join rental_lease l on l.unit_id = u.id and l.status = 'ACTIVE'
                                left join party k on k.id = l.customer_id
                                where p.company_id = :company and p.tenant_id = :tenant and (:branch is null or p.branch_id = :branch)
                                order by u.code""")
                        .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).query().listOfRows());
    }

    @PostMapping("/properties")
    @PreAuthorize("hasAuthority('REN.PROPERTY.CREATE')")
    public void addProperty(@Valid @RequestBody PropertyRequest r) {
        RequestContext c = RequestContext.get();
        try {
            jdbc.sql("insert into rental_property (tenant_id, company_id, branch_id, code, name, address) values (?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(c.tenantId(), c.companyId(), branch(), r.code().trim(), r.name(), r.address())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That property code is already used");
        }
        logs.audit("CREATE", "Property", r.code(), null, r);
    }

    @PostMapping("/properties/{id}/units")
    @PreAuthorize("hasAuthority('REN.PROPERTY.CREATE')")
    public void addUnit(@PathVariable long id, @Valid @RequestBody UnitRequest r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("select count(*) from rental_property where id = ? and company_id = ? and tenant_id = ?")
                .params(id, c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.notFound();
        }
        lists.require("UNIT_TYPE", r.unitType());
        try {
            jdbc.sql("insert into rental_unit (property_id, code, description, currency_code, asking_rent, unit_type) values (?, ?, ?, ?, ?, ?)")
                    .params(Arrays.asList(id, r.code().trim(), r.description(), r.currencyCode(), r.askingRent(), r.unitType() == null || r.unitType().isBlank() ? null : r.unitType())).update();
        } catch (DuplicateKeyException e) {
            throw ApiException.bad("That unit code is already used in this property");
        }
        logs.audit("CREATE", "RentalUnit", r.code(), null, r);
    }

    // ---- leases

    @GetMapping("/leases")
    @PreAuthorize("hasAnyAuthority('REN.LEASE.VIEW','REN.ROLL.VIEW')")
    public List<Lease> leases() {
        return leases(null);
    }

    @GetMapping("/leases/{id}")
    @PreAuthorize("hasAuthority('REN.LEASE.VIEW')")
    public Map<String, Object> one(@PathVariable long id) {
        return Map.of("lease", find(id),
                "extras", jdbc.sql("select id, description, amount from rental_lease_charge where lease_id = ? order by id").param(id).query().listOfRows(),
                "readings", jdbc.sql("""
                                select cast(r.read_on as char) readOn, m.name meter, r.quantity, m.measure, r.amount, coalesce(d.document_number, concat('Draft ', d.id)) invoice
                                from rental_reading r join rental_meter m on m.id = r.meter_id left join trade_document d on d.id = r.document_id
                                where r.lease_id = ? order by r.read_on desc, r.id desc limit 50""").param(id).query().listOfRows(),
                "charges", jdbc.sql("""
                                select cast(c.period_start as char) periodStart, cast(c.period_end as char) periodEnd, c.amount,
                                       coalesce(d.document_number, concat('Draft ', d.id)) invoice, if(d.is_deleted, 'DELETED', d.status) status,
                                       d.total - d.settled outstanding
                                from rental_charge c join trade_document d on d.id = c.document_id
                                where c.lease_id = ? order by c.period_start desc""").param(id).query().listOfRows(),
                "deposits", jdbc.sql("""
                                select cast(movement_date as char) date, kind, amount, note, created_by createdBy
                                from rental_deposit where lease_id = ? order by id desc""").param(id).query().listOfRows());
    }

    @PostMapping("/leases")
    @PreAuthorize("hasAuthority('REN.LEASE.CREATE')")
    public Map<String, Long> create(@Valid @RequestBody LeaseRequest r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        if (r.endDate() != null && r.endDate().isBefore(r.startDate())) {
            throw ApiException.bad("The lease cannot end before it starts");
        }
        // Holding the unit stops it being let twice at once.
        String currency = jdbc.sql("""
                        select u.currency_code from rental_unit u join rental_property p on p.id = u.property_id
                        where u.id = ? and p.company_id = ? and p.tenant_id = ? and p.branch_id = ? for update""")
                .params(r.unitId(), c.companyId(), c.tenantId(), branch).query(String.class).optional()
                .orElseThrow(() -> ApiException.bad("Choose a unit of this branch"));
        if (jdbc.sql("select count(*) from rental_lease where unit_id = ? and status = 'ACTIVE'").param(r.unitId()).query(Long.class).single() > 0) {
            throw ApiException.bad("That unit already has a tenant. End the current lease first");
        }
        if (jdbc.sql("select count(*) from party where id = ? and company_id = ? and tenant_id = ? and kind = 'CUSTOMER' and active")
                .params(r.customerId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose an active customer as the tenant");
        }
        if (r.taxCodeId() != null && jdbc.sql("select count(*) from tax_code where id = ? and company_id = ? and tenant_id = ? and active")
                .params(r.taxCodeId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown tax code");
        }
        String number = numbering.next(numbering.sequence(c.companyId(), branch, "LEASE"), branch, r.startDate());
        var key = new GeneratedKeyHolder();
        jdbc.sql("""
                        insert into rental_lease (tenant_id, company_id, branch_id, number, unit_id, customer_id, start_date, end_date, rent,
                          currency_code, frequency, escalation_percent, tax_code_id, deposit_required, status, notes, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(c.tenantId(), c.companyId(), branch, number, r.unitId(), r.customerId(), r.startDate(), r.endDate(),
                        r.rent(), currency, r.frequency(), r.escalationPercent(), r.taxCodeId(), r.depositRequired(), r.notes(), c.actor()))
                .update(key);
        long id = key.getKey().longValue();
        logs.audit("CREATE", "Lease", id, null, r);
        return Map.of("id", id);
    }

    @PostMapping("/leases/{id}/end")
    @PreAuthorize("hasAuthority('REN.LEASE.REVERSE')")
    public void end(@PathVariable long id, @Valid @RequestBody EndRequest body) {
        Lease l = lock(id);
        if (!l.status().equals("ACTIVE")) {
            throw ApiException.bad("This lease has already ended");
        }
        if (body.date().isBefore(LocalDate.parse(l.startDate()))) {
            throw ApiException.bad("The lease cannot end before it starts");
        }
        jdbc.sql("update rental_lease set status = 'ENDED', end_date = ? where id = ?").params(body.date(), id).update();
        logs.audit("END", "Lease", id, null, body);
    }

    /** Deposits are money held for the tenant: a liability until refunded, or income when kept for damage or arrears. */
    @PostMapping("/leases/{id}/deposit")
    @PreAuthorize("hasAuthority('REN.LEASE.POST')")
    public void deposit(@PathVariable long id, @Valid @RequestBody DepositRequest r) {
        Lease l = lock(id);
        boolean receive = r.kind().equals("RECEIVE"), deduct = r.kind().equals("DEDUCT");
        if (!receive && r.amount().compareTo(l.depositHeld()) > 0) {
            throw ApiException.bad("Only " + l.depositHeld().setScale(2, RoundingMode.HALF_UP) + " is held");
        }
        if (!deduct && banks.moneyAccounts().stream().noneMatch(a -> a.id().equals(r.accountId()))) {
            throw ApiException.bad("Choose a bank or cash account");
        }
        BigDecimal rate = rate(l.currencyCode(), r.date()), base = base(r.amount(), rate);
        // Money leaving the deposit is relieved at what it is carried at, the last of it taking any odd cents.
        BigDecimal carried = receive ? base : r.amount().compareTo(l.depositHeld()) == 0 ? l.depositBase()
                : base(l.depositBase().multiply(r.amount()).divide(l.depositHeld(), 10, RoundingMode.HALF_UP), BigDecimal.ONE);
        String text = l.number() + " " + l.customer() + (receive ? " deposit" : deduct ? " deposit kept" : " deposit refund");
        long liability = posting.account("RENT_DEPOSIT");
        long other = deduct ? posting.account("RENT_INCOME") : r.accountId();
        List<SystemLine> lines = new ArrayList<>();
        if (receive) {
            lines.add(line(other, text, true, r.amount(), base));
            lines.add(line(liability, text, false, r.amount(), base));
        } else {
            lines.add(line(liability, text, true, r.amount(), carried));
            lines.add(line(other, text, false, r.amount(), base));
            BigDecimal difference = base.subtract(carried);
            if (difference.signum() != 0) {
                boolean loss = difference.signum() > 0;
                lines.add(new SystemLine(posting.account(loss ? "FX_LOSS" : "FX_GAIN"), text, ZERO, ZERO,
                        loss ? difference.abs() : ZERO, loss ? ZERO : difference.abs()));
            }
        }
        Long journal = journals.postSystem("RENT", l.branchId(), r.date(), l.currencyCode(), rate, text, l.number(), lines).getId();
        entities.flush();
        jdbc.sql("update rental_lease set deposit_held = deposit_held + ?, deposit_base = deposit_base + ? where id = ?")
                .params(receive ? r.amount() : r.amount().negate(), receive ? base : carried.negate(), id).update();
        jdbc.sql("""
                        insert into rental_deposit (lease_id, movement_date, kind, amount, note, journal_id, created_by, created_at)
                        values (?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))""")
                .params(Arrays.asList(id, r.date(), r.kind(), r.amount(), r.note(), journal, RequestContext.get().actor())).update();
        logs.audit(r.kind(), "LeaseDeposit", id, null, r);
    }

    // ---- billing

    /** Rent periods that have started and have no live invoice. */
    @GetMapping("/billing")
    @PreAuthorize("hasAuthority('REN.BILLING.VIEW')")
    public List<Due> due(@RequestParam LocalDate upTo) {
        List<Due> due = new ArrayList<>();
        Map<Long, Set<LocalDate>> billed = new HashMap<>();
        jdbc.sql("""
                        select c.lease_id, c.period_start from rental_charge c join trade_document d on d.id = c.document_id
                        where d.tenant_id = ? and d.company_id = ? and not d.is_deleted and d.status <> 'CANCELLED'""")
                .params(RequestContext.get().tenantId(), RequestContext.get().companyId())
                .query(rs -> {
                    billed.computeIfAbsent(rs.getLong(1), k -> new HashSet<>()).add(rs.getObject(2, LocalDate.class));
                });
        Map<Long, BigDecimal> extra = new HashMap<>();
        jdbc.sql("select lease_id, sum(amount) from rental_lease_charge where tenant_id = ? and company_id = ? group by lease_id")
                .params(RequestContext.get().tenantId(), RequestContext.get().companyId()).query(rs -> {
                    extra.put(rs.getLong(1), rs.getBigDecimal(2));
                });
        for (Lease l : leases(null)) {
            LocalDate start = LocalDate.parse(l.startDate()), end = l.endDate() == null ? null : LocalDate.parse(l.endDate());
            int months = switch (l.frequency()) {
                case "QUARTERLY" -> 3;
                case "ANNUAL" -> 12;
                default -> 1;
            };
            for (int i = 0; i < 600; i++) {
                // Counted from the start date each time, so a lease starting on the 31st does not drift.
                LocalDate from = start.plusMonths((long) i * months), to = start.plusMonths((long) (i + 1) * months).minusDays(1);
                if (from.isAfter(upTo) || end != null && from.isAfter(end)) {
                    break;
                }
                if (!billed.getOrDefault(l.id(), Set.of()).contains(from)) {
                    // Rent rises by the agreed percentage on each anniversary.
                    BigDecimal rent = l.rent().multiply(BigDecimal.ONE.add(l.escalationPercent().movePointLeft(2)).pow(i * months / 12))
                            .setScale(posting.decimals(l.currencyCode()), RoundingMode.HALF_UP);
                    due.add(new Due(l.id(), l.number(), l.unit(), l.customer(), from, to, l.currencyCode(), rent, extra.getOrDefault(l.id(), ZERO)));
                }
            }
        }
        return due;
    }

    @PostMapping("/billing")
    @PreAuthorize("hasAuthority('REN.BILLING.CREATE') and hasAuthority('AR.INVOICE.CREATE')")
    public Map<String, Integer> bill(@Valid @RequestBody BillRequest r) {
        long branch = branch();
        boolean post = r.post() && RequestContext.get().permissions().contains("AR.INVOICE.POST");
        int made = 0, posted = 0;
        Set<Pick> wanted = new HashSet<>(r.periods());
        // Locking the leases first means a second run waits, then finds these periods billed.
        for (long id : wanted.stream().map(Pick::leaseId).distinct().sorted().toList()) {
            if (lock(id).branchId() != branch) {
                throw ApiException.bad("Bill each branch from that branch");
            }
        }
        long income = posting.account("RENT_INCOME");
        for (Due d : due(r.upTo())) {
            if (!wanted.contains(new Pick(d.leaseId(), d.periodStart()))) {
                continue;
            }
            Lease l = find(d.leaseId());
            String text = "Rent " + l.unit() + ", " + DAY.format(d.periodStart()) + " to " + DAY.format(d.periodEnd());
            List<TradeService.Line> lines = new ArrayList<>(List.of(new TradeService.Line(null, income, text, BigDecimal.ONE, d.amount(), null, l.taxCodeId())));
            for (Map<String, Object> e : jdbc.sql("select description, amount from rental_lease_charge where lease_id = ? order by id").param(d.leaseId()).query().listOfRows()) {
                lines.add(new TradeService.Line(null, income, e.get("description") + ", " + l.unit() + ", " + DAY.format(d.periodStart()) + " to " + DAY.format(d.periodEnd()), BigDecimal.ONE, (BigDecimal) e.get("amount"), null, l.taxCodeId()));
            }
            var invoice = trade.create(Kind.INVOICE, new TradeService.Draft(l.customerId(), d.periodStart(), null, l.currencyCode(), null,
                    false, l.number(), null, null, lines));
            entities.flush();
            jdbc.sql("replace into rental_charge (lease_id, period_start, period_end, amount, document_id) values (?, ?, ?, ?, ?)")
                    .params(d.leaseId(), d.periodStart(), d.periodEnd(), d.amount().add(d.extras()), invoice.getId()).update();
            made++;
            if (post && trade.rule(invoice).isEmpty()) {
                trade.post(Kind.INVOICE, invoice.getId());
                posted++;
            }
        }
        if (made == 0) {
            throw ApiException.bad("Those periods have already been billed");
        }
        logs.audit("CREATE", "RentRun", r.upTo(), null, Map.of("invoices", made, "posted", posted));
        return Map.of("created", made, "posted", posted);
    }

    // ---- helpers

    private List<Lease> leases(Long id) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select l.id, l.branch_id, l.number, l.unit_id, concat(p.code, ' ', u.code) unit, l.customer_id, k.name customer,
                               cast(l.start_date as char) start_date, cast(l.end_date as char) end_date, l.rent, l.currency_code, l.frequency,
                               l.escalation_percent, l.tax_code_id, l.deposit_required, l.deposit_held, l.deposit_base, l.status, l.notes,
                               coalesce((select sum(d.total - d.settled) from rental_charge x join trade_document d on d.id = x.document_id
                                   where x.lease_id = l.id and d.status = 'POSTED' and not d.is_deleted), 0) arrears,
                               coalesce((select sum(d.total) from rental_charge x join trade_document d on d.id = x.document_id
                                   where x.lease_id = l.id and d.status = 'POSTED' and not d.is_deleted), 0) billed
                        from rental_lease l join rental_unit u on u.id = l.unit_id join rental_property p on p.id = u.property_id
                        join party k on k.id = l.customer_id
                        where l.company_id = :company and l.tenant_id = :tenant and (:branch is null or l.branch_id = :branch)
                          and (:id is null or l.id = :id)
                        order by l.status, p.code, u.code""")
                .param("company", c.companyId()).param("tenant", c.tenantId()).param("branch", c.branchId()).param("id", id)
                .query(Lease.class).list();
    }

    private Lease find(long id) {
        return leases(id).stream().findFirst().orElseThrow(ApiException::notFound);
    }

    private Lease lock(long id) {
        jdbc.sql("select id from rental_lease where id = ? and tenant_id = ? for update").params(id, RequestContext.get().tenantId())
                .query(Long.class).optional().orElseThrow(ApiException::notFound);
        Lease l = find(id);
        if (branch() != l.branchId()) {
            throw ApiException.bad("Switch to the branch that holds this lease");
        }
        return l;
    }

    private BigDecimal rate(String currency, LocalDate date) {
        if (currency.equals(baseCurrency())) {
            return BigDecimal.ONE;
        }
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ?
                        and rate_date <= ? and not is_deleted order by rate_date desc limit 1""")
                .params(c.companyId(), c.tenantId(), currency, date).query(BigDecimal.class).optional()
                .orElseThrow(() -> ApiException.bad("No exchange rate for " + currency + " on " + date));
    }

    private BigDecimal base(BigDecimal amount, BigDecimal rate) {
        return amount.multiply(rate).setScale(posting.decimals(baseCurrency()), RoundingMode.HALF_UP);
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId())
                .query(String.class).single();
    }

    private static SystemLine line(long account, String text, boolean debit, BigDecimal amount, BigDecimal base) {
        return debit ? new SystemLine(account, text, amount, ZERO, base, ZERO) : new SystemLine(account, text, ZERO, amount, ZERO, base);
    }

    private static long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        return branch;
    }
}
