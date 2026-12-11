# Payroll

Payroll works out each employee's pay, deducts PAYE, NSSA and other items, posts the cost and the liabilities, produces payslips and a bank and tax schedule, and records the payment of salaries.

## Set up, and check the figures

1. **Payroll → Tax Tables & Pay Items → Start from published USD** (or ZWG). The PAYE bands and 3% AIDS levy are copied from ZIMRA's 2025 tables.

![Tax tables and pay items](images/s89-payroll-setup.png)

> WARNING: **NSSA (4.5% each, USD ceiling 700) and ZIMDEF (1%) did not come from an official page: check them** against the current rates. Enter the current ZWG NSSA ceiling if you pay in ZWG. No pay run is possible on an unconfirmed table.

2. Correct anything that has changed, tick that you have checked, and save. Saving again without the tick un-confirms the table.
3. Add **allowances and deductions** as pay items, saying whether each allowance is taxed and whether NSSA applies to it.
4. **Employees**: name, salary, currency, bank details, monthly allowances and deductions, any monthly tax credit, cost centre.

![Employees](images/s87-payroll-employees.png)

> WHY: Tax and pension rates change by law. Making somebody tick "I have checked" before a pay run puts the responsibility where it belongs: the person who knows the current rates, not the software.

## Each month

FLOW: Work out pay -> Adjust payslips -> Post -> Pay salaries -> Print payslips and schedules

1. Choose a branch. **Pay Runs → Work out pay** for the month and currency.
2. **Adjust** a payslip for one-off items such as overtime; entering 0 removes an item.
3. **Post** (or submit, if an approval rule for pay runs applies).
4. **Pay salaries** from a bank account.
5. Print payslips, and download the **bank and tax schedule**.

![Pay runs](images/s88-payroll-runs.png)

### How pay is calculated

1. NSSA on pensionable pay up to the ceiling.
2. Taxable pay = taxable earnings less the employee's NSSA.
3. PAYE from the bands, less the tax credit.
4. AIDS levy on the PAYE.
5. Net pay = gross pay less PAYE, AIDS levy, NSSA and other deductions.

ZIMDEF and the employer's NSSA are company costs, not deducted from the employee.

### What posting does

| Debit | Credit |
|---|---|
| Salaries and wages (by cost centre) | Net pay payable |
| | PAYE and AIDS levy payable |
| | NSSA payable |
| | Other deductions payable |
| Employer contributions expense | NSSA payable, ZIMDEF payable |

**Paying salaries** debits *Net pay payable* and credits the bank. Pay ZIMRA, NSSA and ZIMDEF later with **Spend Money** against those liability accounts.

> WHY: Posting the cost and the liabilities separately means the books show, at any moment, exactly what is owed to staff, ZIMRA, NSSA and ZIMDEF, and the payments to them clear those balances.

## PAYE processing

**Payroll → PAYE Processing** works out PAYE for one employee and one month the way the ZIMRA P2 form does: benefits are valued (bonus above the exempt amount, airtime, furniture, a company car by engine size, a private loan at the gap to the official rate plus the interbank rate), NSSA, pension and the other deductions come off, the band gives the tax, credits come off the tax and the AIDS levy is added. Set the benefit rates, credits, car benefits and interbank rates on the **PAYE rates** tab and confirm them; the bands, AIDS levy and NSSA come from the confirmed tax table.

Each month is saved as a PAYE record. **Carry last month forward** copies the employees across with their current salary and without bonuses. **Monthly summary**, **Yearly summary** and the printable **Payslip** are read from the records. A PAYE record does not post to the ledger and does not change a pay run; it is the worked tax schedule.

## Payroll and the cost centres

Each employee has a cost centre, so salaries appear in the right department's profit and loss.

## Confidentiality

Only users with payroll permissions see salaries. But payroll totals appear in the ledger like any posting, so people with ledger access see the totals, not the individuals.

## Not handled

- One currency per employee. ZIMRA requires split USD and ZWG salaries to be taxed on the USD table and apportioned: the PAYE record stores the USD share and the interbank rate, but the tax is not split; do that outside the system.
- No leave, and no annual (cumulative) tax method. Part months are paid by calendar days. PAYE processing values benefits and credits, but it is separate from the pay run: carry its figures into the pay run as adjustments.
- No ZIMRA or NSSA return files: use the schedule to complete them.

> NOTE: If the client's payroll needs any of the items above, discuss it before go-live. A common approach is to calculate the unusual cases outside and enter the result as an **adjustment**.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Cannot run payroll | Tax table not confirmed | Check and tick on Tax Tables |
| PAYE looks wrong | Wrong table, wrong currency, a missing tax credit | Compare with a manual calculation of one employee |
| New joiner part month | No pro-rating | Adjust the payslip |
| Pay run needs approval | An approval rule | Submit; the director approves |

---pagebreak---

## Summary

- Confirm the tax tables; add employees; work out, adjust, post, pay.
- Posting books cost and liabilities; paying salaries clears net pay; remittances clear the rest.
- Know the limits before go-live.
