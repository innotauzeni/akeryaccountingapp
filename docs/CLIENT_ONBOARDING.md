# Taking on a new client

This is your procedure from the first meeting to the day the client is working on their own. It has four parts: getting ready, the presentation, the set-up, and going live. Follow the order; each step says what to do, what the client sees, and how to know it is done.

A typical client of 5 to 20 users takes **one week** from "yes" to live: two days of setup, two days of loading their data, one day of training and one day of checking. Larger groups with several companies take two to three weeks.

## Part 1. Before the meeting

Ask the client for this a few days earlier, so the meeting is about their business and not about collecting facts.

| Ask for | Why |
|---|---|
| Name of the organisation, and every company in it | One organisation holds many companies; each company keeps its own books |
| Which currency each company keeps its books in (USD, ZWG, ZAR…) | The books are kept in one currency per company; others are translated |
| Branches, shops, depots or mines | Each is a branch; people can be limited to one |
| Financial year start | Fiscal periods are built from it |
| VAT registered? Number and rate | Sets up tax codes and the VAT return |
| Their last trial balance, customer and supplier balances, stock list | These become the opening balances |
| Customer, supplier and product lists (Excel is fine) | Loaded with the import screens |
| Who does what: who enters, who approves, who only looks | These become roles |
| What they sell or make | Decides which modules to show (see Part 4) |
| Who must receive invoices and statements by email | Decides the email set-up |

> Do not promise features the client has not seen. Section "What not to promise" at the end lists what the system does not yet do.

## Part 2. The presentation (45 minutes)

Use a demonstration organisation filled with sample data, not an empty one. To make one, create an organisation, load the standard chart of accounts, a fiscal year, three customers, a supplier, a few products, and post five or six invoices. The screens in this guide come from exactly such an organisation.

Tell the story of one day in the client's business. Do not tour the menu.

### 2.1 Sign in and the first impression (3 minutes)

Open the sign-in page. Point out that anyone can register their own organisation in three steps, and that the page works on a phone.

![The sign-in page](images/onboarding/01-sign-in.png)

Show how a new organisation is created. Name the organisation and the first company, then the administrator, then a strong password. It takes under a minute.

![Step 1: the organisation and its first company](images/onboarding/02-create-organisation.png)

![Step 2: the administrator](images/onboarding/03-your-details.png)

![Step 3: a password, with a strength meter](images/onboarding/04-password.png)

### 2.2 The dashboard (3 minutes)

This is what the owner sees every morning: money owed to them, sales, what they owe, purchases, and how many documents wait for approval. Choose Today, Past week or This month. The company and branch switcher at the top right changes everything underneath.

![The dashboard](images/onboarding/05-dashboard.png)

Say: *"Everything you see is live from the books. Nobody types these totals."*

### 2.3 Selling (8 minutes)

Go to Sales, then Invoices. Create an invoice for a customer, add two lines, and post it. Show:

- the number is made for you (`INV/HO/2026/00006`: document, branch, year, running number);
- the customer's balance and the ledger move at once;
- the invoice can be printed, emailed, and sent to the tax authority's fiscal device where the client uses one;
- Receipts, Credit Notes, Quotations, Sales Orders, Delivery Notes and Point of Sale are in the same menu.

![Invoices, with status and what is still owed](images/onboarding/15-invoices.png)

### 2.4 The books (6 minutes)

Open the **Trial Balance**. It says **Balanced** because the system refuses to post anything that does not balance. Click an account to see the entries behind its balance. Show Profit and Loss and the Balance Sheet, and press Excel or PDF.

![The trial balance: every figure traced to its entries](images/onboarding/16-trial-balance.png)

![Profit and loss](images/onboarding/17-profit-and-loss.png)

Say: *"Your accountant can open any number and see exactly where it came from."*

### 2.5 Control and security (8 minutes)

This is where a larger client decides. Show these four things.

**Roles and permissions.** Every action is a permission. A clerk can enter invoices but not approve them.

![Roles and permissions](images/onboarding/11-roles.png)

