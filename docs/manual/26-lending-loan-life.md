# The life of a loan

This chapter follows one loan from application to the day it is closed, repaid, rescheduled, refinanced, insured or written off, and shows what the books do at each step.

## 1. The application

**Loan Management → Applications → New application.** Choose the **client** (approved only) and the **product**, enter the amount, the purpose, the first due date, and adjust any terms the officer is allowed to change. The **schedule appears as you type**: each instalment with its due date, principal and interest.

![Applications](images/s108-applications.png)

![A new application, with the schedule shown as you type](images/s109-application-new.png)

The system checks:

- The client is approved.
- The product is active and lent in the chosen currency.
- The amount is inside the product's smallest and largest amount.
- The processing fee is less than the loan.

The application is **Pending**. The officer who captures it is, by default, the **loan officer** looking after it.

## 2. Approval

FLOW: Pending -> Submitted (if the matrix requires) -> Approved or Rejected

- **Approve** or **Reject** directly, if no approval rule covers the amount.
- If an approval matrix rule for *Loan application* covers it, press **Submit for approval**. The approvers decide under My Approvals.
- Beyond the branch's own limits, the loan must be **referred to head office** (Chapter 27).

![A loan application: status, schedule, actions](images/s110-application-view.png)

> WHY: Approval separates the person who wants to lend from the person who is responsible for the lending decision. The matrix expresses the policy ("up to 500 the manager, up to 5,000 the credit committee"); limits and referral express the authority of each branch.

## 3. Disbursement

**Disburse** (on an approved loan): choose the bank or cash account and the date. The money paid to the client is the loan less the **processing fee** and any **insurance premium**.

![Disbursements](images/s111-disbursements.png)

| Debit | Credit | Amount |
|---|---|---|
| Loan portfolio | Bank | Loan less fee less premium |
| | Loan fee income | The fee |
| | Loan insurance payable | The premium |

(Both sides are recorded in full: the portfolio is debited for the whole loan.)

- The date cannot be after the first repayment date.
- A loan in a foreign currency takes an exchange rate (given, or the latest).
- A payout with no repayments can be **cancelled** (before any repayment, reschedule or transfer).

> NOTE: A loan beyond its branch's limits cannot be disbursed until head office approves it (Chapter 27). If a limit is lowered after approval, the payout is stopped in the same way.

## 4. Repayments

**Record repayment** on the loan, or from **Loan Management → Repayments**: the date, the bank account, the amount and a reference. Each repayment settles the **oldest instalment first**: penalty, then interest, then principal.

![Repayments](images/s112-repayments.png)

- Part payments and payments ahead are accepted, up to what is owed.
- Enter repayments in date order: penalties are worked out in date order.
- Each repayment has a printable **receipt**.

| Debit | Credit |
|---|---|
| Bank | Loan portfolio (principal part) |
| | Loan interest income (interest part) |
| | Loan penalty income (penalty part) |

**Settle early** takes the principal, the interest already due and penalties, and **forgives interest not yet due**.

**Reverse latest repayment** puts the schedule back exactly as it was. A payout with no repayments can be cancelled.

> WHY: Applying a payment to penalty, then interest, then principal is the convention that protects the lender: the principal stays outstanding as long as there are charges unpaid. The order is fixed so that two clerks apply the same payment the same way.

### Repayments from a branch's collections sheet

Branches often collect many small repayments a day. See **Repayments from a sheet** in Chapter 27.

### How the schedule is calculated

**Loan → Loan Calculator** shows any loan worked out step by step, and **Show the calculation** on a reschedule shows the same for a running loan before anything is changed. The formulas are:

| | Flat | Reducing balance |
|---|---|---|
| Rate for one repayment, *i* | yearly rate ÷ (100 × repayments in a year) | the same |
| Interest | loan × *i* × number of instalments, shared evenly | balance at the start of the period × *i* |
| Principal | loan ÷ number of instalments | instalment − interest |
| Instalment | principal + interest, the same each time | loan × *i* × (1 + *i*)^n ÷ ((1 + *i*)^n − 1), the same each time |

