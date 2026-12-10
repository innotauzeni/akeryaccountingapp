# Step 8: Checking, training and going live

The set-up is complete. Before real work starts, prove that it works, train the people who will use it, and agree with the client in writing that it does what they asked.

## Test transactions

Post one of each kind of document the client will use, in a branch, and look at what it did. Use obviously fake names, and reverse them afterwards. For a trading business:

| Test | What to look at |
|---|---|
| A quotation, sales order, delivery, invoice and receipt | The customer's balance, stock, the sale and VAT on the trial balance |
| A purchase order, goods received, bill and payment | Stock, the temporary liability, supplier balance |
| A spend money and a receive money entry | Bank balance and the expense or income |
| A bank transfer between two accounts | Both balances |
| A stock transfer between two branches | Stock in each, the inter-branch clearing account |
| A journal | That it balances, and that it posts |
| A credit note against an invoice | Customer balance, stock returned |
| Printing and emailing an invoice | That it looks right and arrives |
| A fiscalised invoice (on the test device) | The fiscal number and QR code |

For each, open the **Trial Balance** afterwards and check the movement makes sense. Then reverse the test documents.

> WHY: A set-up mistake (a posting account pointing to the wrong account, a tax code with the wrong rate) shows up the first time that kind of document is posted. Better the first time is a test than the client's first real invoice.

## User acceptance testing

Go to **Settings → User Acceptance Testing**.

![User acceptance testing](images/s103-uat.png)

1. **New session**: a name, a version, who prepared it, and the areas the client will use. The system makes a list of tests for those areas.
2. Work through each test with the client and mark **Pass**, **Fail** or **Not applicable**. A failure needs a comment. You can add your own tests.
3. **PDF report**: a cover with both logos, a summary, results by area, open problems and signature lines.
4. **Sign off** once every test has a result. The session is then locked; failures remain listed as open problems. Print the PDF and have both people sign.

> WHY: A signed acceptance report is the client's agreement that the system does what was promised, and your protection if memory differs later. It also makes the client look at every area, instead of finding out in month two that nobody checked the payroll.

## Training

A day, in two sessions, is usually enough for accounting, sales, purchases and stock.

### Morning: people who enter documents

- Making an invoice, a bill, a receipt, a payment; saving a draft and posting.
- Finding a document: search, filters, the eye button.
- Correcting a mistake: reverse, never delete.
- Printing, emailing, exporting.
- Choosing the branch before entering.

Use a practice company, not the live one.

### Afternoon: approvers and the accountant

- My approvals; what to check before approving.
- The reports: trial balance, ledger, ageing, profit and loss, balance sheet.
- Bank reconciliation.
- Month end and year end (Chapter 36).
- How to read the audit trail.

### The owner: thirty minutes

- The dashboard.
- The three reports to look at each week.
- Who to call.

> TIP: Give each trainee a one-page sheet of the three tasks they will do most, with screenshots. People remember a page they can keep beside the keyboard.

## The go-live checklist

| Done | Item |
|---|---|
| | Opening trial balance agrees with the old books, opening balances account at nil |
| | Every user can sign in; administrators have two-step sign-in |
| | Separation of duties report has no unexplained findings |
| | One real invoice posted, printed, emailed and (if required) fiscalised on the live device |
| | Backups are running and one has been downloaded (Chapter 31) |
| | A restore has been rehearsed in a spare database |
| | The old system closed for new entries at the cut-over date |
| | The client's project owner has the administrator's contact and yours |
| | The acceptance report is signed |

## The first day

Be there. For the first hour, watch rather than help: you will see what is confusing. Fix the confusing thing in the set-up (a missing permission, a default that should differ) rather than explaining it again and again.

## The first month

- **Week 1:** call every other day. Most problems are a missing permission, a wrong branch, or a missing exchange rate.
- **The first bank reconciliation** and **the first VAT return**: sit with the accountant.
- **Month end:** go through the checklist in Chapter 36 together for the first month, and let them do it alone for the second.
- **After 30 days:** review who uses what, remove screens nobody needs, run the separation of duties report again, and look at the audit trail for anything unusual.

## What can go wrong, and what to do

| Problem | Cause | Fix |
|---|---|---|
| *No exchange rate for USD on that date* | A foreign document, no rate | Add the rate in Exchange Rates |
| *Select a branch to add* | Company-wide view | Choose a branch at the top right |
| *The period is closed* | Document dated in a closed month | Date it in an open period, or reopen the period |
| A button is missing | The user's role lacks the permission | Add the permission to the role |
| An invoice will not post for more than the stock held | Stock cannot go below zero | Receive the stock first, or correct the quantity |
| A customer pays in advance, before an invoice exists | Receipts settle invoices only; deposits in advance are not supported | Invoice first (a proforma can ask for the payment), or record the money with Receive Money to a deposits account and clear it when invoiced |
| *Posting account X not set* | A posting account missing | Set it under Posting Accounts |

---pagebreak---

## You are live

From here the client works with the modules in Part 3. Each chapter there assumes the set-up in Part 2 is done.