**Sign-in policy.** The administrator can make two-step sign-in compulsory for everyone, and connect single sign-on with the company's own account (OpenID Connect).

![Sign-in policy: two-step sign-in and single sign-on](images/onboarding/18-signin-policy.png)

**Separation of duties.** One report lists anyone whose access lets them both start and approve the same thing. Auditors ask for this.

![Separation of duties](images/onboarding/19-separation.png)

**Audit trail.** Every change is recorded: who, what, when.

![The audit trail](images/onboarding/21-audit.png)

### 2.6 Several companies, branches and currencies (5 minutes)

Show the company switcher, then **Group consolidation**: all the client's companies in one currency, one column each.

![The group trial balance across companies](images/onboarding/22-group.png)

Show Exchange Rates, and a bill in a foreign currency being translated.

![Exchange rates](images/onboarding/09-exchange-rates.png)

### 2.7 Their industry (5 minutes)

Show only the module for this client. Food and meat producers: Manufacturing (recipes, batches with expiry, tracing, production costs) and **Material planning** (what to buy for the planned orders). Mines: production log by shift and place, the concentrate stock, the monthly cost check. Shops: Point of Sale and stock. Property: Rental. Lenders: Loans. Bureaux de change: Rate Board and tills.

![Material planning: what the planned orders need and what is left to buy](images/onboarding/24-material-planning.png)

### 2.8 Close the meeting (3 minutes)

Show the **Document Designer** (their logo and layout on invoices) and the **Backups** screen (a nightly backup, downloadable). Then agree: which companies, how many users, which modules, the go-live date, and who on their side is the project owner.

![The document designer](images/onboarding/23-document-designer.png)

![Database backups](images/onboarding/20-backups.png)

### 2.9 Questions you will be asked

| Question | Honest answer |
|---|---|
| Can it handle our size? | Tested with 200 people at once on a single laptop with no failures, and a database of nearly 3 million ledger lines. A real server does better. See ENTERPRISE_READINESS.md |
| What if the server dies? | A backup is made every night. Restoring takes about a minute for every 100 MB of data; rehearse it once on their server |
| Can we use our Microsoft or Google login? | Yes, through OpenID Connect. It is built and tested against a test provider; we confirm it against their real tenant during setup |
| Is our data separate from other clients? | Yes. Every record carries the organisation, and a person only reaches their own organisation |
| Can we leave with our data? | Yes. Every list exports to Excel, and a full database backup can be downloaded |
| Does it do SAML? | Not yet. OpenID Connect only |
| Does it remove dealings between our group companies when consolidating? | No. Those accounts should net to nothing; they are shown, not removed |

## Part 3. Setting the client up

Do these in order. Each step has a check at the end.

### Step 1. Create the organisation

Register the organisation as shown in 2.1, using the client's own administrator and their own email. Do not use your email: the administrator owns the data.

Check: the administrator signs in and sees the dashboard.

### Step 2. Company details

Go to **Organisation → Companies** and open the company. Fill in trading name, address, phone, email, tax and VAT numbers, and the tax clearance with its expiry. These print on every document.

![Companies](images/onboarding/06-companies.png)

Check: print one invoice (after step 9) and see these details on it.

### Step 3. Chart of accounts

Go to **Accounting → Chart of Accounts**. Click the button that loads the **standard chart** (assets, liabilities, equity, income, expenses). Then add or rename accounts to match the client's accountant's chart. Keep the account codes the client already uses where you can.

![The chart of accounts](images/onboarding/07-chart-of-accounts.png)

Check: every account the client's last trial balance uses exists here.

### Step 4. Fiscal year, currencies and rates

Go to **Accounting → Fiscal Periods** and create the year, starting on the client's year start. Then **Exchange Rates**: enter the rate of each foreign currency the company uses, dated from the start of the year. A rate says how many units of the company's own currency one unit of the foreign currency is worth.

![Fiscal periods](images/onboarding/08-periods.png)

Check: a foreign-currency bill can be saved, and the period is open.

### Step 5. Branches

Go to **Organisation → Branches** and add each shop, depot or mine. The head office exists already.

![Branches](images/onboarding/10-branches.png)