The yearly rate is the quoted rate times the periods in a year: 5% a month is 60% a year. Repayments in a year are 12 monthly, 26 every two weeks, 52 weekly and 365 daily. The last instalment takes what rounding left over (flat) or clears the balance (reducing). The processing fee and the insurance premium are kept from the money paid out and carry no interest.

For 1,000 at 5% a month over 6 months: reducing balance gives 197.02 a month and 182.11 of interest in all; flat gives 216.66 a month and 300.00 of interest. The **true cost for a year**, which makes the two comparable, is 79.59% reducing and 153.31% flat. The calculator shows both side by side.

> WHY: A client who is quoted "5% a month" cannot tell what the loan really costs unless the method is named. Showing the formulas, and the true cost for a year, lets the officer explain the loan, and lets a client compare two lenders fairly.

## 5. Due dates, arrears and penalties

A due date on a non-working day or holiday moves to the next working day. When an instalment is unpaid:

- **Arrears** are the unpaid principal and interest on instalments past their due date, plus penalties.
- **Days in arrears** run from the oldest unpaid due date.
- **Penalties** start on the first working day after the grace days, and are charged once, every working day, weekly or monthly, on the base the product chose.

The loan's own page shows the position: principal owed, interest to come, penalties, arrears and days in arrears, and the next due date.

![Portfolio and arrears](images/s114-portfolio.png)

## 6. Waiving penalties

**Waive penalties** (permission: *Reschedule loans and waive penalties*) removes every penalty now owing on the loan, with a note of why. Penalties still build up if the loan stays late.

> WHY: A good client who was late once because of a bank delay is worth keeping. A waiver is an authorised, recorded decision; without one, officers resort to informal arrangements the books know nothing about.

## 7. Rescheduling a loan

When a client cannot keep to the schedule, **Reschedule** (same permission):

1. Choose the **number of new instalments**, the **first new due date**, and a **reason**.
2. Optionally a **new interest rate** and **repayment frequency**.
3. Optionally **waive the penalties** owing.

What happens:

- The **principal still owed** is spread over the new instalments.
- **Interest already due**, and penalties unless waived, are added to the **first** new instalment.
- The old instalments are **closed and kept**. Nothing is posted to the ledger: only the schedule changes.
- The loan is no longer in arrears.
- A loan may be rescheduled up to the limit (two times unless the company sets another).

![The loan after rescheduling](images/s110-application-view.png)

**Undo last reschedule** puts the old schedule back, as long as no repayment has been taken since. A repayment taken before a reschedule cannot be reversed afterwards; undo the reschedule first.

### A rescheduled loan keeps a higher grade

A loan that has just been rescheduled is not as safe as one that never missed a payment. For a period after a reschedule the risk reports **grade it as at least a set number of days late** (31 days, 90 days of probation unless the company sets otherwise), marked *rescheduled*. It stays in the portfolio at risk and in the allowance until it has paid well for a while. The two settings are on the Lending Limits screen; a grade of 0 days switches the practice off.

> WHY: A common way a loan book looks healthy while it is not is to reschedule bad loans so they stop being counted as late. Keeping a rescheduled loan graded as risky for a period gives an honest picture, and the allowance stays adequate.

## 8. Topping up (refinancing)

A client may want more money while still owing on an earlier loan. The new loan can **settle the earlier one**:

