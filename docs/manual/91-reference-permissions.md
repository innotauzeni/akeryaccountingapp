# Appendix A. Permissions

Every permission in the system. A permission name has three parts: the area, the screen and the action, for example `AR.INVOICE.POST`. Give a role only what the job needs. Names are what you see in the role editor under each screen.


## Product Management

| Screen | Permission | What it allows |
|---|---|---|
| Products | `PRD.PRODUCT.CREATE` | Add Products |
|  | `PRD.PRODUCT.EDIT` | Edit Products |
|  | `PRD.PRODUCT.EXPORT` | Export Products |
|  | `PRD.PRODUCT.VIEW` | View Products |
| Warehouses | `PRD.WAREHOUSE.CREATE` | Add Warehouses |
|  | `PRD.WAREHOUSE.EDIT` | Edit Warehouses |
|  | `PRD.WAREHOUSE.VIEW` | View Warehouses |
| Batches | `PRD.BATCH.EDIT` | Edit Batches |
|  | `PRD.BATCH.VIEW` | View Batches |
| Categories | `PRD.CATEGORY.CREATE` | Add Categories |
|  | `PRD.CATEGORY.EDIT` | Edit Categories |
|  | `PRD.CATEGORY.VIEW` | View Categories |
| Units of Measure | `PRD.UNIT.CREATE` | Add Units of Measure |
|  | `PRD.UNIT.EDIT` | Edit Units of Measure |
|  | `PRD.UNIT.VIEW` | View Units of Measure |
| Stock on Hand | `INV.STOCK.EXPORT` | Export Stock on Hand |
|  | `INV.STOCK.VIEW` | View Stock on Hand |
| Stock Adjustments | `INV.ADJUST.CREATE` | Add Stock Adjustments |
|  | `INV.ADJUST.REVERSE` | Reverse Stock Adjustments |
|  | `INV.ADJUST.VIEW` | View Stock Adjustments |
| Stock Transfers | `INV.TRANSFER.CREATE` | Add Stock Transfers |
|  | `INV.TRANSFER.RECEIVE` | Receive Stock Transfers |
|  | `INV.TRANSFER.REVERSE` | Reverse Stock Transfers |
|  | `INV.TRANSFER.VIEW` | View Stock Transfers |

## Procurement Management

| Screen | Permission | What it allows |
|---|---|---|
| Purchase Receipts | `AP.GRN.CREATE` | Add Purchase Receipts |
|  | `AP.GRN.REVERSE` | Reverse Purchase Receipts |
|  | `AP.GRN.VIEW` | View Purchase Receipts |
| Purchase Orders | `AP.ORDER.APPROVE` | Approve Purchase Orders |
|  | `AP.ORDER.CREATE` | Add Purchase Orders |
|  | `AP.ORDER.DELETE` | Delete Purchase Orders |
|  | `AP.ORDER.EDIT` | Edit Purchase Orders |
|  | `AP.ORDER.POST` | Post Purchase Orders |
|  | `AP.ORDER.PRINT` | Print Purchase Orders |
|  | `AP.ORDER.REVERSE` | Reverse Purchase Orders |
|  | `AP.ORDER.SUBMIT` | Submit Purchase Orders |
|  | `AP.ORDER.VIEW` | View Purchase Orders |
| Purchase Invoices | `AP.BILL.APPROVE` | Approve Purchase Invoices |
|  | `AP.BILL.CREATE` | Add Purchase Invoices |
|  | `AP.BILL.DELETE` | Delete Purchase Invoices |
|  | `AP.BILL.EDIT` | Edit Purchase Invoices |
|  | `AP.BILL.EXPORT` | Export Purchase Invoices |
|  | `AP.BILL.POST` | Post Purchase Invoices |
|  | `AP.BILL.PRINT` | Print Purchase Invoices |
|  | `AP.BILL.REVERSE` | Reverse Purchase Invoices |
|  | `AP.BILL.SUBMIT` | Submit Purchase Invoices |
|  | `AP.BILL.VIEW` | View Purchase Invoices |
| Payments | `AP.PAYMENT.CREATE` | Add Payments |
|  | `AP.PAYMENT.EXPORT` | Export Payments |
|  | `AP.PAYMENT.PRINT` | Print Payments |
|  | `AP.PAYMENT.REVERSE` | Reverse Payments |
|  | `AP.PAYMENT.VIEW` | View Payments |
| Debit Notes | `AP.DEBIT.APPROVE` | Approve Debit Notes |
|  | `AP.DEBIT.CREATE` | Add Debit Notes |
|  | `AP.DEBIT.DELETE` | Delete Debit Notes |
|  | `AP.DEBIT.EDIT` | Edit Debit Notes |
|  | `AP.DEBIT.EXPORT` | Export Debit Notes |
|  | `AP.DEBIT.POST` | Post Debit Notes |
|  | `AP.DEBIT.PRINT` | Print Debit Notes |
|  | `AP.DEBIT.REVERSE` | Reverse Debit Notes |
|  | `AP.DEBIT.SUBMIT` | Submit Debit Notes |
|  | `AP.DEBIT.VIEW` | View Debit Notes |
| Suppliers | `AP.SUPPLIER.CREATE` | Add Suppliers |
|  | `AP.SUPPLIER.EDIT` | Edit Suppliers |
|  | `AP.SUPPLIER.EXPORT` | Export Suppliers |
|  | `AP.SUPPLIER.VIEW` | View Suppliers |
| Supplier Ageing | `AP.AGEING.EXPORT` | Export Supplier Ageing |
|  | `AP.AGEING.VIEW` | View Supplier Ageing |

