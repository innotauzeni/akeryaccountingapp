package com.telaccount.accounting.logistics;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.trade.application.PostingService;
import com.telaccount.accounting.transport.TransportLists;
import jakarta.persistence.EntityManager;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * The money side of Logistics: rate cards (what a route or a kind of load is charged at), trip expenses (tolls, border fees, driver allowances, which can be posted to
 * the books against the vehicle's cost centre) and claims for goods that were damaged, lost or late.
 */
@RestController
@RequestMapping("/api/logistics")
@Transactional
class LogisticsMoneyController {
    record RateRow(long id, String name, String origin, String destination, String cargoType, String cargoTypeName, String basis, BigDecimal rate, BigDecimal minCharge, String currencyCode,
                   BigDecimal distanceKm, String notes, boolean active) {
    }

    record RateRequest(@NotBlank @Size(max = 120) String name, @Size(max = 200) String origin, @Size(max = 200) String destination, @Size(max = 40) String cargoType,
                       @NotBlank @Pattern(regexp = "TRIP|KM|TONNE|KG") String basis, @NotNull @Positive @Digits(integer = 12, fraction = 4) BigDecimal rate,
                       @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal minCharge, @NotBlank String currencyCode, @Positive @Digits(integer = 8, fraction = 1) BigDecimal distanceKm,
                       @Size(max = 300) String notes, Boolean active) {
    }

    record ExpenseRow(long id, String spentOn, String trip, String job, String vehicle, String expenseType, String expenseTypeName, BigDecimal amount, String currencyCode, String note, boolean posted) {
    }

    record ExpenseRequest(Long tripId, Long jobId, Long vehicleId, @NotBlank @Size(max = 40) String expenseType, @NotNull @Positive @Digits(integer = 14, fraction = 2) BigDecimal amount,
                          @NotBlank String currencyCode, @NotNull LocalDate spentOn, @Size(max = 250) String note, Long paidFromAccountId, @Positive @Digits(integer = 8, fraction = 8) BigDecimal exchangeRate) {
    }

    record ClaimRow(long id, long jobId, String job, String customer, String claimKind, String claimKindName, BigDecimal amount, String currencyCode, String status, String note, String resolution, String claimedOn) {
    }

    record ClaimRequest(@NotNull Long jobId, @NotBlank @Size(max = 40) String claimKind, @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal amount, String currencyCode,
                        @Pattern(regexp = "OPEN|SETTLED|REJECTED") String status, @Size(max = 500) String note, @Size(max = 500) String resolution, LocalDate claimedOn) {
    }

    private final JdbcClient jdbc;
    private final LogService logs;
    private final TransportLists lists;
    private final JournalService journals;
    private final PostingService posting;
    private final EntityManager entities;

    LogisticsMoneyController(JdbcClient jdbc, LogService logs, TransportLists lists, JournalService journals, PostingService posting, EntityManager entities) {
        this.jdbc = jdbc;
        this.logs = logs;
        this.lists = lists;
        this.journals = journals;
        this.posting = posting;
        this.entities = entities;
    }

    // ---- rate cards

    @GetMapping("/rates")
    @PreAuthorize("hasAuthority('TRN.RATE.VIEW')")
    PageResult<RateRow> rates(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<RateRow> rows = jdbc.sql("""
                select r.id, r.name, r.origin, r.destination, r.cargo_type cargoType, coalesce(l.name, r.cargo_type) cargoTypeName, r.basis, r.rate, r.min_charge minCharge, r.currency_code currencyCode,
                  r.distance_km distanceKm, r.notes, r.active
                from logistics_rate r left join transport_list l on l.company_id = r.company_id and l.list_key = 'CARGO_TYPE' and l.code = r.cargo_type
                where r.company_id = ? and r.tenant_id = ? order by r.name""").params(c.companyId(), c.tenantId()).query(RateRow.class).list();
        return Listing.inMemory(rows, params, r -> r.name() + " " + (r.origin() == null ? "" : r.origin()) + " " + (r.destination() == null ? "" : r.destination()));
    }

    @PostMapping("/rates")
    @PreAuthorize("hasAuthority('TRN.RATE.CREATE')")
    void addRate(@Valid @RequestBody RateRequest r) {
        RequestContext c = RequestContext.get();
        checkRate(r);
        jdbc.sql("insert into logistics_rate (tenant_id, company_id, name, origin, destination, cargo_type, basis, rate, min_charge, currency_code, distance_km, notes, active, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), blank(r.origin()), blank(r.destination()), blank(r.cargoType()), r.basis(), r.rate(), r.minCharge(), r.currencyCode(), r.distanceKm(), r.notes(),
                        !Boolean.FALSE.equals(r.active()))).update();
        logs.audit("CREATE", "TransportRate", r.name(), null, r);
    }

    @PutMapping("/rates/{id}")
    @PreAuthorize("hasAuthority('TRN.RATE.EDIT')")
    void updateRate(@PathVariable long id, @Valid @RequestBody RateRequest r) {
        RequestContext c = RequestContext.get();
        checkRate(r);
        int n = jdbc.sql("update logistics_rate set name = ?, origin = ?, destination = ?, cargo_type = ?, basis = ?, rate = ?, min_charge = ?, currency_code = ?, distance_km = ?, notes = ?, active = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), blank(r.origin()), blank(r.destination()), blank(r.cargoType()), r.basis(), r.rate(), r.minCharge(), r.currencyCode(), r.distanceKm(), r.notes(), !Boolean.FALSE.equals(r.active()),
                        id, c.companyId(), c.tenantId())).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "TransportRate", id, null, r);
    }

    private void checkRate(RateRequest r) {
        lists.require("CARGO_TYPE", blank(r.cargoType()));
        if (jdbc.sql("select count(*) from currency where code = ? and active").param(r.currencyCode()).query(Long.class).single() == 0) {
            throw ApiException.bad("Unknown currency " + r.currencyCode());
        }
    }

    // ---- trip expenses

    @GetMapping("/expenses")
    @PreAuthorize("hasAuthority('TRN.EXPENSE.VIEW')")
    PageResult<ExpenseRow> expenses(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<ExpenseRow> rows = jdbc.sql("""
                select e.id, cast(e.spent_on as char) spentOn, t.number trip, j.number job, concat(v.code, ' ', v.reg_number) vehicle, e.expense_type expenseType, coalesce(l.name, e.expense_type) expenseTypeName,
                  e.amount, e.currency_code currencyCode, e.note, e.journal_id is not null posted
                from logistics_expense e left join logistics_trip t on t.id = e.trip_id left join logistics_job j on j.id = e.job_id left join fleet_vehicle v on v.id = e.vehicle_id
                left join transport_list l on l.company_id = e.company_id and l.list_key = 'EXPENSE_TYPE' and l.code = e.expense_type
                where e.company_id = ? and e.tenant_id = ? order by e.spent_on desc, e.id desc""").params(c.companyId(), c.tenantId()).query(ExpenseRow.class).list();
        return Listing.inMemory(rows, params, r -> nz(r.trip()) + " " + nz(r.job()) + " " + nz(r.vehicle()) + " " + r.expenseTypeName() + " " + nz(r.note()));
    }

    /** An expense of a trip, of a job or of a vehicle. Give the account it was paid from to post it to the books against the vehicle's cost centre. */
    @PostMapping("/expenses")
    @PreAuthorize("hasAuthority('TRN.EXPENSE.CREATE')")
    void addExpense(@Valid @RequestBody ExpenseRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("EXPENSE_TYPE", r.expenseType());
        if (r.spentOn().isAfter(LocalDate.now().plusDays(1))) {
            throw ApiException.bad("The date cannot be in the future");
        }
        Long vehicle = r.vehicleId();
        if (r.tripId() != null) {
            Map<String, Object> t = jdbc.sql("select vehicle_id from logistics_trip where id = ? and company_id = ? and tenant_id = ?").params(r.tripId(), c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst()
                    .orElseThrow(() -> ApiException.bad("Choose one of your trips"));
            vehicle = vehicle != null ? vehicle : ((Number) t.get("vehicle_id")).longValue();
        }
        if (r.jobId() != null) {
            Map<String, Object> j = jdbc.sql("select vehicle_id from logistics_job where id = ? and company_id = ? and tenant_id = ?").params(r.jobId(), c.companyId(), c.tenantId()).query().listOfRows().stream().findFirst()
                    .orElseThrow(() -> ApiException.bad("Choose one of your jobs"));
            vehicle = vehicle != null ? vehicle : j.get("vehicle_id") == null ? null : ((Number) j.get("vehicle_id")).longValue();
        }
        if (r.tripId() == null && r.jobId() == null && vehicle == null) {
            throw ApiException.bad("Say what the expense is for: a trip, a job or a vehicle");
        }
        Long centre = null;
        if (vehicle != null) {
            centre = jdbc.sql("select cost_centre_id from fleet_vehicle where id = ? and company_id = ? and tenant_id = ?").params(vehicle, c.companyId(), c.tenantId()).query(Long.class).optional()
                    .orElseThrow(() -> ApiException.bad("Choose one of your vehicles"));
        }
        Long journal = r.paidFromAccountId() == null ? null : post(r, centre);
        jdbc.sql("insert into logistics_expense (tenant_id, company_id, trip_id, job_id, vehicle_id, expense_type, amount, currency_code, spent_on, note, journal_id, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.tripId(), r.jobId(), vehicle, r.expenseType(), r.amount(), r.currencyCode(), r.spentOn(), r.note(), journal, c.actor())).update();
        logs.audit("CREATE", "TransportExpense", r.expenseType(), null, r);
    }

    @DeleteMapping("/expenses/{id}")
    @PreAuthorize("hasAuthority('TRN.EXPENSE.DELETE')")
    void deleteExpense(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        Long journal = jdbc.sql("select journal_id from logistics_expense where id = ? and company_id = ? and tenant_id = ?").params(id, c.companyId(), c.tenantId())
                .query((rs, i) -> rs.getObject(1, Long.class)).optional().orElseThrow(ApiException::notFound);
        if (journal != null) {
            journals.reverseSystem(journal, LocalDate.now());
        }
        jdbc.sql("delete from logistics_expense where id = ?").param(id).update();
        logs.audit("DELETE", "TransportExpense", id, null, null);
    }

    private Long post(ExpenseRequest r, Long centre) {
        RequestContext c = RequestContext.get();
        if (c.branchId() == null) {
            throw ApiException.bad("Select a branch first: \"All branches\" is for viewing only");
        }
        String base = jdbc.sql("select base_currency from company where id = ?").param(c.companyId()).query(String.class).single();
        BigDecimal rate = BigDecimal.ONE;
        if (!r.currencyCode().equals(base)) {
            rate = r.exchangeRate() != null ? r.exchangeRate() : jdbc.sql("select rate from exchange_rate where company_id = ? and tenant_id = ? and currency_code = ? and rate_date <= ? and not is_deleted order by rate_date desc limit 1")
                    .params(c.companyId(), c.tenantId(), r.currencyCode(), r.spentOn()).query(BigDecimal.class).optional().orElseThrow(() -> ApiException.bad("No exchange rate for " + r.currencyCode() + " on " + r.spentOn() + ": enter one"));
        }
        long paying = jdbc.sql("select id from account where id = ? and company_id = ? and tenant_id = ? and active and postable and not is_deleted and account_type in ('ASSET', 'LIABILITY')")
                .params(r.paidFromAccountId(), c.companyId(), c.tenantId()).query(Long.class).optional().orElseThrow(() -> ApiException.bad("Choose the bank, cash or payable account the money comes from"));
        BigDecimal inBase = r.amount().multiply(rate).setScale(posting.decimals(base), RoundingMode.HALF_UP);
        String text = lists.name("EXPENSE_TYPE", r.expenseType()) + (r.note() == null ? "" : ": " + r.note());
        Long journal = journals.postSystem("LOGISTICS", c.branchId(), r.spentOn(), r.currencyCode(), rate, text, null, List.of(
                new SystemLine(posting.account("LOGISTICS_COSTS"), text, r.amount(), BigDecimal.ZERO, inBase, BigDecimal.ZERO, centre),
                new SystemLine(paying, text, BigDecimal.ZERO, r.amount(), BigDecimal.ZERO, inBase))).getId();
        entities.flush();
        return journal;
    }

    // ---- claims

    @GetMapping("/claims")
    @PreAuthorize("hasAuthority('TRN.CLAIM.VIEW')")
    PageResult<ClaimRow> claims(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        List<ClaimRow> rows = jdbc.sql("""
                select k.id, k.job_id jobId, j.number job, p.name customer, k.claim_kind claimKind, coalesce(l.name, k.claim_kind) claimKindName, k.amount, k.currency_code currencyCode, k.status, k.note, k.resolution,
                  cast(k.claimed_on as char) claimedOn
                from logistics_claim k join logistics_job j on j.id = k.job_id left join party p on p.id = j.party_id
                left join transport_list l on l.company_id = k.company_id and l.list_key = 'CLAIM_KIND' and l.code = k.claim_kind
                where k.company_id = ? and k.tenant_id = ? order by k.claimed_on desc, k.id desc""").params(c.companyId(), c.tenantId()).query(ClaimRow.class).list();
        return Listing.inMemory(rows, params, r -> r.job() + " " + nz(r.customer()) + " " + r.claimKindName() + " " + nz(r.note()));
    }

    @PostMapping("/claims")
    @PreAuthorize("hasAuthority('TRN.CLAIM.CREATE')")
    void addClaim(@Valid @RequestBody ClaimRequest r) {
        RequestContext c = RequestContext.get();
        checkClaim(r);
        jdbc.sql("insert into logistics_claim (tenant_id, company_id, job_id, claim_kind, amount, currency_code, status, note, resolution, claimed_on, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_timestamp(6))")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.jobId(), r.claimKind(), r.amount(), blank(r.currencyCode()), r.status() == null ? "OPEN" : r.status(), r.note(), r.resolution(),
                        r.claimedOn() == null ? LocalDate.now() : r.claimedOn())).update();
        logs.audit("CREATE", "TransportClaim", r.jobId(), null, r);
    }

    @PutMapping("/claims/{id}")
    @PreAuthorize("hasAuthority('TRN.CLAIM.EDIT')")
    void updateClaim(@PathVariable long id, @Valid @RequestBody ClaimRequest r) {
        RequestContext c = RequestContext.get();
        checkClaim(r);
        int n = jdbc.sql("update logistics_claim set job_id = ?, claim_kind = ?, amount = ?, currency_code = ?, status = coalesce(?, status), note = ?, resolution = ?, claimed_on = coalesce(?, claimed_on) where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.jobId(), r.claimKind(), r.amount(), blank(r.currencyCode()), r.status(), r.note(), r.resolution(), r.claimedOn(), id, c.companyId(), c.tenantId())).update();
        if (n == 0) {
            throw ApiException.notFound();
        }
        logs.audit("UPDATE", "TransportClaim", id, null, r);
    }

    private void checkClaim(ClaimRequest r) {
        RequestContext c = RequestContext.get();
        lists.require("CLAIM_KIND", r.claimKind());
        if (jdbc.sql("select count(*) from logistics_job where id = ? and company_id = ? and tenant_id = ?").params(r.jobId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose one of your jobs");
        }
        if (r.amount() != null && blank(r.currencyCode()) == null) {
            throw ApiException.bad("Say which currency the claim is in");
        }
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
