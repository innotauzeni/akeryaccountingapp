# Accounting: journals, budgets, cost centres, loans, investments and year end

This chapter covers the accountant's own tools: the entries that no document makes, planning and control, and the end of the year.

## Journals

**Accounting → Journals → New journal.** A journal is a hand-written accounting entry. Use it for what no other document covers: accruals, corrections, depreciation adjustments, opening balances, year-end entries.

![Journals](images/s58-journals.png)

1. Enter the date and a description.
2. Add lines: an account, a debit or a credit, an optional description, and a cost centre.
3. Add lines until **debits equal credits**. The screen shows the difference.
4. **Save draft**, then **Post**. If an approval rule for journals applies, **Submit for approval** first.

A posted journal cannot be edited. **Reverse** creates a mirrored draft; check it and post it.

> WHY: Journals are the most powerful and most dangerous document, because they bypass every sub-ledger. That is why the system makes them draft first, makes the approval rule available, and refuses to let them be edited after posting.

> WARNING: Do not use a journal to post to the customers' or suppliers' control accounts, the stock account, or the loan portfolio. Those accounts are kept by documents; a journal would make the ledger disagree with the sub-ledger.

### Journals in a foreign currency

A journal can be in another currency; it uses the rate for its date and posts in the base currency.

## Recurring journals

**Accounting → Recurring Journals.** For an entry that repeats (rent, depreciation of a fixed amount, accruals), pick a posted journal, how often and from when. **Make the ones due** creates them (and posts them if ticked and no approval is needed), including any missed.

![Recurring journals](images/s59-recurring.png)

> NOTE: Recurring journals are not made by themselves. Someone presses **Make the ones due** each month; put it in the month-end checklist.

## Cost centres

A cost centre is a department, project or activity with its own profit and loss. Set them up in Chapter 9; use them by choosing one on a line.

- **Reports → Cost Centre Report** shows income, expenses and profit per centre for a period; click a centre for its accounts.
- Amounts with no centre appear as *Not allocated*, so the total agrees with profit and loss.
- Stock sold on an invoice carries the line's centre to cost of sales.
- Cost of sales posted by a **delivery note**, purchase receipts not yet invoiced, journals left untagged, depreciation and exchange differences are *Not allocated*.
- An invoice or bill made from a delivery or receipt starts without centres: choose them on the draft before posting.

![Cost centre report](images/s64-cost-centre-report.png)

## Budgets

**Accounting → Budgets → New budget.** A budget covers twelve months from the month you choose, for the whole company or one branch or cost centre, in the base currency. Income and expenses are both typed as positive figures.

![Budgets](images/s60-budgets.png)

- Add accounts one at a time. **÷12** spreads a yearly figure; **→** copies the first month across.
- **Copy actuals** fills the grid from the year before, raised or lowered by a percentage.
- **Approve** fixes it; **Reopen** to change it.

**Reports → Budget vs Actual** compares any run of months (year to date to begin with). Green is in your favour. Click an account for its entries.

![Budget against actual](images/s61-budget-report.png)

> NOTE: A budget does not stop anyone posting more than it allows. It reports the difference. Budgets can need approval if a rule is set.

> WHY: A budget is a promise made in advance. The report turns it into a conversation: "we are 20% over on fuel; why?" at month end, not at year end.

## Company loans

**Accounting → Company Loans**, with a branch selected, is for money your business borrows, and simple loans such as to staff. (To run a lending business use Loan Management, Chapters 25 to 27.)

![Company loans](images/s67-company-loans.png)

1. **New loan**: lender or borrower, amount, yearly interest, number of monthly repayments and dates. **Work out repayments** shows the payment and total interest before saving. *Reducing balance*: equal payments with interest on what is still owed. *Flat*: interest on the original amount every month.
2. Open it and press **Receive money** (or **Pay out**) and choose the bank account. For a loan that already existed, tick that box instead: enter the amount still owed and the repayments left, and no money moves.
3. **Record repayment** pays the next instalment. Change the interest if the lender charged something else.
4. **Pay off in full** settles the rest at once; enter the interest agreed.

| Case | Debit | Credit |
|---|---|---|
| Borrowing 10,000 | Bank | Loans you owe |
| Repayment of 1,000 principal and 80 interest | Loans you owe, Interest expense | Bank |

> NOTE: Repayments are monthly, whole instalments at a time. There are no penalties or part payments. Interest is recorded when paid, not accrued. To correct a mistake, **Reverse last repayment**; a loan with no repayments can be cancelled.

## Investments

**Accounting → Investments**, with a branch selected, for fixed deposits, treasury bills, money market funds and shares.

![Investments](images/s68-investments.png)

- **New investment** posts the money moving at once. For one you already held, tick the box so no money moves.
- Open it to record *Income received*, *Income added to it*, *Withdraw or sell* (the difference between money received and the amount taken out is a gain or loss), or a *New market value*.
- The latest entry can be reversed. The placement itself cannot: withdraw it.
- Expected interest is simple interest to maturity, for information only. Interest is not accrued.

## Year end

**Accounting → Year End** closes a finished fiscal year once nothing in it is unposted.

![Year end](images/s62-year-end.png)

- Its periods are locked and its profit carries into equity on later reports. **No closing journal is posted.**
- The latest closed year can be **reopened**, so mistakes found by the auditor can be fixed.
- Before closing: reconcile every bank, post depreciation, post accruals and provisions, check the trial balance.

> WHY: Many systems post a closing journal that moves each income and expense account to retained earnings. This system leaves the accounts as they are and carries the result forward in the reports. That keeps every year's income and expense history intact and makes reopening a year simple.

## Posting accounts and the ledger setup

Under **Accounting → Ledger Setup** you will find chart of accounts, fiscal periods, tax codes, exchange rates, posting accounts and cost centres: the set-up of Part 2, which the accountant maintains.

## Month-end for the accountant

The full checklist is in Chapter 36. In summary: enter or confirm every document, reconcile banks, run recurring journals and depreciation, check control accounts against sub-ledgers, review ageing, close the period.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Journal will not post | Debits and credits differ, or period closed | Make them equal; open the period |
| Control account differs from the sub-ledger | A journal was posted straight to it | Reverse that journal; use a document |
| Recurring journal missing | Not made yet | Press **Make the ones due** |
| Budget report shows nothing | Budget not approved, or no accounts in the range | Approve it; check the month range |

---pagebreak---

## Summary

- Journals are for what no document covers; draft first, then post.
- Never journal to a control account.
- Cost centres give profit and loss by department or project.
- Budgets report the difference; they do not block.
- Year end locks and carries forward; it can be reopened.
