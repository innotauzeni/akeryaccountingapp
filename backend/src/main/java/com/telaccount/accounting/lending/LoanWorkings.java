package com.telaccount.accounting.lending;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Shows how a schedule was worked out: each formula, with the loan's own numbers put in. It is built from the same rates and the same
 * rounding as {@link LoanMath#schedule}, and is checked against it by a test, so what is shown is what is calculated.
 */
final class LoanWorkings {
    record Step(String title, String formula, String working, String result) {
        Map<String, Object> map() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("title", title);
            m.put("formula", formula);
            m.put("working", working);
            m.put("result", result);
            return m;
        }
    }

    private static final Map<String, String> RATE_UNIT = Map.of("PER_ANNUM", "a year", "PER_MONTH", "a month", "PER_WEEK", "a week", "PER_DAY", "a day");
    private static final Map<String, String> REPAY = Map.of("DAILY", "every working day", "WEEKLY", "weekly", "FORTNIGHTLY", "every two weeks", "MONTHLY", "monthly");

    static String n(BigDecimal v, int scale) {
        return v.setScale(scale, RoundingMode.HALF_UP).toPlainString();
    }

    static String plain(BigDecimal v) {
        return v.stripTrailingZeros().toPlainString();
    }

    /** One line of the schedule with the balance left after it. */
    static List<Map<String, Object>> table(BigDecimal principal, List<LoanMath.Instalment> rows) {
        List<Map<String, Object>> out = new ArrayList<>();
        BigDecimal left = principal;
        for (LoanMath.Instalment r : rows) {
            left = left.subtract(r.principal());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("no", r.no());
            m.put("due", r.due().toString());
            m.put("principal", r.principal());
            m.put("interest", r.interest());
            m.put("payment", r.principal().add(r.interest()));
            m.put("balance", left.max(BigDecimal.ZERO));
            out.add(m);
        }
        return out;
    }

    /** The steps for one method, with the loan's numbers. {@code fee} and {@code insurance} may be zero. */
    static List<Step> steps(BigDecimal principal, Terms t, List<LoanMath.Instalment> rows, BigDecimal fee, BigDecimal insurance, int scale) {
        LoanMath.Rates r = LoanMath.rates(t);
        int n = t.instalments();
        boolean zero = r.periodic().signum() == 0;
        boolean flat = t.method().equals("FLAT") || zero;
        List<Step> s = new ArrayList<>();
        String unit = RATE_UNIT.getOrDefault(t.rateFrequency(), "a year");
        s.add(new Step("1. The rate for a year",
                "yearly rate = rate × how many of its periods are in a year",
                plain(t.interestRate()) + "% " + unit + " × " + r.rateMultiplier() + " = " + plain(r.annual()) + "% a year",
                plain(r.annual()) + "% a year"));
        s.add(new Step("2. Repayments in a year", "weekly = 52, every two weeks = 26, monthly = 12, daily = 365 (working days are used for the dates)",
                REPAY.getOrDefault(t.repaymentFrequency(), "monthly") + " = " + r.perYear() + " a year", String.valueOf(r.perYear())));
        BigDecimal i = r.periodic();
        s.add(new Step("3. The rate for one repayment", "i = yearly rate ÷ (100 × repayments in a year)",
                plain(r.annual()) + " ÷ (100 × " + r.perYear() + ") = " + plain(i.round(new MathContext(10))), plain(i.multiply(BigDecimal.valueOf(100)).round(new MathContext(8))) + "% for each repayment"));
        BigDecimal share = principal.divide(BigDecimal.valueOf(n), scale, RoundingMode.DOWN);
        LoanMath.Instalment first = rows.getFirst(), last = rows.getLast();
        if (zero) {
            s.add(new Step("4. No interest", "when the rate is 0 there is only principal: each instalment = loan ÷ number of instalments",
                    n(principal, scale) + " ÷ " + n + " = " + n(share, scale), n(share, scale) + " each, the last takes what is left"));
        } else if (flat) {
            BigDecimal total = principal.multiply(i).multiply(BigDecimal.valueOf(n)).setScale(scale, RoundingMode.HALF_UP);
            BigDecimal each = total.divide(BigDecimal.valueOf(n), scale, RoundingMode.DOWN);
            s.add(new Step("4. Flat: total interest on the whole loan", "total interest = loan × i × number of instalments (interest is always charged on the original amount)",
                    n(principal, scale) + " × " + plain(i.round(new MathContext(10))) + " × " + n + " = " + n(total, scale), n(total, scale)));
            s.add(new Step("5. Flat: interest in each instalment", "interest = total interest ÷ number of instalments, rounded down; the last instalment takes what is left",
                    n(total, scale) + " ÷ " + n + " = " + n(each, scale) + " (last: " + n(last.interest(), scale) + ")", n(each, scale) + " each"));
            s.add(new Step("6. Flat: principal in each instalment", "principal = loan ÷ number of instalments, rounded down; the last instalment takes what is left",
                    n(principal, scale) + " ÷ " + n + " = " + n(share, scale) + " (last: " + n(last.principal(), scale) + ")", n(share, scale) + " each"));
            s.add(new Step("7. Flat: each instalment", "instalment = principal part + interest part",
                    n(first.principal(), scale) + " + " + n(first.interest(), scale) + " = " + n(first.principal().add(first.interest()), scale), n(first.principal().add(first.interest()), scale)));
        } else {
            BigDecimal growth = BigDecimal.ONE.add(i).pow(n, MathContext.DECIMAL64);
            BigDecimal payment = principal.multiply(i).multiply(growth).divide(growth.subtract(BigDecimal.ONE), scale, RoundingMode.HALF_UP);
            s.add(new Step("4. Reducing balance: the equal instalment", "instalment = loan × i × (1 + i)^n ÷ ((1 + i)^n − 1)",
                    "(1 + " + plain(i.round(new MathContext(10))) + ")^" + n + " = " + plain(growth.round(new MathContext(12))) + ";  " + n(principal, scale) + " × " + plain(i.round(new MathContext(10))) + " × "
                            + plain(growth.round(new MathContext(12))) + " ÷ (" + plain(growth.round(new MathContext(12))) + " − 1) = " + n(payment, scale), n(payment, scale)));
            s.add(new Step("5. Reducing balance: interest each time", "interest = balance owed at the start of the period × i",
                    "instalment 1: " + n(principal, scale) + " × " + plain(i.round(new MathContext(10))) + " = " + n(first.interest(), scale), n(first.interest(), scale) + " in the first instalment"));
            s.add(new Step("6. Reducing balance: principal each time", "principal = instalment − interest; the last instalment clears whatever balance is left",
                    "instalment 1: " + n(payment, scale) + " − " + n(first.interest(), scale) + " = " + n(first.principal(), scale), n(first.principal(), scale) + " in the first instalment"));
            s.add(new Step("7. Reducing balance: the balance", "balance after = balance before − principal. Interest falls each time because the balance does.",
                    n(principal, scale) + " − " + n(first.principal(), scale) + " = " + n(principal.subtract(first.principal()), scale) + " left after instalment 1", "0.00 after instalment " + n));
        }
        int k = s.size() + 1;
        if (fee.signum() > 0) {
            String how = t.feeType().equals("PERCENT") ? "fee = loan × fee %: " + n(principal, scale) + " × " + plain(t.feeValue()) + "% = " + n(fee, scale) : "a fixed fee of " + n(fee, scale);
            s.add(new Step(k++ + ". Processing fee", "kept from the money paid out; interest is not charged on it", how, n(fee, scale)));
        }
        if (insurance.signum() > 0) {
            s.add(new Step(k++ + ". Credit insurance premium", "premium = loan × the product's premium %, kept from the money paid out", n(insurance, scale), n(insurance, scale)));
        }
        BigDecimal interest = rows.stream().map(LoanMath.Instalment::interest).reduce(BigDecimal.ZERO, BigDecimal::add);
        s.add(new Step(k++ + ". The money paid out", "paid out = loan − fee − insurance",
                n(principal, scale) + " − " + n(fee, scale) + " − " + n(insurance, scale) + " = " + n(principal.subtract(fee).subtract(insurance), scale), n(principal.subtract(fee).subtract(insurance), scale)));
        s.add(new Step(k++ + ". What is paid back", "total repayable = loan + all the interest (the fee and the insurance were taken at the start)",
                n(principal, scale) + " + " + n(interest, scale) + " = " + n(principal.add(interest), scale), n(principal.add(interest), scale)));
        return s;
    }

    /** What the loan costs as a rate for a year: the rate that makes the instalments worth exactly the money paid out. */
    static Map<String, Object> effective(BigDecimal principal, List<LoanMath.Instalment> rows, BigDecimal fee, BigDecimal insurance, int perYear) {
        double paid = principal.subtract(fee).subtract(insurance).doubleValue();
        Map<String, Object> out = new LinkedHashMap<>();
        if (paid <= 0 || rows.isEmpty()) {
            return out;
        }
        double lo = 0, hi = 5;
        for (int it = 0; it < 200; it++) {
            double mid = (lo + hi) / 2, pv = 0;
            for (LoanMath.Instalment r : rows) {
                pv += r.principal().add(r.interest()).doubleValue() / Math.pow(1 + mid, r.no());
            }
            if (pv > paid) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        double r = (lo + hi) / 2;
        out.put("perRepayment", BigDecimal.valueOf(r * 100).setScale(4, RoundingMode.HALF_UP));
        out.put("nominalYear", BigDecimal.valueOf(r * perYear * 100).setScale(2, RoundingMode.HALF_UP));
        out.put("effectiveYear", BigDecimal.valueOf((Math.pow(1 + r, perYear) - 1) * 100).setScale(2, RoundingMode.HALF_UP));
        return out;
    }

    /** The rules for penalties, early settlement and dates, in the loan's own words. */
    static List<Step> rules(Terms t) {
        List<Step> s = new ArrayList<>();
        String base = switch (t.penaltyBase()) {
            case "OVERDUE_INSTALMENT" -> "the unpaid principal and interest of the late instalment";
            case "OUTSTANDING_LOAN" -> "the whole principal still owed";
            default -> "the unpaid principal of the late instalment";
        };
        String freq = switch (t.penaltyFrequency()) {
            case "DAILY" -> "for each working day late";
            case "WEEKLY" -> "for each week late";
            case "MONTHLY" -> "for each month late";
            default -> "once";
        };
        if (t.penaltyRate().signum() == 0) {
            s.add(new Step("Penalty", "no penalty is set on these terms", "", "none"));
        } else if (t.penaltyType().equals("FIXED")) {
            s.add(new Step("Penalty", "penalty = a fixed amount " + freq + ", after " + t.graceDays() + " grace working days",
                    plain(t.penaltyRate()) + " " + freq, plain(t.penaltyRate())));
        } else {
            s.add(new Step("Penalty", "penalty = " + base + " × penalty % " + freq + ", after " + t.graceDays() + " grace working days",
                    "for example on 100 of " + base + ": 100 × " + plain(t.penaltyRate()) + "% = " + plain(t.penaltyRate()), plain(t.penaltyRate()) + "% " + freq));
        }
        s.add(new Step("Paying everything early", "to settle now = principal still owed + interest on instalments already due + penalties − interest that belongs to instalments not yet due",
                "so the interest of instalments in the future is not charged", ""));
        s.add(new Step("Due dates", "monthly: the first date plus one month each time; weekly: plus 7 days; every two weeks: plus 14 days; daily: the next working day",
                "A date that falls on a weekend or a holiday of the company calendar moves to the next working day.", ""));
        s.add(new Step("Rounding", "money is rounded to the currency's decimals (half up); in flat loans the last instalment takes what rounding left over, and in a reducing loan it clears the balance", "", ""));
        return s;
    }

    static List<Map<String, Object>> maps(List<Step> steps) {
        return steps.stream().map(Step::map).toList();
    }

    /** The same loan under flat and under reducing balance, side by side. */
    static List<Map<String, Object>> compare(BigDecimal principal, Terms t, LocalDate firstDue, LoanMath.Calendar calendar, BigDecimal fee, BigDecimal insurance, int scale) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (String method : List.of("FLAT", "REDUCING")) {
            Terms x = new Terms(t.feeType(), t.feeValue(), t.interestRate(), t.rateFrequency(), method, t.repaymentFrequency(), t.instalments(), t.penaltyType(), t.penaltyRate(),
                    t.penaltyBase(), t.penaltyFrequency(), t.graceDays());
            List<LoanMath.Instalment> rows = LoanMath.schedule(principal, x, firstDue, calendar, scale);
            BigDecimal interest = rows.stream().map(LoanMath.Instalment::interest).reduce(BigDecimal.ZERO, BigDecimal::add);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("method", method);
            m.put("firstInstalment", rows.getFirst().principal().add(rows.getFirst().interest()));
            m.put("lastInstalment", rows.getLast().principal().add(rows.getLast().interest()));
            m.put("totalInterest", interest);
            m.put("totalRepayable", principal.add(interest));
            m.put("effective", effective(principal, rows, fee, insurance, LoanMath.rates(x).perYear()));
            out.add(m);
        }
        return out;
    }

    private LoanWorkings() {
    }
}