## CRM

| Screen | Permission | What it allows |
|---|---|---|
| Pipeline | `CRM.PIPELINE.CREATE` | Add Pipeline |
|  | `CRM.PIPELINE.EDIT` | Edit Pipeline |
|  | `CRM.PIPELINE.VIEW` | View Pipeline |
| Leads | `CRM.LEAD.CREATE` | Add Leads |
|  | `CRM.LEAD.EDIT` | Edit Leads |
|  | `CRM.LEAD.VIEW` | View Leads |
| Follow-ups | `CRM.ACTIVITY.CREATE` | Add Follow-ups |
|  | `CRM.ACTIVITY.EDIT` | Edit Follow-ups |
|  | `CRM.ACTIVITY.VIEW` | View Follow-ups |

## Customer Management

| Screen | Permission | What it allows |
|---|---|---|
| Customers | `AR.CUSTOMER.CREATE` | Add Customers |
|  | `AR.CUSTOMER.EDIT` | Edit Customers |
|  | `AR.CUSTOMER.EXPORT` | Export Customers |
|  | `AR.CUSTOMER.VIEW` | View Customers |
| Customer Ageing | `AR.AGEING.EXPORT` | Export Customer Ageing |
|  | `AR.AGEING.VIEW` | View Customer Ageing |
| Bulk Email | `COM.BULK.CREATE` | Add Bulk Email |
|  | `COM.BULK.VIEW` | View Bulk Email |

## Sales Management