Check: the branch switcher at the top right lists them.

### Step 6. Roles, users and access

Make the roles first (**Roles & Permissions**), then the users (**Users**), then give each user a role in a branch (**Branch Access**). A person has one role per branch, or one role in all branches.

A usual set: **Administrator** (everything), **Accountant** (all accounting, approve, reports), **Clerk** (enter documents, no approval), **Approver** (approve only), **Viewer** (reports only). Keep entering and approving apart, then open **Separation of duties** and make sure it is empty or the findings are accepted.

![Users](images/onboarding/12-users.png)

Check: sign in as a clerk and as an approver and confirm each sees only their menus.

### Step 7. Customers, suppliers and products

Use the import screens on **Customers** (which also loads each customer's opening balance) and **Products** (download the template, fill it, upload it). Each import tells you which rows were refused and why; fix and upload again. Suppliers are added one at a time or entered through their opening bills.

![Customers](images/onboarding/13-customers.png)

![Products](images/onboarding/14-products.png)

Check: counts agree with the client's lists.

### Step 8. Opening balances

Load the closing trial balance of the old system as a journal dated the day before go-live. Customers' opening balances come in with the customer import; supplier balances are entered as dated opening bills. Either way the ledgers by person must agree with the control accounts. Stock is loaded as an opening stock adjustment, with quantity and cost per product.

Check: the trial balance equals the old system's, line for line, and the customer, supplier and stock totals agree with their accounts.

### Step 9. Tax, documents and email

Set up the tax codes (VAT 15%, zero rated, exempt). Open **Document Designer**, add the logo and choose the layout. Open **Email Configuration** and send a test.

Check: a test invoice is emailed to a real address and looks right.

### Step 10. Security policy

If the client wants it: make two-step sign-in compulsory, and connect single sign-on with their provider (their IT department supplies the client ID and secret; paste them on the Sign-in Policy screen and verify before enforcing). Every administrator should have two-step on before you leave.

Check: a user can sign in with the company account, and an administrator signs in with a code.

### Step 11. Their industry

Production, mining, lending, rental, bureau de change or POS: follow the matching guide (for a mine, *Setting up production for a mine*). Budget half a day.

### Step 12. Backups and hosting

Confirm the nightly backup runs and the folder is on storage that is itself backed up. Download one backup. For their own server, follow HOSTING.md (secret key set, database on its own disk, backup folder, two servers if they need availability). Rehearse a restore once.

Check: you have restored a backup into a spare database and the trial balance agrees.

## Part 4. Going live

### Training (one day, two sessions)

- **Morning: the people who enter documents.** Create an invoice, a bill, a receipt, a payment. Fix a mistake (reverse, do not delete). Practise with the demo organisation, not live data.
- **Afternoon: approvers and the accountant.** The approvals inbox, the reports, month end, the year end, and how to read the trial balance.
- **Owner, 30 minutes.** The dashboard, the three reports to check each week, and who to call.

### Go-live checklist

| Done | Item |
|---|---|
| | Opening balances agree with the old system |
| | Every user can sign in; administrators have two-step on |
| | One real invoice posted, printed and emailed |
| | Backup downloaded and a restore rehearsed |
| | Old system closed for new entries on the cut-over date |
| | Client's project owner has the administrator's contact and yours |

### The first month

- **Week 1:** call every other day. Most problems are a missing permission or a wrong account.
- **Month end:** sit with the accountant for the first close: bank reconciliation, depreciation, the trial balance, the VAT return, then close the period.
- **After 30 days:** review who uses what; switch off screens nobody needs; run the Separation of duties report again.

## What not to promise

State these plainly; clients trust you more for it.

- Single sign-on has been tested against a test provider, not yet against Microsoft, Google or Okta themselves, and SAML is not offered.
- Archiving of old years is not built; every year stays in the live database.
- Dealings between group companies are not removed when consolidating.
- Production does not yet have ordered stages with their own times, or quality holds on batches.
- Close of a period does not need a second person's sign-off yet.
- It has not yet been tested on separate machines at the scale of thousands of users.
