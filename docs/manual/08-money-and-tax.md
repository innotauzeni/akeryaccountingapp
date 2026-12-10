# Step 2: Currencies, periods, tax and numbering

These are the rules every document must obey to post: which currencies exist and what they are worth, which months are open, which tax rates apply, and how documents are numbered.

## Currencies and exchange rates

The list of currencies (USD, ZWG, ZAR, GBP, EUR and others) is kept by the platform. Your company chooses its **base currency** at creation, and may trade in any currency on the list.

**Exchange rates** are set per company under **Accounting → Ledger Setup → Exchange Rates**.

![Exchange rates for a company](images/s06-rates.png)

1. Choose **Add**, the currency, the date and the rate.
2. The rate is how many units of the **base currency** one unit of the foreign currency is worth. With a USD base, ZAR 0.05 means one rand is worth five US cents.
3. A document in a foreign currency uses the latest rate on or before its date. If there is none, the system refuses to post and names the currency and date.

> WHY: The rate must exist before posting because the system must be able to translate every foreign amount into the base currency for the books. A missing rate is refused rather than guessed.

### Which rates to enter, and how often

- Enter a rate at the start of the year, and each time the rate moves enough to matter. A business trading in ZWG often changes rates daily or weekly.
- The rate of a document's date is kept on the document. Changing a rate later does not change old documents.
- When a foreign-currency invoice is paid at a different rate, the difference posts automatically as an **exchange gain or loss**.

> TIP: For a bureau de change, rates are set on the dealing **Rate Board** (Chapter 24), not here.

### A company with two currencies

If the client keeps books in USD and also sells in ZWG: base currency USD; enter the ZWG rate (for example 0.0373, if one ZWG is worth 0.0373 USD) regularly; make ZWG invoices as ZWG documents. The point of sale can take more than one currency (Chapter 22). Group reports translate each company into one currency (Chapter 21).

## Fiscal years and periods

Go to **Accounting → Ledger Setup → Fiscal Periods** and add the fiscal year: a name (for example *FY2026*) and the start date. The system creates twelve monthly periods.

![Fiscal periods](images/s08-periods.png)

- A document can only be posted into an **open** period.
- **Closing** a period stops further posting into it. Close a month once it has been reconciled and reported.
- **Year end** (Chapter 36) closes a finished year, locks its periods and carries its profit into equity.
- You can have more than one year open at once, so that last year can still be corrected before audit.

> WHY: Periods protect reported figures. Once a month's VAT has been filed, nobody should be able to post an invoice dated in that month. Closing the period enforces it.

> WARNING: If you enter opening balances dated before the first period, the system cannot post them. Create a fiscal year that starts early enough to include the opening date.

## Tax codes

Go to **Accounting → Ledger Setup → Tax Codes**.

![Tax codes](images/s09-tax-codes.png)

For a VAT-registered company in Zimbabwe, create at least:

| Code | Rate | Used for |
|---|---|---|
| Standard | 15% | Most goods and services |
| Zero rated | 0% | Exports and zero-rated supplies |
| Exempt | 0% | Exempt supplies |

Each code names an *output* tax account (VAT payable, used on sales) and an *input* tax account (VAT receivable, used on purchases). Leave the two account boxes empty to use the defaults; fill them only if the accountant wants a code kept separate. They cannot be cash or bank accounts.

### When a rate changes

Edit the code and type the new rate. If the code has been used, the system keeps the old rate as a switched-off code (for example `STD-15`), so old invoices do not change, and moves your products, leases and unfinished orders to the new rate. Do it on the day the new rate takes effect.

> WHY: An invoice posted last year at 14.5% must still say 14.5% when printed or audited. Keeping the old rate as an inactive code does that, while all new work uses the new rate.

### Prices with or without tax

Each product or document line says whether the price includes tax. For a shop, prices usually include tax; for a business-to-business supplier, they usually exclude it. Agree this with the client, because it changes what every price list means.

## Document numbering

Go to **Settings → Document Numbering**. Every document type has a format, for example `INV/{BRANCH}/{YYYY}/{SEQ:5}`.

![Document numbering](images/s11-numbering.png)

| Piece | Meaning |
|---|---|
| Any text | Printed as it is |
| `{SEQ:9}` | The running number, at least nine digits |
| `{YYYY}` or `{YY}` | The year |
| `{MM}` | The month |
| `{BRANCH}` | The branch code |
| `{COMPANY}` | The company code |

For each type you also choose when the sequence **restarts** (never, each year, each month), and the first number.

### Example: continuing the client's old numbers

The client's last invoice was IN-100450 and they want the system's first invoice to be IN-100451. Edit *Sales invoice*: format `IN-{SEQ:6}`, restarts **NEVER**, first number `100451`.

> WHY: Customers and the tax authority see invoice numbers. Many clients want a continuous sequence across the change of system. The first-number setting makes that possible.

### Rules

- Numbers are given when a document is **posted**, so there are no gaps.
- Raising the first number moves the sequence forward. It never goes back, and documents already numbered keep their numbers.
- A sequence that restarts each year or month **must show the year (and month)** in its format, or two documents would get the same number.
- Leave *Branch* empty to share one sequence across all branches; choose a branch for a separate sequence.
- The formats provided are only starting points. You need the *Document Numbering* permission to change them.

> TIP: Decide numbering before the first posting. Changing a format after documents exist is allowed, but customers then see two styles of number.

## Payment methods

**Settings → Payment Methods**: list how the client pays and gets paid (cash, bank transfer, EcoCash, swipe), each with its usual account.

![Payment methods](images/s10-payment-methods.png)

Receipts and payments then offer the method, which fills in the account and is kept on the record. The point of sale uses them to split a sale across methods.

## What you have after this step

- Rates for every foreign currency the company will use.
- A fiscal year with open periods.
- Tax codes, with the right rate and accounts.
- Number formats the client agrees with.
- Payment methods.

The system now knows *when* and *at what rate* and *with what tax*. It still needs to know *to which accounts*: the chart of accounts.