| Screen | Permission | What it allows |
|---|---|---|
| Delivery Notes | `AR.DELIVERY.CREATE` | Add Delivery Notes |
|  | `AR.DELIVERY.PRINT` | Print Delivery Notes |
|  | `AR.DELIVERY.REVERSE` | Reverse Delivery Notes |
|  | `AR.DELIVERY.VIEW` | View Delivery Notes |
| Sales Orders | `AR.ORDER.APPROVE` | Approve Sales Orders |
|  | `AR.ORDER.CREATE` | Add Sales Orders |
|  | `AR.ORDER.DELETE` | Delete Sales Orders |
|  | `AR.ORDER.EDIT` | Edit Sales Orders |
|  | `AR.ORDER.POST` | Post Sales Orders |
|  | `AR.ORDER.PRINT` | Print Sales Orders |
|  | `AR.ORDER.REVERSE` | Reverse Sales Orders |
|  | `AR.ORDER.SUBMIT` | Submit Sales Orders |
|  | `AR.ORDER.VIEW` | View Sales Orders |
| Proforma Invoices | `AR.PROFORMA.CREATE` | Add Proforma Invoices |
|  | `AR.PROFORMA.DELETE` | Delete Proforma Invoices |
|  | `AR.PROFORMA.EDIT` | Edit Proforma Invoices |
|  | `AR.PROFORMA.POST` | Post Proforma Invoices |
|  | `AR.PROFORMA.PRINT` | Print Proforma Invoices |
|  | `AR.PROFORMA.REVERSE` | Reverse Proforma Invoices |
|  | `AR.PROFORMA.VIEW` | View Proforma Invoices |
| Quotations | `AR.QUOTE.CREATE` | Add Quotations |
|  | `AR.QUOTE.DELETE` | Delete Quotations |
|  | `AR.QUOTE.EDIT` | Edit Quotations |
|  | `AR.QUOTE.POST` | Post Quotations |
|  | `AR.QUOTE.PRINT` | Print Quotations |
|  | `AR.QUOTE.REVERSE` | Reverse Quotations |
|  | `AR.QUOTE.VIEW` | View Quotations |
| Point of Sale | `POS.SALE.CREATE` | Add Point of Sale |
|  | `POS.SALE.EDIT` | Edit Point of Sale |
|  | `POS.SALE.REVERSE` | Reverse Point of Sale |
|  | `POS.SALE.VIEW` | View Point of Sale |
| Tills & Cash-up (POS) | `POS.TILL.CREATE` | Add Tills & Cash-up (POS) |
|  | `POS.TILL.EDIT` | Edit Tills & Cash-up (POS) |
|  | `POS.TILL.VIEW` | View Tills & Cash-up (POS) |
| Invoices | `AR.INVOICE.APPROVE` | Approve Invoices |
|  | `AR.INVOICE.CREATE` | Add Invoices |
|  | `AR.INVOICE.DELETE` | Delete Invoices |
|  | `AR.INVOICE.EDIT` | Edit Invoices |
|  | `AR.INVOICE.EXPORT` | Export Invoices |
|  | `AR.INVOICE.FISCALISE` | Fiscalise Invoices |
|  | `AR.INVOICE.POST` | Post Invoices |
|  | `AR.INVOICE.PRINT` | Print Invoices |
|  | `AR.INVOICE.REVERSE` | Reverse Invoices |
|  | `AR.INVOICE.SUBMIT` | Submit Invoices |
|  | `AR.INVOICE.VIEW` | View Invoices |
| Receipts | `AR.RECEIPT.CREATE` | Add Receipts |
|  | `AR.RECEIPT.EXPORT` | Export Receipts |
|  | `AR.RECEIPT.PRINT` | Print Receipts |
|  | `AR.RECEIPT.REVERSE` | Reverse Receipts |
|  | `AR.RECEIPT.VIEW` | View Receipts |
| Credit Notes | `AR.CREDIT.APPROVE` | Approve Credit Notes |
|  | `AR.CREDIT.CREATE` | Add Credit Notes |
|  | `AR.CREDIT.DELETE` | Delete Credit Notes |
|  | `AR.CREDIT.EDIT` | Edit Credit Notes |
|  | `AR.CREDIT.EXPORT` | Export Credit Notes |
|  | `AR.CREDIT.FISCALISE` | Fiscalise Credit Notes |
|  | `AR.CREDIT.POST` | Post Credit Notes |
|  | `AR.CREDIT.PRINT` | Print Credit Notes |
|  | `AR.CREDIT.REVERSE` | Reverse Credit Notes |
|  | `AR.CREDIT.SUBMIT` | Submit Credit Notes |
|  | `AR.CREDIT.VIEW` | View Credit Notes |
| Customer Debit Notes | `AR.DEBIT.APPROVE` | Approve Customer Debit Notes |
|  | `AR.DEBIT.CREATE` | Add Customer Debit Notes |
|  | `AR.DEBIT.DELETE` | Delete Customer Debit Notes |
|  | `AR.DEBIT.EDIT` | Edit Customer Debit Notes |
|  | `AR.DEBIT.EXPORT` | Export Customer Debit Notes |
|  | `AR.DEBIT.FISCALISE` | Fiscalise Customer Debit Notes |
|  | `AR.DEBIT.POST` | Post Customer Debit Notes |
|  | `AR.DEBIT.PRINT` | Print Customer Debit Notes |
|  | `AR.DEBIT.REVERSE` | Reverse Customer Debit Notes |
|  | `AR.DEBIT.SUBMIT` | Submit Customer Debit Notes |
|  | `AR.DEBIT.VIEW` | View Customer Debit Notes |

## Accounting

| Screen | Permission | What it allows |
|---|---|---|
| Bank Accounts | `CSH.BANK.CREATE` | Add Bank Accounts |
|  | `CSH.BANK.EDIT` | Edit Bank Accounts |
|  | `CSH.BANK.EXPORT` | Export Bank Accounts |
|  | `CSH.BANK.VIEW` | View Bank Accounts |
| Spend Money | `CSH.SPEND.CREATE` | Add Spend Money |
|  | `CSH.SPEND.EXPORT` | Export Spend Money |
|  | `CSH.SPEND.REVERSE` | Reverse Spend Money |
|  | `CSH.SPEND.VIEW` | View Spend Money |
| Receive Money | `CSH.RECEIVE.CREATE` | Add Receive Money |
|  | `CSH.RECEIVE.EXPORT` | Export Receive Money |
|  | `CSH.RECEIVE.REVERSE` | Reverse Receive Money |
|  | `CSH.RECEIVE.VIEW` | View Receive Money |
| Bank Transfers | `CSH.TRANSFER.CREATE` | Add Bank Transfers |
|  | `CSH.TRANSFER.EXPORT` | Export Bank Transfers |
|  | `CSH.TRANSFER.REVERSE` | Reverse Bank Transfers |
|  | `CSH.TRANSFER.VIEW` | View Bank Transfers |
| Bank Reconciliation | `CSH.RECON.CREATE` | Add Bank Reconciliation |
|  | `CSH.RECON.REVERSE` | Reverse Bank Reconciliation |
|  | `CSH.RECON.VIEW` | View Bank Reconciliation |
| Branch Money Transfers | `CSH.BRANCH.CREATE` | Add Branch Money Transfers |
|  | `CSH.BRANCH.RECEIVE` | Receive Branch Money Transfers |
|  | `CSH.BRANCH.REVERSE` | Reverse Branch Money Transfers |
|  | `CSH.BRANCH.VIEW` | View Branch Money Transfers |
| Journals | `FIN.JOURNAL.APPROVE` | Approve Journals |
|  | `FIN.JOURNAL.CREATE` | Add Journals |
|  | `FIN.JOURNAL.DELETE` | Delete Journals |
|  | `FIN.JOURNAL.EDIT` | Edit Journals |
|  | `FIN.JOURNAL.EXPORT` | Export Journals |
|  | `FIN.JOURNAL.POST` | Post Journals |
|  | `FIN.JOURNAL.PRINT` | Print Journals |
|  | `FIN.JOURNAL.REVERSE` | Reverse Journals |
|  | `FIN.JOURNAL.SUBMIT` | Submit Journals |
|  | `FIN.JOURNAL.VIEW` | View Journals |
| Recurring Journals | `FIN.RECUR.CREATE` | Add Recurring Journals |
|  | `FIN.RECUR.EDIT` | Edit Recurring Journals |
|  | `FIN.RECUR.VIEW` | View Recurring Journals |

