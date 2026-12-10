# Step 6: Customers, suppliers, products and warehouses

**Master data** is the list of things documents refer to: who you sell to, who you buy from, what you sell, where it is kept. It changes slowly and is used constantly. Getting it right and keeping it clean is the best investment in the first week.

## Customers

Go to **Customer → Customers**.

![Customers](images/s26-customers.png)

For each customer record: a code (the system can number them), name, contact details, address, TIN and VAT number (needed on tax invoices to VAT-registered customers), payment terms in days, and currency. The **eye** button opens the customer's profile with what they owe and their history.

### Importing customers

Press **Import** and use the CSV template (download it first with **Templates**). Fill one row per customer. If one row is wrong, nothing is imported and the rows are named.

> WHY: All-or-nothing import means you never end up with half a list that nobody can tell is half. Fix the named rows and import again.

### Customers' opening balances

On the same page, pick a branch and choose **Import opening balances**. Columns: CustomerCode, CustomerName, Balance, CurrencyCode, ExchangeRate. Positive amounts become opening invoices, negative ones credit notes. Chapter 13 explains how they fit the opening trial balance.

## Suppliers

Go to **Procurement → Suppliers**. The fields are the same as for customers: code, name, contact, TIN, payment terms, currency, and the bank details you pay them into.

![Suppliers](images/s27-suppliers.png)

> TIP: Keep one record per real supplier. Duplicates split their history and make ageing wrong. Search before you add.

## Products and categories

Go to **Product → Products**. A product is anything you sell or buy: goods, services, materials.

![Products](images/s28-products.png)

| Field | Why it matters |
|---|---|
| Code, name, barcode | Finding it; the till scans barcodes |
| Type: goods or service | Services are not stocked |
| Category and unit | Reports and quantities (kilograms, litres, each) |
| Selling price, purchase price | Fill invoice and order lines |
| Tax code | The tax on its sale and purchase |
| Sales and purchase account | Overrides the default posting accounts, if the product needs its own |
| HS code | Needed for fiscal invoices of goods |
| **Track stock** | Quantities are kept. Switch on for anything you hold |
| Reorder level | Raises a low-stock alert |
| **Batches with expiry** | For food and medicines. Switch on per product |
| Country of origin | Fiscal reporting |

![Product categories](images/s29-product-categories.png)

![Units of measure](images/s30-units.png)

Categories (and sub-categories) group products on reports. **Units of measure** are set up per company: each, kg, litre, tonne, box.

> WHY: *Track stock* is a deliberate switch. A service, a delivery charge or a consultancy hour has no quantity on hand. Tracking only what is really held keeps stock reports meaningful.

### Importing products from Excel

**Product → Products → Import template** downloads a spreadsheet with the headings. Fill it in (replace the example row), then **Import from Excel** (`.xlsx` or `.csv`). Only *Name* and *Selling price* are required; headings such as "Product", "Qty" and "Cost" are also understood.

- You see what was read, choose the tax for new products and the date of the stock count, and press Import.
- A product whose code or barcode already exists is **updated**, and its stock is not changed. Only new products receive their quantity as opening stock, so loading a sheet twice does not double the stock.
- If any row is wrong, nothing is imported and the rows are named.
- Quantities need a branch selected at the top right. Up to 3,000 rows at a time.
- Format barcode columns as text in Excel, or long numbers may be changed by Excel itself.

> TIP: Clients often have their product list in Excel already, with quantities and costs. Importing it with opening stock is the quickest and least error-prone way to start stock.

## Warehouses

Go to **Product → Warehouses** (with a branch selected). A branch can have several warehouses or store rooms.

![Warehouses](images/s31-warehouses.png)

- Use **Move goods** to move stock between warehouses of the same branch, with an optional bin or shelf. The branch's quantity and value do not change and nothing is posted.
- Invoices, bills, goods received, deliveries and each till can name a warehouse. Left empty they use the **main store**, which is whatever is not recorded in a warehouse.
- Adjustments, branch transfers and production use the main store.

> NOTE: Batches are kept per branch, not per warehouse or bin.

## Bank accounts

Register every bank, cash box and mobile wallet under **Accounting → Cashbook → Bank Accounts**.

![Bank accounts](images/s51-bank-accounts.png)

1. **Add**: type (bank, cash or mobile), name, account name and number, currency.
2. Leave *Ledger account* empty and the system creates one in the chart. Or choose an asset account used only for this bank.
3. Optionally limit it to one branch, and tick *Print these details on invoices*.

Once the register has an entry, receipts, payments, spend and receive money, transfers and reconciliation offer **only registered accounts**. Register all of them, including petty cash.

> WARNING: The ledger account and currency of a bank account cannot be changed afterwards. To replace one, make it inactive and add another, after reconciling it.

## Other master data, by module

| Master data | Where | Chapter |
|---|---|---|
| Employees, pay items, tax tables | Payroll | 23 |
| Properties and units | Rental | 24 |
| Loan clients, products, working days | Loan Management | 25 |
| Bills of materials, work centres, production fields | Manufacturing | 28, 29 |
| Fixed assets | Fixed Assets | 20 |
| Tills | Point of sale, bureau de change | 22, 24 |

## What you have after this step

- Customers and suppliers, imported or entered.
- Products with the right tax, accounts and stock tracking.
- Warehouses, if any.
- Every bank and cash account registered.

Customers, suppliers and products exist, but with no balances. The next step brings in the figures.
