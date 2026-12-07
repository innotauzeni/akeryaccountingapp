package com.telaccount.accounting.assets;

import com.telaccount.accounting.ledger.application.JournalService;
import com.telaccount.accounting.ledger.application.JournalService.SystemLine;
import com.telaccount.accounting.ledger.domain.Account;
import com.telaccount.accounting.ledger.infrastructure.AccountRepository;
import com.telaccount.accounting.organisation.infrastructure.CompanyRepository;
import com.telaccount.accounting.platform.context.RequestContext;
import com.telaccount.accounting.platform.logging.LogService;
import com.telaccount.accounting.platform.numbering.NumberingService;
import com.telaccount.accounting.platform.web.ApiException;
import com.telaccount.accounting.trade.application.PostingService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Asset register and straight-line monthly depreciation. */
@Service
@Transactional
public class AssetService {
    public record AssetData(String code, String name, String serialNumber, LocalDate acquiredOn, BigDecimal cost,
                            BigDecimal residualValue, int usefulLifeMonths, Long accumulatedAccountId, Long expenseAccountId,
                            boolean active) {
    }

    private final FixedAssetRepository assets;
    private final DepreciationRunRepository runs;
    private final DepreciationChargeRepository charges;
    private final AccountRepository accounts;
    private final CompanyRepository companies;
    private final PostingService posting;
    private final JournalService journals;
    private final NumberingService numbering;
    private final LogService logs;

    AssetService(FixedAssetRepository assets, DepreciationRunRepository runs, DepreciationChargeRepository charges,
                 AccountRepository accounts, CompanyRepository companies, PostingService posting, JournalService journals,
                 NumberingService numbering, LogService logs) {
        this.assets = assets;
        this.runs = runs;
        this.charges = charges;
        this.accounts = accounts;
        this.companies = companies;
        this.posting = posting;
        this.journals = journals;
        this.numbering = numbering;
        this.logs = logs;
    }

    public void save(Long id, AssetData d) {
        RequestContext c = RequestContext.get();
        FixedAsset a;
        if (id == null) {
            a = new FixedAsset();
            a.setCompanyId(c.companyId());
            a.setBranchId(branch());
        } else {
            a = assets.findById(id)
                    .filter(x -> x.getCompanyId().equals(c.companyId()) && (c.branchId() == null || c.branchId().equals(x.getBranchId())))
                    .orElseThrow(ApiException::notFound);
            // Depreciation already posted was worked out from these figures.
            if (a.getAccumulated().signum() != 0 && (a.getCost().compareTo(d.cost()) != 0
                    || !a.getAcquiredOn().equals(d.acquiredOn()) || a.getUsefulLifeMonths() != d.usefulLifeMonths()
                    || a.getResidualValue().compareTo(d.residualValue()) != 0)) {
                throw ApiException.bad("Cost, dates and life cannot change after depreciation. Reverse the runs first");
            }
        }
        if (d.residualValue().compareTo(d.cost()) > 0) {
            throw ApiException.bad("The residual value cannot exceed the cost");
        }
        expense(d.accumulatedAccountId(), "ASSET", "accumulated depreciation (an asset account)");
        expense(d.expenseAccountId(), "EXPENSE", "depreciation expense");
        if (d.code() != null && !d.code().isBlank()) {
            a.setCode(d.code().trim());
        } else if (a.getCode() == null) {
            a.setCode(numbering.next(numbering.sequence(c.companyId(), a.getBranchId(), "ASSET"), a.getBranchId(), d.acquiredOn()));
        }
        a.setName(d.name());
        a.setSerialNumber(d.serialNumber());
        a.setAcquiredOn(d.acquiredOn());
        a.setCost(d.cost());
        a.setResidualValue(d.residualValue());
        a.setUsefulLifeMonths(d.usefulLifeMonths());
        a.setAccumulatedAccountId(d.accumulatedAccountId());
        a.setExpenseAccountId(d.expenseAccountId());
        a.setActive(d.active());
        assets.save(a);
        logs.audit(id == null ? "CREATE" : "UPDATE", "FixedAsset", a.getId(), null, d);
    }