## Platform Control

| Screen | Permission | What it allows |
|---|---|---|
| Organisations | `PLT.TENANT.EDIT` | Edit Organisations |
|  | `PLT.TENANT.VIEW` | View Organisations |

## Accounting

| Screen | Permission | What it allows |
|---|---|---|
| Chart of Accounts | `FIN.ACCOUNT.CREATE` | Add Chart of Accounts |
|  | `FIN.ACCOUNT.EDIT` | Edit Chart of Accounts |
|  | `FIN.ACCOUNT.EXPORT` | Export Chart of Accounts |
|  | `FIN.ACCOUNT.VIEW` | View Chart of Accounts |

## Platform Control

| Screen | Permission | What it allows |
|---|---|---|
| All Users | `PLT.USER.EDIT` | Edit All Users |
|  | `PLT.USER.IMPERSONATE` | Sign in as All Users |
|  | `PLT.USER.RESET_PASSWORD` | Reset password All Users |
|  | `PLT.USER.VIEW` | View All Users |

## Accounting

| Screen | Permission | What it allows |
|---|---|---|
| Budgets | `FIN.BUDGET.APPROVE` | Approve Budgets |
|  | `FIN.BUDGET.CREATE` | Add Budgets |
|  | `FIN.BUDGET.DELETE` | Delete Budgets |
|  | `FIN.BUDGET.EDIT` | Edit Budgets |
|  | `FIN.BUDGET.VIEW` | View Budgets |
| Exchange Rates | `FIN.RATE.CREATE` | Add Exchange Rates |
|  | `FIN.RATE.EDIT` | Edit Exchange Rates |
|  | `FIN.RATE.EXPORT` | Export Exchange Rates |
|  | `FIN.RATE.VIEW` | View Exchange Rates |

## Platform Control

| Screen | Permission | What it allows |
|---|---|---|
| Currencies | `PLT.CURRENCY.CREATE` | Add Currencies |
|  | `PLT.CURRENCY.EDIT` | Edit Currencies |
|  | `PLT.CURRENCY.VIEW` | View Currencies |

## Accounting

| Screen | Permission | What it allows |
|---|---|---|
| Company Loans | `FIN.LOAN.CREATE` | Add Company Loans |
|  | `FIN.LOAN.DELETE` | Delete Company Loans |
|  | `FIN.LOAN.POST` | Post Company Loans |
|  | `FIN.LOAN.PRINT` | Print Company Loans |
|  | `FIN.LOAN.REVERSE` | Reverse Company Loans |
|  | `FIN.LOAN.VIEW` | View Company Loans |
| Fiscal Periods | `FIN.PERIOD.CREATE` | Add Fiscal Periods |
|  | `FIN.PERIOD.EDIT` | Edit Fiscal Periods |
|  | `FIN.PERIOD.VIEW` | View Fiscal Periods |
| Year End | `FIN.YEAREND.POST` | Post Year End |
|  | `FIN.YEAREND.REVERSE` | Reverse Year End |
|  | `FIN.YEAREND.VIEW` | View Year End |

## Platform Control

| Screen | Permission | What it allows |
|---|---|---|
| Business Categories | `PLT.CATEGORY.CREATE` | Add Business Categories |
|  | `PLT.CATEGORY.EDIT` | Edit Business Categories |
|  | `PLT.CATEGORY.VIEW` | View Business Categories |

## Accounting

