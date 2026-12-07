package com.telaccount.accounting.lending;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;

/** The conditions a product suggests and an application may override. */
public record Terms(
        @NotBlank @Pattern(regexp = "FIXED|PERCENT") String feeType,
        @NotNull @PositiveOrZero BigDecimal feeValue,
        @NotNull @PositiveOrZero @Max(1000) BigDecimal interestRate,
        @NotBlank @Pattern(regexp = "PER_ANNUM|PER_MONTH|PER_WEEK|PER_DAY") String rateFrequency,
        @NotBlank @Pattern(regexp = "FLAT|REDUCING") String method,
        @NotBlank @Pattern(regexp = "DAILY|WEEKLY|FORTNIGHTLY|MONTHLY") String repaymentFrequency,
        @NotNull @Min(1) @Max(600) Integer instalments,
        @NotBlank @Pattern(regexp = "PERCENT|FIXED") String penaltyType,
        @NotNull @PositiveOrZero BigDecimal penaltyRate,
        @NotBlank @Pattern(regexp = "OVERDUE_PRINCIPAL|OVERDUE_INSTALMENT|OUTSTANDING_LOAN") String penaltyBase,
        @NotBlank @Pattern(regexp = "ONCE|DAILY|WEEKLY|MONTHLY") String penaltyFrequency,
        @NotNull @Min(0) @Max(365) Integer graceDays) {
}
