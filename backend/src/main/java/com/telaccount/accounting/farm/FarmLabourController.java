package com.telaccount.accounting.farm;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.query.Listing;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.payroll.SiteWageTax;
import com.telaccount.accounting.platform.web.PageResult;
import com.telaccount.accounting.setup.SystemAccounts;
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
import java.time.YearMonth;
import java.util.*;

/**
 * Casual labour on the farm: the workers, what each did on which crop (by the day or by the piece), the week's wages approved onto the crops, and paid.
 * Approving charges the crop; paying settles what is owed. PAYE and NSSA are not worked out here.
 */
@RestController
@RequestMapping("/api/farm/labour")
@Transactional
class FarmLabourController {
    record Worker(@NotBlank @Size(max = 150) String name, @Size(max = 40) String idNumber, @Size(max = 40) String phone, @PositiveOrZero BigDecimal dayRate,
                  @Size(max = 40) String pieceUnit, @PositiveOrZero BigDecimal pieceRate, Boolean active, Boolean deductStatutory, @Size(max = 40) String nssaNumber) {
    }

    record Entry(@NotNull Long cropId, @NotNull Long workerId, @NotNull LocalDate workDate, String kindCode, @PositiveOrZero @Max(31) BigDecimal days, @PositiveOrZero BigDecimal pieces,
                 @PositiveOrZero BigDecimal rate, @Size(max = 200) String notes) {
    }

    record Period(@NotNull LocalDate from, @NotNull LocalDate to) {
    }

    record Pay(@NotNull LocalDate from, @NotNull LocalDate to, @NotNull Long accountId) {
    }

    private final JdbcClient jdbc;
    private final TransportLists lists;
    private final JournalService journals;
    private final PostingService posting;
    private final SystemAccounts accounts;
    private final EntityManager entities;
    private final LogService logs;
    private final SiteWageTax wageTax;

    FarmLabourController(JdbcClient jdbc, TransportLists lists, JournalService journals, PostingService posting, SystemAccounts accounts, EntityManager entities, LogService logs, SiteWageTax wageTax) {
        this.wageTax = wageTax;
        this.jdbc = jdbc;
        this.lists = lists;
        this.journals = journals;
        this.posting = posting;
        this.accounts = accounts;
        this.entities = entities;
        this.logs = logs;
    }

    // ---- workers

    @GetMapping("/workers")
    @PreAuthorize("hasAuthority('AGR.WORKER.VIEW')")
    PageResult<Map<String, Object>> workers(@RequestParam Map<String, String> params) {
        RequestContext c = RequestContext.get();
        return Listing.inMemory(jdbc.sql("select id, name, id_number idNumber, phone, day_rate dayRate, piece_unit pieceUnit, piece_rate pieceRate, active, deduct_statutory deductStatutory, nssa_number nssaNumber from agr_worker where company_id = ? and tenant_id = ? order by name")
                .params(c.companyId(), c.tenantId()).query().listOfRows(), params, r -> r.get("name") + " " + r.get("phone") + " " + r.get("idNumber"));
    }

