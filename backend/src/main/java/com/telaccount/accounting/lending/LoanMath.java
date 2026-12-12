package com.telaccount.accounting.lending;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Schedules and penalties, with no database: the same inputs always give the same answer. */
final class LoanMath {

    /** Which days money can be collected on. */
    record Calendar(boolean saturdayWorking, boolean sundayWorking, Set<LocalDate> holidays) {
        boolean working(LocalDate day) {
            return !(day.getDayOfWeek() == DayOfWeek.SATURDAY && !saturdayWorking)
                    && !(day.getDayOfWeek() == DayOfWeek.SUNDAY && !sundayWorking) && !holidays.contains(day);
        }

        LocalDate onOrAfter(LocalDate day) {
            while (!working(day)) {
                day = day.plusDays(1);
            }
            return day;
        }
    }

    record Instalment(int no, LocalDate due, BigDecimal principal, BigDecimal interest) {
    }

    /** The rate in the three forms the schedule needs: a year, the number of repayments in a year, and one repayment. */
    record Rates(BigDecimal annual, int perYear, BigDecimal periodic, int rateMultiplier) {
    }

    static Rates rates(Terms t) {
        int multiplier = switch (t.rateFrequency()) {
            case "PER_MONTH" -> 12;
            case "PER_WEEK" -> 52;
            case "PER_DAY" -> 365;
            default -> 1;
        };
        BigDecimal annual = t.interestRate().multiply(BigDecimal.valueOf(multiplier));
        int perYear = switch (t.repaymentFrequency()) {
            case "DAILY" -> 365;
            case "WEEKLY" -> 52;
            case "FORTNIGHTLY" -> 26;
            default -> 12;
        };
        return new Rates(annual, perYear, annual.divide(BigDecimal.valueOf(100L * perYear), MathContext.DECIMAL64), multiplier);
    }

    static List<Instalment> schedule(BigDecimal principal, Terms t, LocalDate firstDue, Calendar calendar, int scale) {
        int n = t.instalments();
        BigDecimal periodic = rates(t).periodic();
        boolean flat = t.method().equals("FLAT") || periodic.signum() == 0;
        BigDecimal payment = null, flatInterest = BigDecimal.ZERO, flatTotal = BigDecimal.ZERO;
        if (flat) {
            // Interest on the original amount for the whole term, shared evenly.
            flatTotal = principal.multiply(periodic).multiply(BigDecimal.valueOf(n)).setScale(scale, RoundingMode.HALF_UP);
            flatInterest = flatTotal.divide(BigDecimal.valueOf(n), scale, RoundingMode.DOWN);
        } else {
            BigDecimal growth = BigDecimal.ONE.add(periodic).pow(n, MathContext.DECIMAL64);
            payment = principal.multiply(periodic).multiply(growth).divide(growth.subtract(BigDecimal.ONE), scale, RoundingMode.HALF_UP);
        }
        BigDecimal share = principal.divide(BigDecimal.valueOf(n), scale, RoundingMode.DOWN);
        BigDecimal left = principal, interestLeft = flatTotal;
        List<Instalment> rows = new ArrayList<>(n);
        LocalDate previous = null;
        for (int i = 1; i <= n; i++) {
            boolean last = i == n;
            BigDecimal interest = flat ? (last ? interestLeft : flatInterest) : left.multiply(periodic).setScale(scale, RoundingMode.HALF_UP);
            BigDecimal part = flat ? share : payment.subtract(interest).max(BigDecimal.ZERO);
            if (last || part.compareTo(left) > 0) {
                part = left;
            }
            left = left.subtract(part);
            interestLeft = interestLeft.subtract(interest);
            LocalDate due = switch (t.repaymentFrequency()) {
                // Daily repayments step from one working day to the next.
                case "DAILY" -> previous == null ? calendar.onOrAfter(firstDue) : calendar.onOrAfter(previous.plusDays(1));
                case "WEEKLY" -> calendar.onOrAfter(firstDue.plusWeeks(i - 1L));
                case "FORTNIGHTLY" -> calendar.onOrAfter(firstDue.plusWeeks(2L * (i - 1)));
                default -> calendar.onOrAfter(firstDue.plusMonths(i - 1L));
            };
            previous = due;
            rows.add(new Instalment(i, due, part.setScale(scale, RoundingMode.HALF_UP), interest.setScale(scale, RoundingMode.HALF_UP)));
        }
        return rows;
    }

    /** The first day a penalty can be charged: the first working day after the grace working days. */
    static LocalDate penaltyStarts(LocalDate due, int graceDays, Calendar calendar) {
        LocalDate day = due;
        for (int i = 0; i < graceDays; i++) {
            day = calendar.onOrAfter(day.plusDays(1));
        }
        return calendar.onOrAfter(day.plusDays(1));
    }

    /** How many times a penalty has fallen due on an unpaid instalment by a date. */
    static int penaltyPeriods(LocalDate due, LocalDate asOf, Terms t, Calendar calendar) {
        if (t.penaltyRate().signum() == 0) {
            return 0;
        }
        LocalDate start = penaltyStarts(due, t.graceDays(), calendar);
        if (asOf.isBefore(start)) {
            return 0;
        }
        return switch (t.penaltyFrequency()) {
            case "DAILY" -> (int) start.datesUntil(asOf.plusDays(1)).filter(calendar::working).count();
            case "WEEKLY" -> 1 + (int) ChronoUnit.WEEKS.between(start, asOf);
            case "MONTHLY" -> 1 + (int) ChronoUnit.MONTHS.between(start, asOf);
            default -> 1;
        };
    }

    private LoanMath() {
    }
}
