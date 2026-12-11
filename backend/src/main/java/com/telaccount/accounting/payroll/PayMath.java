package com.telaccount.accounting.payroll;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Arrays;
import java.util.List;

/** The Zimbabwe monthly calculation, driven entirely by the company's confirmed table. */
final class PayMath {
    record Table(BigDecimal aidsLevy, BigDecimal nssaEmployee, BigDecimal nssaEmployer, BigDecimal nssaCeiling,
                 BigDecimal trainingLevy, String bands) {
    }

    record Item(String name, String kind, boolean taxable, boolean pensionable, BigDecimal amount) {
    }

    record Slip(BigDecimal gross, BigDecimal taxable, BigDecimal nssaEmployee, BigDecimal paye, BigDecimal aidsLevy,
                BigDecimal otherDeductions, BigDecimal net, BigDecimal nssaEmployer, BigDecimal trainingLevy) {
    }

    private record Band(BigDecimal lower, BigDecimal rate, BigDecimal deduct) {
    }

    /** Bands are written "lower:rate:deduct" and separated by commas, lowest first. */
    private static List<Band> bands(String text) {
        return Arrays.stream(text.split(",")).map(row -> {
            String[] p = row.trim().split(":");
            return new Band(new BigDecimal(p[0].trim()), new BigDecimal(p[1].trim()), new BigDecimal(p[2].trim()));
        }).toList();
    }

    static void check(String text) {
        List<Band> bands = bands(text);
        BigDecimal previous = BigDecimal.ONE.negate();
        for (Band b : bands) {
            if (b.lower().compareTo(previous) <= 0 || b.rate().signum() < 0 || b.rate().compareTo(BigDecimal.valueOf(100)) > 0
                    || b.deduct().signum() < 0) {
                throw new IllegalArgumentException("bands");
            }
            previous = b.lower();
        }
    }

    /** ZIMRA's form: taxable pay times the rate of the band it falls in, less that band's deduction. */
    static BigDecimal tax(BigDecimal taxable, String text) {
        Band applies = null;
        for (Band b : bands(text)) {
            // A band starts just above its lower limit: 100.00 is still in the 0% band that ends at 100.
            if (taxable.compareTo(b.lower()) > 0) {
                applies = b;
            }
        }
        return applies == null ? BigDecimal.ZERO
                : taxable.multiply(applies.rate()).movePointLeft(2).subtract(applies.deduct()).max(BigDecimal.ZERO);
    }

    /** The band a taxable amount falls in, written for the PAYE screens: "above 1000 · 20% less 100". */
    static String bracket(BigDecimal taxable, String text) {
        Band applies = null;
        for (Band b : bands(text)) {
            if (taxable.compareTo(b.lower()) > 0) {
                applies = b;
            }
        }
        return applies == null ? null : "above " + applies.lower().stripTrailingZeros().toPlainString() + " · "
                + applies.rate().stripTrailingZeros().toPlainString() + "% less " + applies.deduct().stripTrailingZeros().toPlainString();
    }

    static Slip slip(List<Item> items, BigDecimal taxCredit, Table t, int scale) {
        BigDecimal gross = BigDecimal.ZERO, taxableEarnings = BigDecimal.ZERO, pensionable = BigDecimal.ZERO, other = BigDecimal.ZERO;
        for (Item i : items) {
            if (i.kind().equals("EARNING")) {
                gross = gross.add(i.amount());
                taxableEarnings = i.taxable() ? taxableEarnings.add(i.amount()) : taxableEarnings;
                pensionable = i.pensionable() ? pensionable.add(i.amount()) : pensionable;
            } else {
                other = other.add(i.amount());
            }
        }
        BigDecimal insurable = t.nssaCeiling() == null ? pensionable : pensionable.min(t.nssaCeiling());
        BigDecimal employee = percent(insurable, t.nssaEmployee(), scale);
        // The employee's NSSA contribution is deductible before tax.
        BigDecimal taxable = taxableEarnings.subtract(employee).max(BigDecimal.ZERO);
        BigDecimal paye = tax(taxable, t.bands()).subtract(taxCredit).max(BigDecimal.ZERO).setScale(scale, RoundingMode.HALF_UP);
        BigDecimal aids = percent(paye, t.aidsLevy(), scale);
        BigDecimal net = gross.subtract(employee).subtract(paye).subtract(aids).subtract(other);
        return new Slip(gross, taxable, employee, paye, aids, other, net, percent(insurable, t.nssaEmployer(), scale),
                percent(gross, t.trainingLevy(), scale));
    }

    private static BigDecimal percent(BigDecimal amount, BigDecimal rate, int scale) {
        return amount.multiply(rate).movePointLeft(2).setScale(scale, RoundingMode.HALF_UP);
    }

    private PayMath() {
    }
}