    @PostMapping("/workers")
    @PreAuthorize("hasAuthority('AGR.WORKER.CREATE')")
    void addWorker(@Valid @RequestBody Worker r) {
        RequestContext c = RequestContext.get();
        jdbc.sql("insert into agr_worker (tenant_id, company_id, name, id_number, phone, day_rate, piece_unit, piece_rate, active, deduct_statutory, nssa_number) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.name().trim(), blank(r.idNumber()), blank(r.phone()), zero(r.dayRate()), blank(r.pieceUnit()), zero(r.pieceRate()), !Boolean.FALSE.equals(r.active()),
                        !Boolean.FALSE.equals(r.deductStatutory()), blank(r.nssaNumber()))).update();
    }

    @PutMapping("/workers/{id}")
    @PreAuthorize("hasAuthority('AGR.WORKER.EDIT')")
    void editWorker(@PathVariable long id, @Valid @RequestBody Worker r) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("update agr_worker set name = ?, id_number = ?, phone = ?, day_rate = ?, piece_unit = ?, piece_rate = ?, active = ?, deduct_statutory = ?, nssa_number = ? where id = ? and company_id = ? and tenant_id = ?")
                .params(Arrays.asList(r.name().trim(), blank(r.idNumber()), blank(r.phone()), zero(r.dayRate()), blank(r.pieceUnit()), zero(r.pieceRate()), !Boolean.FALSE.equals(r.active()),
                        !Boolean.FALSE.equals(r.deductStatutory()), blank(r.nssaNumber()), id, c.companyId(), c.tenantId())).update() == 0) {
            throw ApiException.notFound();
        }
    }

    // ---- what was done

    @GetMapping("/options")
    @PreAuthorize("hasAuthority('AGR.LABOUR.VIEW')")
    Map<String, Object> options() {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("workers", jdbc.sql("select id, name, day_rate dayRate, piece_unit pieceUnit, piece_rate pieceRate from agr_worker where company_id = ? and tenant_id = ? and active order by name").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("crops", jdbc.sql("select id, concat(code, ' ', crop_code) name from agr_crop where company_id = ? and tenant_id = ? and status in ('PLANNED', 'GROWING', 'HARVESTED') order by field(status, 'GROWING', 'PLANNED', 'HARVESTED'), code").params(c.companyId(), c.tenantId()).query().listOfRows());
        out.put("activities", lists.options("AGR_ACTIVITY"));
        out.put("accounts", jdbc.sql("select id, concat(code, ' ', name) name from account where company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active and (code like '11%' or code like '10%') order by code").params(c.companyId(), c.tenantId()).query().listOfRows());
        return out;
    }

    @GetMapping
    @PreAuthorize("hasAuthority('AGR.LABOUR.VIEW')")
    Map<String, Object> list(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        RequestContext c = RequestContext.get();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("entries", jdbc.sql("""
                        select l.id, cast(l.work_date as char) workDate, w.name worker, k.code crop, coalesce(a.name, l.kind_code) kind, l.days, l.pieces, w.piece_unit pieceUnit, l.rate, l.amount, l.status, l.notes
                        from agr_labour l join agr_worker w on w.id = l.worker_id join agr_crop k on k.id = l.crop_id
                          left join transport_list a on a.company_id = l.company_id and a.list_key = 'AGR_ACTIVITY' and a.code = l.kind_code
                        where l.company_id = ? and l.tenant_id = ? and l.work_date between ? and ? order by l.work_date desc, l.id desc""").params(c.companyId(), c.tenantId(), from, to).query().listOfRows());
        out.put("owed", jdbc.sql("""
                        select w.id workerId, w.name, w.phone, sum(l.amount) amount from agr_labour l join agr_worker w on w.id = l.worker_id
                        where l.company_id = ? and l.tenant_id = ? and l.status = 'APPROVED' and l.paid_journal_id is null and l.work_date between ? and ? group by w.id, w.name, w.phone order by w.name""")
                .params(c.companyId(), c.tenantId(), from, to).query().listOfRows());
        return out;
    }

    @PostMapping
    @PreAuthorize("hasAuthority('AGR.LABOUR.CREATE')")
    void add(@Valid @RequestBody Entry r) {
        RequestContext c = RequestContext.get();
        Map<String, Object> w = jdbc.sql("select day_rate, piece_rate from agr_worker where id = ? and company_id = ? and tenant_id = ? and active").params(r.workerId(), c.companyId(), c.tenantId())
                .query().listOfRows().stream().findFirst().orElseThrow(() -> ApiException.bad("Choose a worker"));
        if (jdbc.sql("select count(*) from agr_crop where id = ? and company_id = ? and tenant_id = ?").params(r.cropId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose a crop");
        }
        if (r.kindCode() != null && !r.kindCode().isBlank()) {
            lists.require("AGR_ACTIVITY", r.kindCode());
        }
        BigDecimal days = zero(r.days()), pieces = zero(r.pieces());
        if (days.signum() == 0 && pieces.signum() == 0) {
            throw ApiException.bad("Give the days worked, or the pieces done");
        }
        if (days.signum() > 0 && pieces.signum() > 0) {
            throw ApiException.bad("Record days or pieces, not both on one line");
        }
        BigDecimal rate = r.rate() != null ? r.rate() : pieces.signum() > 0 ? (BigDecimal) w.get("piece_rate") : (BigDecimal) w.get("day_rate");
        if (rate.signum() <= 0) {
            throw ApiException.bad("There is no rate: give one here or on the worker");
        }
        if (days.signum() > 0 && jdbc.sql("select coalesce(sum(days), 0) from agr_labour where worker_id = ? and work_date = ?").params(r.workerId(), r.workDate()).query(BigDecimal.class).single().add(days).compareTo(BigDecimal.ONE) > 0) {
            throw ApiException.bad("That is more than one day for this worker on that date");
        }
        BigDecimal amount = (days.signum() > 0 ? days : pieces).multiply(rate).setScale(2, RoundingMode.HALF_UP);
        jdbc.sql("insert into agr_labour (tenant_id, company_id, crop_id, worker_id, work_date, kind_code, days, pieces, rate, amount, notes, created_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
                .params(Arrays.asList(c.tenantId(), c.companyId(), r.cropId(), r.workerId(), r.workDate(), blank(r.kindCode()), days, pieces, rate, amount, blank(r.notes()), c.actor())).update();
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('AGR.LABOUR.EDIT')")
    void remove(@PathVariable long id) {
        RequestContext c = RequestContext.get();
        if (jdbc.sql("delete from agr_labour where id = ? and company_id = ? and tenant_id = ? and status = 'DRAFT'").params(id, c.companyId(), c.tenantId()).update() == 0) {
            throw ApiException.bad("Only a line that has not been approved can be removed");
        }
    }

    /** Puts the wages on the crops they were worked on, and owes them to the workers. */
    @PostMapping("/approve")
    @PreAuthorize("hasAuthority('AGR.LABOUR.EDIT')")
    Map<String, Object> approve(@Valid @RequestBody Period r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        List<Map<String, Object>> byCrop = jdbc.sql("""
                        select l.crop_id cropId, k.cost_centre_id centre, k.code, sum(l.amount) amount from agr_labour l join agr_crop k on k.id = l.crop_id
                        where l.company_id = ? and l.tenant_id = ? and l.status = 'DRAFT' and l.work_date between ? and ? group by l.crop_id, k.cost_centre_id, k.code""")
                .params(c.companyId(), c.tenantId(), r.from(), r.to()).query().listOfRows();
        if (byCrop.isEmpty()) {
            throw ApiException.bad("Nothing is waiting for approval in those days");
        }
        accounts.ensureFor("AGR_LABOUR");
        accounts.ensureFor("AGR_WAGES");
        BigDecimal none = BigDecimal.ZERO, total = none;
        List<SystemLine> lines = new ArrayList<>();
        for (Map<String, Object> k : byCrop) {
            BigDecimal amount = (BigDecimal) k.get("amount");
            total = total.add(amount);
            lines.add(new SystemLine(posting.account("AGR_LABOUR"), "Farm labour, " + k.get("code"), amount, none, amount, none, ((Number) k.get("centre")).longValue()));
        }
        String text = "Farm labour " + r.from() + " to " + r.to();
        lines.add(new SystemLine(posting.account("AGR_WAGES"), text, none, total, none, total));
        long journal = journals.postSystem("CASH", branch, LocalDate.now(), baseCurrency(), BigDecimal.ONE, text, "Farm", lines).getId();
        entities.flush();
        jdbc.sql("update agr_labour set status = 'APPROVED', journal_id = ? where company_id = ? and tenant_id = ? and status = 'DRAFT' and work_date between ? and ?").params(journal, c.companyId(), c.tenantId(), r.from(), r.to()).update();
        logs.audit("APPROVE", "FarmLabour", c.companyId(), null, total);
        return Map.of("amount", total);
    }

    private record Waiting(long workerId, boolean statutory, BigDecimal gross, List<Long> ids, Map<Long, BigDecimal> byCentre) {
    }

    private record Share(BigDecimal nssa, BigDecimal paye, BigDecimal aids, BigDecimal nssaEmployer, BigDecimal levy) {
    }

    /** What each worker is owed from approved lines not yet paid, with the crops it was worked on. */
    private List<Waiting> waiting(LocalDate from, LocalDate to, boolean lock) {
        RequestContext c = RequestContext.get();
        Map<Long, Waiting> found = new LinkedHashMap<>();
        jdbc.sql("""
                        select l.id, l.worker_id, l.amount, w.deduct_statutory, k.cost_centre_id from agr_labour l join agr_worker w on w.id = l.worker_id join agr_crop k on k.id = l.crop_id
                        where l.company_id = ? and l.tenant_id = ? and l.status = 'APPROVED' and l.paid_journal_id is null and l.work_date between ? and ? order by l.worker_id""" + (lock ? " for update of l" : ""))
                .params(c.companyId(), c.tenantId(), from, to).query((rs, n) -> {
                    long worker = rs.getLong(2);
                    BigDecimal amount = rs.getBigDecimal(3);
                    boolean statutory = rs.getBoolean(4);
                    Waiting w = found.computeIfAbsent(worker, k -> new Waiting(k, statutory, BigDecimal.ZERO, new ArrayList<>(), new LinkedHashMap<>()));
                    w.ids().add(rs.getLong(1));
                    w.byCentre().merge(rs.getLong(5), amount, BigDecimal::add);
                    found.put(worker, new Waiting(worker, w.statutory(), w.gross().add(amount), w.ids(), w.byCentre()));
                    return 0;
                }).list();
        return found.values().stream().filter(w -> w.gross().signum() > 0).map(w -> new Waiting(w.workerId(), w.statutory(), w.gross().setScale(2, RoundingMode.HALF_UP), w.ids(), w.byCentre())).toList();
    }

    /** This payment's deductions: what the month's wages so far attract, less what was already held back this month. */
    private Share share(Waiting w, LocalDate on) {
        BigDecimal zero = BigDecimal.ZERO;
        if (!w.statutory()) {
            return new Share(zero, zero, zero, zero, zero);
        }
        RequestContext c = RequestContext.get();
        Map<String, Object> before = jdbc.sql("""
                        select coalesce(sum(gross), 0) gross, coalesce(sum(nssa_employee), 0) nssa, coalesce(sum(paye), 0) paye, coalesce(sum(aids_levy), 0) aids,
                          coalesce(sum(nssa_employer), 0) employer, coalesce(sum(training_levy), 0) levy from agr_wage_pay
                        where company_id = ? and tenant_id = ? and worker_id = ? and pay_month = ? and statutory""")
                .params(c.companyId(), c.tenantId(), w.workerId(), YearMonth.from(on).toString()).query().singleRow();
        SiteWageTax.Deductions d = wageTax.forMonth(baseCurrency(), w.gross().add((BigDecimal) before.get("gross")), 2);
        return new Share(d.nssaEmployee().subtract((BigDecimal) before.get("nssa")).max(zero), d.paye().subtract((BigDecimal) before.get("paye")).max(zero),
                d.aidsLevy().subtract((BigDecimal) before.get("aids")).max(zero), d.nssaEmployer().subtract((BigDecimal) before.get("employer")).max(zero), d.trainingLevy().subtract((BigDecimal) before.get("levy")).max(zero));
    }

    /** What would be held back if the wages waiting for those days were paid today. */
    @GetMapping("/preview")
    @PreAuthorize("hasAuthority('AGR.LABOUR.VIEW')")
    Map<String, Object> preview(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        List<Map<String, Object>> rows = new ArrayList<>();
        String problem = null;
        for (Waiting w : waiting(from, to, false)) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("workerId", w.workerId());
            row.put("gross", w.gross());
            try {
                Share s = share(w, LocalDate.now());
                row.put("nssa", s.nssa());
                row.put("tax", s.paye().add(s.aids()));
                row.put("net", w.gross().subtract(s.nssa()).subtract(s.paye()).subtract(s.aids()));
            } catch (ApiException e) {
                problem = e.getMessage();
            }
            rows.add(row);
        }
        Map<String, Object> out = new HashMap<>();
        out.put("rows", rows);
        out.put("problem", problem);
        return out;
    }

    /** Pays the approved wages: PAYE and NSSA are held back for employees, and the employer's share is charged to the crops. */
    @PostMapping("/pay")
    @PreAuthorize("hasAuthority('AGR.LABOUR.EDIT')")
    Map<String, Object> pay(@Valid @RequestBody Pay r) {
        RequestContext c = RequestContext.get();
        long branch = branch();
        if (jdbc.sql("select count(*) from account where id = ? and company_id = ? and tenant_id = ? and account_type = 'ASSET' and postable and active").params(r.accountId(), c.companyId(), c.tenantId()).query(Long.class).single() == 0) {
            throw ApiException.bad("Choose the bank or cash account");
        }
        List<Waiting> waiting = waiting(r.from(), r.to(), true);
        if (waiting.isEmpty()) {
            throw ApiException.bad("No approved wages are waiting for those days");
        }
        LocalDate today = LocalDate.now();
        BigDecimal none = BigDecimal.ZERO, gross = none, net = none, nssa = none, tax = none, levy = none;
        Map<Long, BigDecimal> employer = new LinkedHashMap<>();
        List<Share> shares = new ArrayList<>();
        for (Waiting w : waiting) {
            Share s = share(w, today);
            shares.add(s);
            gross = gross.add(w.gross());
            net = net.add(w.gross().subtract(s.nssa()).subtract(s.paye()).subtract(s.aids()));
            nssa = nssa.add(s.nssa()).add(s.nssaEmployer());
            tax = tax.add(s.paye()).add(s.aids());
            levy = levy.add(s.levy());
            BigDecimal cost = s.nssaEmployer().add(s.levy()), left = cost;
            List<Map.Entry<Long, BigDecimal>> crops = new ArrayList<>(w.byCentre().entrySet());
            for (int i = 0; i < crops.size() && cost.signum() > 0; i++) {
                BigDecimal part = i == crops.size() - 1 ? left : cost.multiply(crops.get(i).getValue()).divide(w.gross(), 2, RoundingMode.HALF_UP);
                left = left.subtract(part);
                employer.merge(crops.get(i).getKey(), part, BigDecimal::add);
            }
        }
        accounts.ensureFor("AGR_WAGES");
        String text = "Farm wages paid " + r.from() + " to " + r.to();
        List<SystemLine> lines = new ArrayList<>();
        lines.add(new SystemLine(posting.account("AGR_WAGES"), text, gross, none, gross, none));
        if (!employer.isEmpty()) {
            accounts.ensureFor("AGR_LABOUR");
            long labour = posting.account("AGR_LABOUR");
            employer.forEach((centre, amount) -> {
                if (amount.signum() > 0) {
                    lines.add(new SystemLine(labour, "Employer NSSA and levy, " + text, amount, none, amount, none, centre));
                }
            });
        }
        credit(lines, "PAYE_PAYABLE", "PAYE and AIDS levy, " + text, tax);
        credit(lines, "NSSA_PAYABLE", "NSSA, " + text, nssa);
        credit(lines, "TRAINING_PAYABLE", "Training levy, " + text, levy);
        if (net.signum() > 0) {
            lines.add(new SystemLine(r.accountId(), text, none, net, none, net));
        }
        long journal = journals.postSystem("CASH", branch, today, baseCurrency(), BigDecimal.ONE, text, "Farm", lines).getId();
        entities.flush();
        for (int i = 0; i < waiting.size(); i++) {
            Waiting w = waiting.get(i);
            Share s = shares.get(i);
            jdbc.sql("""
                            insert into agr_wage_pay (tenant_id, company_id, worker_id, paid_on, pay_month, statutory, gross, nssa_employee, paye, aids_levy, net, nssa_employer, training_levy, journal_id)
                            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                    .params(c.tenantId(), c.companyId(), w.workerId(), today, YearMonth.from(today).toString(), w.statutory(), w.gross(), s.nssa(), s.paye(), s.aids(),
                            w.gross().subtract(s.nssa()).subtract(s.paye()).subtract(s.aids()), s.nssaEmployer(), s.levy(), journal).update();
            jdbc.sql("update agr_labour set paid_journal_id = :journal where id in (:ids)").param("journal", journal).param("ids", w.ids()).update();
        }
        logs.audit("PAY", "FarmLabour", c.companyId(), null, gross);
        return Map.of("amount", gross, "net", net, "nssa", nssa, "tax", tax);
    }

    /** The month's farm wages per person, for the PAYE and NSSA returns. */
    @GetMapping("/statutory")
    @PreAuthorize("hasAuthority('AGR.LABOUR.VIEW')")
    List<Map<String, Object>> statutory(@RequestParam @Pattern(regexp = "\\d{4}-\\d{2}") String month) {
        RequestContext c = RequestContext.get();
        return jdbc.sql("""
                        select w.name, w.id_number idNumber, w.nssa_number nssaNumber, sum(p.gross) gross, sum(p.nssa_employee) nssaEmployee, sum(p.nssa_employer) nssaEmployer,
                          sum(p.paye) paye, sum(p.aids_levy) aidsLevy, sum(p.training_levy) trainingLevy, sum(p.net) net
                        from agr_wage_pay p join agr_worker w on w.id = p.worker_id
                        where p.company_id = ? and p.tenant_id = ? and p.pay_month = ? group by w.id, w.name, w.id_number, w.nssa_number order by w.name""")
                .params(c.companyId(), c.tenantId(), month).query().listOfRows();
    }

    private void credit(List<SystemLine> lines, String key, String text, BigDecimal amount) {
        if (amount.signum() > 0) {
            accounts.ensureFor(key);
            lines.add(new SystemLine(posting.account(key), text, BigDecimal.ZERO, amount, BigDecimal.ZERO, amount));
        }
    }

    private long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first");
        }
        return branch;
    }

    private String baseCurrency() {
        return jdbc.sql("select base_currency from company where id = ?").param(RequestContext.get().companyId()).query(String.class).single();
    }

    private static BigDecimal zero(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