1. Create and approve the new application as usual.
2. On the approved loan, press **Pay out and settle an earlier loan**. Choose the earlier loan (the client's running loans in the same branch and currency, with what each owes today), the account and the date.
3. The system settles the earlier loan early from the new loan's money, then pays out the new loan. The client receives the new loan **less the fee, the insurance premium and what was owed on the earlier loan**.

If the new loan, less its fee and premium, does not cover what the earlier loan owes, the top-up is refused and nothing is done.

> WHY: Doing both steps in one action means the client's debt is never counted twice and the books are right at every moment. The earlier loan is recorded as a normal early settlement (interest not yet due forgiven), so its history is complete.

## 9. Credit insurance

A product can carry a **credit insurance premium**: a percentage of the loan, kept from the money paid out and held for the insurer.

![Credit insurance on the portfolio risk screen](images/s115-risk.png)

- **Collected and held**: the premium is credited to *Loan insurance payable* at disbursement.
- **Remit** the premiums to the insurer: **Portfolio Risk → Credit insurance**, choose the account and amount (never more than is held in the branch). Debit *Loan insurance payable*, credit the bank.
- **Insurance claim**: if the borrower dies or can no longer pay and the policy covers the loan, press **Insurance claim** on the loan. What is owed on the loan becomes a **claim on the insurer**: debit *Insurance claims receivable*, credit the loan portfolio. The loan shows as *Claimed* and leaves the portfolio.
- **Insurer paid**: record what the insurer pays. Debit bank, credit the claims account. **What the insurer did not pay is a loss** to *Loan loss expense*. The loan becomes *Closed*.

> WHY: Credit life insurance protects both the lender and the family. Keeping the premium visibly separate from fee income, and tracking claims to payment, means the lender can show an auditor exactly what was collected, what was sent, and what is outstanding with the insurer.

## 10. Writing off

When a loan will not be recovered, **Write off** takes it out of the loans owed to you. (Only a loan that is behind on its payments can be written off.)

- **Whole**: leave the amount blank. All principal owed is written off.
- **Part**: enter an amount less than what is owed. The oldest unpaid principal is reduced first; the loan carries on with what is left, still running.

The loss is taken first against **that branch's allowance for loan losses**; anything beyond it goes to *Loan loss expense*.

| Debit | Credit |
|---|---|
| Loan loss allowance (up to what the branch holds) | Loan portfolio |
| Loan loss expense (the rest) | |

A fully written-off loan shows as *Written off* and leaves the portfolio. Write-off is done from the branch that holds the loan, and cannot be undone.

> WHY: Writing off is an accounting recognition, not a gift to the client. The allowance exists precisely so that the loss, when it comes, has already been charged to profit in the period the risk arose. Taking it against the allowance first shows whether the lender's estimate was right.

### Part write-off

A part write-off suits a client who can pay part of what is owed: write off the part the lender will not recover, and keep collecting the rest.

## 11. Recovering after write-off

If the client later pays something on a written-off loan, open it and choose **Record recovery**: the account, date, amount and a reference. The money is recorded as **Bad debts recovered** income, not as a repayment.

| Debit | Credit |
|---|---|
| Bank | Bad debts recovered |

## 12. Moving a loan to another branch

With head office authority, open the loan in the all-branches view and choose **Move to another branch**. The loan, its schedule and its future repayments belong to the new branch. In the books, what is owed on the loan comes out of the old branch and goes into the new one through the inter-branch clearing account, which is nil across the company. Repayments taken before the move cannot be reversed afterwards.

## The loan's states

FLOW: Pending -> Referred -> Approved -> Disbursed -> Closed

| State | Meaning |
|---|---|
| Pending | Being prepared |
| Submitted | Waiting for the approval matrix |
| Referred | Beyond the branch's limits; waiting for head office |
| Approved | May be paid out |
| Rejected | Not approved; the reason is on the loan |
| Disbursed | Running |
| Closed | Fully repaid, settled early, or refinanced |
| Claimed | The insurer has been claimed on |
| Written off | Removed from the portfolio as a loss |

---pagebreak---

## Summary

- Apply, approve, pay out; repayments settle penalty, interest, then principal.
- Waive, reschedule and top up are authorised, recorded and reversible where possible.
- Insurance premiums are held and remitted; claims are tracked to payment.
- Write-offs are taken against the branch's allowance; recoveries are income.
