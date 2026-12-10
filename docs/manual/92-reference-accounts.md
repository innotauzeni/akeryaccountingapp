# Appendix B. The standard chart, posting accounts and document numbers

## The standard chart of accounts

The chart that **Load standard chart** creates. *Heading* accounts group the ones beneath them.

| Code | Account | Type | Under |
|---|---|---|---|
| 1000 | Assets | Asset | NULL |
| 1100 | Cash on hand | Asset | 1000 |
| 1110 | Bank | Asset | 1000 |
| 1200 | Trade receivables | Asset | 1000 |
| 1300 | Inventory | Asset | 1000 |
| 1320 | Work in progress | Asset | 1000 |
| 1350 | Loans to others | Asset | 1000 |
| 1360 | Loan portfolio (clients) | Asset | 1000 |
| 1365 | Loan loss allowance | Asset | 1000 |
| 1370 | Insurance claims receivable | Asset | 1000 |
| 1400 | Prepayments | Asset | 1000 |
| 1450 | VAT input | Asset | 1000 |
| 1500 | Property, plant and equipment | Asset | 1000 |
| 1550 | Investments | Asset | 1000 |
| 1590 | Accumulated depreciation | Asset | 1000 |
| 1900 | Inter-branch clearing | Asset | 1000 |
| 1910 | Inter-branch stock clearing | Asset | 1000 |
| 1920 | Currency dealing clearing | Asset | 1000 |
| 2000 | Liabilities | Liability | NULL |
| 2100 | Trade payables | Liability | 2000 |
| 2150 | Goods received not invoiced | Liability | 2000 |
| 2200 | Accruals | Liability | 2000 |
| 2250 | Tenant deposits | Liability | 2000 |
| 2260 | Loan insurance payable | Liability | 2000 |
| 2300 | VAT output | Liability | 2000 |
| 2400 | Payroll liabilities | Liability | 2000 |
| 2410 | Net salaries payable | Liability | 2000 |
| 2420 | PAYE and AIDS levy payable | Liability | 2000 |
| 2430 | NSSA payable | Liability | 2000 |
| 2440 | Training levy payable | Liability | 2000 |
| 2500 | Income tax payable | Liability | 2000 |
| 2700 | Loans | Liability | 2000 |
| 3000 | Equity | Equity | NULL |
| 3100 | Share capital | Equity | 3000 |
| 3200 | Retained earnings | Equity | 3000 |
| 4000 | Income | Income | NULL |
| 4100 | Sales | Income | 4000 |
| 4200 | Service income | Income | 4000 |
| 4800 | Exchange gains | Income | 4000 |
| 4850 | Interest income | Income | 4000 |
| 4860 | Loan fee income | Income | 4000 |
| 4870 | Loan penalty income | Income | 4000 |
| 4875 | Bad debts recovered | Income | 4000 |
| 4880 | Bureau commission | Income | 4000 |
| 4890 | Rental income | Income | 4000 |
| 4895 | Investment income and gains | Income | 4000 |
| 4900 | Other income | Income | 4000 |
| 5000 | Cost of sales | Expense | NULL |
| 5100 | Cost of goods sold | Expense | 5000 |
| 5200 | Stock adjustments and price differences | Expense | 5000 |
| 6000 | Expenses | Expense | NULL |
| 6100 | Salaries and wages | Expense | 6000 |
| 6110 | Employer payroll contributions | Expense | 6000 |
| 6200 | Rent | Expense | 6000 |
| 6300 | Utilities | Expense | 6000 |
| 6400 | Transport and travel | Expense | 6000 |
| 6500 | Repairs and maintenance | Expense | 6000 |
| 6600 | Depreciation | Expense | 6000 |
| 6700 | Bank charges | Expense | 6000 |
| 6750 | Interest expense | Expense | 6000 |
| 6760 | Till differences | Expense | 6000 |
| 6770 | Investment losses | Expense | 6000 |
| 6800 | Exchange losses | Expense | 6000 |
| 6850 | Loan loss expense | Expense | 6000 |
| 6900 | General expenses | Expense | 6000 |

## Posting accounts

The roles documents post to, and the account code each uses if you have not chosen another under **Accounting → Posting Accounts**.

