# Step 7: Opening balances

When a client moves from another system or from paper, the books do not start from nothing. On the first day, the business has money in the bank, customers who owe it, suppliers it owes, stock on the shelves, equipment, loans and equity. **Opening balances** bring all of that in, so that the system's trial balance on day one equals the old books' trial balance on the last day.

FLOW: Agree the cut-over date -> Get the closing trial balance -> Load sub-ledgers -> Load the rest by journal -> Compare -> Sign off

## The principle

Choose a **cut-over date**: the last day of the old books, for example 31 December. All opening balances are dated that day (or the day before the go-live date). From the next day, all transactions are entered in the new system and the old system takes nothing more.

Opening balances are entered **as the documents that make them up**, so that the sub-ledgers (customers, suppliers, stock) have detail, not a single total:

| Opening balance | Entered as | So that |
|---|---|---|
| Customers owe us | One opening invoice per customer (or per old invoice) | Customer ageing and statements work from day one |
| We owe suppliers | One opening bill per supplier | Supplier ageing and payments work |
| Stock | An opening stock adjustment, with quantity and cost | Stock on hand, cost of sales and batches work |
| Bank and cash | An opening journal or spend/receive money against the opening balance account | Reconciliation starts from the right balance |
| Fixed assets | Asset register entries, with accumulated depreciation | Depreciation continues correctly |
| Loans we owe or are owed | Company loan entries marked as existing | Instalments continue |
| Loans to clients | Client loans entered with their balance | Portfolio and arrears are right |
| Everything else (equity, VAT, accruals) | An opening journal | Completes the trial balance |

> WHY: If you loaded customer balances as one journal line to *Customers control*, the ledger would show the total but the customer list would be empty, because the sub-ledger knows nothing about a journal. Entering each customer's opening balance as an invoice keeps the sub-ledger and the control account in step.

## The opening balance account

When you enter opening invoices, bills and stock adjustments, the other side of the entry goes to a special contra account, **Opening balances** (a posting account). After everything is loaded, that account should be **nil**: it was only a bridge. Anything left in it tells you that the sub-ledgers do not add up to what the old trial balance said.

## Step by step

### 1. Prepare

Get the old system's closing trial balance, signed off by the accountant, and the sub-ledger listings that make it up: customer balances, supplier balances, stock list, bank statements, asset list. Check that each list adds up to its trial balance line before you start. If it does not, fix it on the client's side first.

> TIP: This check is the most valuable half hour of the whole set-up. A customer list that does not add up to the control account in the old system will not add up in the new one either.

### 2. Customers

Under **Customer → Customers**, pick a branch and **Import opening balances**. Positive amounts become opening invoices dated the cut-over date, negative ones credit notes. Check the **Customer Ageing** total equals the old control account.

![Customer ageing after opening balances](images/s44-customer-ageing.png)

### 3. Suppliers

Only customers have an import for opening balances. For suppliers, enter each supplier's balance as an ordinary **supplier bill** dated the cut-over date. Make a service product called *Opening balance* whose purchase account is the *Opening balances* account, and use it as the only line, with the tax code that has no tax. Check the **Supplier Ageing** total.

> NOTE: Try this with the first supplier and look at the journal it makes before entering the rest. It should debit the opening balances account and credit suppliers control.

![Supplier ageing](images/s50-supplier-ageing.png)

### 4. Stock

Under **Product → Stock Adjustments**, make an adjustment, tick **This is opening stock** and give each line the quantity and unit cost. Or import products from Excel with quantities. Check **Stock on Hand** against the old stock valuation.

![Stock on hand](images/s32-stock.png)

For products with batches, an opening adjustment creates a batch named after it; **Edit** the batch to give the supplier's batch number and the real expiry date.

### 5. Bank and cash

Register each bank account (Chapter 12), then enter its opening balance dated the cut-over date, with **Receive Money** (if positive) against the *Opening balances* account. Reconcile later from this balance.

### 6. Fixed assets

Under **Fixed Assets → Asset Register**, add each asset with its original cost, purchase date, residual value, useful life, and the two depreciation accounts. The accumulated depreciation already charged comes in with the opening journal in step 8.

### 7. Loans

For loans the business itself owes or is owed, use **Accounting → Company Loans** and tick *this loan already existed*, entering the amount still owed and the repayments left. For loans to clients, enter each client loan (Chapter 26) so that arrears and portfolio are right.

### 8. The opening journal for everything else

Make one journal dated the cut-over date. Its lines are the old trial balance lines that are **not** covered above: equity (share capital, retained earnings), VAT balances, accruals, prepayments, accumulated depreciation, provisions. The balancing line is the opening balances account.

### 9. Compare

Run the **Trial Balance** as at the cut-over date and compare it, line by line, with the old trial balance. They must agree in every account, with the opening balances account at nil.

![The trial balance to compare with the old books](images/s69-trial-balance.png)

> WARNING: Do not start posting live transactions until the trial balance agrees. A difference found later is much harder to trace, because by then it is mixed with real transactions.

## Dates and periods

- Opening documents are dated the cut-over date, so a fiscal period containing that date must be open.
- If the client starts mid-year, load the **year-to-date profit and loss figures** in the opening journal as well (income and expense accounts), or load only the balance sheet and carry the year's profit as one retained-earnings line. Agree this with the accountant: it changes what profit by year and the budget reports show for the first year.

## What if the numbers do not agree?

| Symptom | Likely cause |
|---|---|
| Opening balances account not nil | A sub-ledger total differs from the old control account |
| Customer ageing differs from the control account | A balance imported twice, or a credit-note sign wrong |
| Stock value differs | Unit costs different from the old valuation method (the system uses average cost) |
| Bank differs | A reconciling item in the old books that was not loaded |
| Trial balance differs on one account | A line of the old trial balance omitted from the opening journal |

## What you have after this step

- A trial balance equal to the old books.
- Sub-ledgers (customers, suppliers, stock, assets, loans) with detail.
- An opening balances account at nil.

---pagebreak---

## Why the system does not simply "import a trial balance"

A single trial balance import would be quicker, but it would leave customers, suppliers and stock with totals and no detail. The first customer to ask for a statement, or the first sale of an opening stock item, would find nothing. Doing it as documents takes longer once and saves every later day.
