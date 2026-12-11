package com.telaccount.accounting.payroll;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * The PAYE worked out one employee-month at a time, in the same order ZIMRA's P2 form follows:
 * benefits are valued, deductions are taken off, the band is applied, credits come off the tax, then the AIDS levy.
 */
final class PayeMath {
    private static final BigDecimal ZERO = BigDecimal.ZERO;
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    /** The company's benefit rates for one currency. */
    record Settings(BigDecimal bonusExempt, BigDecimal airtimePct, BigDecimal furniturePct, BigDecimal loanRatePct, BigDecimal deductionCap,
                    BigDecimal creditElderly, BigDecimal creditBlind, BigDecimal creditPhysical, BigDecimal creditMental) {
    }

    record Input(BigDecimal salary, BigDecimal bonus, BigDecimal accommodation, BigDecimal vehicleBenefit, BigDecimal furniture,
                 BigDecimal schoolFees, BigDecimal loan, String loanPurpose, BigDecimal loanInterestPct, BigDecimal loanLiborPct, int loanDays,
                 BigDecimal passage, BigDecimal leavePay, BigDecimal overtime, BigDecimal airtime, BigDecimal otherBenefit,
                 BigDecimal pension, BigDecimal arrears, BigDecimal retirementAnnuity, BigDecimal professionalSubs, BigDecimal tradeAssociations,
                 BigDecimal employmentCouncil, boolean nssaApplies,
                 boolean elderly, boolean blind, boolean physical, boolean mental,
                 BigDecimal medicalExpenses, BigDecimal invalidAppliances, BigDecimal medicalAid) {
    }

    record Result(BigDecimal bonusTaxable, BigDecimal airtimeTaxable, BigDecimal furnitureTaxable, BigDecimal loanBenefit, BigDecimal vehicleBenefit,
                  BigDecimal gross, BigDecimal nssa, BigDecimal deductions, BigDecimal taxable, BigDecimal incomeTax, BigDecimal credits,
                  BigDecimal taxAfterCredits, BigDecimal aidsLevy, BigDecimal totalTax, String bracket) {
    }

    static Result calculate(Input in, Settings s, PayMath.Table table, int scale) {
        // A bonus is taxed only above the exempt amount.
        BigDecimal bonus = in.bonus().subtract(s.bonusExempt()).max(ZERO);
        BigDecimal airtime = pct(in.airtime(), s.airtimePct(), scale);
        BigDecimal furniture = pct(in.furniture(), s.furniturePct(), scale);
        BigDecimal loanBenefit = loanBenefit(in, s, scale);
        BigDecimal gross = in.salary().add(bonus).add(in.accommodation()).add(in.vehicleBenefit()).add(loanBenefit).add(furniture)
                .add(in.schoolFees()).add(in.passage()).add(in.leavePay()).add(in.overtime()).add(airtime).add(in.otherBenefit());

        // NSSA is a percentage of salary up to the ceiling; it is deductible before tax when the employee pays it.
        BigDecimal insurable = table.nssaCeiling() == null ? in.salary() : in.salary().min(table.nssaCeiling());
        BigDecimal nssa = in.nssaApplies() ? pct(insurable, table.nssaEmployee(), scale) : ZERO;
        // Pension, arrears and NSSA together are capped; the other deductions are not.
        BigDecimal pensionGroup = in.pension().add(in.arrears()).add(nssa);
        if (s.deductionCap().signum() > 0) {
            pensionGroup = pensionGroup.min(s.deductionCap());
        }
        BigDecimal deductions = pensionGroup.add(in.professionalSubs()).add(in.tradeAssociations()).add(in.retirementAnnuity())
                .add(in.employmentCouncil());
        BigDecimal taxable = gross.subtract(deductions).max(ZERO);

        BigDecimal incomeTax = PayMath.tax(taxable, table.bands()).setScale(scale, RoundingMode.HALF_UP);
        BigDecimal credits = (in.elderly() ? s.creditElderly() : ZERO).add(in.blind() ? s.creditBlind() : ZERO)
                .add(in.physical() ? s.creditPhysical() : ZERO).add(in.mental() ? s.creditMental() : ZERO)
                .add(in.medicalExpenses()).add(in.invalidAppliances()).add(in.medicalAid());
        BigDecimal after = incomeTax.subtract(credits).max(ZERO);
        BigDecimal aids = pct(after, table.aidsLevy(), scale);
        return new Result(bonus, airtime, furniture, loanBenefit, in.vehicleBenefit(), gross.setScale(scale, RoundingMode.HALF_UP), nssa,
                deductions.setScale(scale, RoundingMode.HALF_UP), taxable.setScale(scale, RoundingMode.HALF_UP), incomeTax,
                credits.setScale(scale, RoundingMode.HALF_UP), after.setScale(scale, RoundingMode.HALF_UP), aids,
                after.add(aids).setScale(scale, RoundingMode.HALF_UP), PayMath.bracket(taxable, table.bands()));
    }

    /**
     * A private loan on cheaper terms than the official rate is a benefit: the rate gap, over the days it was outstanding.
     * Where an interbank (LIBOR) rate applies it is added to the official rate first.
     */
    private static BigDecimal loanBenefit(Input in, Settings s, int scale) {
        if (in.loan().signum() <= 0 || in.loanPurpose() == null || !in.loanPurpose().equalsIgnoreCase("private") || in.loanDays() <= 0) {
            return ZERO;
        }
        BigDecimal official = s.loanRatePct().add(in.loanLiborPct() == null ? ZERO : in.loanLiborPct());
        BigDecimal gap = official.subtract(in.loanInterestPct()).max(ZERO);
        return in.loan().multiply(gap).divide(HUNDRED, 10, RoundingMode.HALF_UP).multiply(BigDecimal.valueOf(in.loanDays))
                .divide(BigDecimal.valueOf(365), scale, RoundingMode.HALF_UP);
    }

    private static BigDecimal pct(BigDecimal amount, BigDecimal rate, int scale) {
        return amount.multiply(rate).movePointLeft(2).setScale(scale, RoundingMode.HALF_UP);
    }

    private PayeMath() {
    }
}