| Screen | Permission | What it allows |
|---|---|---|
| Investments | `FIN.INVEST.CREATE` | Add Investments |
|  | `FIN.INVEST.POST` | Post Investments |
|  | `FIN.INVEST.REVERSE` | Reverse Investments |
|  | `FIN.INVEST.VIEW` | View Investments |
| Tax Codes | `FIN.TAX.CREATE` | Add Tax Codes |
|  | `FIN.TAX.EDIT` | Edit Tax Codes |
|  | `FIN.TAX.VIEW` | View Tax Codes |

## Platform Control

| Screen | Permission | What it allows |
|---|---|---|
| Menu Setup | `PLT.MENU.EDIT` | Edit Menu Setup |
|  | `PLT.MENU.VIEW` | View Menu Setup |

## Accounting

| Screen | Permission | What it allows |
|---|---|---|
| Posting Accounts | `FIN.POSTING.EDIT` | Edit Posting Accounts |
|  | `FIN.POSTING.VIEW` | View Posting Accounts |

## Platform Control

| Screen | Permission | What it allows |
|---|---|---|
| Database Backups | `LOG.BACKUP.CREATE` | Add Database Backups |
|  | `LOG.BACKUP.DELETE` | Delete Database Backups |
|  | `LOG.BACKUP.EXPORT` | Export Database Backups |
|  | `LOG.BACKUP.VIEW` | View Database Backups |
| System Errors | `LOG.ERROR.DELETE` | Delete System Errors |
|  | `LOG.ERROR.EDIT` | Edit System Errors |
|  | `LOG.ERROR.EXPORT` | Export System Errors |
|  | `LOG.ERROR.VIEW` | View System Errors |

## Accounting

| Screen | Permission | What it allows |
|---|---|---|
| Cost Centres | `FIN.COSTCENTRE.CREATE` | Add Cost Centres |
|  | `FIN.COSTCENTRE.EDIT` | Edit Cost Centres |
|  | `FIN.COSTCENTRE.VIEW` | View Cost Centres |

## Platform Control

| Screen | Permission | What it allows |
|---|---|---|
| All Audit Logs | `PLT.AUDIT.EXPORT` | Export All Audit Logs |
|  | `PLT.AUDIT.VIEW` | View All Audit Logs |
| Email Providers | `PLT.EMAIL.EDIT` | Edit Email Providers |
|  | `PLT.EMAIL.VIEW` | View Email Providers |
| Email Reselling | `PLT.RESELL.EDIT` | Edit Email Reselling |
|  | `PLT.RESELL.VIEW` | View Email Reselling |

## Approvals

| Screen | Permission | What it allows |
|---|---|---|
| My Approvals | `APR.INBOX.VIEW` | View My Approvals |

## Bureau de Change

| Screen | Permission | What it allows |
|---|---|---|
| Dealing Desk | `BDC.DEAL.CREATE` | Add Dealing Desk |
|  | `BDC.DEAL.REVERSE` | Reverse Dealing Desk |
|  | `BDC.DEAL.VIEW` | View Dealing Desk |

## Fixed Assets

| Screen | Permission | What it allows |
|---|---|---|
| Asset Register | `FAS.ASSET.CREATE` | Add Asset Register |
|  | `FAS.ASSET.EDIT` | Edit Asset Register |
|  | `FAS.ASSET.EXPORT` | Export Asset Register |
|  | `FAS.ASSET.VIEW` | View Asset Register |

## Loan Management

| Screen | Permission | What it allows |
|---|---|---|
| Client Onboarding | `LON.CLIENT.APPROVE` | Approve Client Onboarding |
|  | `LON.CLIENT.CREATE` | Add Client Onboarding |
|  | `LON.CLIENT.EDIT` | Edit Client Onboarding |
|  | `LON.CLIENT.VIEW` | View Client Onboarding |

## Payroll

| Screen | Permission | What it allows |
|---|---|---|
| Pay Runs | `PAY.RUN.APPROVE` | Approve Pay Runs |
|  | `PAY.RUN.CREATE` | Add Pay Runs |
|  | `PAY.RUN.DELETE` | Delete Pay Runs |
|  | `PAY.RUN.POST` | Post Pay Runs |
|  | `PAY.RUN.REVERSE` | Reverse Pay Runs |
|  | `PAY.RUN.SUBMIT` | Submit Pay Runs |
|  | `PAY.RUN.VIEW` | View Pay Runs |

## Rental Management

| Screen | Permission | What it allows |
|---|---|---|
| Properties & Units | `REN.PROPERTY.CREATE` | Add Properties & Units |
|  | `REN.PROPERTY.EDIT` | Edit Properties & Units |
|  | `REN.PROPERTY.VIEW` | View Properties & Units |

## Approvals

| Screen | Permission | What it allows |
|---|---|---|
| Approval Matrix | `APR.RULE.CREATE` | Add Approval Matrix |
|  | `APR.RULE.EDIT` | Edit Approval Matrix |
|  | `APR.RULE.VIEW` | View Approval Matrix |

