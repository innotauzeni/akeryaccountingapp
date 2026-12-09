# Advanced Accounting System: Build Plan

Multi-company, multi-branch, multi-currency ERP-style accounting in the class of Sage, Pastel and QuickBooks.

## 1. Technology

| Layer | Choice |
|---|---|
| Backend | Spring Boot 4.2, Spring Data JPA (Hibernate), Spring Security (JWT + refresh tokens), Maven wrapper |
| Java | 25 LTS |
| Database | MySQL 8.4, schema managed by Flyway |
| Structure | Spring Modulith (module boundaries checked by tests), MapStruct, Bean Validation, OpenAPI |
| Frontend | Angular 22 (standalone components, signals), Tailwind CSS 4 |
| Reports | Server-side PDF and Excel export |
| Testing | JUnit with a real MySQL database, Angular unit tests, Playwright for key flows |

## 2. Architecture

A **modular monolith** with clean architecture inside each module. One deployable application, so a posting that touches stock, tax and the ledger is a single database transaction.

```
backend/src/main/java/com/<org>/accounting/
  platform/        security, tenancy, numbering, workflow, audit, attachments
  ledger/  receivables/  payables/  inventory/  banking/  assets/  ...
      domain/          entities, rules, no web or framework logic
      application/     use cases, ports
      infrastructure/  JPA repositories, integrations
      web/             controllers, DTOs
frontend/src/app/
  core/            auth, context (company/branch), permissions, menu
  shared/          generic data table, form builder, lookups, dialogs
  features/        one lazy-loaded folder per module
```

Modules talk through published interfaces and events. Only the ledger module writes journal entries.

## 3. Companies, branches and head office

- `Company` has many `Branch`. One or more branches are flagged head office. Branches may have a parent branch (region).
- Every transactional row carries `company_id` and `branch_id`. Isolation is enforced centrally, not in each query.
- `user_branch_access (user, company, branch, role)` defines where a user can work and with which role there.
- **Branch switching:** a head office user picks a branch from the top bar. The server checks the grant on every request, then menus, dashboard, lists and reports all show that branch. The audit log records the real user and the branch they acted in.
- Head office can also select "All branches" for read-only consolidated views.
- **Inter-branch:** transfers of cash and stock post through inter-branch clearing accounts. A reconciliation screen matches both sides, flags differences and lets head office approve the match.
- **Multi-company:** inter-company transactions and consolidation with eliminations.

## 4. Menus and permissions

```
SectionModule        classification, e.g. Finance, Operations, Administration
  └ SystemModule     main menu, e.g. Accounts Receivable
      └ SubModule    screen, e.g. Customer Invoices
          └ Action   VIEW, CREATE, EDIT, DELETE, SUBMIT, APPROVE, POST, REVERSE, PRINT, EXPORT
```

Tables: `section_module`, `system_module`, `sub_module`, `action`, `sub_module_action`, `role`, `role_permission`, `user_branch_access`.

- Menu permission is the VIEW action on a submodule. A main menu or section appears only if at least one child is visible.
- At login and on every branch switch, the API returns the menu tree and permission codes such as `AR.INVOICE.APPROVE`.
- Angular builds the sidebar from that tree. A `*hasPermission` directive removes buttons the user lacks, and route guards block typed URLs.
- **The API enforces the same codes on every endpoint.** Hiding a button is not security on its own.
- Optional extras: approval limits by amount, and "creator cannot approve own document".

## 5. Configurable behaviour

Held in the database and edited from admin screens:

| Area | What is configurable |
|---|---|
| Document numbers | Per company, branch and document type. Pattern such as `INV/{BRANCH}/{YYYY}/{SEQ:6}`, reset yearly, monthly or never, preview, safe under concurrent saves, optionally gap-free |
| Posting rules | Which accounts each document type debits and credits, by item group, customer group, tax code and branch |
| Workflows | Approval steps, approvers, amount thresholds |
| Taxes | Codes, rates with effective dates, inclusive or exclusive, withholding |
| Currencies | Currencies, rate types, dated rates |
| Dimensions | Cost centre, department, project and user-defined analysis codes |
| Custom fields | Extra fields on customers, items, documents |
| Menus | Names, icons, order, grouping, enabled or not |
| Templates | Invoice, order, statement and email layouts |
| Reports | Financial statement line definitions |

