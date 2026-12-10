% part: Part 1. Understanding the system | What the system is, how it is organised, how the books are kept and how work flows through it.
# What Akery Accounting is

Akery Accounting is a complete accounting and business system that runs in a web browser. It is built for businesses in Zimbabwe and works in more than one currency, with VAT, fiscal receipts for ZIMRA and the other things a Zimbabwean business needs. One system covers the books, selling, buying, stock, banking, payroll, and, for businesses that need them, lending, production, rental, foreign exchange dealing and more.

![The dashboard a manager sees each morning](images/s02-dashboard.png)

## What it is for

A business needs the answers to a small number of questions, every day, without waiting for someone to prepare them.

| The question | Where the answer is |
|---|---|
| How much money do we have, and where? | Bank accounts, the dashboard, the cash flow report |
| Who owes us money, and how late are they? | Customer ageing, invoices, the dashboard |
| Whom do we owe, and when is it due? | Supplier ageing, bills |
| What is in stock and what is it worth? | Stock on hand, batches |
| Did we make a profit this month? | Profit and loss, the dashboard |
| What do we own and owe? | Balance sheet |
| Is the VAT right? | VAT return |
| Who did what, and when? | Audit trail |

The system answers all of these from **one set of records**. Nobody types a total into a report. Every figure on every report is added up from the same underlying entries, so the reports always agree with each other and any figure can be traced back to the document that caused it.

> WHY: Most accounting trouble in small businesses comes from having the same fact written down in two places, one in a spreadsheet and one in the books, so that they drift apart. The design of this system is that every fact is recorded once, as a document, and everything else is calculated from it.

## What is included

The system is divided into modules. A client switches on, by giving people access to them, only the modules the business uses.

| Group | Modules |
|---|---|
| Core accounting | Chart of accounts, journals, fiscal periods, exchange rates, tax codes, budgets, cost centres, year end |
| Selling | Customers, quotations, sales orders, delivery notes, proforma invoices, invoices, credit and debit notes, receipts, point of sale |
| Buying | Suppliers, purchase orders, goods received, supplier bills, debit notes, payments |
| Stock | Products, units, categories, warehouses, stock on hand, adjustments, transfers, batches with expiry and tracing |
| Money | Bank accounts, spend and receive money, transfers, bank reconciliation, bank statement import |
| Assets and investments | Fixed assets and depreciation, company loans, investments |
| People | Payroll with PAYE, NSSA and ZIMDEF |
| Customers and projects | CRM, projects with time and billing, bulk email |
| Specialist businesses | Loan management for lenders, manufacturing and production (food, meat, mining, quarrying), rentals, bureau de change |
| Control | Approvals, roles and permissions, separation of duties, two-step sign-in, single sign-on, audit trail, backups |
| Connections | Fiscal device (ZIMRA through FiscalHub), webhooks, system keys for programs |

## Who it is for

It suits a business with anything from one user to several hundred, and from one branch to many. It has been tested with hundreds of people using it at once and several million ledger lines. It fits especially well:

- trading businesses with stock and several branches;
- food, meat and dairy producers, and small mines and quarries, that need to cost what they make;
- lenders and microfinance businesses with many branches;
- property owners;
- groups of companies that need one view across all of them.

> NOTE: It is not a substitute for specialised systems in some fields: for example banking core systems, large-scale manufacturing planning, or mining engineering. The last chapter lists what is not covered.

## How it is delivered

Akery Accounting is software as a service. Each client is an **organisation**. An organisation cannot see another organisation's records, even though they share the same server. A client may also be given their own server (Chapter 31). Either way, the client uses it by opening a web address and signing in. There is nothing to install on the users' computers.

## The idea behind the design

Four ideas run through every part of the system. If you understand them you will find the rest easy to learn.

1. **Documents, then entries.** You work with documents a person understands: an invoice, a receipt, a pay run, a loan repayment. When a document is **posted** the system makes the accounting entries from it automatically. You rarely write an accounting entry by hand.
2. **Nothing is ever deleted once it is posted.** A mistake is corrected by a reversing document, leaving a visible trail. An auditor can see what was done and what was undone.
3. **Everyone sees only what their role allows**, and the system records everything everyone does.
4. **Everything is in the right place.** Each branch has its own stock and cash; each company has its own books; each organisation is separate. You choose where you are working and everything follows.

---pagebreak---

## What the rest of Part 1 covers

- Chapter 2 explains how an organisation is divided into companies and branches, and how people, roles and permissions fit in.
- Chapter 3 explains double-entry accounting, in the way this system uses it, from nothing.
- Chapter 4 follows the main kinds of work from the document to the ledger.
- Chapter 5 shows how to find your way around the screens.