## Bureau de Change

| Screen | Permission | What it allows |
|---|---|---|
| Rate Board | `BDC.RATE.EDIT` | Edit Rate Board |
|  | `BDC.RATE.VIEW` | View Rate Board |

## Fixed Assets

| Screen | Permission | What it allows |
|---|---|---|
| Depreciation | `FAS.DEPRECIATION.CREATE` | Add Depreciation |
|  | `FAS.DEPRECIATION.REVERSE` | Reverse Depreciation |
|  | `FAS.DEPRECIATION.VIEW` | View Depreciation |

## Loan Management

| Screen | Permission | What it allows |
|---|---|---|
| Applications | `LON.APPLICATION.APPROVE` | Approve Applications |
|  | `LON.APPLICATION.CREATE` | Add Applications |
|  | `LON.APPLICATION.DELETE` | Delete Applications |
|  | `LON.APPLICATION.EDIT` | Edit Applications |
|  | `LON.APPLICATION.POST` | Reschedule loans and waive penalties |
|  | `LON.APPLICATION.PRINT` | Print Applications |
|  | `LON.APPLICATION.SUBMIT` | Submit Applications |
|  | `LON.APPLICATION.VIEW` | View Applications |

## Payroll

| Screen | Permission | What it allows |
|---|---|---|
| Employees | `PAY.EMPLOYEE.CREATE` | Add Employees |
|  | `PAY.EMPLOYEE.EDIT` | Edit Employees |
|  | `PAY.EMPLOYEE.VIEW` | View Employees |

## Rental Management

| Screen | Permission | What it allows |
|---|---|---|
| Leases | `REN.LEASE.CREATE` | Add Leases |
|  | `REN.LEASE.POST` | Post Leases |
|  | `REN.LEASE.PRINT` | Print Leases |
|  | `REN.LEASE.REVERSE` | Reverse Leases |
|  | `REN.LEASE.VIEW` | View Leases |

## Bureau de Change

| Screen | Permission | What it allows |
|---|---|---|
| Tills & Cash-up | `BDC.TILL.CREATE` | Add Tills & Cash-up |
|  | `BDC.TILL.EDIT` | Edit Tills & Cash-up |
|  | `BDC.TILL.VIEW` | View Tills & Cash-up |

## Loan Management

| Screen | Permission | What it allows |
|---|---|---|
| Disbursements | `LON.DISBURSE.POST` | Post Disbursements |
|  | `LON.DISBURSE.REVERSE` | Reverse Disbursements |
|  | `LON.DISBURSE.VIEW` | View Disbursements |

## Payroll

| Screen | Permission | What it allows |
|---|---|---|
| Tax Tables & Pay Items | `PAY.SETUP.EDIT` | Edit Tax Tables & Pay Items |
|  | `PAY.SETUP.VIEW` | View Tax Tables & Pay Items |

## Rental Management

| Screen | Permission | What it allows |
|---|---|---|
| Rent Billing | `REN.BILLING.CREATE` | Add Rent Billing |
|  | `REN.BILLING.VIEW` | View Rent Billing |

## Bureau de Change

| Screen | Permission | What it allows |
|---|---|---|
| Dealing Report | `BDC.REPORT.EXPORT` | Export Dealing Report |
|  | `BDC.REPORT.VIEW` | View Dealing Report |

## Loan Management

| Screen | Permission | What it allows |
|---|---|---|
| Repayments | `LON.REPAYMENT.CREATE` | Add Repayments |
|  | `LON.REPAYMENT.REVERSE` | Reverse Repayments |
|  | `LON.REPAYMENT.VIEW` | View Repayments |

## Rental Management

| Screen | Permission | What it allows |
|---|---|---|
| Rent Roll | `REN.ROLL.EXPORT` | Export Rent Roll |
|  | `REN.ROLL.VIEW` | View Rent Roll |

## Loan Management

| Screen | Permission | What it allows |
|---|---|---|
| Portfolio & Arrears | `LON.PORTFOLIO.EXPORT` | Export Portfolio & Arrears |
|  | `LON.PORTFOLIO.VIEW` | View Portfolio & Arrears |
| Loan Products | `LON.PRODUCT.CREATE` | Add Loan Products |
|  | `LON.PRODUCT.EDIT` | Edit Loan Products |
|  | `LON.PRODUCT.VIEW` | View Loan Products |
| Portfolio Risk | `LON.RISK.CREATE` | Add Portfolio Risk |
|  | `LON.RISK.EXPORT` | Export Portfolio Risk |
|  | `LON.RISK.POST` | Post Portfolio Risk |
|  | `LON.RISK.VIEW` | View Portfolio Risk |
| Working Days & Holidays | `LON.CALENDAR.EDIT` | Edit Working Days & Holidays |
|  | `LON.CALENDAR.VIEW` | View Working Days & Holidays |
| Lending Limits | `LON.LIMIT.APPROVE` | Approve Lending Limits |
|  | `LON.LIMIT.EDIT` | Edit Lending Limits |
|  | `LON.LIMIT.VIEW` | View Lending Limits |
| Borrower Groups | `LON.GROUP.CREATE` | Add Borrower Groups |
|  | `LON.GROUP.DELETE` | Delete Borrower Groups |
|  | `LON.GROUP.EDIT` | Edit Borrower Groups |
|  | `LON.GROUP.VIEW` | View Borrower Groups |

