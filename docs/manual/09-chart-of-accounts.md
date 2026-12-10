# Step 3: The chart of accounts and posting accounts

The **chart of accounts** is the list of accounts the books are kept in. It is the skeleton of every report. A good chart makes the reports meaningful; a bad one makes them useless however carefully the data is entered.

## What a good chart looks like

A chart is grouped by type, in a fixed order, with headings:

| Range | Type | Examples |
|---|---|---|
| 1000s | Assets | Bank, cash, customers, stock, prepayments, fixed assets, loans we have given |
| 2000s | Liabilities | Suppliers, VAT payable, salaries payable, loans we owe, deposits held |
| 3000s | Equity | Share capital, retained earnings, drawings |
| 4000s | Income | Sales, interest earned, rent received, fee income |
| 5000s | Cost of sales | Cost of goods sold, stock adjustments |
| 6000s | Expenses | Wages, rent, fuel, repairs, depreciation, bank charges |

A **heading** account groups accounts beneath it and cannot be posted to. A **postable** account can receive entries.

## Load the standard chart

Go to **Accounting → Chart of Accounts** and press **Load standard chart**. The system creates a ready chart suited to a Zimbabwean business, including accounts that its modules need (customers control, suppliers control, stock, VAT, payroll liabilities, loan portfolio, allowance for loan losses, and so on).

![The chart of accounts](images/s07-chart.png)

> WHY: The standard chart already contains every account the modules post to, with the right types, so documents work from the first day. Starting from it and changing it is much safer than building a chart from nothing and discovering later that a module needs an account that does not exist.

The full standard chart is listed in the reference chapter at the end of this manual.

## Using the client's own chart

If the client already has a chart, and the accountant wants to keep it:

1. Load the standard chart anyway, then **rename** or **renumber** accounts to match theirs where the role is the same. Or:
2. Use **Import** (a CSV; **Import template** shows the columns) to bring their chart in, then make sure each role in the posting accounts table (below) points to one of their accounts.

> WARNING: Whatever chart you use, check that each *posting account* is set (see below). A client whose chart lacks, say, a customers control account will see an error on their first invoice.

## Working with accounts

- **Add** an account: a code, a name, the type, a parent heading and whether it is postable.
- The **padlock** stops an account being edited. An account with a balance cannot be deactivated.
- The **eye** button opens the account's ledger.
- Accounts can have a **category**, which groups them on reports.
- **Cost centre** and **branch** are tags on entries, not on accounts, so the chart stays small.

> TIP: Resist adding an account for everything. Many small accounts make reports long and hide the picture. Use cost centres to split an expense account by department rather than making ten fuel accounts.

## Posting accounts: which account plays which role

Open **Accounting → Posting Accounts**.

![Posting accounts](images/s12-posting-accounts.png)

Each row is a role (for example *Customers control*, *Suppliers control*, *Stock*, *Cost of goods sold*, *Sales*, *Exchange gains*, *Loan portfolio*) and the account that plays it. A role with a default account code works without setting anything if that code exists in your chart. If you changed the numbering, set each role's account here.

Roles you will usually set or check:

| Role | What posts to it |
|---|---|
| Customers control | Everything customers owe |
| Suppliers control | Everything owed to suppliers |
| Stock | Stock held |
| Cost of goods sold | Cost of stock sold |
| Goods received not invoiced | Goods received before the supplier's bill |
| Stock adjustments | Stock counts and price differences |
| Sales, Purchases | Defaults for products without their own account |
| Tax output, Tax input | Default VAT accounts |
| Exchange gains, Exchange losses | Rate differences |
| Opening balance | The contra account for opening balances |
| Salaries, payroll liabilities | Payroll postings |
| Loan portfolio, interest, fees, penalties | Lending |
| Loan loss allowance, loan loss expense, bad debts recovered | Lending risk |
| Work in progress, labour and overheads absorbed | Manufacturing |
| Inter-branch clearing (money, stock) | Transfers between branches |
| Bureau clearing, commission, till differences | Foreign exchange dealing |
| Rent income, deposits held | Rentals |

The full list of posting roles and their default codes is in the reference chapter.

## Cost centres

Go to **Accounting → Ledger Setup → Cost Centres** and add a code and name for each department, project or activity that needs its own profit and loss.

![Cost centres](images/s63-cost-centres.png)

Once one exists, a *Cost centre* column appears on journals, invoices, bills, credit notes, debit notes, and spend and receive money. A project created in the Projects module gets a cost centre automatically. Chapter 19 covers the cost centre report.

> NOTE: There is a setting under **General Settings → Accounting** to require a cost centre on every income and expense line. Use it only if the client really will allocate everything; it applies to documents people enter, not to entries the system raises itself.

## Checking the chart

Before moving on, print the chart and ask the client's accountant to confirm:

- Every account the old books used has a place.
- The types are right (an expense is not an asset).
- Names are what the client will recognise on reports.
- No account is needed that does not exist.

## What you have after this step

- A chart of accounts the accountant has accepted.
- Every posting role pointing to a postable account.
- Cost centres, if the client wants them.

---pagebreak---

## Why the chart is set before the people

You could set people up first. But a chart error found after a month of posting means reclassifying entries. Setting and agreeing the chart now, before any transaction, makes it a one-time job.
