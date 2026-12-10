# How the books are kept

You do not need to be an accountant to use the system, but anyone who sets it up needs to understand a little accounting, because every setting decision is really an accounting decision. This chapter teaches the necessary ideas using the same words the screens use.

## The two sides of every event

Every event in a business has two sides. When you buy fuel with cash, the business has less cash and has more fuel expense. When you sell goods on credit, the customer owes you money and you have made a sale. **Double-entry bookkeeping** records both sides every time, as a **debit** on one account and a **credit** on another, for the same amount.

| Event | One side | Other side |
|---|---|---|
| Owner puts 10,000 into the bank | Bank goes up (debit) | Owner's capital goes up (credit) |
| Buy fuel for 200 in cash | Fuel expense goes up (debit) | Cash goes down (credit) |
| Sell goods for 500 on credit | Customer owes us, receivable up (debit) | Sales income up (credit) |
| Customer pays 500 | Bank up (debit) | Customer's debt down (credit) |
| Pay a supplier 300 | Supplier's debt down (debit) | Bank down (credit) |

Because both sides are always recorded, the total of all debits always equals the total of all credits. That check is what the **trial balance** shows, and it is why the system refuses to post anything that does not balance.

> WHY: The two-sided record is a built-in error detector. If someone records only one side of something, the books are out of balance and the system says so at once, instead of the error being found months later.

## Types of account

Every account is one of five types. Knowing the type tells you what a debit or credit does.

| Type | What it is | Normal balance | Examples |
|---|---|---|---|
| **Asset** | What the business owns or is owed | Debit | Bank, cash, customers owe us, stock, vehicles, loans we have given |
| **Liability** | What the business owes | Credit | Suppliers, VAT payable, salaries payable, bank loans |
| **Equity** | The owners' stake | Credit | Share capital, retained earnings, drawings |
| **Income** | Money earned | Credit | Sales, interest earned, rent received |
| **Expense** | Money used up | Debit | Wages, fuel, rent paid, cost of goods sold |

A debit increases an asset or expense and decreases a liability, equity or income. A credit does the opposite. You rarely need to think about it, because the document you enter (an invoice, a receipt) decides the debits and credits for you.

## The accounting equation

Assets = Liabilities + Equity

At any moment, what the business owns equals what it owes plus what belongs to the owners. The **balance sheet** is this equation at a date. Profit, the income earned less the expenses used up over a period, adds to equity. The **profit and loss** report shows that.

## Journals, the ledger and the trial balance

FLOW: Document -> Journal (debits and credits) -> Ledger (by account) -> Trial balance -> Reports

- A **journal** is one accounting entry: a date, a description, and lines of debits and credits that balance. Every posted document produces one or more journals. You can also write a journal by hand, for things no document covers (Chapter 19).
- The **general ledger** is the same entries sorted by account. It shows, for each account, every entry and a running balance.
- The **trial balance** lists every account with its balance at a date. The debit total equals the credit total.
- **Profit and loss** and the **balance sheet** are views of the trial balance.

![The trial balance, with every figure traceable](images/s69-trial-balance.png)

Click any account on the trial balance to see the entries behind its balance, and click an entry to open the document that made it. This **drill-down** is what makes the system auditable: no figure is a bare number.

## Draft, posted, reversed

Documents move through states.

| State | Meaning | Affects the books? |
|---|---|---|
| **Draft** | Being prepared. Can be edited or deleted | No |
| **Submitted** | Waiting for approval | No |
| **Posted** | Final. The journal has been made and the number given | Yes |
| **Reversed** or **Cancelled** | Undone by a mirror image; both stay visible | Yes, net nil |

A posted document is never edited and never deleted. To correct it you **reverse** it (or raise a credit note), which creates a mirror-image journal, and then enter the correct document.

> WHY: If posted figures could be changed quietly, a report printed last week could differ from the same report today, and nobody could say why. Reversal leaves a trail: what was entered, who reversed it, when, and the correct figure after it. This is also what auditors and the tax authority expect.