## Reports & Analytics

| Screen | Permission | What it allows |
|---|---|---|
| Cash Flow | `RPT.CASHFLOW.EXPORT` | Export Cash Flow |
|  | `RPT.CASHFLOW.VIEW` | View Cash Flow |
| Trial Balance | `RPT.TRIAL.EXPORT` | Export Trial Balance |
|  | `RPT.TRIAL.VIEW` | View Trial Balance |
| Budget vs Actual | `RPT.BUDGET.EXPORT` | Export Budget vs Actual |
|  | `RPT.BUDGET.VIEW` | View Budget vs Actual |
| Changes in Equity | `RPT.EQUITY.EXPORT` | Export Changes in Equity |
|  | `RPT.EQUITY.VIEW` | View Changes in Equity |
| Report Downloads | `RPT.EXPORTS.VIEW` | View Report Downloads |
| Group Consolidation | `RPT.GROUP.EXPORT` | Export Group Consolidation |
|  | `RPT.GROUP.VIEW` | View Group Consolidation |
| General Ledger | `RPT.LEDGER.EXPORT` | Export General Ledger |
|  | `RPT.LEDGER.VIEW` | View General Ledger |
| VAT Return | `RPT.VAT.EXPORT` | Export VAT Return |
|  | `RPT.VAT.VIEW` | View VAT Return |
| Profit by Year | `RPT.YEARS.EXPORT` | Export Profit by Year |
|  | `RPT.YEARS.VIEW` | View Profit by Year |
| Profit and Loss | `RPT.PL.EXPORT` | Export Profit and Loss |
|  | `RPT.PL.VIEW` | View Profit and Loss |
| Balance Sheet | `RPT.BS.EXPORT` | Export Balance Sheet |
|  | `RPT.BS.VIEW` | View Balance Sheet |
| Transfer Report | `RPT.TRANSFER.EXPORT` | Export Transfer Report |
|  | `RPT.TRANSFER.VIEW` | View Transfer Report |
| Cost Centre Report | `RPT.COSTCENTRE.EXPORT` | Export Cost Centre Report |
|  | `RPT.COSTCENTRE.VIEW` | View Cost Centre Report |

## Fiscalisation

| Screen | Permission | What it allows |
|---|---|---|
| Fiscal Receipts | `FIS.RECEIPT.EXPORT` | Export Fiscal Receipts |
|  | `FIS.RECEIPT.VIEW` | View Fiscal Receipts |
| Fiscal Devices | `SET.FISCAL.CREATE` | Add Fiscal Devices |
|  | `SET.FISCAL.EDIT` | Edit Fiscal Devices |
|  | `SET.FISCAL.VIEW` | View Fiscal Devices |

## Manufacturing

| Screen | Permission | What it allows |
|---|---|---|
| Bills of Materials | `MFG.BOM.CREATE` | Add Bills of Materials |
|  | `MFG.BOM.EDIT` | Edit Bills of Materials |
|  | `MFG.BOM.VIEW` | View Bills of Materials |

## Projects

| Screen | Permission | What it allows |
|---|---|---|
| Projects | `PRJ.PROJECT.CREATE` | Add Projects |
|  | `PRJ.PROJECT.EDIT` | Edit Projects |
|  | `PRJ.PROJECT.VIEW` | View Projects |

## Manufacturing

| Screen | Permission | What it allows |
|---|---|---|
| Production Orders | `MFG.ORDER.CREATE` | Add Production Orders |
|  | `MFG.ORDER.POST` | Post Production Orders |
|  | `MFG.ORDER.REVERSE` | Reverse Production Orders |
|  | `MFG.ORDER.VIEW` | View Production Orders |
| Schedule | `MFG.SCHEDULE.EDIT` | Edit Schedule |
|  | `MFG.SCHEDULE.VIEW` | View Schedule |
| Production Report | `MFG.REPORT.EXPORT` | Export Production Report |
|  | `MFG.REPORT.VIEW` | View Production Report |
| Production Fields | `MFG.FIELDS.CREATE` | Add Production Fields |
|  | `MFG.FIELDS.EDIT` | Edit Production Fields |
|  | `MFG.FIELDS.VIEW` | View Production Fields |
| Production Log | `MFG.LOG.CREATE` | Add Production Log |
|  | `MFG.LOG.EXPORT` | Export Production Log |
|  | `MFG.LOG.REVERSE` | Reverse Production Log |
|  | `MFG.LOG.VIEW` | View Production Log |
| Material Planning | `MFG.PLAN.EXPORT` | Export Material Planning |
|  | `MFG.PLAN.VIEW` | View Material Planning |