Limit to be aware of: a **new kind of screen** still needs code. Configuration rearranges, renames, secures and tunes what exists.

## 6. Accounting rules that stay fixed

- Double entry: every journal balances in base currency.
- Posted entries are never edited or deleted, only reversed.
- Closed periods reject postings.
- Money is `BigDecimal` / `DECIMAL(19,4)`, exchange rates `DECIMAL(19,10)`.
- Each line stores transaction amount, rate, company base amount and optional reporting currency amount.
- Realised exchange differences post on settlement; unrealised ones through period-end revaluation.
- Documents move Draft → Submitted → Approved → Posted → Reversed.

## 7. Modules

| Module | Main features |
|---|---|
| Administration | Companies, branches, users, roles, menus, numbering, approval matrix, audit trail, system logs, general settings, document builder, import/export |
| General Ledger | Chart of accounts (tree), journals, recurring journals, periods, year end, revaluation, allocations |
| Receivables | Customers, credit limits, invoices, credit notes, receipts, allocation, statements, ageing, reminders |
| Payables | Suppliers, bills, debit notes, payments, payment runs, ageing |
| Sales | Quotations, sales orders, delivery notes, price lists, discounts |
| Purchasing | Requisitions, RFQs, purchase orders, goods received, landed cost, three-way matching |
| Inventory | Items, units of measure, warehouses, bins, batches, serials, expiry, FIFO and weighted average costing, transfers, stock takes, reorder levels |
| Manufacturing | Bills of materials, work orders, issue and receipt, production costing |
| Cash and Banking | Bank and cash accounts, cashbook, petty cash, statement import, bank reconciliation |
| Tax | Tax engine, returns, withholding, fiscal device integration point |
| Fixed Assets | Register, depreciation methods, transfers, revaluation, disposal |
| Budgeting | Budgets by account, branch and dimension, versions, budget control |
| Projects | Job costing, project billing, profitability |
| HR and Payroll | Employees, leave, configurable earnings and deductions, payslips, ledger posting |
| Point of Sale | Tills, shifts, cash-up |
| CRM | Leads, opportunities, activities |
| Reporting | Trial balance, general and subledgers, profit and loss, balance sheet, cash flow, ageing, stock valuation, tax reports, branch comparison, consolidation, drill-down to source |
| Dashboards | Widgets per role and branch: cash, receivables, payables, sales, stock alerts, pending approvals |

## 8. Approval matrix

One approval engine serves every module. Journals, invoices, credit notes, payments, purchase orders, stock adjustments, payroll runs, budgets, new suppliers and bank detail changes are all configured on the same screen.

- A rule matches on company, branch, module, document type, amount range (in base currency), currency and dimension. The most specific active rule wins.
- Each rule has ordered levels. A level names approvers by role, user or branch manager, and requires **any one**, **all**, or **N of them**. Levels can also run in parallel.
- Actions: approve, reject, return for correction, delegate (with dates), escalate after a time limit.
- Creators cannot approve their own documents unless a rule explicitly allows it.
- Editing a document after approval restarts the approval.
- Each document keeps a snapshot of the rule it was submitted under, so later rule changes do not rewrite history.
- Approvers get an inbox, in-app and email notifications, and see the full approval timeline on the document.

Tables: `approval_rule`, `approval_level`, `approval_level_approver`, `approval_request`, `approval_step`, `approval_action`, `approval_delegation`.

## 9. Audit trail, activity tracking and system logs

| Table | Records |
|---|---|
| `audit_log` | Create, edit, delete, approve, post, reverse, print, export: user, company, branch, record, old and new values, time |
| `login_history` | Sign in, sign out, failed attempts, lockouts |
| `user_session` | Active sessions, with the ability to end one remotely |
| `user_device` | Device identifier, browser, operating system, device type, first and last seen |
| `page_visit_log` | Every page opened, with route, time and duration |
| `system_error_log` | Backend and frontend errors: severity, message, stack trace, endpoint, user, branch, correlation ID, status (new, investigating, resolved), notes |
| `job_log` | Scheduled and background jobs: start, end, result |
| `integration_log` | Calls to email, banks, fiscal devices and other outside services |

