% part: Part 2. Setting up a company from scratch | Every step, in the order it must be done, and why that order.
# Before you start

A good set-up begins before anyone opens the system. Most of the delay and most of the mistakes in a new client's first month come from information that was not collected, or decisions that were made on the day. This chapter is the preparation.

## The order of set-up, and why

The set-up steps depend on each other. The order below is the only order that works without going back.

FLOW: Organisation -> Company -> Branches -> Money and tax -> Chart of accounts -> People and security -> Documents and email -> Master data -> Opening balances -> Check -> Go live

| Step | Chapter | Why it comes here |
|---|---|---|
| Organisation and first company | 7 | Everything else belongs to it |
| Branches | 7 | Documents, stock and cash belong to a branch |
| Currencies, rates, periods, tax codes, numbering | 8 | Documents need them to post |
| Chart of accounts and posting accounts | 9 | Documents need accounts to post to |
| Roles, users, access, security policy, approvals | 10 | So the right people can work, safely |
| Email, document designer, fiscal device | 11 | So documents leave looking right |
| Customers, suppliers, products, warehouses | 12 | Documents need them |
| Opening balances | 13 | Brings the old books in |
| Checking and go-live | 14 | Proves it before real work |

> WHY: A document cannot be posted without an account to post to, a period to post in, and a number format. Opening balances are entered as documents, so they need customers, suppliers and products to exist. Skipping ahead only means coming back.

## Information to gather

Ask the client for this a week before the first visit. A client who has it ready finishes in days; a client who does not takes weeks.

### About the business

| Ask for | Used for |
|---|---|
| Legal name, trading name, address, phone, email, website | Company profile, printed on every document |
| TIN, VAT number, BP number, tax clearance certificate and its expiry | Company profile, VAT return, fiscal receipts |
| Which businesses (legal entities) there are, and who owns them | One company each |
| Branches: name, address, who manages it | Branches |
| Year start | Fiscal year |
| Currencies the books are kept in and the currencies they trade in | Base currency and rates |
| Is the business VAT registered? Which rates apply | Tax codes |
| Is a fiscal device installed? Its device number | Fiscalisation |

### About their accounts

| Ask for | Used for |
|---|---|
| Last year's financial statements, and the latest trial balance | Chart of accounts and opening balances |
| The chart of accounts they use now, if any | Chart of accounts |
| Customer balances: name, number, amount, currency, date | Opening balances |
| Supplier balances: the same | Opening balances |
| Stock list: product, quantity, unit cost, branch | Opening stock |
| Bank and cash balances at the start date, with statements | Opening bank balances |
| List of fixed assets: cost, date, life | Asset register |
| Loans the business owes and is owed | Company loans |

### About their people

| Ask for | Used for |
|---|---|
| List of staff who will use the system, with job titles and email addresses | Users |
| Who may do what: who enters, who approves, who only looks | Roles |
| Spending limits: who approves which amounts | Approval rules |
| Does the client use Microsoft, Google or another sign-in for staff? | Single sign-on |

### About how they work

| Ask for | Used for |
|---|---|
| How they sell: orders, delivery, invoices, till? | Which sales documents to use |
| How they buy: orders, goods received, bills? | Which purchase documents to use |
| Which products are stocked, which are services | Product set-up |
| Do goods expire or need tracing? | Batches |
| Is there production, lending, rental, foreign exchange dealing, payroll? | The specialist modules |
| Sample invoices, letterhead, logo | Document designer |

## Which modules does this client need?

Not every client uses every module. Giving people access only to the modules they need keeps screens simple. Use this table in the first meeting.

| Business | Core modules | Specialist modules to add |
|---|---|---|
| Shop or wholesaler | Accounting, sales, purchases, stock, cash | Point of sale, warehouses, fiscalisation |
| Services business | Accounting, sales, purchases, cash | Projects, CRM, payroll |
| Food, meat or dairy producer | Accounting, sales, purchases, stock | Manufacturing, batches with expiry, production fields, material planning |
| Mine or quarry | Accounting, purchases, stock, cash | Manufacturing production log, work centres, standard costs |
| Money lender or microfinance | Accounting, cash | Loan management (all of it), payroll |
| Property owner | Accounting, sales, cash | Rentals |
| Bureau de change | Accounting, cash | Bureau de change |
| Group of companies | Accounting for each | Group consolidation, separation of duties, single sign-on |
| Business with loans and production, or any mix | Accounting for the core | Add each specialist module that applies |

> TIP: Start small. It is easier to switch on a module in month two than to retrain people who were handed ten modules in week one. A common plan is: accounting, sales, purchases, stock and cash first; then payroll; then the specialist modules.

## Decisions to make with the client

These are the decisions that are hard to change later. Settle them in writing.

1. **Base currency** of each company. It cannot be changed once the company exists.
2. **Companies and branches**: which legal entities, which places.
3. **Year start**, and the date the system becomes the books of record (the **go-live date**). Opening balances will be dated the day before.
4. **Chart of accounts**: the standard chart, or the client's own (Chapter 9).
5. **Document numbering**: do they want to keep their old numbers going (for example continue invoices at 100001)? Chapter 8.
6. **Stock method**: weighted average cost is the default; first in, first out is a setting (Settings → Inventory). LIFO is not offered. Decide it before go-live.
7. **Who approves what**: the approval rules.
8. **Which taxes**: VAT rates, and whether sales prices include VAT.
9. **Cost centres**: do they want profit and loss by department or project?
10. **Two-step sign-in**: compulsory for everyone, only for managers, or optional?

## Time and people

A realistic plan for a client of about ten users, one company and two branches, accounting with sales, purchases, stock and cash:

| Day | Work | Who |
|---|---|---|
| 1 | Meeting, decisions, information list | You, owner, accountant |
| 2 | Organisation, company, branches, money and tax, chart | You |
| 3 | People, security, approvals, documents, email | You, administrator |
| 4–5 | Master data and opening balances | You, accountant, store keeper |
| 6 | Check: trial balance equals the old books; test transactions | You, accountant |
| 7 | Training: data entry people in the morning, approvers and accountant in the afternoon | You |
| 8 | Go live; you stay for the first transactions | You |
| Weeks 2–4 | Support calls; first month end together | You, accountant |

Add a day or two for each specialist module, and a week or more for a large group.

---pagebreak---

## A one-page checklist to print

- [ ] Information list returned by the client
- [ ] Decisions in section "Decisions to make" signed off
- [ ] Logo and letterhead received
- [ ] Opening trial balance, customer list, supplier list, stock list received and agreed
- [ ] Administrator named, with their own email address
- [ ] Training dates agreed and rooms booked
- [ ] Go-live date and cut-over date agreed; old system to stop taking entries at cut-over