| Role | What it is | Default account |
|---|---|---|
| `AR_CONTROL` | Customers control (trade receivables) | 1200 |
| `AP_CONTROL` | Suppliers control (trade payables) | 2100 |
| `SALES` | Default sales account | 4100 |
| `PURCHASES` | Default purchases / expense account | 6900 |
| `TAX_OUTPUT` | Default tax on sales | 2300 |
| `TAX_INPUT` | Default tax on purchases | 1450 |
| `FX_GAIN` | Exchange gains | 4800 |
| `FX_LOSS` | Exchange losses | 6800 |
| `INVENTORY` | Stock (inventory) | 1300 |
| `OPENING_BALANCE` | Contra account for opening balances | 3200 |
| `COGS` | Cost of goods sold | 5100 |
| `GRNI` | Goods received not yet invoiced | 2150 |
| `STOCK_ADJUSTMENT` | Stock adjustments and price differences | 5200 |
| `STOCK_TRANSFER` | Inter-branch stock clearing | 1910 |
| `CASH_TRANSFER` | Inter-branch money clearing | 1900 |
| `LOAN_PAYABLE` | Loans you owe | 2700 |
| `LOAN_RECEIVABLE` | Loans owed to you | 1350 |
| `INTEREST_EXPENSE` | Interest on loans you owe | 6750 |
| `INTEREST_INCOME` | Interest on loans owed to you | 4850 |
| `LENDING_PORTFOLIO` | Loans to clients (portfolio) | 1360 |
| `LENDING_FEES` | Loan processing fees | 4860 |
| `LENDING_PENALTIES` | Loan penalties | 4870 |
| `LENDING_INTEREST` | Interest earned on client loans | 4850 |
| `BDC_CLEARING` | Currency dealing clearing | 1920 |
| `BDC_COMMISSION` | Bureau commission | 4880 |
| `BDC_DIFFERENCE` | Till differences | 6760 |
| `RENT_INCOME` | Rental income | 4890 |
| `POS_DIFFERENCE` | Point of sale till differences | 6760 |
| `RENT_DEPOSIT` | Tenant deposits held | 2250 |
| `MFG_ABSORBED` | Labour and overheads put into production | 6900 |
| `INVESTMENTS` | Investments held | 1550 |
| `MFG_WIP` | Work in progress | 1320 |
| `INVESTMENT_INCOME` | Investment income and gains | 4895 |
| `INVESTMENT_LOSS` | Investment losses | 6770 |
| `SALARIES` | Salaries and wages | 6100 |
| `PAYROLL_EMPLOYER` | Employer payroll contributions | 6110 |
| `NET_PAY` | Net salaries payable | 2410 |
| `PAYE_PAYABLE` | PAYE and AIDS levy payable | 2420 |
| `NSSA_PAYABLE` | NSSA payable | 2430 |
| `TRAINING_PAYABLE` | Training levy payable | 2440 |
| `PAY_DEDUCTIONS` | Other salary deductions payable | 2400 |
| `LENDING_ALLOWANCE` | Loan loss allowance | 1365 |
| `LENDING_PROVISION` | Loan loss expense | 6850 |
| `LENDING_RECOVERY` | Bad debts recovered | 4875 |
| `LENDING_INSURANCE` | Loan insurance payable | 2260 |
| `LENDING_CLAIMS` | Insurance claims receivable | 1370 |

## Document numbers

The number format each document starts with. Change them under **Settings → Document Numbering**.

| Document | Starting format | Restarts |
|---|---|---|
| Bank transfer | `TRF/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Branch money transfer | `BMT/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Bureau receipt | `FX/{BRANCH}/{YYYY}/{SEQ:6}` | Year |
| Customer code | `CUS{SEQ:5}` | Never |
| Customer debit note | `CDN/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Customer receipt | `RCT/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Delivery note | `DN/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Employee code | `EMP{SEQ:4}` | Never |
| Fixed asset code | `FA{SEQ:5}` | Never |
| Investment | `INVT/{YYYY}/{SEQ:4}` | Year |
| Journal entry | `JNL/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Lease | `LSE/{YYYY}/{SEQ:4}` | Year |
| Loan | `LN/{YYYY}/{SEQ:5}` | Year |
| Loan application | `LA/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Loan client code | `LC{SEQ:5}` | Never |
| Loan repayment receipt | `LR/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Money received | `RCV/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Money spent | `SPD/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Pay run | `PAY/{YYYY}/{SEQ:4}` | Year |
| Product code | `PRD{SEQ:5}` | Never |
| Production log entry | `PL/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Production order | `MO/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Proforma invoice | `PRO/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Purchase invoice | `BIL/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Purchase order | `PO/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Purchase receipt | `GRN/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Quotation | `QUO/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Sales credit note | `CRN/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Sales invoice | `INV/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Sales order | `SO/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Stock adjustment | `ADJ/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Stock transfer | `STT/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Supplier code | `SUP{SEQ:5}` | Never |
| Supplier debit note | `DBN/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
| Supplier payment | `PMT/{BRANCH}/{YYYY}/{SEQ:5}` | Year |
