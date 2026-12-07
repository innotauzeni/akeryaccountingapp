package com.telaccount.accounting.loan;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * Monthly repayments. FLAT charges interest on the amount first borrowed every month; REDUCING charges it on what is
 * still owed, with equal monthly payments. The last instalment absorbs any rounding.
 */
final class Schedule {
    record Instalment(int no, LocalDate due, BigDecimal principal, BigDecimal interest) {
    }

    static List<Instalment> build(BigDecimal principal, BigDecimal annualRate, String method, int months, LocalDate firstDue, int scale) {
        BigDecimal monthly = annualRate.divide(BigDecimal.valueOf(1200), MathContext.DECIMAL64);
        boolean flat = method.equals("FLAT") || monthly.signum() == 0;
        BigDecimal payment = null;
        if (!flat) {
            BigDecimal growth = BigDecimal.ONE.add(monthly).pow(months, MathContext.DECIMAL64);
            payment = principal.multiply(monthly).multiply(growth)
                    .divide(growth.subtract(BigDecimal.ONE), scale, RoundingMode.HALF_UP);
        }
        BigDecimal share = principal.divide(BigDecimal.valueOf(months), scale, RoundingMode.DOWN);
        BigDecimal left = principal;
        List<Instalment> rows = new ArrayList<>(months);
        for (int i = 1; i <= months; i++) {
            BigDecimal interest = (flat ? principal : left).multiply(monthly).setScale(scale, RoundingMode.HALF_UP);
            BigDecimal part = flat ? share : payment.subtract(interest).max(BigDecimal.ZERO);
            if (i == months || part.compareTo(left) > 0) {
                part = left;
            }
            left = left.subtract(part);
            rows.add(new Instalment(i, firstDue.plusMonths(i - 1L), part.setScale(scale, RoundingMode.HALF_UP), interest));
        }
        return rows;
    }

    private Schedule() {
    }
}