## Organisation

| Screen | Permission | What it allows |
|---|---|---|
| Companies | `ORG.COMPANY.CREATE` | Add Companies |
|  | `ORG.COMPANY.EDIT` | Edit Companies |
|  | `ORG.COMPANY.EXPORT` | Export Companies |
|  | `ORG.COMPANY.VIEW` | View Companies |
| Branches | `ORG.BRANCH.CREATE` | Add Branches |
|  | `ORG.BRANCH.EDIT` | Edit Branches |
|  | `ORG.BRANCH.EXPORT` | Export Branches |
|  | `ORG.BRANCH.VIEW` | View Branches |

## Users & Security

| Screen | Permission | What it allows |
|---|---|---|
| Users | `SEC.USER.CREATE` | Add Users |
|  | `SEC.USER.EDIT` | Edit Users |
|  | `SEC.USER.EXPORT` | Export Users |
|  | `SEC.USER.RESET_PASSWORD` | Reset password Users |
|  | `SEC.USER.VIEW` | View Users |
| Roles & Permissions | `SEC.ROLE.CREATE` | Add Roles & Permissions |
|  | `SEC.ROLE.DELETE` | Delete Roles & Permissions |
|  | `SEC.ROLE.EDIT` | Edit Roles & Permissions |
|  | `SEC.ROLE.VIEW` | View Roles & Permissions |
| Branch Access | `SEC.ACCESS.CREATE` | Add Branch Access |
|  | `SEC.ACCESS.DELETE` | Delete Branch Access |
|  | `SEC.ACCESS.VIEW` | View Branch Access |
| Active Sessions | `SEC.SESSION.DELETE` | Delete Active Sessions |
|  | `SEC.SESSION.VIEW` | View Active Sessions |
| Separation of Duties | `SEC.SOD.VIEW` | View Separation of Duties |
| Sign-in Policy | `SEC.POLICY.EDIT` | Edit Sign-in Policy |
|  | `SEC.POLICY.VIEW` | View Sign-in Policy |

## Audit & Logs

| Screen | Permission | What it allows |
|---|---|---|
| Audit Trail | `LOG.AUDIT.EXPORT` | Export Audit Trail |
|  | `LOG.AUDIT.VIEW` | View Audit Trail |
| Login History | `LOG.LOGIN.EXPORT` | Export Login History |
|  | `LOG.LOGIN.VIEW` | View Login History |
| Page Visits | `LOG.VISIT.EXPORT` | Export Page Visits |
|  | `LOG.VISIT.VIEW` | View Page Visits |

## Settings

| Screen | Permission | What it allows |
|---|---|---|
| General Settings | `SET.GENERAL.EDIT` | Edit General Settings |
|  | `SET.GENERAL.VIEW` | View General Settings |
| Document Designer | `SET.TEMPLATE.CREATE` | Add Document Designer |
|  | `SET.TEMPLATE.DELETE` | Delete Document Designer |
|  | `SET.TEMPLATE.EDIT` | Edit Document Designer |
|  | `SET.TEMPLATE.VIEW` | View Document Designer |
| User Acceptance Testing | `SET.UAT.CREATE` | Add User Acceptance Testing |
|  | `SET.UAT.EDIT` | Edit User Acceptance Testing |
|  | `SET.UAT.VIEW` | View User Acceptance Testing |
| Document Numbering | `SET.NUMBERING.EDIT` | Edit Document Numbering |
|  | `SET.NUMBERING.VIEW` | View Document Numbering |
| Email Configuration | `SET.EMAIL.EDIT` | Edit Email Configuration |
|  | `SET.EMAIL.VIEW` | View Email Configuration |
| Webhooks | `SET.WEBHOOK.CREATE` | Add Webhooks |
|  | `SET.WEBHOOK.DELETE` | Delete Webhooks |
|  | `SET.WEBHOOK.EDIT` | Edit Webhooks |
|  | `SET.WEBHOOK.VIEW` | View Webhooks |
| System Keys | `SET.APIKEY.CREATE` | Add System Keys |
|  | `SET.APIKEY.DELETE` | Delete System Keys |
|  | `SET.APIKEY.VIEW` | View System Keys |
| Payment Methods | `SET.PAYMETHOD.CREATE` | Add Payment Methods |
|  | `SET.PAYMETHOD.EDIT` | Edit Payment Methods |
|  | `SET.PAYMETHOD.VIEW` | View Payment Methods |
