# Reports

Every report is calculated from the same entries, follows the company and branch you chose, and can be exported to Excel (with live formulas) or PDF, and printed. A report is only as good as the work behind it; the point of this chapter is to show what each report is for and how to read it.

## Trial balance

**Reports → Trial Balance.** Every account with its opening balance, the movement in the period, and the closing balance, each in debit and credit columns, grouped by account type, with a balance check.

![The trial balance](images/s69-trial-balance.png)

- Click an account to see the entries behind its balance; click a journal number to open the document; or **Open in general ledger**.
- Click a group heading to fold it; **Totals only** hides the accounts.
- The search box finds an account by code or name.
- *Closing debits* and *closing credits* are equal, and it says **Balanced**.

> WHY: The trial balance is the proof that the books balance. It is the first report to look at when anything seems wrong, and the one to compare with the old books on go-live.

## Profit and loss

**Reports → Profit and Loss** shows income, cost of sales and expenses for a period, and the profit or loss. It can be for one branch, one cost centre or the whole company.

![Profit and loss](images/s70-profit-loss.png)

## Balance sheet

**Reports → Balance Sheet** shows assets beside liabilities and equity at a date, each compared with the end of the previous year, and confirms that assets equal liabilities plus equity. Click an account to see its entries. Negative amounts are in brackets.

![Balance sheet](images/s71-balance-sheet.png)

## General ledger

**Reports → General Ledger** lists every account with its entries and a running balance (*Dr* or *Cr*), or one account chosen from the list.

![The general ledger](images/s72-general-ledger.png)

When a period has a great many entries the screen shows each account's totals and a note of how many entries there are; open an account with **Show entries** and **Show more** to read its entries a page at a time. The balances are always right. For everything, use **Download everything (CSV)** (below).

## Cash flow

**Reports → Cash Flow** shows money in and out by operating, investing and financing activities. Cash means the bank register, the tills and accounts 1100 to 1199.

![Cash flow](images/s73-cash-flow.png)

## Changes in equity

**Reports → Changes in Equity** shows equity at the start of the period, what changed it (share capital added, drawings and dividends, the profit or loss), and equity at the end, which equals equity on the balance sheet.

![Changes in equity](images/s74-equity.png)

## VAT return

**Reports → VAT Return.** Choose the period (it opens on last month).

![The VAT return](images/s75-vat-return.png)

- **Output VAT**: VAT charged on sales: invoices and customer debit notes, less credit notes, plus receive-money lines with a tax code.
- **Input VAT**: VAT paid on purchases: supplier bills, less debit notes, plus spend-money lines with a tax code.
- Each tax code has its own row with the value excluding VAT, so zero-rated sales are visible.
- **VAT to pay / to claim back** is output less input.
- **Check against the ledger** compares the return with what the VAT accounts actually moved by. A difference usually means a journal posted straight to a VAT account, or a document dated outside the period.
- **Documents in the return** lists every document with the customer's VAT number, for the schedules.

> NOTE: Documents without a tax code are not included. Cash-book entries made before 9 December 2026 have no tax detail stored, so they are missing from the return (invoices and bills are not affected). Sales are counted by document date; confirm with the accountant that this matches the tax-point rules for the client's VAT category.

## Profit by year

**Reports → Profit by Year** shows income, expenses and profit for each fiscal year side by side (up to six), with the change in income. A year still running is marked "so far".

![Profit by year](images/s76-years.png)

## Ageing reports

**Customer Ageing** and **Supplier Ageing** (Chapters 15 and 16) are reports too, and are the daily reports of credit control and payables.

## Budget vs actual and cost centres

Covered in Chapter 19.

## Group consolidation

If your organisation has more than one company, **Reports → Group Consolidation** shows every account with one column per company and a group total, in one currency.

![Group consolidation across companies](images/s77-group.png)

1. Choose the **currency** to show the group in, and the period.
2. Each company is translated at its own rate on the end date. A company that keeps its books in another currency needs a rate for the group currency; the report names any company missing one.
3. Accounts are matched by account code, so companies that use the same chart line up.

> NOTE: Dealings between your own companies are not removed automatically: the accounts they use should net to nothing across the group. You need access to all branches of each company.

## Transfer report

**Reports → Transfer Report** lists stock, branch money and bank transfers for a period, with value moved, value in transit, and journal numbers.

![Transfer report](images/s79-transfer-report.png)

## Report downloads (large reports)

Some reports are too big for the screen: a year of a very busy company. **Reports → Report Downloads** prepares them in the background.

![Report downloads](images/s78-downloads.png)

1. Choose what you need: a list of one kind of document for a period, or the whole general ledger.
2. Press **Prepare**. It is made in the background, so you can carry on working. Two at a time are allowed.
3. When the status says **Ready**, press **Download**. The file is a CSV that opens in Excel, with the running balance on every ledger line.
4. Files are kept for seven days; you can delete them sooner. Other people cannot see or fetch your files.

## Printing and exporting

- **Print / PDF** opens the print window; choose *Save as PDF*. A4 portrait suits most reports; choose landscape for wide ones.
- **Excel** keeps formulas: totals, closing and running balances are formulas, so changing a figure carries through.
- The company's heading (address, phone, TIN, VAT number, logo) prints at the top of every report.

## Which report for which question

| Question | Report |
|---|---|
| Do the books balance? | Trial balance |
| Did we make money? | Profit and loss |
| What is our position? | Balance sheet |
| Where did the money go? | General ledger, cash flow |
| Who owes us? | Customer ageing |
| Whom do we owe? | Supplier ageing |
| What VAT do we owe? | VAT return |
| Are we on budget? | Budget vs actual |
| Which department makes money? | Cost centre report |
| How is the group doing? | Group consolidation |
| Is each branch's stock right? | Stock on hand |
| How is the loan book? | Portfolio risk (Chapter 27) |
| How much did production cost? | Production report (Chapter 28) |

---pagebreak---

## Summary

- Every report agrees because they come from the same entries.
- Drill down from any figure to its document.
- Large reports are prepared in the background.
- Compare the trial balance with the old books on go-live; use the VAT return's ledger check each month.