    /** Charges every month not yet charged, up to and including the given month, in one journal. */
    public Map<String, Object> run(YearMonth month) {
        RequestContext c = RequestContext.get();
        Long branch = branch();
        String currency = companies.findById(c.companyId()).orElseThrow().getBaseCurrency();
        int scale = posting.decimals(currency);
        LocalDate monthEnd = month.atEndOfMonth();
        Map<Long, BigDecimal> debits = new TreeMap<>(), credits = new TreeMap<>();
        List<DepreciationCharge> made = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        for (FixedAsset a : assets.findByCompanyIdAndBranchIdAndActiveTrue(c.companyId(), branch)) {
            YearMonth start = YearMonth.from(a.getAcquiredOn());
            YearMonth done = a.getDepreciatedTo() == null ? start.minusMonths(1) : YearMonth.from(a.getDepreciatedTo());
            long months = ChronoUnit.MONTHS.between(done, month);
            if (months <= 0) {
                continue;
            }
            BigDecimal base = a.getCost().subtract(a.getResidualValue());
            long elapsed = ChronoUnit.MONTHS.between(start, month) + 1;
            // Working from the total to date means rounding never accumulates, and the last month ends exactly.
            BigDecimal due = elapsed >= a.getUsefulLifeMonths() ? base
                    : base.multiply(BigDecimal.valueOf(elapsed)).divide(BigDecimal.valueOf(a.getUsefulLifeMonths()), scale, RoundingMode.HALF_UP);
            BigDecimal amount = due.subtract(a.getAccumulated()).setScale(scale, RoundingMode.HALF_UP);
            if (amount.signum() <= 0) {
                continue;
            }
            DepreciationCharge charge = new DepreciationCharge();
            charge.setAssetId(a.getId());
            charge.setAmount(amount);
            charge.setPreviousTo(a.getDepreciatedTo());
            made.add(charge);
            a.setAccumulated(a.getAccumulated().add(amount));
            a.setDepreciatedTo(monthEnd);
            debits.merge(a.getExpenseAccountId(), amount, BigDecimal::add);
            credits.merge(a.getAccumulatedAccountId(), amount, BigDecimal::add);
            total = total.add(amount);
        }
        if (made.isEmpty()) {
            throw ApiException.bad("There is nothing to depreciate for " + month);
        }
        String text = "Depreciation to " + month;
        BigDecimal zero = BigDecimal.ZERO;
        List<SystemLine> lines = new ArrayList<>();
        debits.forEach((account, v) -> lines.add(new SystemLine(account, text, v, zero, v, zero)));
        credits.forEach((account, v) -> lines.add(new SystemLine(account, text, zero, v, zero, v)));

        DepreciationRun run = new DepreciationRun();
        run.setCompanyId(c.companyId());
        run.setBranchId(branch);
        run.setMonthEnd(monthEnd);
        run.setTotal(total);
        run.setJournalId(journals.postSystem("ASSET", branch, monthEnd, currency, BigDecimal.ONE, text, null, lines).getId());
        runs.save(run);
        made.forEach(m -> m.setRunId(run.getId()));
        charges.saveAll(made);
        logs.audit("POST", "Depreciation", run.getId(), null, Map.of("month", month.toString(), "total", total, "assets", made.size()));
        return Map.of("total", total, "assets", made.size());
    }

    /** Undoes the latest run of the branch. */
    public void reverse(long id) {
        Long branch = branch();
        List<DepreciationRun> posted = runs.findByCompanyIdAndBranchIdOrderByIdDesc(RequestContext.get().companyId(), branch).stream()
                .filter(r -> r.getStatus().equals("POSTED")).toList();
        if (posted.isEmpty() || !posted.getFirst().getId().equals(id)) {
            throw ApiException.bad("Reverse the most recent run first");
        }
        DepreciationRun run = posted.getFirst();
        for (DepreciationCharge charge : charges.findByRunId(id)) {
            FixedAsset a = assets.findById(charge.getAssetId()).orElseThrow(ApiException::notFound);
            a.setAccumulated(a.getAccumulated().subtract(charge.getAmount()));
            a.setDepreciatedTo(charge.getPreviousTo());
        }
        journals.reverseSystem(run.getJournalId(), run.getMonthEnd());
        run.setStatus("REVERSED");
        logs.audit("REVERSE", "Depreciation", id, null, Map.of("month", run.getMonthEnd().toString()));
    }

    private void expense(Long accountId, String type, String what) {
        accounts.findById(accountId == null ? 0 : accountId)
                .filter(a -> a.getCompanyId().equals(RequestContext.get().companyId()) && a.isPostable() && a.isActive())
                .map(Account::getAccountType).filter(type::equals)
                .orElseThrow(() -> ApiException.bad("Choose the account for " + what));
    }

    private static Long branch() {
        Long branch = RequestContext.get().branchId();
        if (branch == null) {
            throw ApiException.bad("Select a branch first: assets belong to a branch");
        }
        return branch;
    }
}
