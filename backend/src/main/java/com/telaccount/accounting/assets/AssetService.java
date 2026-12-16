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

    public record MoveData(LocalDate date, Long branchId, Long costAccountId) {
    }

    public record DisposeData(LocalDate date, BigDecimal proceeds, Long costAccountId, Long moneyAccountId, Long resultAccountId) {
    }

    private final FixedAssetRepository assets;
    private final DepreciationRunRepository runs;
    private final DepreciationChargeRepository charges;
    private final AccountRepository accounts;
    private final CompanyRepository companies;
    private final com.telaccount.accounting.organisation.infrastructure.BranchRepository branches;
    private final PostingService posting;
    private final JournalService journals;
    private final NumberingService numbering;
    private final LogService logs;

    AssetService(FixedAssetRepository assets, DepreciationRunRepository runs, DepreciationChargeRepository charges,
                 AccountRepository accounts, CompanyRepository companies, com.telaccount.accounting.organisation.infrastructure.BranchRepository branches, PostingService posting, JournalService journals,
                 NumberingService numbering, LogService logs) {
        this.assets = assets;
        this.runs = runs;
        this.charges = charges;
        this.accounts = accounts;
        this.companies = companies;
        this.branches = branches;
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
        // depreciation expense is tagged with the asset's cost centre (a vehicle's, for example), so each is charged its own
        record Key(Long account, Long centre) {
        }
        Map<Key, BigDecimal> debits = new LinkedHashMap<>();
        Map<Long, BigDecimal> credits = new TreeMap<>();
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
            debits.merge(new Key(a.getExpenseAccountId(), a.getCostCentreId()), amount, BigDecimal::add);
            credits.merge(a.getAccumulatedAccountId(), amount, BigDecimal::add);
            total = total.add(amount);
        }
        if (made.isEmpty()) {
            throw ApiException.bad("There is nothing to depreciate for " + month);
        }
        String text = "Depreciation to " + month;
        BigDecimal zero = BigDecimal.ZERO;
        List<SystemLine> lines = new ArrayList<>();
        debits.forEach((k, v) -> lines.add(new SystemLine(k.account(), text, v, zero, v, zero, k.centre())));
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

    /**
     * Takes an asset out of the books: the money received, the depreciation charged so far and the cost come out, and what is left over is the
     * gain or loss. Depreciation must be up to date to the month before.
     */
    public Map<String, Object> dispose(long id, DisposeData d) {
        RequestContext c = RequestContext.get();
        Long branch = branch();
        FixedAsset a = assets.findById(id).filter(x -> x.getCompanyId().equals(c.companyId()) && branch.equals(x.getBranchId())).orElseThrow(ApiException::notFound);
        if (a.getDisposedOn() != null || !a.isActive()) {
            throw ApiException.bad("This asset is no longer in use");
        }
        if (d.date().isBefore(a.getAcquiredOn()) || d.date().isAfter(LocalDate.now())) {
            throw ApiException.bad("The date cannot be before the asset was bought or in the future");
        }
        YearMonth need = YearMonth.from(d.date()).minusMonths(1);
        if (YearMonth.from(d.date()).isAfter(YearMonth.from(a.getAcquiredOn())) && (a.getDepreciatedTo() == null || YearMonth.from(a.getDepreciatedTo()).isBefore(need))) {
            throw ApiException.bad("Run depreciation up to " + need + " first");
        }
        BigDecimal proceeds = d.proceeds() == null ? BigDecimal.ZERO : d.proceeds();
        if (proceeds.signum() < 0) {
            throw ApiException.bad("The money received cannot be negative");
        }
        expense(d.costAccountId(), "ASSET", "the asset's cost (an asset account)");
        if (proceeds.signum() > 0) {
            expense(d.moneyAccountId(), "ASSET", "the money received (a bank or cash account)");
        }
        String resultType = accounts.findById(d.resultAccountId() == null ? 0 : d.resultAccountId()).map(Account::getAccountType).orElse("");
        if (!resultType.equals("INCOME") && !resultType.equals("EXPENSE")) {
            throw ApiException.bad("Choose an income or expense account for the gain or loss");
        }
        String currency = companies.findById(c.companyId()).orElseThrow().getBaseCurrency();
        int scale = posting.decimals(currency);
        BigDecimal cost = a.getCost().setScale(scale, RoundingMode.HALF_UP), accumulated = a.getAccumulated().setScale(scale, RoundingMode.HALF_UP);
        BigDecimal result = proceeds.add(accumulated).subtract(cost);
        BigDecimal zero = BigDecimal.ZERO;
        String text = "Disposal of " + a.getName();
        List<SystemLine> lines = new ArrayList<>();
        if (proceeds.signum() > 0) {
            lines.add(new SystemLine(d.moneyAccountId(), text, proceeds, zero, proceeds, zero));
        }
        if (accumulated.signum() > 0) {
            lines.add(new SystemLine(a.getAccumulatedAccountId(), text, accumulated, zero, accumulated, zero));
        }
        lines.add(new SystemLine(d.costAccountId(), text, zero, cost, zero, cost));
        if (result.signum() != 0) {
            BigDecimal amount = result.abs();
            lines.add(result.signum() > 0 ? new SystemLine(d.resultAccountId(), text, zero, amount, zero, amount) : new SystemLine(d.resultAccountId(), text, amount, zero, amount, zero));
        }
        a.setDisposalJournalId(journals.postSystem("ASSET", branch, d.date(), currency, BigDecimal.ONE, text, a.getCode(), lines).getId());
        a.setDisposedOn(d.date());
        a.setDisposalProceeds(proceeds);
        a.setActive(false);
        logs.audit("DISPOSE", "FixedAsset", a.getId(), null, d);
        return Map.of("gainOrLoss", result, "bookValue", cost.subtract(accumulated));
    }

    /**
     * Moves an asset to another branch. Its cost, and the depreciation charged so far, come out of the old branch and go into the new one,
     * and the two settle through the inter-branch clearing account, which is nil across the company. Depreciation carries on in the new branch.
     */
    public Map<String, Object> move(long id, MoveData d) {
        RequestContext c = RequestContext.get();
        Long branch = branch();
        FixedAsset a = assets.findById(id).filter(x -> x.getCompanyId().equals(c.companyId()) && branch.equals(x.getBranchId())).orElseThrow(ApiException::notFound);
        if (a.getDisposedOn() != null || !a.isActive()) {
            throw ApiException.bad("This asset is no longer in use");
        }
        if (d.branchId() == null || d.branchId().equals(branch)) {
            throw ApiException.bad("Choose a different branch");
        }
        if (d.date().isAfter(LocalDate.now()) || d.date().isBefore(a.getAcquiredOn())) {
            throw ApiException.bad("The date cannot be before the asset was bought or in the future");
        }
        if (branches.findById(d.branchId()).filter(b -> b.getCompanyId().equals(c.companyId())).isEmpty()) {
            throw ApiException.bad("Unknown branch");
        }
        expense(d.costAccountId(), "ASSET", "the asset's cost (an asset account)");
        String currency = companies.findById(c.companyId()).orElseThrow().getBaseCurrency();
        int scale = posting.decimals(currency);
        BigDecimal cost = a.getCost().setScale(scale, RoundingMode.HALF_UP), accumulated = a.getAccumulated().setScale(scale, RoundingMode.HALF_UP);
        BigDecimal book = cost.subtract(accumulated), zero = BigDecimal.ZERO;
        long clearing = posting.account("CASH_TRANSFER");
        String text = "Asset " + a.getCode() + " " + a.getName() + " moved to another branch";
        List<SystemLine> out = new ArrayList<>(), in = new ArrayList<>();
        if (book.signum() > 0) {
            out.add(new SystemLine(clearing, text, book, zero, book, zero));
            in.add(new SystemLine(clearing, text, zero, book, zero, book));
        }
        if (accumulated.signum() > 0) {
            out.add(new SystemLine(a.getAccumulatedAccountId(), text, accumulated, zero, accumulated, zero));
            in.add(new SystemLine(a.getAccumulatedAccountId(), text, zero, accumulated, zero, accumulated));
        }
        out.add(new SystemLine(d.costAccountId(), text, zero, cost, zero, cost));
        in.add(new SystemLine(d.costAccountId(), text, cost, zero, cost, zero));
        journals.postSystem("ASSET", branch, d.date(), currency, BigDecimal.ONE, text, a.getCode(), out);
        journals.postSystem("ASSET", d.branchId(), d.date(), currency, BigDecimal.ONE, text, a.getCode(), in);
        a.setBranchId(d.branchId());
        logs.audit("MOVE", "FixedAsset", a.getId(), null, d);
        return Map.of("cost", cost, "accumulated", accumulated, "bookValue", book);
    }

    /** Puts a disposed asset back, by reversing the disposal entry. */
    public void undoDisposal(long id) {
        RequestContext c = RequestContext.get();
        Long branch = branch();
        FixedAsset a = assets.findById(id).filter(x -> x.getCompanyId().equals(c.companyId()) && branch.equals(x.getBranchId())).orElseThrow(ApiException::notFound);
        if (a.getDisposedOn() == null || a.getDisposalJournalId() == null) {
            throw ApiException.bad("This asset has not been disposed of");
        }
        journals.reverseSystem(a.getDisposalJournalId(), LocalDate.now());
        a.setDisposedOn(null);
        a.setDisposalProceeds(null);
        a.setDisposalJournalId(null);
        a.setActive(true);
        logs.audit("UNDO_DISPOSAL", "FixedAsset", a.getId(), null, null);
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
