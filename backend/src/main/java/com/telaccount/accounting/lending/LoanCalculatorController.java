package com.telaccount.accounting.lending;

import com.telaccount.accounting.trade.application.PostingService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/** A loan calculator: what a loan would cost under flat and under reducing balance, with every formula worked through, and nothing saved. */
@RestController
@RequestMapping("/api/lending")
class LoanCalculatorController {
    record Calc(@NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount, @Size(max = 3) String currencyCode,
                @NotBlank @Pattern(regexp = "FLAT|REDUCING") String method, @NotNull @PositiveOrZero @Max(1000) BigDecimal interestRate,
                @NotBlank @Pattern(regexp = "PER_ANNUM|PER_MONTH|PER_WEEK|PER_DAY") String rateFrequency,
                @NotBlank @Pattern(regexp = "DAILY|WEEKLY|FORTNIGHTLY|MONTHLY") String repaymentFrequency, @NotNull @Min(1) @Max(600) Integer instalments,
                LocalDate firstDueDate, @Pattern(regexp = "FIXED|PERCENT") String feeType, @PositiveOrZero BigDecimal feeValue,
                @PositiveOrZero @Max(100) BigDecimal insurancePercent,
                @Pattern(regexp = "PERCENT|FIXED") String penaltyType, @PositiveOrZero BigDecimal penaltyRate,
                @Pattern(regexp = "OVERDUE_PRINCIPAL|OVERDUE_INSTALMENT|OUTSTANDING_LOAN") String penaltyBase,
                @Pattern(regexp = "ONCE|DAILY|WEEKLY|MONTHLY") String penaltyFrequency, @Min(0) @Max(365) Integer graceDays) {
    }

    private final Lending lending;
    private final PostingService posting;

    LoanCalculatorController(Lending lending, PostingService posting) {
        this.lending = lending;
        this.posting = posting;
    }

    @PostMapping("/calculator")
    @PreAuthorize("hasAuthority('LON.CALC.VIEW')")
    Map<String, Object> calculate(@Valid @RequestBody Calc r) {
        String currency = r.currencyCode() == null || r.currencyCode().isBlank() ? lending.baseCurrency() : r.currencyCode();
        int scale = posting.decimals(currency);
        Terms t = new Terms(r.feeType() == null ? "FIXED" : r.feeType(), r.feeValue() == null ? BigDecimal.ZERO : r.feeValue(), r.interestRate(), r.rateFrequency(), r.method(),
                r.repaymentFrequency(), r.instalments(), r.penaltyType() == null ? "PERCENT" : r.penaltyType(), r.penaltyRate() == null ? BigDecimal.ZERO : r.penaltyRate(),
                r.penaltyBase() == null ? "OVERDUE_PRINCIPAL" : r.penaltyBase(), r.penaltyFrequency() == null ? "ONCE" : r.penaltyFrequency(), r.graceDays() == null ? 0 : r.graceDays());
        BigDecimal amount = r.amount().setScale(scale, RoundingMode.HALF_UP);
        BigDecimal fee = (t.feeType().equals("PERCENT") ? amount.multiply(t.feeValue()).movePointLeft(2) : t.feeValue()).setScale(scale, RoundingMode.HALF_UP);
        if (fee.compareTo(amount) >= 0) {
            throw com.telaccount.accounting.platform.web.ApiException.bad("The processing fee must be less than the loan");
        }
        BigDecimal insurance = (r.insurancePercent() == null ? BigDecimal.ZERO : amount.multiply(r.insurancePercent()).movePointLeft(2)).setScale(scale, RoundingMode.HALF_UP);
        LoanMath.Calendar calendar = lending.calendar();
        LocalDate first = r.firstDueDate() != null ? r.firstDueDate() : switch (t.repaymentFrequency()) {
            case "DAILY" -> LocalDate.now().plusDays(1);
            case "WEEKLY" -> LocalDate.now().plusWeeks(1);
            case "FORTNIGHTLY" -> LocalDate.now().plusWeeks(2);
            default -> LocalDate.now().plusMonths(1);
        };
        List<LoanMath.Instalment> rows = LoanMath.schedule(amount, t, first, calendar, scale);
        BigDecimal interest = rows.stream().map(LoanMath.Instalment::interest).reduce(BigDecimal.ZERO, BigDecimal::add);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("currency", currency);
        out.put("method", t.method());
        out.put("amount", amount);
        out.put("fee", fee);
        out.put("insurance", insurance);
        out.put("netPayout", amount.subtract(fee).subtract(insurance));
        out.put("totalInterest", interest);
        out.put("totalRepayable", amount.add(interest));
        out.put("costOfCredit", interest.add(fee).add(insurance));
        out.put("firstInstalment", rows.getFirst().principal().add(rows.getFirst().interest()));
        out.put("effective", LoanWorkings.effective(amount, rows, fee, insurance, LoanMath.rates(t).perYear()));
        out.put("schedule", LoanWorkings.table(amount, rows));
        out.put("workings", LoanWorkings.maps(LoanWorkings.steps(amount, t, rows, fee, insurance, scale)));
        out.put("rules", LoanWorkings.maps(LoanWorkings.rules(t)));
        out.put("comparison", LoanWorkings.compare(amount, t, first, calendar, fee, insurance, scale));
        return out;
    }
}