## Control accounts and sub-ledgers

The balance of *customers owe us* in the ledger is one number. But the business needs to know which customer owes what. So the system keeps a **sub-ledger**: a list of each customer's invoices, credit notes and receipts, which add up to the ledger's **control account** (*Trade receivables*). The same applies to suppliers (*Trade payables*), stock (*Stock*), and loans to clients (*Loan portfolio*).

The system keeps the control account and its sub-ledger in step automatically, because they are posted from the same documents. You should never post a journal straight to a control account, because the sub-ledger would not know about it. Chapter 36 explains the monthly check.

> WARNING: Posting a manual journal to the customers' control account makes the ledger disagree with the customer list. Use a customer invoice, credit note or receipt instead.

## Posting accounts

When you post an invoice the system must know which accounts to use: which account is *customers owe us*, which is *sales*, which is *VAT payable*. These are **posting accounts**, set once per company under **Accounting → Posting Accounts**. Each has a name, such as *Suppliers control*, *Cost of goods sold* or *Loan portfolio*, and points to an account in the chart.

![Posting accounts: where each kind of document posts](images/s12-posting-accounts.png)

> WHY: Different businesses number their accounts differently. Rather than force one numbering, the system asks you once which account plays each role, and from then on documents find them by role. If you restructure your chart, you change the posting account in one place.

## Currencies

Every company keeps its books in one **base currency**. A document may be in another currency, such as an invoice in USD for a company whose base currency is ZWG. The document keeps its own currency and amount, and the journal is posted in the base currency using the exchange rate of the document's date.

- An **exchange rate** in this system is how many units of the company's base currency one unit of the foreign currency is worth. If the base is USD and 1 ZAR is worth 0.05 USD, the rate is 0.05.
- When a foreign-currency invoice is paid at a different rate from the one it was raised at, the difference is posted automatically as an **exchange gain or loss**.

![Exchange rates for a company](images/s06-rates.png)

## Tax

Taxes such as VAT are set up as **tax codes** (for example *Standard 15%*, *Zero rated*, *Exempt*). A product or line carries a tax code. When an invoice is posted the tax is posted to a tax account: output tax (owed to the tax authority) on sales, input tax (reclaimable) on purchases. The **VAT return** adds these up for any period.

## Fiscal periods and closing

A **fiscal year** is divided into months, called **periods**. A period can be **closed**, which stops any new posting into it, so a month that has been reported to the tax authority or the owner cannot change. A whole year can be **closed** at year end (Chapter 36), which locks its periods and carries the profit into equity.

## A worked example

A shop sells 10 loaves at 2.00 plus 15% VAT, to a customer on credit, and later the customer pays. Stock is tracked; each loaf cost 1.20.

| Step | Debit | Credit | Amount |
|---|---|---|---|
| Invoice posted: the sale | Customers owe us | Sales | 20.00 |
| Invoice posted: the tax | Customers owe us | VAT payable | 3.00 |
| Invoice posted: stock leaves | Cost of goods sold | Stock | 12.00 |
| Receipt posted | Bank | Customers owe us | 23.00 |

You did two things: post an invoice and post a receipt. The system made all four lines. The customer's balance rose by 23.00 and fell by 23.00. The profit made was 20.00 less 12.00, which is 8.00, and the 3.00 of VAT does not belong to the business.

> TIP: When something does not look right on a report, ask: *which document made this entry?* Open it from the drill-down. The answer is nearly always a document entered on the wrong date, or in the wrong branch, or with the wrong tax code.

---pagebreak---

## What to remember

- Every entry has two sides that balance; the trial balance proves it.
- Documents make entries; you rarely type them.
- Posted means final; corrections are made by reversing.
- Control accounts follow their sub-ledgers automatically; never post to them by hand.
- Posting accounts say which account plays which role.
- Money in another currency is kept in its own currency and translated at the rate of its date.