- Audit, login and activity rows also store IP address, session, device and location.
- **Location:** approximate city and country from the IP address. Precise position only if the user allows it in the browser (needs HTTPS).
- **Machine:** a browser cannot read the computer name or MAC address. Machines are recognised by a device identifier that administrators can label ("Accounts PC 2"). Clearing browser data creates a new one.
- Audit records cannot be edited or deleted from the application.
- Passwords, tokens and bank or payroll details are masked in all logs.
- Error screens show users a reference number, which an administrator searches in the error log. Repeated errors are grouped, and critical ones send an alert.
- Retention periods are configurable, with archiving. Tell staff that their activity is tracked; data protection law may require it.

## 10. General settings and design tools

**Settings** apply system-wide, with overrides per company and per branch:

- Branding: system name, logo, favicon, login page image
- Theme: primary and accent colours, button styles, sidebar and header, font, light and dark mode (applied live through Tailwind CSS variables)
- Pages: default landing page, visible table columns and order, form field labels, required or hidden fields, saved filters
- Dashboard: choose and arrange widgets
- Regional: language, time zone, date and number formats
- System: email server, password and session policy, file upload limits

**Document builder** for invoices, quotations, orders, receipts, delivery notes, statements and payslips:

- Drag and drop blocks: logo, header, addresses, line table, totals, tax summary, bank details, terms, signature, QR code
- Choose fields and table columns, colours, fonts, paper size, including till receipt widths
- Several templates per document type, with a default per company or branch
- Live preview, PDF output, versions so an old template can be restored

## 11. Speed and optimisation

| Area | Approach |
|---|---|
| Cache | Spring Cache with Caffeine for menus, permissions, settings, currencies, rates and chart of accounts. Cleared when the data changes. Redis added only if more than one server runs |
| Balances | Account and stock balances kept in summary tables, updated in the posting transaction, so reports do not add up every line each time |
| Database | Indexes led by company and branch, server-side paging everywhere, projections for lists, no N+1 queries, tuned connection pool |
| Background work | Large reports, imports, emails, page visit and error logging run without making the user wait |
| API | Compressed responses, HTTP caching for rarely changing data |
| Frontend | Lazy-loaded modules, `OnPush` and signals, virtual scrolling, debounced search |

Posted balances and permissions must never be stale: both are updated or cleared as part of the change itself.

Targets to test against: normal screens under 1 second, trial balance under 3 seconds with one million journal lines.

## 12. Delivery phases

Each phase ends with something you can run and check.

| # | Phase | Done when |
|---|---|---|
| 1 | Foundation: project setup, login, companies, branches, roles, dynamic menu, branch switching, audit and activity logs, error log, branding settings, caching | Two users with different roles see different menus and buttons; the API refuses what the screen hides; head office can switch branch; actions, page visits and errors appear in the logs |
| 2 | Core ledger: currencies, chart of accounts, numbering, periods, journals, approval matrix, trial balance, ledger | Multi-currency journals pass multi-level approval, post, and the trial balance balances per branch and consolidated |
| 3 | Receivables, payables, tax, banking, document builder | Invoice to receipt to bank reconciliation, with exchange differences |
| 4 | Inventory, sales, purchasing | Order to delivery to invoice, and purchase to receipt to payment, with correct stock value in the ledger |
| 5 | Inter-branch reconciliation, consolidation, financial statements, dashboards | Head office reconciles branches and produces consolidated statements |
| 6 | Fixed assets, budgeting, projects | Depreciation runs and budget versus actual works |
| 7 | Manufacturing, payroll, POS, CRM | Each posts correctly to the ledger |
| 8 | Hardening: security review, performance, backups, deployment | Load tested and deployable |

This is a large product. Phases 1 and 2 are the base everything else depends on, so they get built and verified first.

## 13. Setup needed on this machine

| Tool | Found | Action |
|---|---|---|
| Node | 24.14.0 | Upgrade to 24.15 or later (Angular 22 requires it) |
| Angular CLI | 21.2.3 | Use version 22 |
| Java | 27 | Install JDK 25 LTS |
| Maven | not on PATH | Not needed, the project will include the Maven wrapper |
| MySQL | 8.4.3 in Laragon | Use it |

## 14. Decisions made

- **SaaS:** each subscriber (tenant) has its own companies, branches, users and roles. Tenant data is filtered centrally with Hibernate `@TenantId`.
- **Country:** Zimbabwe first. Currencies include USD and ZWG. ZIMRA VAT, FDMS fiscalisation, PAYE and NSSA are configured in the tax and payroll phases, with current rates confirmed at that time.
- **Package:** `com.telaccount.accounting`.

## 15. Progress

- **Phase 1:** built and tested (login, sign-up, companies, branches, users, roles, branch access and switching, dynamic menu, audit, login, page visit and error logs, sessions, branding settings, caching).
- Added since: permission, role_permission and role_menu tables, system owner, global search, list filters and export, dark mode, profile and password management, menu setup.
- Phase 1 leftovers: device labelling screen, location from IP address, job and integration logs.
- **Phase 2:** built and tested (chart of accounts, exchange rates, fiscal periods, configurable document numbers, multi-currency journals, approval matrix, trial balance, general ledger).
- Phase 2 leftovers: year-end close, approval delegation, escalation and email notices, dimensions (cost centre, project), recurring journals, rate types, exchange revaluation.
- **Phase 3, part 1:** built and tested (customers, suppliers, tax codes, posting accounts, invoices, credit notes, bills, debit notes, receipts, payments, exchange differences, ageing, profit and loss, balance sheet).
- Phase 3 still to do: advance (unallocated) payments, statements and invoice emailing, bank reconciliation, document builder, tax return report, FDMS fiscalisation through the existing gateway.
- **Added:** grouped three-level menu and new look, menu builder, products, categories and units, spend money, receive money, bank transfers, dashboard, FiscalHub fiscalisation of invoices and credit notes.
- **Added:** full-page product and approval rule forms, unlimited approval steps by role or named user, priority and fallback rules, organisation-wide rules, SMTP email configuration with approval notices.
- **Added:** customer and supplier profiles, customer and opening balance CSV import, view buttons on tables, Fiscalisation menu.
- **Added:** system errors and all-organisation audit for the owner, plain-English role editor with per-company roles, bank reconciliation, asset register and depreciation, user guide.
- **Added:** stock per branch at average cost, adjustments, transfers, purchase orders with approval, goods received and bills from receipts.
- **Added:** purchase receipts without an order, quotations, sales orders, delivery notes, printable documents.
- **Added:** two-step branch transfers of stock and money, and the transfer report.
- **Added:** cost centres on journals, invoices, bills and cash, with a profit and loss report per centre.
- **Added:** bank account register.
- **Added:** loans borrowed and lent with repayment schedules.
- **Added:** loan management: client onboarding, products, applications, disbursement, repayments, penalties, portfolio and arrears.
- **Added:** bureau de change.
- **Added:** rentals.
- **Added:** investments; debit and credit trial balance, full general ledger, company letterhead and printable invoices.
- **Added:** payroll (PAYE tables from ZIMRA 2025; NSSA and ZIMDEF figures to be confirmed).
- **Added:** budgets and budget vs actual. Added since: point of sale, warehouses, CRM, projects, manufacturing.
- Added: product import from Excel, user acceptance testing, profit by year, in-system database backups, clearing system errors, IIS deployment files, VAT return, changes in equity, production costing (work centre rates, waste allowance, yield, job card, report), multiple outputs with joint cost sharing, batches with expiry and tracing, production fields, production log.
- Hardening. Done: sign-in and sign-up limits, password reset, backup and deployment scripts (docs/HOSTING.md). To do: security review, first real server deployment.
