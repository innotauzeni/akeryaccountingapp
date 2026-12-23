# TelAccount user guide

Menus and buttons only appear if your role allows them. If something described here is missing, ask your administrator.

## 1. Getting started

**Create your organisation.** On the sign-in page choose *Create a new organisation*. You get a first company, a head office branch and the **Super Admin** role.

**Sign in** with your email or username. Five wrong passwords lock the account for 15 minutes.

**Choose where you are working.** The blue button at the top right selects the company and branch. *Company-wide* (all branches) is for viewing; pick a branch to enter transactions.

**Search** anything with **Ctrl+K**. The moon button switches dark mode. The bell shows documents waiting for approval.

**Your profile** (bottom left): change your name, username and password.

### Setting up a new company, in order
1. Accounting > Chart of Accounts > *Load standard chart* (or import your own).
2. Accounting > Ledger Setup > Fiscal Periods > add the financial year.
3. Ledger Setup > Tax Codes: your VAT rates.
4. Ledger Setup > Exchange Rates, if you trade in more than one currency.
5. Customers, suppliers and products.
6. Opening balances.
7. Optional: approval rules, document numbering, email, fiscal device.

## 2. Companies, branches and users

- **Companies and branches:** Organisation menu. Each company has its own books. A company's base currency cannot be changed later.
- **Users:** Users & Security > Users > *Add*. The key button sets a new password and signs that person out everywhere.
- **Give access:** Users & Security > Branch Access > *Add*: choose the user, a branch (empty means all branches) and a role. A user can have different roles in different branches.
- **Active sessions:** see who is signed in and end a session.

## 3. Roles and permissions

Users & Security > Roles & Permissions.

1. *New role*, give it a job name such as *Cashier*, and choose whether it is for all your companies or this one only.
2. For each area press **No access**, **View only** or **Everything**; or open the area and tick single sentences such as *Approve or reject Journals*.
3. Save, then give the role to people under Branch Access.

You can only give permissions you hold yourself. The Super Admin role cannot be changed.

## 4. Audit and history

- **Audit Trail:** every change in the selected branch, or the whole company when *Company-wide* is selected. The eye button shows who, when, from which device and IP address, and the values before and after.
- **Login History** and **Page Visits:** sign-ins and screens opened.

## 5. Accounting

### Chart of accounts
Create accounts one at a time or *Import* a CSV (*Import template* shows the columns). A **heading** groups accounts and cannot be posted to. The padlock stops an account being edited; an account with a balance cannot be deactivated. The eye button opens its ledger.

### Journals
*New journal*, add lines until debits equal credits, then *Save draft*. **Post** to put it in the accounts. A posted journal cannot be edited: use **Reverse**, check the mirrored draft, and post it. If an approval rule applies you *Submit for approval* first.

### Cashbook
- **Spend Money / Receive Money:** for money that is not a supplier bill or customer invoice. Amounts include tax. Posts immediately; *Cancel* reverses it.
- **Bank Transfers:** between two bank or cash accounts in the same currency.
- Customer money goes through **Receipts**, supplier money through **Payments**.

### Bank reconciliation
1. Accounting > Cashbook Management > Bank Reconciliation.
2. Choose the account, the statement date and the closing balance on the statement.
3. Tick every entry that appears on the statement. When the difference is zero, *Complete reconciliation*.
4. Anything unticked stays for next time. Only the most recent reconciliation can be reopened.

Amounts are in the company's base currency. Statement files cannot be imported yet. Needs access to all branches.

### Periods, rates, posting accounts, numbering
- Close a period (Fiscal Periods) to stop postings into it.
- An exchange rate is one unit of the foreign currency in your base currency.
- **Posting Accounts** decide where invoices, payments and opening balances post.
- Settings > Document Numbering: write your own format for each document (needs the *Document Numbering* permission). The ones already there are only starting points. *Numbered on POST* leaves no gaps.
  - Any text, plus `{SEQ:9}` (the running number, at least 9 digits), `{YYYY}` or `{YY}`, `{MM}`, `{BRANCH}`, `{COMPANY}`.
  - Example, for `IN-100000001`, `IN-100000002`: edit *Sales invoice*, format `IN-{SEQ:9}`, restarts **NEVER**, first number `100000001`.
  - Raising the first number moves the sequence forward. It never goes back, and documents already numbered keep their numbers.
  - A sequence that restarts each year or month must show the year (and month). Leave *Branch* empty to share one sequence across branches.

## 6. Customers and sales

- **Customers:** the eye button shows the profile, what they owe and their history.
- **Import customers:** use the CSV columns from *Templates*. If one row is wrong, nothing is imported.
- **Opening balances:** pick a branch, then *Import opening balances* (columns CustomerCode, CustomerName, Balance, CurrencyCode, ExchangeRate). Positive amounts become invoices, negative ones credit notes.
- **Invoices:** *New invoice*, choose the customer and products, *Save draft*, then **Post**.
- **Credit notes:** choose the original invoice and write the reason in the notes.
- **Receipts:** choose the customer and bank account, enter how much settles each invoice (a credit note reduces the amount), then post. Exchange differences post automatically. Deposits in advance are not supported yet.
- **Customer Ageing:** what is open today by days overdue.

## 7. Procurement

Suppliers, **Supplier Bills**, **Debit Notes**, **Payments** and **Supplier Ageing** work like the sales screens. Purchase orders and goods received notes are not built yet.

## 8. Products

Product Management holds categories (and subcategories), units of measure and products. A product fills in the price, tax and account on an invoice line. Add an **HS code** if you fiscalise. Stock quantities are not tracked yet.

## 9. Fixed assets

1. Buy the asset with a supplier bill or Spend Money, using its asset account.
2. Fixed Assets > Asset Register > *Add*: cost, date, value at end of life, useful life in months, and the two depreciation accounts. Registering does not post anything.
3. Fixed Assets > Depreciation: choose a month and *Run*. All months not yet charged up to that month are posted (straight line), for the selected branch.
4. *Reverse* undoes the most recent run.

Disposal, revaluation and transfers between branches are not built yet.

## 10. Approvals

Approvals > Approval Matrix > *Add*: the document type, amount range, scope and as many steps as needed. Each step is approved by **roles** or **named users**. The highest priority rule wins; a *default* rule applies only when no other does. By default nobody approves their own document. Approvers act under **My Approvals** and are emailed if email is configured.

## 11. Fiscalisation (ZIMRA through FiscalHub)

1. At https://fiscal.daraerp.co.zw create an API token for a **test** device.
2. Fiscalisation > Fiscal Devices > *Add*: branch, device id, token. Press the test button.
3. Post an invoice, then **Fiscalise**. The fiscal number, verification link and PDF appear on the invoice.

Fiscalisation > Fiscal Receipts lists every attempt and any refusal reason. A fiscalised invoice cannot be cancelled: raise a credit note. The customer's name and TIN are sent only when the TIN has 10 digits.

## 12. Reports

Trial Balance, General Ledger, Profit and Loss, Balance Sheet and the ageing reports. They follow the company and branch you have selected, and can be exported or printed (choose *Save as PDF*).

## 13. Settings

- **General Settings:** system name, logo and colours for the organisation, company or branch.
- **Email Configuration:** your SMTP server; send a test. Gmail needs an *app password*.

## 14. System owner (platform administrator only)

- Switch into any organisation from the company button; *Back to platform* returns.
- **Organisations:** suspend or open. **All Users:** reset passwords or *Sign in as*.
- **System Errors:** every error in every organisation, with the stack trace; mark them investigating or resolved.
- **All Audit Logs:** changes across all organisations.
- **Currencies, Business Categories, Menu Setup.**

Organisations never see the owner account; their audit trail shows *System support*.

## 15. Login history and audit trail in detail

**Login history** (Audit & Logs) lists every sign-in and failed attempt with the device, IP address, location and how long it lasted.

- *Result* says how it ended: signed in now, signed out, signed out for inactivity, ended by an administrator, or ended without sign-out.
- Tick **Only unusual** to see new devices, new places and failures.
- The **eye** shows the sign-in, the place (with a map link when coordinates are known), the device, every screen opened with the active time, and the changes made.
- The red **power** button signs a device out.
- **Patterns by user** summarises each person; **Usage reports** shows devices, browsers, systems, places and screens.

A company sees the people who work in it. The system owner, in the platform organisation, sees everyone.

**Audit trail** shows each change as *field: before → after*, with the user, IP address, internet provider, location and device. Filter by event, record and date, or export.

**Location** is approximate, from the IP address, unless the user ticked *Record my location* at sign-in. Office and local addresses show as *Local / office network*. A browser cannot read a computer's name or MAC address.

**Inactivity:** users are warned and then signed out after 30 minutes without activity.

Administrator settings: `IDLE_MINUTES` (0 turns idle sign-out off); `GEOIP_ENABLED=false` stops IP addresses being sent to the location service (ipwho.is).

## 16. General settings

Settings > General Settings. First choose where the change applies: **Organisation**, **This company** or **This branch**. A branch value beats the company's, which beats the organisation's. *Reset* removes a value at the chosen level.

Changes preview immediately. Nothing is kept until you press **Save changes**; *Discard* or leaving the page puts the old look back.

| Group | What you can change |
|---|---|
| Branding | System name, logo, browser tab icon. Without your own logo, the Akery logo is used on screen (never on your customers' invoices) |
| Sign-in page | Headline, footer note, background picture (taken from the platform organisation) |
| Colours | Ready-made themes (the default is Akery navy and gold), or button, accent, menu and table header colours |
| Appearance | Gradient or solid buttons, corner radius, font, text size, table spacing |
| Layout | Menu width, rows per page, page opened after signing in |
| Printing | Letterhead details, bank details, terms and footer on printed invoices, journals and reports |
| Security | Minutes of inactivity before sign-out (0 = never) |

Printed documents use the browser's print window; choose *Save as PDF* for a file. Light or dark mode is each user's own choice (the moon button).

## 17. Creating an organisation (sign-up)

On the sign-in page choose **Create a new organisation**. The steps are:

1. **Organisation**: its name, the first company, business type and base currency.
2. **About you**: your name and email. You become the administrator.
3. **Verify** (only when the system owner has set up email): enter the 6-digit code sent to you.
4. **Secure**: choose a password (10 characters or more), check the details and create the account.

A code lasts 10 minutes and allows five tries. A new one can be asked for after a minute, up to five an hour. If the address already has an account, the email says so instead of giving a code.

## 18. Platform email (system owner)

**Platform Control > Email Providers.** Choose a provider, enter the sending address and the key from that provider, and save. Mark one as **Default sender**, then press **Send test**.

- Providers: Nhume, SendGrid, Resend, Postmark, Brevo, Mailgun, Mailjet, MailerSend, SparkPost, SMTP2GO, Zoho ZeptoMail, Elastic Email, Mailchimp Transactional, Mailtrap, Amazon SES, Gmail, Microsoft 365, Zoho Mail, any SMTP server, or a **Custom API**.
- The sending address or domain must first be verified with the provider (usually SPF and DKIM records on your domain).
- Keys are stored encrypted and never shown again. Leave a key box empty to keep the stored one.
- **Nhume**: create a key on its *API keys* page, and use a sender address you have verified there. Each email, including each bulk recipient, spends one of your Nhume transactional credits; going over your allowance is billed by Nhume as overage, so allow for that when pricing credits.
- **Custom API** is for a service not listed: enter its https address, the header that carries your key, and the JSON it expects, using `{{to}}`, `{{from}}`, `{{fromName}}`, `{{subject}}`, `{{text}}` and `{{html}}`. It does not pass a reply-to address.
- **Verify email addresses at sign-up** applies only while there is an active default provider. If that provider stops working, nobody can sign up: untick *Required* or change the default.

## 19. Selling email to organisations and bulk email

**System owner: Platform Control > Email Reselling.** Press **Manage** beside an organisation, allow bulk email, choose which provider carries it, and add credits (one credit sends one email). Record the amount charged and a payment reference; every change is kept in the history. Payment itself is collected outside the system.

**Organisation: Customer > Bulk Email** (users whose role has this menu). Send to all customers, all suppliers or typed addresses. `{name}` in the message becomes the customer's or supplier's name.

- Up to 5,000 recipients a message. Credits are taken when it is sent; anything not delivered to the provider is returned.
- "Sent" means the provider accepted the message. Bounces and opens are not tracked.
- When someone replies asking to stop, enter the address under **Unsubscribe someone**. This applies to customers and suppliers, not to typed address lists.
- Send only to people who agreed to receive your messages; providers close accounts that send spam.

## 20. Stock, purchase orders and goods received

Choose a branch at the top before entering anything: each branch holds its own stock, and *All branches* is for viewing.

### Setting up
1. Open a product, tick **Track stock** and, if you like, set a reorder level. Services cannot be stocked.
2. Enter what you already hold under **Product > Stock Adjustments**, tick *This is opening stock* and give each line a unit cost.
3. The accounts used are under **Accounting > Posting Accounts**: stock, cost of goods sold, goods received not invoiced, stock adjustments and inter-branch stock clearing.

### Buying
1. **Procurement > Purchase Orders > New order**. An order posts nothing.
2. If an approval rule for *Purchase order* applies, submit it; otherwise **Issue to supplier**.
3. When goods arrive, open the order, **Receive goods** and enter what came (part deliveries are fine). This adds the stock and records it as received but not yet invoiced.
4. **Procurement > Purchase Receipts > Create invoice** makes a draft purchase invoice. Correct it to match the supplier's invoice and post it. A price different from the order is posted to *Stock adjustments and price differences*.
5. A part-received order can be closed when nothing more is coming.

Goods that arrive without an order can be entered with **Purchase Receipts > New purchase receipt**, unless your approval rules require an order for that amount. You can also enter a purchase invoice on its own: stocked products on it are added to stock when it is posted. Do not do this for goods you already received against an order, or they are counted twice.

### Selling
Posting an invoice takes stocked products out at their average cost and posts the cost of sale. A credit note puts them back. A debit note returns goods to the supplier.

### Rules
- Stock cannot go below zero. An invoice for more than the branch holds is refused.
- Cost is the weighted average at the moment of posting, so a back-dated document uses today's average.
- A receipt or bill cannot be cancelled once its stock has been sold; use a debit note or an adjustment.
- **Transfers** between branches are covered in section 23.
- **Stock on Hand** lists quantity, average cost and value, with each product's movement history.

## 21. Quotations, sales orders and delivery notes

All under **Sales**, with a branch selected.

1. **Quotations**: enter the items, prices and any discount, then **Mark as sent**. When the customer agrees, **Accepted: make a sales order**; otherwise mark it *Declined*.
2. **Sales Orders**: check the draft and **Confirm order**. If an approval rule for *Sales order* applies, submit it first. An order can also be entered without a quotation.
3. **Deliver goods** from the order, all at once or in parts. This makes a delivery note, takes stocked goods out of stock and posts their cost.
4. **Delivery Notes > Create invoice** makes a draft invoice for what was delivered. Post it as usual, and fiscalise it if you use FiscalHub. It does not take the stock out a second time.

- Quotations and orders post nothing and do not reserve stock.
- Cost of sale is posted on the delivery date and the sale on the invoice date, so invoice in the same month where you can.
- A delivery with an invoice cannot be cancelled until the invoice is deleted or cancelled.
- An invoice entered directly, without a delivery note, takes the stock out when posted. Do not do both for the same goods.

## 22. Printing documents

Quotations, sales orders and purchase orders have a **Print** button when opened. Delivery notes and purchase receipts have a printer icon on each row. In the print window choose *Save as PDF* for a file to email. The heading, logo and footer come from **General Settings > Printing**.

## 23. Transfers

| Transfer | Where | Steps |
|---|---|---|
| Stock between branches | Product > Stock Transfers | Send, then the other branch receives |
| Money between branches | Accounting > Branch Money Transfers | Send, then the other branch receives |
| Internal: between your own bank and cash accounts | Accounting > Bank Transfers | One step |

**Sending (outgoing).** Choose your branch at the top, **New transfer**, pick the other branch and what to send. It leaves your branch at once and shows as *In transit*.

**Receiving (incoming).** Switch to the receiving branch, open the **Incoming** tab and press **Receive**. For stock, enter what actually arrived; anything short is written off. For money, choose the account it arrived in. Roles need the *Receive* permission.

**Cancelling.** While in transit the sender can cancel, or the receiver refuse; it goes back to the sender. Once received it cannot be cancelled: send it back with a new transfer.

**What is posted**

| Moment | Sending branch | Receiving branch |
|---|---|---|
| Send | Debit inter-branch clearing, credit stock or bank | |
| Receive | | Debit stock or bank (and stock adjustments for any shortage), credit clearing |

Across all branches the clearing accounts show only what is still in transit. The accounts are set under Accounting > Posting Accounts. Money received uses the exchange rate it was sent at.

**Reports & Analytics > Transfer Report** lists all three kinds for a period, with value moved, value still in transit and journal numbers, and can be printed or downloaded. The eye button shows each ledger entry.

## 24. Cost centres

A cost centre is a department, project or activity you want a separate profit and loss for.

1. **Accounting > Ledger Setup > Cost Centres**: add a code and name. Once one exists, a *Cost centre* column appears on journals, invoices, credit notes, bills (purchase invoices), debit notes, and spend and receive money.
2. Choose a centre on each line that belongs to one. It is optional.
3. **Reports & Analytics > Cost Centre Report**: income, expenses and profit per centre for a period; click a centre for its accounts. It can be printed or downloaded.

- Amounts with no centre appear as *Not allocated*, so the total agrees with profit and loss.
- Stock sold on an invoice carries the line's centre to cost of sales.
- Cost of sales posted by a **delivery note**, purchase receipts not yet invoiced, journals you leave untagged, depreciation and exchange differences are *Not allocated*.
- An invoice or bill made from a delivery note or purchase receipt starts without centres: choose them on the draft before posting.
- Make a centre inactive to stop using it; its history stays in reports.

## 25. Bank accounts

**Accounting > Cashbook Management > Bank Accounts** is the list of your banks, cash boxes and mobile wallets.

1. **Add** one: type (bank, cash or mobile), name, account name and number, currency.
2. Leave *Ledger account* empty and one is created for it in the chart (1111, 1112 …). Or choose an asset account used for this bank only, to keep its history.
3. Optionally limit it to one branch, and tick *Print these details on invoices*.

- Once the register has an entry, receipts, payments, spend and receive money, transfers and bank reconciliation offer **only registered accounts**. Register all of them, including petty cash.
- *Balance* is in the account's own currency; *Balance (base)* is what the ledger carries it at. If other-currency amounts were posted to the same ledger account, only the base figure includes them.
- The ledger account and currency cannot be changed. To replace an account, make it inactive and add another. Reconcile it first: inactive accounts are not offered.
- Invoices print the marked accounts in the invoice's currency (all marked ones if none matches), instead of the bank details text in General Settings.

## 26. Company loans

**Accounting > Company Loans**, with a branch selected. For money your business itself borrows, and simple loans such as to staff. To run a lending business use Loan Management (section 27).

1. **New loan**: lender or borrower, amount, yearly interest, number of monthly repayments and dates. **Work out repayments** shows the payment and total interest before saving.
   - *Reducing balance*: equal payments, interest on what is still owed. *Flat*: interest on the original amount every month.
2. Open it and press **Receive money** (or **Pay out**) and choose the bank account. For a loan that already existed, tick that box instead: enter the loan with the amount still owed and the repayments left, and no money moves.
3. **Record repayment** pays the next instalment. Change the interest if the lender charged something else.
4. **Pay off in full** settles the rest at once; enter whatever interest was agreed.

**Posted:** borrowing debits the bank and credits *Loans you owe*; each repayment reduces it and charges interest expense. Lending is the mirror image, with interest income. The accounts are under Posting Accounts.

- Repayments are monthly, and a whole instalment at a time. There are no penalties or part payments.
- Interest is recorded when paid, not accrued month by month.
- In a foreign currency, the difference between the starting rate and the rate on each repayment posts as an exchange gain or loss.
- To correct a mistake, **Reverse last repayment**; a loan with no repayments can be cancelled.

## 27. Loan management

For lending to clients. Choose a branch first.

### Set up (once)
1. **Loan Management > Loan Products > Add**: currency, smallest and largest loan, processing fee, interest, repayment frequency and penalty. These are the defaults on new applications.
2. **Working Days & Holidays**: say whether weekends are working days and add public holidays.
3. Check the accounts under Accounting > Posting Accounts (portfolio, interest, fees, penalties), and register your bank accounts.

### Client onboarding
**New loan client** records identity. Then upload KYC documents (PDF, JPG or PNG, up to 5 MB), add guarantors and collateral, and **Approve client**. Only approved clients can borrow, and a national ID is needed to approve. Changing the name or ID sends the client back to *Pending*. Loan clients are separate from trade customers.

### Application to payout
1. **Applications > New application**: choose the client and product, enter the amount, adjust terms if needed. The schedule appears as you type.
2. **Approve** or **Reject**. If an approval matrix rule for *Loan application* covers the amount, **Submit for approval** instead.
3. **Disburse**: choose the **payment method** (cash, EcoCash, bank transfer or any method set up under *Payment Methods*), the date, an optional reference such as the transaction code, and who it was paid to. The method fills in its usual bank or cash account, which you can change. The processing fee is taken from the money paid out. The loan page shows *Paid out by* and the receipt shows how it was paid.

### Interest, due dates and penalties
- *Flat*: interest on the original amount for the whole term, shared evenly. *Reducing balance*: equal payments with interest on what is still owed.
- A due date on a non-working day or holiday moves to the next working day.
- Penalties start on the first working day after the grace days, and are charged once, every working day, weekly or monthly, on the base you chose.

### Repayments
**Record repayment** settles the oldest instalment first: penalty, then interest, then principal. Part payments and payments ahead are accepted, up to what is owed. Enter repayments in date order. Each gets a printable receipt. Choose the **payment method** the client paid with, such as cash or EcoCash; it is shown in the repayment list and on the receipt.
**Settle early** takes the principal, interest already due and penalties, and forgives interest not yet due.
**Reverse latest repayment** restores the schedule exactly. A payout with no repayments can be cancelled.

### Portfolio & arrears
Running loans with principal owed, arrears by age and **PAR 30** (share of principal on loans over 30 days late), per currency.

### Not covered
Interest and penalties are recorded as income when received, not accrued. There is no penalty waiver, rescheduling, top-up or write-off, no credit scoring, and no SMS or email reminders.

## 28. Bureau de change

Dealing in foreign currency against your base currency. Choose a branch first.

### Set up (once per branch)
1. Under **Bank Accounts**, register a *Cash* account for each currency you will hold, including your base currency.
2. **Bureau de Change > Tills & Cash-up > Add till** for each. A foreign till must start empty.
3. **Move float** to put money in. For foreign money, enter what each unit cost.
4. **Rate Board**: optionally set the amount from which customer name and ID are required.

### Each day
1. **Rate Board**: set today's buying and selling rate for each currency, quoted either way round (for example ZAR 18.50 to USD 1). Dealing is refused on yesterday's rate, and rates that would lose money are refused.
2. **Dealing Desk**: choose *We buy* or *We sell*, the currency and amount, any commission and the customer details. The screen shows what to pay or collect. Print the receipt.
3. A mistake can be **reversed** the same day, unless the money bought has already been sold.
4. **Cash-up**: count each till and record it. Shortages and surpluses post to *Till differences*.

**Dealing Report** shows amounts bought and sold, exchange profit, commission, and the foreign money held with its cost and value at today's buying rate.

- Foreign money is held at weighted average cost, so profit on a sale is what the customer paid less what that money cost.
- Deals are against the base currency only, dated today. Cashiers cannot override the board rate.
- The system does not file regulatory returns or screen customers against sanctions lists. Confirm your licence's record-keeping rules.

## 29. Rentals

Tenants are your **customers**: add them there first. Choose a branch.

1. **Rental Management > Properties & Units**: add each property and its units with their asking rent.
2. **Let it** on a vacant unit (or **Leases > New lease**): tenant, dates, rent, whether billed monthly, quarterly or yearly, yearly increase, deposit and tax.
3. Open the lease to **Receive** the deposit. Later you can **Refund** it, or **Keep** part for damage or arrears.
4. **Rent Billing**: lists every rent period that has started and has no invoice. Tick and **Create invoices**.
5. Take rent through **Receipts** as for any invoice. Fiscalise the invoices if required.
6. **Rent Roll** shows rent per month, deposits held and who owes what.

- A deposit is a liability until refunded; the part you keep becomes rental income. Keeping it does not settle an invoice: to apply a deposit to unpaid rent, refund it and record the receipt.
- Rent rises by the percentage on each anniversary of the start date.
- A period is billed whole: there is no part-month charge when a lease starts or ends mid-period. Enter a one-off invoice if you need one.
- Cancel or delete a rent invoice and its period can be billed again.
- Billing is run by you; it does not happen automatically.

### Running rentals for landlords and larger portfolios

These come after the basics above and each has its own menu entry under **Rental Management**. Roles that already worked with rentals are given matching rights when the system is updated; others can be given them under **Roles**.

**Charged with the rent.** Open a lease and, under *Charged with the rent*, add the service charge, refuse, security or any other regular amount. **Save charges**. Every rent invoice from then on carries each as its own line, and Rent Billing shows rent plus charges. **Extend lease** gives a new end date and, if you like, a new rent for the periods not yet billed. The bell warns of leases ending within 60 days.

**Property owners and statements.** If you manage property for other people, add them under **Property Owners** with the *management fee %* you keep, then choose the owner on each property (the *Owner* box under the property name). **Owner Statements** (choose the owner and dates) shows, for each currency, the rent actually collected without VAT, your fee, repairs that are charged to the owner, and the amount to send the landlord, with each property's invoiced, collected and owing amounts. **Record payout** saves what you paid; a period that overlaps an earlier payout is refused, so nothing is paid twice. The statement can be printed. Only money received counts: unpaid rent is shown as *owing* and is not in the amount to send.

**Maintenance requests.** Log a repair with the property, unit, priority (low to urgent) and who reported it. Move it through *Open, Assigned, In progress, Done*. Record the contractor, date, cost and **who pays**: the owner (shown on their statement), the tenant, or you. Tick *Raise a draft invoice to the tenant* to bill a tenant: it creates a draft sales invoice for the lease's tenant that you review and post. The bell warns of urgent and high priority repairs still open.

**Meters and utilities.** Under **Meters**, add a meter (the kinds come from **Rental Lists**: water, electricity, gas, or your own) to a unit with its *rate per unit* and opening reading. Under **Meter Readings**, enter each reading; it must not be lower than the last one. The amount is units used times the rate. **Bill unbilled readings** raises one draft invoice for each tenant and currency, with a line for each reading, posted to *Utilities recharged to tenants*. The latest reading can be deleted until it is billed. A reading on a unit with no lease on that date cannot be billed.

**Tenant statement.** In a lease, **Print statement** lists what was invoiced and paid. The **Rental Reports** screen has three views: *Occupancy* (units let and vacant and the rent lost to vacancy), *Arrears* (who owes, how late, in 30, 60 and over 60 day bands) and *Property performance* (billed, collected, repairs and what is owing, for a period you choose).

- A management fee is worked out on rent collected without VAT; VAT is shown separately and is never part of your fee or the landlord's money.
- An owner payout is a record, not a bank payment: pay the landlord from **Payments** or the bank and enter the reference.

## 30. Investments

**Accounting > Investments**, with a branch selected, for fixed deposits, treasury bills, money market funds and shares.

- **New investment** posts the money moving at once. For one you already held, tick the box so no money moves.
- Open it to record: *Income received*; *Income added to it*; *Withdraw or sell* (enter the money received and, if different, how much of the investment it takes out, and the difference is a gain or loss); or *New market value*.
- The latest entry can be reversed. The placement itself cannot: withdraw it instead.
- Expected interest is simple interest to maturity, for information only. Interest is not accrued.

## 31. Financial reports and printing

- **Trial Balance**: opening, movement and closing, each in debit and credit columns, grouped by account type, with a balance check. Click an account to open its ledger.
- **General Ledger**: every account with its entries and running balance (*Dr* or *Cr*), or one account from the list.
- **Profit and Loss** and **Balance Sheet** show the period or date; the balance sheet confirms that assets equal liabilities and equity.
- **Print / PDF** opens the print window; choose *Save as PDF*. A4 portrait suits most reports; choose landscape for wide ones.

**Company heading.** Fill in address, phone, email, website, TIN and VAT number under **Organisation > Companies**. They print on every report and document, with the branch when one is selected. The logo is set in General Settings.

Invoices, credit notes, purchase invoices and debit notes print as finished documents with both parties' details, tax, balance due, and on invoices your bank details and terms. For a fiscalised invoice use **Fiscal PDF** for the version with the ZIMRA QR code.

## 32. Payroll

### Set up, and check the figures
1. **Payroll > Tax Tables & Pay Items > Start from published USD** (or ZWG). The PAYE bands and 3% AIDS levy are copied from ZIMRA's 2025 tables. **NSSA (4.5% each, USD ceiling 700) and ZIMDEF (1%) did not come from an official page: check them**, and enter the current ZWG NSSA ceiling if you pay in ZWG.
2. Correct anything that has changed, tick that you have checked, and save. No pay run is possible on an unconfirmed table. Saving again without the tick un-confirms it.
3. Add allowances and deductions as pay items, saying whether each allowance is taxed and whether NSSA applies to it.
4. **Employees**: salary, currency, bank details, monthly allowances and deductions, any monthly tax credit, cost centre.

### Each month
1. Choose a branch. **Pay Runs > Work out pay** for the month and currency.
2. **Adjust** a payslip for one-off items such as overtime; entering 0 removes an item.
3. **Post** (or submit, if an approval rule for *Pay run* applies). Then **Pay salaries** from a bank account.
4. Print payslips, and download the **bank and tax schedule**.

**Calculation:** NSSA on pensionable pay up to the ceiling; taxable pay is taxable earnings less the employee's NSSA; PAYE from the bands less the tax credit; AIDS levy on the PAYE. ZIMDEF and the employer's NSSA are company costs.

**Posted:** salaries and employer contributions to expense (by cost centre); net pay, PAYE, NSSA, ZIMDEF and deductions as amounts you owe. Pay ZIMRA, NSSA and ZIMDEF with Spend Money against those accounts.

### Not handled
- One currency per employee. ZIMRA requires split USD and ZWG salaries to be taxed on the USD table and apportioned.
- No automatic bonus exemption, medical credit, benefits-in-kind valuation, leave, pro-rating of part months or annual (cumulative) tax method.
- No ZIMRA or NSSA return files: use the schedule to complete them.
- Only users with payroll permissions see salaries, but payroll totals appear in the ledger like any posting.

## 33. Webhooks, system keys, payment methods and notifications

### Webhooks (Settings > Webhooks)
Tell another system when something happens: an invoice posted, a receipt recorded, a customer changed and so on.
1. Give a name and an **https** address, choose events, save, and **copy the signing secret** (shown once).
2. **Send test**, then look under *Recent messages*.

Your system receives JSON: `{id, event, occurredAt, companyId, branchId, recordId}`, with headers `X-Akery-Event`, `X-Akery-Delivery` and `X-Akery-Signature` (`sha256=` HMAC-SHA256 of the body using the secret). Check the signature, answer with a 2xx status, then read details through the API. Failures are retried after 1, 5, 30 and 120 minutes. A message can arrive more than once: use `id` to ignore repeats. No amounts or personal details are sent.

### System keys (Settings > System Keys)
A key lets a program use the API for one company. Choose *Read only* or *Read and write*, and how long it lasts. **Copy it when shown.** Send `Authorization: Bearer ak_…`, and `X-Branch-Id` to create things. A key never exceeds its creator's own permissions, cannot reach users, roles, settings, logs or sign-in, and stops if that person is deactivated. Revoke it at once if it leaks.

### Payment methods (Settings > Payment Methods)
List how you pay and get paid (cash, transfer, EcoCash, swipe) with the usual account. Receipts and payments then offer the method, which fills in the account and is kept on the record.

### Notifications
The bell lists what needs attention: approvals waiting, overdue customer invoices, supplier invoices due, low stock, loans in arrears, maturing investments, late purchase orders and failed webhooks. It reflects the current position; there is nothing to mark as read, and nothing is emailed.

### Compulsory cost centres
**General Settings > Accounting > Require a cost centre on income and expense lines.** It applies to journals, invoices, bills and cash entries, not to entries the system raises itself.

## 34. Forgotten passwords and sign-in protection

**Forgot password?** on the sign-in page emails a 6-digit code (15 minutes, five tries). Choosing a new password lifts any lock and signs the account out everywhere. It works once the system owner has set a default email provider (section 18); until then an administrator sets passwords under **Users**. The system owner's account is never reset by email.

**Protection**
- Five wrong passwords lock that account for 15 minutes.
- One computer with 30 failed sign-ins in 15 minutes is paused, whichever accounts it tried.
- One computer can create 5 organisations an hour.

Administrators can change these with `FAILED_LOGINS_PER_15_MIN` and `SIGNUPS_PER_HOUR`. An office sharing one internet address shares one allowance. **Behind a web proxy, set `SERVER_FORWARD_HEADERS_STRATEGY=native`**, or every visitor appears to be the proxy and they all share one limit.

## 35. Company and branch details

**Organisation → Companies**, then the eye icon, opens a company's profile: contacts, legal numbers, logo and branches. **Edit company** changes the company you are working in; for another one, press **Work in this company** first. The base currency is fixed once the company exists.

| Detail | Where it shows |
|---|---|
| Trading as | Heading of printed documents, with the registered name underneath |
| Phone, email, address, website | Printed heading |
| TIN, VAT, BP number | Printed heading |
| Logo | Sidebar and printed documents. Uploading needs permission to edit General Settings |
| Tax clearance expiry | Marked **Expired** on the profile once past |

**Branches** have their own trading name, location, two phones and two emails. When you work in a branch, its trading name, phone and email print instead of the company's. Only one branch is the head office: ticking it on another moves it.

## 36. Trial balance, Excel and PDF

**Reports & Analytics → Trial Balance.** Click an account to see the entries behind its balance, click a journal number to open the journal, or **Open in general ledger**. Click a group heading to fold it, or **Totals only**. The search box finds an account by code or name.

Trial balance, general ledger, profit and loss, balance sheet and ageing each have **Excel** and **PDF** buttons (with the report's export permission). In Excel the totals, closing and running balances are formulas, so changing a figure carries through.

**Balance sheet** shows assets beside liabilities and equity, each compared with the end of the previous year. Click an account to see its entries. Negative amounts are in brackets.

## 37. Bank statements

**Accounting → Bank Reconciliation → Import bank statement.**

1. Choose the bank account and **Import statement**. CSV, OFX, QFX, QIF and MT940 are accepted; save an Excel statement as CSV first.
2. Check the preview. For CSV, correct what each column means if needed. Dates are read day first unless you tick month first.
3. Lines with exactly one possible entry (same amount, within 7 days, or quoting its number or reference) match by themselves.
4. For the rest: **Match** to one or more entries that add up to the amount; **Record** to enter money not yet in the books (bank charges, interest); or **Ignore**. Record needs a branch selected, and remembers the account for similar lines. For customer and supplier money use Receipts and Payments, then match.
5. Open **Reconciliation**: matched entries are already ticked. Enter the statement's closing balance and complete.

Importing the same period again adds nothing.

### Automatic feed from a bank or another system
Create a system key (Settings → System keys), not read-only, and send:

```
POST /api/bank-statements
Authorization: Bearer ak_…
{"accountId": 12, "lines": [{"date": "2026-03-05", "description": "ZIPIT J MOYO", "reference": "FT123", "amount": 150.00}]}
```

Money in is positive, in the bank account's currency. `accountId` is the account's ledger account.

## 38. Proforma invoices

**Sales → Proforma Invoices** (beside quotations). A proforma asks for payment or approval before goods are supplied. It posts nothing and is not a tax invoice. **Mark as sent**, then **Accepted: make a sales order** when the customer agrees. Its number format is set under document numbering.

## 39. Document designer

**Settings → Document Designer.** One designer for invoices, proformas, quotations, orders, delivery and transfer notes, purchase documents, receipts, payslips, loan schedules and rent statements.

Start from **Classic**, **Fiscal rose**, **Modern band**, **Minimal** or **Till receipt**. The canvas works in millimetres.

| To | Do this |
|---|---|
| Add | Pick from **Add to the page**: text, a single invoice value, logo, picture, box or circle, line, company, customer, dates, items table, totals, notes, bank details, signature, ZIMRA QR, fiscal details, footer |
| Logo and pictures | Select it, then **Upload logo** (or picture). A crop window opens: drag to trim, **Turn** to rotate. **Crop / turn** changes it later. Drag the corners to resize; choose how it fills the box. An uploaded logo applies to this design only, unless you press **Make this the company logo** |
| Move or resize | Drag it, or drag a handle; or type X, Y, Width, Height. Arrow keys nudge (Shift moves 10 mm) |
| Arrange | **Front**, **Back**, **Centre**, **Full width**; the **Layers** list picks things that are underneath |
| Protect, copy, remove | Lock, duplicate (Ctrl+D), delete |
| Style | Font, size, colour, bold, italic, underline, capitals, alignment, spacing, fill, gradient, border, corners, opacity |
| Go back | Undo and redo (Ctrl+Z, Ctrl+Y) |
| Check | **Preview** hides the grid and handles |

In text boxes, `{company} {address} {phone} {email} {tin} {vat} {number} {total} {party}` are filled in when printing; a label such as "TIN: {tin}" is left out when there is no value.

Choose **Used for** (one type, or **All documents**), tick **Default**, and **Save**. A document prints with the default for its type, otherwise the default for all, otherwise Classic.

Leave **All companies** ticked (shown as **Every organisation** to the system owner in the platform company) so the design also prints in companies that have no default of their own. A company's own default always wins. The items table grows with its lines and everything below it moves down. Anything essential that a design has no place for (title, number, customer, dates, lines, totals, notes, bank details, fiscal QR) prints at the end.

**Fiscal tax invoice.** An invoice is titled **Fiscal tax invoice** (and a credit note **Fiscal credit note**) once ZIMRA has accepted it through FiscalHub. Until then it prints as **Tax invoice** for a VAT-registered company, so an unfiscalised document never claims to be fiscal. The invoice prints in your own design: the QR code is drawn from the address FiscalHub returns, with the receipt number, fiscal day, device ID and verification code. If a sale is queued without a QR yet, opening the invoice again fetches it.

**Moving designs.** **Export** saves a file that **Import a design** opens in any company.

**AI designer.** Describe what you want, or **Copy from an invoice** (PDF, picture, HTML, XML or RDL from another system). The result is a starting point: check it, change it, then save. It copies the arrangement and colours, not an exact pixel copy, and does not bring across logos (upload yours on the company page). What you attach is sent to Anthropic, so use a sample with no sensitive figures if that matters. Each organisation can generate 20 designs an hour.

*System owner:* set the Claude API key at the bottom of the Document Designer page. It is stored encrypted, and usage is billed to that key.

## 40. Customer debit notes

**Sales → Customer Debit Notes.** Use one when an invoice charged too little (a wrong price, an extra fee). It adds to what the customer owes, to sales and to VAT, and is paid through Receipts like an invoice. It does not move stock: sell extra goods on a new invoice.

To fiscalise it, choose the **original invoice** (already fiscalised) and write the reason in the notes; it goes to ZIMRA as a debit note and prints as **Fiscal debit note**. The **Debit Notes** under purchases are a different thing: those are raised on suppliers and are not sent to ZIMRA.

## 41. Budgets

**Accounting → Budgets → New budget.** A budget covers twelve months from the month you choose, for the whole company or one branch or cost centre, in base currency. Income and expenses are both typed as positive figures.

- Add accounts one at a time. **÷12** spreads a yearly figure; **→** copies the first month across.
- **Copy actuals** fills the grid from the year before, raised or lowered by a percentage.
- **Approve** fixes it; **Reopen** to change it.

**Reports & Analytics → Budget vs Actual** compares any run of months (year to date to begin with). Green is in your favour. Click an account to see its entries. Excel and PDF are available.

A budget does not stop anyone posting more than it allows; it reports the difference.

## 42. Point of sale

**Set up** (once): **Sales → Tills & Cash-up (POS)**. Add a till with its cash account and say whether product prices include tax. Add EcoCash, swipe and the like under **Settings → Payment Methods**, each with an account.

**Selling** (**Sales → Point of Sale**, with a branch selected)
1. Choose the till and enter the cash already in the drawer.
2. Scan a barcode, or type a name or code and press Enter, or click the product.
3. Enter what was received, split across methods if needed. Change is given from cash only.
4. **Complete sale**. The slip appears. The sale goes to ZIMRA first when the branch has an active fiscal device with **Fiscalise point of sale sales** ticked (**Fiscalisation → Fiscal Devices**); otherwise the till works without fiscalising, and the top of the screen says which. If ZIMRA cannot be reached the sale still stands, the slip says **Not yet fiscalised**, and you send it later from **Sales & cash-up**.

Each sale is a posted invoice with its receipt, so stock, VAT and the books update at once. Anyone may sell at the product's price; changing a price or giving a discount needs the Point of Sale **Edit** permission, and **Void** needs **Reverse**. A fiscalised sale cannot be voided: raise a credit note.

**Cash-up:** **Sales & cash-up** shows what the drawer should hold. Enter what you counted; any shortage or excess is posted and the till closes.

**Other currencies (USD and ZWG).** On the till, choose a cash account for each further currency it takes, and keep an exchange rate under **Exchange rates**. Buttons then appear on the selling screen: prices are converted at the latest rate, and the whole sale, its payments and its change are in that currency. Each currency has its own float and is counted on its own at cash-up. One sale cannot be paid partly in each. A payment method is offered only in the currencies its account takes.

**Parked sales.** A customer goes to fetch something: press **Park** (F8), name the sale, and serve the next person. **Parked** lists them; **Recall** puts one back on the screen. Parked sales stay on the server, so another cashier on the same till can recall them.

**Returns and refunds.** **Returns** finds the sale by its slip number (or lists the latest sales, from any shift). Choose how many of each item are coming back, say **why**, and choose how to pay the customer: cash from the drawer, or a payment method such as EcoCash. The system:
- posts a **credit note** for exactly those goods, so tax is reversed and stock goes back on the shelf;
- pays the customer back, and takes cash refunds off what the drawer should hold, so the cash-up still balances;
- refuses more than was sold, or the same goods twice.
A sale that has a return cannot be voided. If the sale was fiscalised, the message reminds you to raise a fiscal credit note with ZIMRA too. Returning needs the right **Reverse** on Point of Sale.

**Void.** Voiding asks for a **reason**, which is kept and shown on the shift report.

**Cash in and out.** **Cash in/out** records money that is not a sale: **paid out** of the drawer for an expense (you choose the account, for example fuel), **moved to the safe or bank**, or **added** to the drawer (a change float). Each needs a reason, posts to the books at once, and changes what the drawer should hold. You cannot take out more than the drawer holds.

**X and Z reports.** In **Sales & cash-up**, **Print X report** prints the shift so far: sales by currency, tax, discounts, what was taken by each method, voids and returns with their reasons, cash paid out, and each drawer's expected cash. Once the till is cashed up, the same report is the **Z report** and also shows what was counted and the difference.

**When the connection drops.** The till keeps selling. The product list from the last load is used, each sale is saved on the computer with its own reference, and a yellow bar shows how many are waiting. They are sent by themselves when the connection returns (or press **Send now**). Sending twice cannot sell twice. If the server refuses a waiting sale (for example the price was changed), it stays in the bar with the reason and you can **Discard** it. Do not close the till or clear the browser's data while sales are waiting.

**Keyboard.** F2 goes to the search box, F8 parks the sale, F9 completes it.

To change the slip's look, design a **Till receipt (point of sale)** document in the Document Designer.

## 43. Changing a tax rate

**Accounting → Ledger Setup → Tax Codes**, edit the code and type the new rate. If it has been used, the old rate is kept as a switched-off code (for example `STD-15`) so past invoices do not change, and your products, leases and unfinished orders move to the new rate. Do this on the day the rate takes effect.

Leave the two tax account boxes empty unless your accountant wants this code kept apart. They cannot be cash or bank accounts.

## 44. Warehouses

**Product → Warehouses** (with a branch selected). Add warehouses or store rooms, then **Move goods** between them, with a bin or shelf if you like. The branch's quantity and value do not change and nothing is posted. Invoices, bills, goods received, deliveries and each till can name a warehouse (**Goods from**, **Receive into**, **Sells from**); left empty they use the **main store**, which is whatever is not recorded in a warehouse. Adjustments, branch transfers and production use the main store.

## 45. CRM

CRM keeps track of the people who might buy, the deals you are working on, and the follow-ups that keep them moving. It works in the company you have selected, and nothing in it posts to the books. Open **CRM** in the menu: **Overview**, **Pipeline**, **Leads**, **Follow-ups** and **AI Assistant**.

### Leads

A lead is someone who might become a customer: add one with **+ New lead**, load many with **Import from file**, or paste a message and let the AI pick out the details (see *AI assistant* below).

- **Score.** Every lead gets a score out of 100 and a label: **Hot** (70 or more), **Warm** (40 to 69) or **Cold**. It is worked out from plain rules, not guessed: a known email, phone and contact person; where it came from (a referral counts most); how far it has got (contacted, qualified); whether someone has spoken to it lately; an open deal (worth more if it is 1,000 or above); and a minus for a follow-up that is overdue or a lead nobody has followed up. **Hold the mouse over the score** to see each reason. The list is sorted with the best leads first. Use the search box and the filter (Hot, Warm, Cold, Now customers, Lost) to narrow it.
- **Duplicates.** When you type a name, phone or email in the new-lead form, a yellow box warns you if you already have that person as a lead or a customer. Phones match even when written differently (`0771234567` and `+263 77 123 4567`).
- **Import from file.** Choose a CSV with the headings `name, contact, phone, email, source, notes` (**Download a template** gives you one). Only the name is needed. People you already have, rows with no name, and bad email addresses are skipped, and the page tells you which and why. Up to 1,000 rows at a time.
- **Big lists.** The list shows 50 leads a page; use **Previous** and **Next**, the search box, the filter and the order (**Best first**, **Newest first**, **By name**). The search, the filter and the order are done by the server, so a company with tens of thousands of leads is as quick as one with a hundred. Scores are kept on each lead and refreshed whenever something changes about it and every night.
- **Owner.** Each lead belongs to the person who added it. Someone allowed to edit leads can give it to a colleague from the **Owner** box.
- **Make customer** adds them to your customers and moves their deals and follow-ups with them. Their name then opens a customer view showing what they have been invoiced, what they owe you, and their open deals.
- **Open a lead** by clicking its name. **History** shows everything that has happened (notes, follow-ups, deal changes) newest first, with a box to **add a note**: what was said, what was agreed. The **AI assistant** tab is described below.
- **Email** a lead from the list (needs **Settings → Email Configuration**); it is noted on the follow-ups.

### Pipeline

Each deal is a card in a column: **Prospect, Proposal, Negotiation, Won, Lost**. Drag a card, or pick its stage in the box on the card.

- **Lost** asks **why**. The reasons appear on the Overview, so you can see what to fix (price, timing, a competitor).
- **Next step** is one line on the card: the next thing that must happen. Set it when you add the deal and keep it current.
- **Late** (red) means the expected close date has passed. **Quiet** (amber) means nobody has added a note, finished a follow-up or moved the deal for 14 days or more. Both appear on the Overview too.
- **Make quotation** (for a deal whose customer is known; make the lead a customer first) creates a quotation from the deal's value and links it to the card. Open **Quotations** to add the items and send it.
- Click a deal's name to open its history and add notes. The **Owner** box gives the deal to a colleague.
- A closed deal (Won or Lost) keeps its history; moving a Lost deal back reopens it and clears the reason.
- The board shows every open deal and the deals closed in the last 90 days, so it stays usable as deals build up. Older closed deals still count in the Overview.

### Follow-ups

Calls, meetings, visits, emails and tasks, with overdue ones in red. Tick **Done** and write how it went. **Calendar:** download your follow-ups as a file, or get a private address to subscribe to from Google Calendar, Outlook or a phone. It only works if that program can reach this server. It is one way: changes made in the calendar do not come back.

### Overview

One page that answers "how are sales going?":

- **In the pipeline** (open deals and their value) and **Likely to close** (each deal's value times its chance).
- **Won in the last 90 days**, the **win rate** (won out of all decided), the **average deal** and how many days a win usually takes.
- **Follow-ups:** overdue, due today and due this week.
- **This month's target** against what has been won, for the company and each person (see *Targets*). If you can see only your own or your team's work, a line at the top says so and every figure covers only that.
- **Pipeline by stage**, and **what should close by month**, including deals already late and deals with no date.
- **Deals that need a push:** open deals that are late or have gone quiet, the biggest first, each with the reason. Click one to open it.
- **Leads:** how many are hot, warm and cold, how they are spread, the percentage that became customers, and the five to **call first**.
- **Where leads come from:** each source with its number of leads and the share that became customers.
- **Why deals are lost**, and **People:** each salesperson's open deals, wins this year, follow-ups finished in 30 days and overdue ones.

### Items, discounts and approval

Open a deal and choose **Items and discount**. Find a product by name or code to add it (its price comes with it) or add a free line, then set the quantity, price and discount for each line. **The deal's value becomes the total of its lines.** **Make quotation** then puts those lines on the quotation, with their discounts.

A company can set a **largest discount a salesperson may give** (**Teams and Targets → Company rules**). A deal with a line discounted above it is marked **Discount waiting for approval**, and cannot be quoted or won until a manager approves it:

- Managers are people whose role has **Approve** under CRM → Pipeline (administrators have it). They see **Discounts waiting for your approval** at the top of the Pipeline and in the bell. **Approve**, or **Refuse** with a reason the salesperson will read.
- **Nobody approves their own deal**, so the discount is always seen by a second person. Every decision is noted on the deal and in the audit log.
- Changing the items asks again if the discount is still above the limit, because the approval was for what was there before.
- With no limit set, nothing needs approval.

### Leads that arrive by themselves: lead forms

**Teams and Targets → Lead forms → Make the form.** Give it a name (for you), the **source** to put on the leads it makes, and who gets them: you, one person, or **a team in turn** (each new lead goes to the next person, then the next, round and round). You are shown a secret address and the **HTML for a form** to paste into your website. The secret is shown once; **New secret** replaces it (the old one stops working, so paste the new code into your site).

When a visitor sends the form, a lead appears with its source and their message, and a follow-up to call them is due today for whoever got it. If they are already a lead (by phone or email) or a customer, no second record is made; their message is noted on the existing one. A hidden field in the form code stops most spam robots; and each computer, and each form, is limited in how fast it can send. **Switch off** stops a form without deleting it. A **thank-you page** (optional) is where the visitor is sent after sending. Anything that can post to the address works: a website, a landing page, a form builder, a script.

### Replies from customers

**Teams and Targets → Replies from customers → Make the address.** This gives one secret address for the whole company that a mail service can pass incoming mail to (Postmark, Mailgun or SendGrid inbound routing, or an automation such as Zapier, Make or n8n watching your inbox). Each message from a lead or a customer is filed on them: a note with the new words (the quoted history underneath is left out), and a finished "email" follow-up, so the lead counts as recently spoken to. Mail from anyone who is not a lead or a customer is ignored, and the same message is never filed twice. Akery does not read your mailbox itself; the mail has to be sent on by a service you set up. The page shows how many messages arrived and how many were filed.

### Teams, and who sees what

With a bigger sales team you do not want everyone reading everyone's leads. Three levels decide it, set per role under **Roles → CRM → Pipeline**:

| The role has | The person sees |
|---|---|
| **See everyone's** | Every lead, deal and follow-up in the company (the administrator, and anyone you choose, such as a sales manager). |
| **See my team's** | Their own, and those of the people in the teams they lead. |
| neither | Only their own: the leads and deals they added or were given, and the follow-ups on them. |

An item belongs to its **owner**, shown on every lead and deal, and a manager can give it to someone else. The rule is applied everywhere: the lists, the **Overview** (its figures, people and targets), the history, the AI assistant and the calendar. Someone who may not see a lead gets "not found" if they try to open it.

- **Existing roles keep seeing everyone's.** The update gives *See everyone's* to every role that could already see the CRM, so nothing changes until you take it away from a role.
- **A duplicate warning still protects everyone.** If a salesperson adds a lead that a colleague already has, they are told it is *owned by a colleague* (and only the name is shown) so they can talk to that person first.
- **Customers** belong to the company. A salesperson sees a customer in the CRM when they have a lead or deal for that customer, or the right to see everyone's.

**CRM → Teams and Targets** (permission *Teams and Targets*): **Add team**, then **Choose people** and tick who is in it and who is its **leader**. Someone can be in several teams. A leader sees the work of everyone in their team if their role has *See my team's*.

### Targets

On **Teams and Targets → Monthly targets**, pick a month and type each person's target (the value of deals they should win), and optionally a target for the whole company. Tick **Use the same targets for the next 12 months too** to set a year at once. Each row shows what the person has won that month (deals moved to Won), as a bar. The same bars appear on the **Overview**, so a salesperson sees their own target, a team leader their team's, and an administrator everyone's. A team leader can set targets for people in their teams; only someone who can see everyone's can set the company target.

### The morning email

Each morning (6 o'clock server time) every salesperson with something to do gets one email: follow-ups that are overdue or due today, and their own deals that are going cold. Nobody is emailed when there is nothing to say, and nobody gets two on one day. It is sent from the company's email, so set that up first (**Settings → Email Configuration**).

It is **off** until someone with *Teams and Targets: Edit* ticks **Send the morning email to my salespeople** on the Teams and Targets page. **Show me what mine would say today** previews your own, and **Send it now…** sends today's to everyone who has something due (use it to test). The bell at the top also counts your overdue follow-ups.

### AI assistant

Turn on by the system owner (see below). The AI **suggests**; it never changes anything by itself, and everything it writes comes to you to check, edit and choose.

- **Brief me** (on any lead, deal or customer, in the **AI assistant** tab): a short summary of where things stand, any risks, and next steps. **Add to follow-ups** turns a suggested step into a real follow-up.
- **Write a message:** pick email, text message or WhatsApp, and a purpose (follow up, send a proposal, remind, thank, win back, payment reminder). You can add what it should mention. Edit the text, then **Copy** it, **Send email** (a lead with an email address) or **Open in WhatsApp** (opens WhatsApp with the message filled in; you press send).
- **CRM → AI Assistant** page: **Add a lead from pasted text** (a WhatsApp message, email or typed business card becomes a lead for you to check; it warns if you already have them), and **Meeting notes to follow-ups** (write what was said; you get a summary saved as a note, the follow-ups it implies, and sometimes a next step or a new stage for the deal. Tick what you want and **Save these**).
- **Overview → Ask AI to read this:** a weekly read of the whole pipeline: a headline, what is going well or slipping, and what to do this week.

**What is sent.** Only the text of the record you ask about: the name, contact details, notes, deal, its recent history (the last 25 entries), and for a customer the amount invoiced and owed. Never your books, other customers, passwords or other organisations. It goes to Anthropic (the company that makes Claude) to be answered. If your customers' details must not leave the country or your control, do not give people the **AI Assistant** permission.

**Who can use it.** Under **Roles**, the **AI Assistant** permission under CRM. It is given to everyone who can see the pipeline when the update is installed; take it away from anyone who should not have it. A company can also **switch the AI off for everyone**, or lower how many requests it may make an hour, under **Teams and Targets → Company rules**. Without a limit set, each company can make 60 AI requests an hour.

**Accuracy.** The AI can be wrong. It is told to use only what is in the record, and its answers are checked and trimmed, but read them before you act, and never send a message to a customer without reading it.

*System owner:* the AI is the same Claude API key as the print designer. Set it at the bottom of the **Document Designer** page (**Settings**). It is stored encrypted, usage is billed to that key, and the system owner can turn it off there.

### Permissions

| Permission | What it allows |
|---|---|
| CRM → Overview (view) | The overview page |
| CRM → Pipeline (view, create, edit) | See, add and move deals; give deals to colleagues; make quotations |
| CRM → Leads (view, create, edit) | See, add, import and edit leads; give leads to colleagues; make customers |
| CRM → Follow-ups (view, create, edit) | See, add and finish follow-ups |
| CRM → AI Assistant (view) | Use the AI features on the CRM screens |
| CRM → Pipeline (See everyone's) | See all leads, deals and follow-ups in the company, not just your own |
| CRM → Pipeline (See my team's) | See your own and your teams' (people in teams you lead) |
| CRM → Teams and Targets (view, edit) | See teams and targets; make teams, choose people, set targets, switch the morning email on, set the company rules (AI, largest discount), make lead forms, make the address for email replies |
| CRM → Pipeline (Approve) | Approve or refuse a discount that is above the company's limit (not on one's own deals) |

## 46. Projects

**Projects → New project.** Each project gets a cost centre with the same code. Choose it on invoices, bills, expenses and journals and the project shows its income, cost and profit from your books, against the contract value and cost budget. Tasks and time are for managing the job; time is costed here but not posted (post wages through payroll).

**Bill time** charges the hours not yet billed at your hourly rate, as a draft invoice to check and post. Cancelling or deleting that invoice makes the hours billable again.

## 47. Manufacturing

1. Switch **Track stock** on for materials and finished goods.
2. **Bills of Materials:** say what goes into how many of a product.
3. **Production Orders:** plan a quantity (shortages show in red). **Start** moves the materials into work in progress; **Complete** (adding any labour and overheads) brings the goods into stock. Materials leave stock at average cost and the goods arrive at that cost plus the extras. **Undo** reverses it while the goods are still in stock.

Labour and overheads added are credited to **Labour and overheads put into production** (change the account under Posting Accounts; by default it is general expenses).

**Schedule:** add machines or benches with their hours a day, then give a bill of materials a work centre and the hours it takes. Each new order takes the first free hours; change its date to move it. The grid shows how full each day is.

## 48. Cash flow, recurring journals and year end

- **Reports & Analytics → Cash Flow:** money in and out by operating, investing and financing activities. Cash means the bank register, the tills and accounts 1100–1199.
- **Accounting → Recurring Journals:** pick a posted journal, how often and from when. **Make the ones due** creates them (and posts them if ticked and no approval is needed), including any missed. They are not made by themselves.
- **Accounting → Year End:** closes a finished year once nothing in it is unposted. Its periods are locked and its profit carries into equity on later reports; no closing journal is posted. The latest closed year can be reopened.

## 49. Importing products from Excel

Product > Products > **Import template** downloads a spreadsheet with the headings. Fill it in (replace the example row), then **Import from Excel** (.xlsx or .csv). Only Name and Selling price are required; headings such as "Product", "Qty" or "Cost" are also understood.

- You see what was read, choose the tax for new products and the date of the stock count, then Import.
- A product whose code or barcode already exists is **updated**; its stock is not changed. Only new products receive their quantity as opening stock, so loading a sheet twice does not double the stock.
- If any row is wrong, nothing is imported and the rows are named.
- Quantities need a branch selected at the top right. Up to 3,000 rows at a time.
- Format barcode columns as text in Excel, otherwise long numbers may be changed by Excel itself.

## 50. User acceptance testing

Settings > User Acceptance Testing.

1. **New session**: name, version, who prepared it, and the areas the client will use.
2. Work through each test with the client and mark Pass, Fail or Not applicable. A failure needs a comment. You can add your own tests.
3. **PDF report**: cover with both logos, summary, results by area, open problems and signature lines.
4. **Sign off** once every test has a result. The session is then locked; failures stay listed as open problems. Print the PDF and have both people sign.

## 51. Profit by year

Reports & Analytics > Profit by Year shows income, expenses and profit for each fiscal year side by side (up to six), with the change in income. A year still running is marked "so far" and not compared. Export to Excel (with formulas) or PDF. Years before you started using the system appear only if you create their fiscal years and enter their totals as journals.

## 52. Hosting and backups

See [HOSTING.md](HOSTING.md).

## 53. Database backups (system owner only)

Platform Control > **Database Backups**. A backup is one compressed file holding every organisation's records.

- **Back up now** takes one at once. The list shows when, size, whether it was automatic or by hand, and whether it worked (a failure shows its reason in red).
- **Automatic** backups run every night at 23:30 and are kept for 30 days; older ones are deleted. Change this in `application.yml` under `app.backup` (`cron`, `keep-days`, `dir`; `enabled: false` switches it off).
- The server needs MySQL's `mysqldump` program. If the page says it was not found, set `app.backup.mysqldump` to its full path.
- **Download** saves a copy to your computer. Do this regularly: a backup on the server's own disk is lost with the disk. Backups contain every client's data, so store them safely and never put them in git or email them.
- **Restore** is deliberately not a button. Restore into a new, empty database as described in [HOSTING.md](HOSTING.md), check it, and only then point the application at it.
- Every backup, download and delete is recorded in the audit log.

## 54. Clearing system errors (system owner only)

Platform Control > **System Errors**.

- The green tick on a row marks that error **resolved**. **Mark all resolved** does it for every open error.
- The red bin deletes one error. **Delete resolved** removes every resolved error and keeps the open ones, so nothing unread is lost.
- Audit logs cannot be deleted; they are the record of who changed what.

## 55. Running on IIS

See [HOSTING.md](HOSTING.md), "Windows Server with IIS".

## 56. VAT return

Reports & Analytics > **VAT Return**. Choose the period (it opens on last month).

- **Output VAT** is VAT charged on sales: invoices and customer debit notes, less credit notes, plus Receive Money lines with a tax code.
- **Input VAT** is VAT paid on purchases: supplier bills, less supplier debit notes, plus Spend Money lines with a tax code.
- Each tax code (for example Standard 15%, Zero rated) has its own row with the value excluding VAT, so zero-rated sales are visible.
- **VAT to pay / to claim back** is output less input.
- **Check against the ledger** compares the return with what the VAT accounts actually moved by. A difference usually means a journal was posted straight to a VAT account, or a document is dated outside the period.
- **Documents in the return** lists every invoice, note, bill and cash entry with the customer's VAT number, for your schedules.
- Excel (with live formulas) and PDF buttons export the same figures.

Limits: documents without a tax code are not included. Cash-book entries made before 9 December 2026 have no tax detail stored, so they are missing from the return (invoices and bills are not affected). Sales are counted by document date; confirm with your accountant that this matches the tax-point rules for your VAT category.

## 57. Changes in equity

Reports & Analytics > **Changes in Equity**. Equity at the start of the period, what changed it (share capital added, drawings and dividends posted to equity accounts, and the profit or loss), and equity at the end, which equals equity on the Balance Sheet for the same date. Export to Excel or PDF.

## 58. Alerts for failed backups

A backup that fails, by hand or at night, appears in Platform Control > **System Errors** as well as in the Database Backups list, so the system owner sees it where they already look.

## 59. Production costing

**Work centre rate.** Manufacturing > Schedule: give each machine or line a **cost per hour** (labour and overheads) when you add it, or click the rate beside its name to change it. A change applies to orders completed from then on.

**Waste allowance.** In a bill of materials, the **% waste** box beside a material adds that percentage on top of the recipe quantity. With 10% on flour, a recipe that lists 5 kg uses 5.5 kg. Stock is issued, and cost taken, at the larger figure.

**Completing an order.** Click **Complete**, enter the **quantity actually made** (it starts at the plan) and any **other costs**. The system adds labour and overheads itself: the order's hours at the work centre's rate. The whole cost (materials, labour, other) is spread over the quantity made, so a short batch costs more per unit.

**Job card.** The **Job card** button on an order opens a printable sheet: what to make, the work centre and dates, each material with the quantity needed (including waste), what is in stock, and spaces for the quantity made, rejects and a signature.

**Production report.** Manufacturing > Production Report: orders finished in the period with planned and made quantity, output percentage, materials, labour, other costs, total and cost each, plus orders started but not finished. Excel (with formulas) and PDF.

The longer-term design for other sectors (meat processing, mining and so on) is in [PRODUCTION_MODULE_PLAN.md](PRODUCTION_MODULE_PLAN.md).

## 60. Production with several outputs (meat, milling, timber and similar)

A recipe can make more than one product. In Manufacturing > Bills of Materials, set **Makes** to the main product, list the inputs, then click **+ Another product made** for each extra output and choose its kind:

- **Co-product**: a product that shares the cost (steak and mince from a carcass, flour and semolina from wheat).
- **By-product**: a minor product with a fixed **value each** (bones, bran). Its value is taken off the total cost first, so it lowers the cost of the other products.

**Share the cost between products** says how the remaining (joint) cost is divided: **By quantity** or **By selling price × quantity**. By quantity suits products that sell for similar prices per kilogram. By selling price means a dearer cut carries more of the cost. If none of the products has a selling price, it falls back to quantity. This choice changes the profit shown for each product, so agree it with your accountant.

**Worked example.** 100 kg of carcass at 5 = 500, plus 50 other costs = 550. Bones: 10 kg at 0.50 = 5, so the joint cost is 545. Steak 40 kg at 10 = 400 and mince 35 kg at 6 = 210, so steak carries 545 × 400 / 610 = 357.38, mince 187.62, and bones 5.00. Together that is the full 550.

**Completing.** Click **Complete**: you are asked for the quantity of each product actually made (they start at the recipe quantity for the size of the order). Every product goes into stock at its share of the cost. **Undo** takes all of them out of stock again.

**Report.** The Production Report adds a section showing each order's outputs with quantity, cost and cost each.

Losses are not recorded as a separate output: they are the gap between what went in and what came out. Use the waste allowance (section 59) for normal losses.

## 61. Batches and tracing (food, medicines and anything that expires)

**Switch it on per product.** Product > Products > the product > Stock: tick **Keep stock by batch, with expiry dates**. Only products you tick are batched; everything else works as before.

**How batches form.** Goods that come in (a goods receipt, a stock adjustment, a supplier invoice, a customer return) become a batch named after that document. Production creates a batch named after the production order. A branch transfer keeps the batch and its expiry date at the other branch.

**How goods leave.** Sales, deliveries, production, adjustments and transfers take from the batch that **expires first**, then the oldest. Nobody has to choose; the batch figures stay in step with stock on hand.

**Product > Batches** lists each batch with what it started with, what is left, and its expiry. Use the tabs **In stock**, **Expiring in 30 days**, **Expired** and **All**. **Edit** sets the batch number (for example the supplier's lot number), the expiry date and a note. Do this when goods arrive, so reports and recalls use the number printed on the pack.

**Shelf life in recipes.** In a bill of materials, **Keeps (days)** on the main product and on each extra output gives batches an expiry date that many days after production.

**Trace.** The **Trace** button on a batch shows:
- what it was made from (the batches used up by the production order that made it, and theirs in turn);
- where it went: sold (with the customer), moved to another branch, used in production and then where those products went, returned or adjusted;
- **Customers reached**, ready to print for a recall.

**Goods not in any batch.** Stock held before you switched batches on belongs to no batch. It is listed in a yellow box, and is used up after the batches. Bring it in again with a stock adjustment if you want it in a batch.

**Limits to know.** Sales take the batch that expires first automatically. If staff hand over a different batch, the customer list will be wrong until the batches are corrected, so check it before relying on it in a recall. Batches are kept per branch, not per warehouse or bin. Cancelling a document puts goods back into the batches they came from.

## 62. Production fields

Manufacturing > **Production Fields**. Add the information your business needs recorded, beyond quantities and costs: grade, moisture, assay, carcass weight, pit, batch of feed and so on.

- **Record on**: production orders, production log entries or batches.
- **Kind**: text, number, date, or a list of choices (separated by commas).
- **Must be filled in** makes the field required: the record cannot be saved without it.
- A field is asked for wherever that kind of record is made: when you complete a production order, on a new log entry, and when you edit a batch. Values show on the log list and in its Excel export.
- To stop using a field, edit it and untick **In use**. It is no longer asked for (even if it was required) and the values already recorded are kept. The kind of a field cannot be changed once it exists.

## 63. Production log (mining, quarrying, farming, plants)

Manufacturing > **Production Log**, for work that goes on every day or shift rather than order by order.

**An entry** records the date, shift, work centre, **what was produced** and how much, **hours run** and **hours lost**, and any production fields. It can also list **materials used** (for example ore fed to a plant). The product made goes into stock at the cost of the materials used **plus a rate per unit** that you enter for everything else (labour, fuel, running costs). With no materials, the value is quantity × rate. Stock and the ledger are updated at once: inventory is debited and the rate part is credited to the account for labour and overheads put into production.

**Cancel** takes an entry back while its output is still in stock: the materials return and the output leaves.

**Cost against the rate.** Choose the expense accounts that belong to the work (fuel, labour, explosives) for the period; do not choose the account the rate is credited to. The screen shows, for the period and optionally one product: tonnes produced, hours run and lost, the share of time running, output per hour, the rate used, what was put into stock, what the accounts really cost, the real cost per unit, and the difference. If the work cost more than was put into stock, raise the rate; if less, lower it. This keeps the value of your stockpile close to what it really cost.

**Things to know.**
- Quantities of different products are added together in the totals, so pick one product when units differ.
- The rate is a standard, not an actual: the difference stays in your expense accounts until you adjust the rate.
- Products must have stock tracking switched on. With batch tracking on, each entry's output is a batch named after the entry.
- Mining accounting (grades, stockpile valuation) is specialised; have a mining accountant review your setup before relying on it.

## 64. Setting up a mine

A step-by-step setup for a mine or quarry, with the accounts, products, fields, daily recording and month-end check, is in [PRODUCTION_SETUP_MINE.md](PRODUCTION_SETUP_MINE.md).

## 65. Two-step sign-in

**Turn it on (each person, for their own account).** My profile > **Two-step sign-in** > **Set up two-step sign-in**. Scan the picture with an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy), or type the key into it. Then type the six-digit code the app shows and click **Turn on**. You are given **ten recovery codes**: keep them somewhere safe (a password manager or a printout in a safe). Each works once, and they are shown only now.

**Signing in.** After the password, a second screen asks for the code from the app. Codes change every 30 seconds and work once. If you lose your phone, type a recovery code in the same box. Five wrong codes cancel that sign-in and you start again with your password.

**Turn it off.** My profile > Two-step sign-in. It asks for your password and a current code (or a recovery code), so someone using your open screen cannot switch it off.

**Lost phone and no recovery codes.** An administrator opens Users & Security > Users and clicks the shield button on the person's row (**Remove two-step sign-in**). The person signs in with the password alone and sets it up again. This needs the same permission as resetting a password, and it is recorded in the audit trail.

The system owner account can use it too. Make sure the phone's clock is right: codes depend on the time.

## 66. How much it can take

See [ENTERPRISE_READINESS.md](ENTERPRISE_READINESS.md) for measured figures with thousands of documents, and what is still needed for very large organisations.

## 67. Making two-step sign-in compulsory

Users & Security > **Sign-in Policy** > **Compulsory**. The screen first lists everyone in the organisation and who has already set up two-step sign-in, so you can ask people to do it beforehand.

Once switched on, anyone who has not set it up can open only their profile page until they do; every other screen sends them there. It is enforced by the server, so it cannot be bypassed. People who sign in through the company account (section 68) are not asked again: that sign-in has its own checks.

If an administrator turns it on before setting it up for themselves, they are held to the same rule and set it up first. Someone who loses their phone is reset on the Users page (the shield button), and the system owner can open a "sign in as" session to switch the policy off if everyone is ever locked out.

## 68. Signing in with the company account (single sign-on)

For organisations that already manage their people in Microsoft Entra ID (Azure AD), Google Workspace, Okta or another OpenID Connect provider. People sign in with the account and the checks (password, phone, conditional access) their company already has, and leave the company, and lose access, in one place.

**Set it up** (Users & Security > Sign-in Policy > Sign in with the company account):

1. In your identity provider, register a new web application. Give it the **redirect address** shown on the screen. It gives you a **client id**, a **client secret** and an **issuer address** (for Microsoft: `https://login.microsoftonline.com/<tenant id>/v2.0`; Google: `https://accounts.google.com`).
2. Enter them, and the **email domains** your people use (for example `company.co.zw`). Save. The address is checked straight away, so a wrong issuer is refused with a reason.
3. Add each person under Users with their company email address. Single sign-on matches by email; **nobody is created by signing in**, so a stranger with a company account who is not added here cannot get in.
4. A person types their email on the sign-in page and clicks **Sign in with your company account**.

**Compulsory.** After one person has signed in successfully, **Compulsory** can be ticked. Passwords then stop working for everyone in the organisation (the system owner is unaffected). It cannot be ticked before a first success, so a wrong setting cannot lock everyone out. Changing the client id, the issuer or the secret asks for another proof.

**What is checked.** The identity provider's signature (from its published keys), who issued it, that it was meant for this application, that it has not expired, and that it answers this sign-in and not an older one. The client secret is stored encrypted and never shown again.

**Hosting notes.** The address must be https (except for tests). Set `APP_PUBLIC_URL` to the public address of the system if it sits behind a proxy and the redirect address shown is wrong. The identity provider must be reachable from the server.

## 69. Very large reports

When a period holds a great many entries, the **General ledger** does not try to show them all at once. It shows the totals of every account and a note saying how many entries there are. Open an account with **Show entries**, then **Show more** for the next page; the balances are always right. Excel and PDF are replaced by **Download everything (CSV)**.

## 70. Report downloads

Go to **Reports → Report downloads** (you need the Report downloads permission, plus permission to export the report itself).

1. Choose what you need: a list of one kind of document (invoices, bills and so on) for a period, or the whole general ledger.
2. Click **Prepare**. It is made in the background, so you can carry on working. You can have two being prepared at a time.
3. When the status says **Ready**, click **Download**. The file is a CSV that opens in Excel, with the running balance on every ledger line.
4. Files are deleted after 7 days. You can delete them sooner. Other people cannot see or fetch your files.

## 71. Separation of duties

Go to **Security → Separation of duties** (you need the Separation of Duties permission). The report lists every person who, through the roles they hold in one branch (including company-wide roles), can both start and approve the same thing: for example enter a journal and approve it, enter a supplier bill and pay it, add an employee and approve the pay run.

Each line shows the risk (high, medium or low), the person, the branch, the two permissions that clash and the role or roles that give them. "One role holds both" means the role itself is the problem; otherwise two different roles combine. To fix a conflict, take one of the two permissions away from that person, or give it to someone else. The system owner is not listed.

## 72. Group consolidation

If your organisation has more than one company, go to **Reports → Group consolidation**. Choose the currency to show the group in and the period, then **Show**. You see every account with one column per company and a group total, translated at each company's own rate on the end date. A company that keeps its books in another currency needs a rate for the group currency (set in Exchange rates for that company); if it has none, the report tells you which company is missing one.

Accounts are matched by account code, so companies that use the same chart line up. Dealings between your own companies are not removed automatically: the accounts they use should net to nothing across the group. You need access to all branches of each company to see it in the group.

## 73. Material planning and standard costs

**Standard cost.** On a recipe (Manufacturing → Recipes) fill in **Standard cost per unit**: what one unit of the main product should cost to make.

**Material planning** (Manufacturing → Material planning). Choose a period and click **Show**. Every *planned* order that starts in the period (by its scheduled start, or its order date if it has none) is broken into materials, using the recipe's quantities and waste allowance. For each material you see how much is **needed**, how much is **in stock**, how much is **on order** (purchase orders that are open or part-received, not yet delivered), and how much is still **to buy**: needed less stock less on order, never below zero. Red means buy; green means covered.

Below that, **Cost against standard** lists finished orders whose recipe has a standard cost, with the standard and actual cost per unit and in total. The variance is actual less standard, so a positive figure means it cost more than it should have.

## 74. Portfolio risk for lenders with many branches

Go to **Loan → Portfolio Risk**. The screen shows where every loan of the company stands, across all branches (choose one branch at the top right to see only that branch).

- **Cards:** running loans, principal owed, arrears, and *portfolio at risk* (PAR): the share of principal on loans more than 30 days, and more than 90 days, behind.
- **By days late:** how many loans and how much principal sit in each group (not late, 1 to 30, 31 to 60, 61 to 90, over 90 days), with the percentage to set aside against each group.
- **By branch, officer and product:** loans, principal, arrears and PAR 1, 30, 60 and 90 for each. Click a name to see its loans below.
- **Loans behind on payments:** a page at a time, oldest first. Filter by days late, officer or a search. Each loan has a **Notes** button for the collections follow-up (what was said, and any promised date and amount) and, with permission, a list to hand the loan to another officer.

The figures come from a snapshot of every loan, brought up to date each night at 1:30 and whenever someone opens the screen on a new day. **Refresh now** brings it up to date at once. With 15,000 loans a refresh takes about 13 seconds and every report opens in under half a second.

Each loan is looked after by the person who captured it, until it is handed to someone else.

## 75. Setting aside for loans that may not be repaid, and writing them off

**Allowance.** The percentages beside each group of days late say how much to set aside. Change them (you need permission to post) and **Save these percentages**. The table at the bottom shows, for each branch, what it should hold, what it holds, and the difference. **Post the allowance** makes one journal for each branch that needs a change: a cost (*Loan loss expense*) when the allowance rises, released back when it falls. Posting twice in a day changes nothing the second time.

**Write off.** On a loan that is behind on payments, **Write off** takes it out of the loans owed to you. The loss is taken first against that branch's allowance, and any amount beyond it goes to loan loss expense. The loan shows as *written off* and leaves the portfolio. Write-off is done from the branch that holds the loan, and cannot be undone.

**Recovery.** If the client later pays something on a written-off loan, open it and choose **Record recovery**. The money is recorded as *Bad debts recovered* income, not as a repayment.

New accounts are added to the chart: 1365 Loan loss allowance, 6850 Loan loss expense, 4875 Bad debts recovered.

## 76. Repayments from a sheet

Branches often collect many small repayments a day. Go to **Portfolio Risk → Repayments from a sheet**, choose the date and the account the money went into, and paste one loan on each line: loan number, amount, and optionally a reference. Each line is recorded on its own, so a wrong loan number is refused with its reason and the others are still recorded. You must be working in the branch that holds the loans. Up to 500 lines at a time.

## 77. Lending limits and referral to head office

Go to **Loan → Lending Limits**. For the company, and for each branch, you can set:

- **Most for one loan:** the largest single loan the branch may approve and pay out on its own.
- **Most the branch may have lent:** the most the branch's running loans may come to.
- **Most one client may owe**, across all branches, and **most running loans** one client may have.
- **Most reschedules of a loan** (2 if left blank; 0 means a loan may never be rescheduled).

A blank limit means no limit. A branch's own limit wins; where it sets none, the company default applies.

**What happens when a loan is beyond a limit.** The branch cannot approve it or pay it out. The message says which limit it breaks, and offers **Refer to head office** on the loan. A referred loan shows as *Referred* and appears under **Waiting for head office** on the Lending Limits screen. Someone with head office authority, working in the all-branches view, chooses **Approve** or **Reject**. If approved, the branch can pay the loan out even though it is above its limit; if the loan is later edited, the approval is withdrawn. If you lower a limit after a loan was approved, the payout is stopped in the same way.

## 78. Rescheduling a loan, and waiving penalties

On a running loan, **Reschedule** (needs the permission "Reschedule loans and waive penalties"). Give the number of new instalments, the first new due date, and a reason. You may change the interest rate and how often repayments fall, and choose to waive the penalties owing.

The principal still owed is spread over the new instalments. Interest already due, and penalties unless waived, are added to the first new instalment. The old instalments are closed and kept. The loan is no longer in arrears. Nothing is posted to the ledger: only the schedule changes. A loan may be rescheduled up to its limit (2 times unless you set another).

**Undo last reschedule** puts the old schedule back, as long as no repayment has been taken since. A repayment taken before a reschedule cannot be reversed afterwards; undo the reschedule first.

**Waive penalties** removes every penalty now owing on the loan, with a note of why. Penalties still build up if the loan stays late.

## 79. Moving a loan to another branch

With head office authority, open the loan in the all-branches view and choose **Move to another branch**. The loan, its schedule and its future repayments belong to the new branch. In the books, what is owed on the loan comes out of the old branch and goes into the new one, and the two settle through the inter-branch clearing account, which is nil across the company. Repayments taken before the move cannot be reversed afterwards.

## 80. Borrower groups

**Loan → Borrower Groups.** A group has a name, a day it meets, an officer and its members (approved clients; one may be chair or treasurer). Open a loan and choose its group (the borrower must be a member). A group shows its members, what each owes, and all its loans with days late. **Portfolio Risk** has a **By group** table with portfolio at risk for each group. A member with a running loan in the group cannot be removed, and a group with loans cannot be deleted: close it instead.

## 81. A rescheduled loan keeps a higher grade

For a period after a loan is rescheduled, the risk reports grade it as at least a set number of days late, marked *rescheduled*, so it stays in portfolio at risk and in the allowance. Set the grade (31 days unless changed) and the probation (90 days unless changed) on **Lending Limits**; a grade of 0 days switches it off.

## 82. Writing off part of a loan

On **Write off** you may enter an amount of principal. The oldest unpaid principal is reduced first and the loan carries on with what is left. Leave the amount blank to write off all that is owed. The loss is taken against the branch's allowance, then loan loss expense.

## 83. Topping up a loan

On an approved loan, **Pay out and settle an earlier loan**: choose one of the client's running loans (same branch and currency). The earlier loan is settled early from the new loan's money and the client receives the rest, less the fee and insurance premium. If the new loan does not cover the earlier one, nothing is done.

## 84. Credit insurance

Put a premium percentage on the loan product. The premium is kept from the money paid out and held in *Loan insurance payable*. On **Portfolio Risk → Credit insurance** send premiums to the insurer. **Insurance claim** on a loan turns what is owed into a claim on the insurer (*Insurance claims receivable*); **Insurer paid** records the payment, and any shortfall is charged to loan loss expense.

## 85. Group guarantee

On **Lending Limits**, set *Members of a group may not borrow while a loan of the group is more than N days late*. While one member is that late, the other members cannot have a new loan approved or paid out, unless head office approves it.

## 86. Part-month pay

A pay run now pays basic salary for the calendar days a person was employed in the month: someone who starts on the 16th of a 31-day month is paid 16/31 of the salary, someone whose end date is the 10th is paid 10/31. The payslip line says how many days (for example *Basic salary (16 of 31 days)*). Allowances and deductions on the employee are not pro-rated, nor is the monthly tax credit: adjust the payslip if they should be.

## 87. Disposing of a fixed asset

**Fixed Assets → Asset Disposal** (with a branch selected). Run depreciation up to last month first. Choose the asset, the date, the money received (if any, and the bank or cash account it went into), the asset's **cost account**, and the income or expense account that takes the **gain or loss**. The screen shows the gain or loss before you press **Dispose of the asset**.

The money received and the depreciation charged so far come out as debits, the cost comes out as a credit, and the difference is the gain or loss. The asset becomes inactive and is no longer depreciated. **Undo** reverses the entry and puts the asset back. An asset that is scrapped for nothing is a loss of its book value.

## 88. Customer deposits (money paid in advance)

**Sales → Customer Deposits** (with a branch selected). When a customer pays before there is an invoice, **Receive a deposit**: the customer, the bank or cash account, the date and the amount. The bank goes up and the money is held as a liability, *Customer deposits (paid in advance)*; it is not sales and the customer's balance does not change.

When the invoice exists, open the deposit and **Apply to invoices**: type how much goes to each open invoice of that customer in the same currency. The invoices are settled and the customer's debt falls, without any money moving. A deposit can be used in parts, over several invoices and several days. A rate that moved between the deposit and the invoice posts an exchange gain or loss.

**Undo** on an application puts the invoice back as open and the money back as a deposit. A deposit with nothing applied can be **cancelled**, which reverses the bank entry. Unused deposits are not netted against the customer's ageing: they are a liability listed here and in the trial balance.

## 89. Subscriptions and revenue (system owner only)

**Platform Control → Subscriptions & Revenue.** For the owner of the platform, to see how the business earns and whether it pays. Everything is in USD. Organisations never see it.

- **Plans and add-ons.** Three starting plans (Starter, Business, Lender / Group) and six add-ons (loans, production, payroll, extra branch, extra user, support). The prices are starting points to test with real prospects; change them under *Plans and add-ons*.
- **Clients.** Every organisation, with its plan, status (trial, active, past due, suspended, cancelled), what it pays each month, users, branches, last sign-in and what it owes. Press *Subscription* on a row to give it a plan, add-ons, a discount or a fixed price, annual or monthly billing, and a start date. Setting it to suspended or cancelled stops its people signing in; setting it active lets them in again.
- **Billing.** *Bill the month* makes one subscription invoice for every active organisation that has none for that month. Annual clients are billed once, in the month they started. *Invoice a set-up fee* adds a one-off charge. Under *Invoices*, record each payment (cash, transfer, EcoCash); part payments are fine.
- **Slow payers.** *Suspend those overdue by more than N days* marks late organisations past due and suspends those beyond the grace period. Recording their payment, then setting them active, reopens them.
- **Costs.** Enter what it costs to run: servers, backups, email, internet, your support time, once or every month.
- **Overview.** Monthly recurring revenue and a year of it, paying clients and the average, what is owed and overdue, what was billed and collected this month, costs, profit expected (revenue less costs) and in cash (collected less costs), clients gained and lost, and **how many clients cover the costs**.

Payments are recorded by you; the system does not collect money online.

## 90. Supplier opening balances

**Procurement → Suppliers → Import opening balances** (with a branch selected). Use **Templates** to get the CSV (SupplierCode or SupplierName, Balance, CurrencyCode, ExchangeRate), fill it in and import it, choosing the date. Each positive balance becomes a posted supplier bill against the *Opening balances* account, and each negative one a debit note, so they age and can be paid like any other. A supplier that already has an opening balance is refused, and one wrong row saves nothing.

## 91. Importing loan clients

**Loan → Client Onboarding → Import clients.** **Import template** gives the CSV (FullName, NationalId, DateOfBirth, Phone, Email, Address, City, Country, Employer, MonthlyIncome, NextOfKin). Clients come in as **pending**: add each one's documents and guarantors, then approve them. A national ID that is already used, or repeated in the file, is refused with its row, and one wrong row saves nothing.

## 92. Moving an asset to another branch

**Fixed Assets → Asset Disposal → Move an asset to another branch.** Choose the asset, the branch, the date and the asset's cost account. Its cost and the depreciation charged so far leave the branch it is in and enter the other, settled through the inter-branch clearing account (nil across the company). Depreciation carries on in the new branch. Asset revaluation is not built.

## 93. PAYE processing (benefits, credits and the P2-style summaries)

**Payroll → PAYE Processing.** This works PAYE out one employee and one month at a time, the way the ZIMRA P2 form does, and keeps each month's result as a PAYE record.

**Set up first.** The tax bands, AIDS levy and NSSA rate and ceiling come from the confirmed table under **Tax Tables & Pay Items**. On the **PAYE rates** tab, for each currency, set and confirm: the bonus amount exempt from tax, the share of airtime and of furniture value that is taxed, the official loan rate, the cap on pension plus NSSA (0 for none) and the credits for elderly, blind, physically and mentally disabled. Add company car benefits by engine size, and the interbank (LIBOR) rates for 1, 3, 6 and 12 months. Nothing is worked out for a currency until its tax table and its PAYE rates are both confirmed.

**Each month.** On **Process PAYE** choose the pay date and currency, then **Process** an employee. Enter salary, bonus, benefits, loan details, deductions and credits. The panel on the right shows the working as you type:

1. Bonus above the exempt amount, airtime and furniture at their set shares, a company car benefit by engine size, and a private loan benefit (the gap between the official rate plus the interbank rate and the rate charged, over the days outstanding) are added to salary to give **gross income**.
2. NSSA (on salary up to the ceiling), pension and arrears are added and capped together; professional subscriptions, trade associations, retirement annuity and the employment council are then added. This gives **deductions**.
3. The band the **taxable income** falls in gives the income tax; **credits** come off it; the **AIDS levy** is worked on what is left. The total is the **PAYE due**.

**Carry last month forward** copies each employee from the latest earlier month, takes the salary from the employee record and does not repeat bonuses. Saving a month again replaces it.

**Reports.** **Monthly summary** lists every employee for a month with totals, **Yearly summary** adds up each employee's months, and **Payslip** on a processed employee prints the figures. Print uses the browser's print.

**What it does not do.** A PAYE record is a worked tax figure; it does not post to the ledger and does not change a pay run. Use it for the P2 schedule and for checking tax; the pay run remains what pays people and posts. The tax bands are the current table, not dated, so change the table only after the month it applies to is processed. The USD share and interbank rate are stored for each record, but the tax is not split by currency.

## 94. Stock kept back for customer orders

A confirmed sales order promises goods to a customer. **Stock on hand** now shows three figures for each product: **On hand**, **Kept for orders** (what confirmed orders at the branch have not yet delivered) and **Available** (the difference). Click the kept-back figure to see which orders hold it, for which customer and by when.

By default this is information only. To enforce it, switch on **Settings → Inventory → Keep stock back for confirmed customer orders** for the company. Then:

- An order cannot be confirmed for more than is free to promise (on hand less what other confirmed orders hold).
- A direct sale, a transfer to another branch, or use in production cannot take goods that other orders hold. The message says how many are free.
- An order's own deliveries draw on its own hold, so delivering never blocks itself.
- Stock adjustments, such as damage or count corrections, are never blocked. If a write-off leaves less than is promised, Available shows a negative figure and the order can only deliver what is left.

Cancelling an order, or delivering it in full, releases its hold. Quotations and draft orders hold nothing. The hold is per branch, and a product with no stock tracking is never held.

## 95. Document storage: company and branch folders, and charging for space

**For every company: Settings → Documents.** Every uploaded file is kept in a folder named after the company, with a folder for each branch inside it, for example `acme-pvt-ltd-12 / harare-branch-31 / loan-document / 2026 / …`. The company's id is part of the name so two companies called the same never share a folder, and renaming a company does not lose its files. Files uploaded with no branch selected go in a `_company` folder.

- **Attach documents to a record.** Every invoice, bill, credit note and similar document has a **Documents** panel: attach a signed contract, proof of payment or a scan, and download or delete it later. Loan client documents (ID, proof of residence) are now kept the same way; ones saved before this stay readable.
- **Library.** **Documents** lists every file of the company with search, by branch, and shows the space used by each branch.
- **What is accepted.** PDF, PNG, JPG, GIF, WebP, Word, Excel, PowerPoint, CSV and text files. The system checks the real contents, so a web page or program renamed to `.pdf` is refused. The largest file is set by the platform owner (20 MB by default).
- **Permissions.** View, upload and delete documents are separate permissions under Settings → Documents. People who can see invoices or bills can see documents; those who can create or edit them can upload.

**For the platform owner: Platform Control → File Storage.**

1. Choose **This server's disk**, or **A cloud bucket**. Buttons fill in the endpoint for Cloudflare R2, Amazon S3, Backblaze B2, Wasabi, DigitalOcean Spaces and MinIO, with a note on where to find the keys. For R2 the endpoint is `https://<account id>.r2.cloudflarestorage.com` and the region is `auto`.
2. Paste the access key ID and secret access key and save. The secret is stored encrypted and is never shown again. Press **Test the saved settings**: it writes, reads back and deletes a small file, and shows the provider's error if it fails.
3. Files already saved stay where they were saved, so changing the choice later never strands them. Switching to the local disk keeps the bucket details for later.
4. The local disk is the folder `storage` next to the program, or the folder you enter. With several servers use a bucket or a shared disk. On IIS, set an absolute folder (for example `C:\akery\storage`) so an update never touches it, and include that folder in your backups. The database backup does not contain files.

**Charging for space.** The same screen lists every organisation with its files, space used, the space its plan includes, the extra, and what to charge. Plans carry **Storage GB** and **Per extra GB** (Subscriptions & Revenue → plans; starting values 2, 10 and 25 GB at 0.50 USD a GB, which are guesses to test). When you generate a month's invoices, an organisation over its plan gets a separate **STORAGE** invoice for the extra, once per month. A **limit** per organisation stops its uploads at that size; leave it empty for no limit.

**What is not covered.** Logos and the images in templates are still kept in settings (they are needed on the sign-in page before anyone signs in) and are not counted as stored files. Downloads pass through the server, so its bandwidth is used. Deleting a file removes it for good; there is no recycle bin.

## 96. Interest earned but not yet received (loan interest accrual)

**Loan → Portfolio Risk → Interest earned, not yet received.** Without it, interest is income when the client pays. A run at month end counts the interest each running loan has earned up to a date and has not yet counted, as income and as **Interest receivable on client loans** (account 1366). One journal is posted for each branch.

- **Show what it would add** previews the run; **Post the interest earned** posts it. Running it again for the same date adds nothing.
- Each instalment earns evenly from the previous due date (or the day the money was paid out) to its own due date. An instalment past its due date has earned all of it.
- **A repayment** clears the receivable first; only interest beyond what was counted becomes income then. Reversing the repayment puts it back.
- **Settling early, a full write-off and rescheduling** give back interest counted but never received. A loan moved to another branch takes its receivable with it.
- **Settings → Lending → Stop accruing interest on loans this many days behind** (default 90, 0 = never) leaves very late loans out of new runs. Interest already counted stays on the books.
- Interest on a foreign-currency loan is counted at the rate on the run date. A run cannot be undone as a whole; correct a wrong one with a journal.

## 97. Stock costing: weighted average or first in, first out

**Settings → Inventory → How stock is costed.** The default is **weighted average**: goods leave at the average cost of what is held. **First in, first out (FIFO)** costs goods at what the oldest stock cost.

- With FIFO each receipt (goods received, a bill that brings stock in, production output, a stock gain, goods transferred in) becomes a layer. A sale, delivery, production use, transfer or write-off takes from the oldest layer first, and the cost of sales is what those layers cost. Example: 10 bought at 10 and 10 bought at 20; selling 5 costs 50 (it would cost 75 at the average), and selling 8 more costs 5 at 10 plus 3 at 20 = 110.
- **Cancelling** a sale puts the units back into the layers they came from, so selling them again costs the same. A receipt cannot be cancelled once part of it has been used.
- **Switching** is per company. When FIFO is switched on, the stock already held becomes one layer at its average cost; only later purchases are layered. Switching back to average needs nothing. Change the method only at the start of a period, so a period is costed one way.
- The stock list, the stock value in the ledger and every report stay consistent under either method.
- **LIFO is not offered**: IAS 2 does not allow it.
- Not covered: a different method for different products, a report comparing the two methods, and costing by batch or serial number.

## 98. Zimbabwe public holidays for the loan calendar

**Loan → Holidays → Zimbabwe public holidays.** Tick the years (this year and the next two are offered) and press **Import the ticked years**. Use **Look at** to see a year's list first; days already entered show **entered**.

The list has New Year's Day, Robert Gabriel Mugabe National Youth Day (21 Feb), Good Friday, Easter Saturday, Easter Sunday and Easter Monday (worked out for each year), Independence Day (18 Apr), Workers' Day (1 May), Africa Day (25 May), Heroes' Day (second Monday of August), Defence Forces Day (the Tuesday after), National Unity Day (22 Dec), Christmas Day and Boxing Day. A holiday that falls on a Sunday is also kept on the next free day, shown as "(observed)".

- Importing twice adds nothing, and a date you entered yourself keeps your name.
- Repayment dates move off holidays and penalties do not count them, as with any holiday. Changes affect new schedules only; loans already saved keep their dates.
- **Check the list each year.** The government can declare extra days or change a date by gazette. Add or remove days on the same screen.

## 99. Company codes

A company's code is made for it: three letters from its name and its own number, such as **YAM-2371** for Yambukai Microfinance. It happens when an organisation signs up and when a company is added with the code left empty. A code typed in by hand is kept, and editing a company with the code left blank leaves its code alone. Companies that carried the old code C01 were given new ones.

## 100. SMS: reminders, receipts and messages to clients, and reselling credits

**For the platform owner.** Platform Control, **SMS Gateways**: connect the services that carry the messages. Choose Nhume, eSolutions, Twilio, Africa's Talking, or Custom API for any other gateway that takes a web request. Enter its keys (they are stored encrypted and never shown again), the sender name or number, and what one message costs you. **Send a test** sends a real message and shows the gateway's own refusal if it fails; Nhume, Twilio and Africa's Talking also report what is left on your account there. One gateway is the default.

**Selling credits.** Platform Control, **SMS Reselling**: choose an organisation, switch SMS on, pick its gateway (or leave the default), set the sender name it uses, and add credits, noting what it paid. Tick **Raise an invoice** to add a matching invoice. The page shows credits sold, what you received, message parts sent and what the gateways charged you. One credit is one part of a message: 160 characters, or 153 each when a message is longer, and 70 (67) if it has accents or symbols outside the standard alphabet. A message the gateway refuses gives its credit back. Adding credits or changing the gateway never changes the sender name or price unless you type a new one.

**For an organisation.** **SMS** (under Customer): credits left, a box to send (to numbers you type, to every client behind on payments, or to every client with a running loan), a cost check before sending, and a list of every message with its status: sent, delivered or failed with the reason. **Check delivery** asks the gateway what became of recent messages (this also happens by itself every few minutes).

**Automatic messages**, set under Settings, SMS: a receipt when a repayment is recorded; a notice when a loan is paid out; reminders a set number of days before an instalment is due (for example 3 and 1) and after it is missed (for example 1, 7 and 14). Each message has wording you can change, with words in braces filled in for each client. Reminders go out every morning at 7, and **Send today's reminders now** runs them on demand; nobody is reminded twice for the same instalment. Numbers starting 0 are given the country code in the settings (263 for Zimbabwe).

Not covered: WhatsApp, two-way replies, scheduled campaigns for later, and delivery reports from Africa's Talking and custom gateways (they stay as sent). Each gateway was built from its published interface and tested against a stand-in server, not against a live account.

## 101. The lending dashboard, and handing over an officer's loans

**The lending dashboard.** Anyone who can see Portfolio Risk now sees a **Lending** panel at the top of the Dashboard. It shows, for the branch you are standing in (or the whole company if you are not in one):

- Running loans and the principal owed, the arrears, and the share of the book that is behind, more than 30 days late and more than 90 days late.
- Collected today and this month, and how much has fallen due this month so far with the share that has been paid.
- What falls due in the next 7 days, what was paid out this month, loans waiting for a decision, and new clients this month.
- A six-month chart of money paid out against money collected, the principal by days late, and the five branches with the most loans more than 30 days late.

The panel appears only for a company that has made or applied for loans; a producer or a shop does not see a row of zeros. The position comes from the nightly loan snapshot, so it opens quickly however many loans there are. Collections are counted in the company currency.

**Handing over an officer's loans.** On Portfolio Risk, the section **Hand over an officer's loans** moves every running and waiting loan from one officer to another in one step, for when someone leaves or a branch is reorganised. Inside a branch it moves only that branch's loans. Written-off and closed loans stay with the officer who had them. Each move is written to the audit log. You need permission to edit loan applications.

## 102. The wallet: paying your provider and buying SMS and email credits

**For an organisation** (menu **Wallet**). The wallet holds US dollars you have paid to your provider. It buys SMS and email credits.

1. **Pay your provider.** Choose how you paid and which of your provider's accounts you paid into. The screen then shows that account's number and any instructions. Methods: bank transfer (RTGS, ZIPIT or a USD transfer), EcoCash, OneMoney, InnBucks, Telecash, O'mari or another mobile wallet.
2. **Send the proof.** Enter the amount, the date, the **reference** from your bank or from the phone message, and attach a **picture of the slip or a screenshot** (PNG, JPG or PDF). For a bank transfer you may also enter the **statement reference**.
3. **Wait for it to be checked.** Your provider compares the proof with their bank or mobile money statement and loads the amount, or refuses it with a reason you can read on the same screen. Until then nothing is in your wallet.
4. **Buy credits.** Choose SMS or email, enter how many, and the screen shows the cost. The credits are added to your organisation at once.

**Cash** is handed to your provider, who records it and loads it straight away. There is nothing to send from the screen.

Rules that protect you and your provider:

- **Each reference can be used once.** A reference typed twice, even with different capitals, spaces or dashes, is refused. A statement reference can be used once for each account.
- **A payment you got wrong can be withdrawn** while it is waiting, and a refused one frees its reference, so you can send it again correctly.
- **You can have up to 5 payments waiting** at once.
- The date you paid must be in the last 90 days.
- A payment in ZWG is accepted into a ZWG account. Your provider works out the US dollars to load.

**For the system owner** (Platform Control → **Wallet Top-ups**):

- **Where they pay** lists your bank accounts and mobile money numbers, with the currency and instructions. Organisations see only the accounts in use, and can pay a method only into an account of the matching kind.
- **Waiting to be checked** lists each payment with the organisation, the account, the reference and a **Proof** button that opens the picture. **Load** puts the amount in the wallet (for a ZWG payment you enter the US dollars). **Refuse** needs a reason. Loading the same payment twice does nothing more.
- **Cash received**: choose the organisation and the amount, with a receipt number if you give one. It is loaded at once. A receipt number can be used once; without one the system makes one.
- **Organisations** shows each wallet's balance, what was loaded, what was spent and what is waiting. **History** lists every movement, and **Correct** adds or takes away an amount with a reason.
- **Prices** sets what one SMS credit and one email credit cost. An organisation with its own SMS price (on the SMS reselling screen) pays that for SMS.

Every wallet movement is written to a list that adds up to the balance, and the owner screens are closed to everyone else.

## 103. Connectors: joining another system without writing code

**Settings → Connectors.** A connector receives JSON from another system and turns it into calls to this system's own API, one item at a time. Anything a screen can do can be done by a step, because a step calls the same API, so it passes the same checks, permissions, numbering and audit trail.

**How another system uses it**

1. Make a **system key** (Settings → System Keys). It acts as the person who made it, so it can do only what that person may. A read-only key cannot send data in.
2. Make a connector and describe the mapping (below).
3. The other system sends its JSON: `POST /api/inbound/<connector number>` with the header `Authorization: Bearer <key>`, and `X-Branch-Id: <branch>` unless the connector names a branch.
4. The answer lists every item: done, skipped (already seen) or failed with the reason.

**The definition** is JSON:

```
{
  "itemsPath": "orders",          where the list is (leave out if the other system sends a list, or one item)
  "key": "{{number}}",            what makes an item unique: it is never done twice
  "steps": [                      the calls to make for each item, in order
    { "method": "GET",  "path": "/api/customers?q={{customer.name|urlencode}}" },
    { "method": "POST", "path": "/api/trade/invoices",
      "body": { "partyId": "{{steps[0].items[0].id}}", "documentDate": "{{date|date}}", "lines": { "$each": "items", "as": { "description": "{{description}}", "quantity": "{{qty|number}}", "unitPrice": "{{price|number}}" } } } },
    { "method": "POST", "path": "/api/trade/invoices/{{steps[1].id}}/post" }
  ]
}
```

- `{{name}}` is the item's field; `{{customer.address.city}}` goes deeper; `{{items[0].sku}}` picks from a list; `{{^.batchId}}` reads from the whole document; `{{steps[0].id}}` reads the answer of an earlier step.
- A value that stands alone keeps its type, so `"{{qty|number}}"` sends the number 4. Inside a sentence the value becomes text.
- Filters after a bar: `upper lower trim number int round:2 abs neg date bool default:x map:PAID=POSTED;OPEN=DRAFT replace:x:y urlencode`. `date` reads 2026-12-31, 31/12/2026, 31-12-2026, 2026/12/31, ISO date and time, and epoch seconds or milliseconds; a pattern can be given, for example `date:dd MMM yyyy`.
- `{"$each": "items", "as": {...}}` makes one object for each element of a list, for the lines of an invoice.
- A property whose value comes out empty is left out, so an optional field is simply not sent.
- A step can have `"when": "customer.id"` to run only if that field is present.

**Why it is safe to send twice.** An item that has a key is claimed before it is processed, so the same item sent twice, even in one message or by two servers at once, is done once. A failed item gives its key back, so it can be sent again when the cause is fixed.

**Trying it first.** The screen has starter definitions (customers, suppliers, products, a posted sales invoice with lines). **Try it on the sample** shows the calls that would be made for each item, without sending anything. A step that uses the answer of an earlier step (`steps[0].id`) shows empty in the trial, because no step is run.

**Limits.** A step can call only this system's own API under `/api/`, never a connector, a sign-in page or another host. Up to 500 items and 10 steps for each message. A key cannot reach settings, users and roles, logs or platform screens.

**Webhooks that send the data.** A webhook can now fetch the record that changed and reshape it, so the other system receives the JSON it expects and need not call back. In **Settings → Webhooks**, open *Send the data itself*:

- **Fetch the record from**: for example `/api/trade/invoices/{recordId}`, with a system key (read-only is enough; it is stored encrypted and never shown again).
- **Template**: the JSON to send, using the same language. The record is `data`, the event is `event`, and its number is `recordId`, for example `{"order": "{{data.reference}}", "total": "{{data.document.total|round:2}}"}`.
- **Try it** shows the result for a sample record. The message is signed as before.

If the record cannot be fetched, the message is retried after 1, 5, 30 and 120 minutes like any other.

## 104. Bulk messages to every kind of client

Bulk **SMS** can now go to **all customers** with a phone number, **all suppliers** with a phone number and **all loan clients**, as well as numbers typed in, clients behind on payments and clients with a running loan. Bulk **email** can go to all customers, all suppliers, **all loan clients** with an email address, or addresses typed in. `{name}` and `{company}` are filled in for each person.

An organisation can send only when SMS or bulk email has been switched on for it by its provider and it has credits. It buys credits with its wallet (section 102), or its provider adds them.

## 105. The loan calculator, and seeing the formulas before a reschedule

**Loan → Loan Calculator** works out any loan without saving anything. Enter the amount, the interest rate and what it is per (month, year, week or day), flat or reducing balance, how often it is repaid and how many instalments. A first due date, a processing fee, an insurance premium and penalty terms are optional, and **Start from a loan product** fills in a product's terms. It needs the permission *View Loan Calculator*, which everyone who can see loan applications was given.

The screen shows:

- **The result**: the first instalment, the total interest, the total to repay, what is paid out after the fee and insurance, and the **true cost for a year**.
- **How it is worked out**: every formula, with the loan's own numbers put in, step by step.
- **The same loan under flat and under reducing balance**, side by side.
- **The schedule**, with the balance after each instalment.
- **Other rules**: how penalties, paying early, due dates and rounding work for these terms.

**The formulas**

| | Flat | Reducing balance |
|---|---|---|
| Rate for one repayment, *i* | yearly rate ÷ (100 × repayments in a year) | the same |
| Interest | loan × *i* × number of instalments, shared evenly (the last instalment takes what rounding left) | balance owed at the start of the period × *i*, so it falls each time |
| Principal | loan ÷ number of instalments (the last takes what is left) | instalment − interest; the last instalment clears the balance |
| Instalment | principal + interest, the same every time | loan × *i* × (1 + *i*)^n ÷ ((1 + *i*)^n − 1), the same every time |

The yearly rate is the quoted rate times the periods in a year (5% a month is 60% a year). Repayments in a year are 12 monthly, 26 every two weeks, 52 weekly and 365 daily (on working days). A processing fee and an insurance premium are kept from the money paid out, and interest is not charged on them. Settling early costs the principal still owed, interest on instalments already due and penalties, less the interest that belongs to instalments not yet due.

**True cost for a year.** The same quoted rate costs more flat than on a reducing balance, because flat interest is charged on the whole loan even as it is paid down. The true cost is the rate that makes the instalments worth exactly the money paid out, including fees and insurance. Use it to compare two offers fairly. For example, 5% a month on 1,000 over 6 months costs 79.59% a year on a reducing balance and 153.31% flat.

**Before a reschedule.** On a running loan, **Reschedule** now has **Show the calculation**. It shows, without changing anything: the principal still owed that will be spread over the new instalments, the interest already due and the penalties that go on the first new instalment, the first new instalment in full, every formula for the loan's method, the other method for comparison, and the new schedule. Choose **Reschedule** only when you are satisfied. The schedule you saw is exactly the one that is created.

## 106. Sending invoices and credit notes to Palladium (or any system with its own web API)

Palladium Web Services takes a sales invoice at `POST /api/sales-invoices/process` and a credit note at `POST /api/ProcessCreditNote`. A **webhook** can send each one the moment it is posted, in Palladium's own field names, with no code.

**What you need from Palladium's provider first.** Its help page lists the fields but not these, which only they can tell you:

1. **How a caller is let in**: a key or token in a header (for example `Authorization: Bearer …` or an API key header), or a login. The webhook can send any headers.
2. **The data source name** that goes in `UniqueName`.
3. **That every customer and every stock item exists in Palladium with the same codes as here.** The invoice is sent with *our* customer code as `custNumber` and *our* product code as `partNumber`. The easiest way is to give the customers and products here the codes Palladium uses (customer and product codes can be typed or imported), or to import Palladium's lists once.
4. **The values it expects** for `location` (warehouse), `type` (for example Stock or Service), the tax codes, and whether `lineTotal` includes tax.
5. **Whether it refuses an invoice number it has already seen.** `UniquedocNo` carries our invoice number, so a message sent twice (after a timeout, say) is not taken twice if Palladium treats it as unique.

**Set it up**

1. **Settings → Webhooks → Connections to other systems.** Add a connection once: a name (for example *Palladium*), the **base address** (for example `http://192.0.2.10:8090`) and the **headers** the other system asks for, one per line, such as `Authorization: Bearer your-key`. Use **Test** to check that this server can reach the address; it shows what the address answered. Headers are stored encrypted and never shown again; the screen lists only their names.
2. **New webhook → Start from** *Palladium: send posted sales invoices*. It fills in the event (*Sales invoice posted*), the record to fetch (`/api/trade/invoices/{recordId}`) and a template of Palladium's fields.
3. In **Send to** pick the connection, and give only the **path**: `/api/sales-invoices/process`. The connection's base address and headers are used. (Without a connection, choose *A full address* and type it in.)
4. Make a **read-only system key** (Settings → System Keys) and paste it in *System key to fetch it with*. The webhook uses it to read the invoice it is about to send.
5. In the template change `UniqueName` to the data source, and `location`, `type` and the other constants to Palladium's values. Use **Try it** with the sample to see the exact JSON that would be sent.
6. Save, post a test invoice for a customer and a product that exist in both systems, and look at **Recent messages**: *SENT* means Palladium answered with a success code.
7. Repeat with *Palladium: send posted credit notes* (path `/api/ProcessCreditNote`). It carries the number of the invoice it reverses as `OriginalDocNumber`.

A header written on the webhook itself replaces a header of the same name on the connection. Changing a connection's address or headers changes every webhook that uses it. A connection that is switched off stops its webhooks, and they say so in *Recent messages*; a connection that a webhook still uses cannot be deleted. A message the other system refuses is tried again after 1, 5, 30 and 120 minutes, then marked *FAILED* with the reason it gave, so nothing is lost silently.

**http:// and https://.** Both are accepted, for connections and for full addresses, so a system that offers only http can still be connected. Plain http sends the invoice and the key unencrypted across the network, so use https wherever the other system offers it. Addresses inside this server's own network are always refused. The system owner can insist on https for the whole server by adding `app: webhooks: allow-http: false` to the settings file. The machine that runs this system must be able to reach the address and port.

**Not covered**

- Palladium answering a request with HTTP 200 but a failure inside its reply (for example `Success: 0`) is treated as sent.
- Bringing Palladium's customers, stock or prices *into* this system needs Palladium to offer a way to read them; the web service shown lists only posting endpoints.
- Lines with no product (a delivery charge, for instance) are sent without a `partNumber`; Palladium may need a stock code for them. Give such a charge a product here.

## 107. The public documentation page

Anyone can open **/documentation** on the site without signing in, and the sign-in page links to it ("Documentation and guides"). It offers the user manual, the product sheet, the production and accounting guide and the mine set-up guide as PDF downloads, and explains how to connect another system: system keys, connectors and webhooks, with a worked example.

The guides come from the `docs` folder. `tools/publish-guides.mjs` copies them into the frontend before it is built (`npm run build` does it), so rebuild the frontend after a guide changes. To add or remove a guide edit the list in that script and in `frontend/src/app/features/public/documentation.ts`. The guides for onboarding a client and for implementing a large lender are for your own team, so they are not on the public page.

## 108. Connectors that fetch their own data, and public APIs to try them on

A connector can now **fetch** its data instead of waiting for the other system to post it. In **Settings → Connectors**, under *Where the data comes from*, choose *This connector fetches it from an address*, and give either a **full address** or a **saved connection** (Settings → Webhooks → Connections, with its headers) and a path. Everything else is as before: the mapping, the key that stops an item being done twice, and the answer for each item.

- **Get a sample from the source** fetches the first items and puts them in the sample box, so the mapping is written against real data. **Try it on the sample** then shows what would be created.
- **Fetch now** (on the connector's row, after saving) fetches the source and creates the records, as if the other system had posted it. Run it again later and only new items are created, because every item with a key is remembered.
- A source is read with GET, up to 3 MB at a time (ask for a page, for example `?limit=50`). An address inside this server's own network is refused. A source that answers with an error, does not send JSON, or cannot be reached is reported with the reason, and nothing is created.
- Fetching runs as the person who presses the button, so it can create only what that person is allowed to create. It is not scheduled; press **Fetch now**, or have the other system post to the connector.

**Free public APIs to try connectors on** (they hold made-up data, need no account and no key). The starters *Test with a public API* fill in the definitions:

| API | Address | What it gives | Maps to |
|---|---|---|---|
| JSONPlaceholder | `https://jsonplaceholder.typicode.com/users` | 10 people with name, email, phone, city | customers |
| Fake Store | `https://fakestoreapi.com/products` | 20 products with title, price, category | products |
| DummyJSON users | `https://dummyjson.com/users?limit=20` | 20 people inside `users` (`itemsPath: users`) | customers or suppliers |
| DummyJSON products | `https://dummyjson.com/products?limit=20` | products inside `products`, with `sku`, `price`, `stock` | products |
| Random User | `https://randomuser.me/api/?results=10` | people inside `results`, name in `name.first` and `name.last` | customers |

Try them on a test company, not your real one: they create real customers and products. Each of the first three starters was run against its API and created 10, 20 and 20 records with none failing.

## 109. The field mapper: connectors without writing JSON, for anything Akery can create

In **Settings → Connectors**, the form has **Map the fields by choosing, without writing JSON**. It writes the definition for you.

1. Put a **sample** of the other system's data in the sample box: press **Get a sample from the source** if the connector fetches from an address, or paste one.
2. Open the mapper and choose **what to create**. *Most used* lists customers, suppliers, products and sales invoices. Below it is **every other place in Akery where a record can be created**, grouped (about 90): journals, bank accounts, receipts and payments, cash spent or received, supplier bills, quotations and orders, stock adjustments and transfers, loan clients, loan applications and repayments in bulk, payroll employees and pay items, rental leases, fixed assets, projects, tax codes, units, warehouses, and more. Type in **Find in the list** to narrow it.
3. It finds the list of items in the sample, guesses which field of the other system fits each of ours (it knows the usual names, and also matches a field that ends with ours, such as `tax_code` for *code*), and shows them in a table. For each field choose a field from the dropdown, *Not sent*, *Always this* (for a field that takes one of a few words), or *Text I write*, in which you can join fields: `{{firstName}} {{lastName}}`. A value in **If empty, use** is sent when the other system leaves the field out.
4. A field marked *a customer, found by name or code* (a supplier, product, ledger account, branch, tax code, loan client, employee…) holds the number of a record here. Choose **Find the … here by** and the other system's field: the connector searches for the record and uses the **one whose code or name is exactly** what was sent. A name that only contains the value is never taken, none found fails that item with the reason, and two found are reported, never guessed between. So the records must exist first.
5. A place with lines (a journal's lines, a bill's lines, a list of rows) shows a section for each list: say where the list is in the sample and map the fields of each line. A field inside a line can be looked up too, for example the account of each journal line by its code: the connector finds each line's record before it makes the document, and an item whose line names something that does not exist fails, naming the line.
6. Choose **what makes an item unique**, so it is never made twice if the other system sends it again.
7. **Use this mapping** writes the definition into the box below and shows what would be created for the sample. Nothing is created until you save the connector and data arrives.

Numbers, dates and yes/no values are converted for you, so `"1,500.00"` becomes the number 1500 and `12/12/2026` becomes 2026-12-12. A yes/no that a record insists on is sent as *on* for active or enabled and *off* for the rest, unless you choose otherwise. If Akery refuses an item because a field is missing or the wrong kind of value, the item's answer names the field and shows what was sent.

**Sales invoices** have their own layout: choose the field that names the customer (found by name or code), the date, the currency and their reference, where the lines are and each line's description, quantity and price, a **tax on every line**, and whether to **post** the invoice.

**Not covered.** Adding something to an *existing* record by its number, such as the repayment of one loan, a guarantor of one client, or a task of one project, is not in the list; for loan repayments use *Lending / repayments / bulk*, which takes the loan number in each row. Anything the mapper cannot say, such as a second step, can still be written in the JSON below it.

**When the API changes.** The list of places comes from `backend/src/main/resources/connector-catalog.json`, written from the API's own description. After adding or changing a place where records are created, run `node tools/build-catalog.mjs` against a development server and commit the file. The test `tests/catalog-smoke.mjs` fails when it has fallen behind.

## 110. Fleet

For businesses that run trucks, vans and cars: who drives what, what is due to be done to each vehicle, what fuel and repairs cost, and which papers are about to run out. Find it under **Fleet** in the menu. Choose a branch before you enter fuel or repairs you want posted to the books.

### Set up (once)
1. **Fleet Lists**: check the choices in the drop-down boxes (vehicle types, fuels, kinds of work, kinds of paper, licence classes, tyre positions and the checks of a pre-trip inspection) and **add your own**: a "Crane truck", a "Cross-border permit", "Check the tracker". See section 112.
2. **Drivers**: name, phone, licence number, class and **licence expiry**.
3. **Vehicles**: a short fleet code (such as T01), registration number, make and model, type, fuel, ownership (owned, leased, hired in, owner-operator), tank size, **load capacity in kg**, tyre count, GPS tracker id and the **odometer now**. Add the usual driver. Every vehicle gets a cost centre of its own, so everything it earns and costs can be read together.
4. **Maintenance Plan**: for each vehicle, what must be done and how often: *Routine service every 10,000 km or every 6 months*, *Brakes every 40,000 km*, *Tyres rotated every 20,000 km*. Give the reading and date it was last done. **Copy** a plan to another vehicle so you do not retype it.
5. **Insurance & Licences**: add each paper with its expiry date. When you renew, add the new paper: the old one stops warning you.

### Each day
- **Inspections**: the driver's check before leaving. The list of checks is yours. Untick anything not right and say what is wrong. One failed item fails the inspection, and the vehicle shows in red on the overview until a later check passes.
- **Fuel**: each fill-up with the vehicle, driver, litres, total paid and odometer. The screen works out the kilometres since the last fill-up and the **litres per 100 km**. The odometer cannot go backwards.
- **Services & Repairs**: what was done, who did it, the **labour** and **parts** (the total is added up), a work order number and the odometer. A service of a kind in the vehicle's plan **restarts that plan line** from today's reading, so you never update the plan by hand.
- **Tyres**: each tyre by serial number, brand and size, where it is fitted and the odometer when it went on. The system shows the **kilometres it has run**. One tyre per wheel position at a time: take it off (worn, burst, rotated) before fitting another.
- **Incidents**: accidents, breakdowns, fines and thefts, with the cost and whether it is settled.
- To have a fill-up or a repair **posted to the books**, choose **Paid from** (a bank, cash or payable account). The system debits *Fuel* or *Vehicle repairs and servicing*, tagged with that vehicle's cost centre, and credits the account you chose. Leave it empty to only record it, for example when the cost arrives later as a supplier bill. Deleting a posted fill-up or repair reverses its posting.

### Fleet Overview
Vehicles on the road and in the workshop, open incidents and the cost of the last 30 days. **Needs attention** lists: papers and driving licences that have expired or expire within 30 days; **plan lines that are overdue or due within 500 km or 14 days**; vehicles whose last inspection failed; and **fuel use jumping more than a quarter above what that vehicle usually burns** (a leak, a different route, or fuel theft). The bell on top shows papers about to expire.
**Cost of each vehicle** (choose dates) gives fuel, litres, repairs, incidents, kilometres covered, **cost per km** and litres per 100 km, and can be printed.

- Plan states: *OK*, *Due soon*, *Overdue*, and *No history* until a last date or reading is given.
- Kilometres in the cost report come from the lowest and highest odometer readings in the period, so enter readings regularly for a true figure.
- Litres per 100 km compares a full tank with the fill-up before it. Part fills are recorded but do not give a figure.
- A vehicle's income and costs in the books are found under **Cost Centres**: jobs invoiced on that vehicle land in the same cost centre as its fuel, repairs and trip expenses.
- Roles that manage **Projects** are given the Fleet rights when the system is updated. Others can be given them under **Roles**.

## 111. Logistics

For transport and delivery businesses, and for any business that delivers its own goods: quote, book, plan, dispatch, follow, deliver, invoice and claim. It uses the vehicles and drivers from section 110. Find it under **Logistics**.

### Set up (once)
1. **Logistics Lists**: cargo types, service levels, package types, extra charges, trip expenses, reasons a delivery fails, kinds of claim and **border posts**. Add yours (section 112).
2. **Customers** and, for work you give to other hauliers, **Suppliers**.
3. **Rate Cards**: what you charge for a route or a kind of load: a price per trip, per kilometre, per tonne or per kilogram, with a minimum charge. *Harare to Bulawayo, 300 a trip, minimum 250.*

### A job from start to finish
1. **Transport Jobs > New job**: the customer, what is being moved (and its cargo type, packing, weight, volume, declared value), where from and to, who receives it, the service level and due date. Tick **Crosses a border** to choose the border post and enter the customs reference. Choose a **rate card** and press **Price it from the rate card**, or type the price. The job gets a number (JOB/…) and a **tracking code**.
2. **Add a stop** for a job that collects or drops in several places. Stops are completed one by one on the road; a job cannot be marked delivered while a stop is still to do (complete or skip it).
3. **Add a charge** as extras arise: *waiting time, fuel surcharge, border fees, loading*. Charges can be added until the job is invoiced.
4. **Send it out**, one of three ways:
   - **Dispatch** on a vehicle and driver. The system refuses a vehicle that is off the road, already out, or **over its load capacity**, and a driver whose **licence has expired** or who is already out.
   - Plan it on a **trip** with other jobs (below).
   - **Give to another carrier**: choose the hired-in haulier (a supplier), their vehicle and driver, and what they charge you. The job is followed like any other, and the **margin** (what you charge less what they charge) shows on the job and the overview.
5. While it is on the road, **Add an update**. Tick *Show it to the customer* for updates they may see.
6. **Mark delivered**: who received it and their ID number, kilometres driven and the odometer (this updates the vehicle's reading). If it could not be delivered, choose **Not delivered**, pick the **reason from your list** (customer not there, wrong address, refused, breakdown, road closed…) and say what happened. **Reschedule** puts the job back to booked.
7. **Raise invoice**: makes a **draft sales invoice** for the customer: a line for the freight and **a line for each extra charge**, on *Freight and transport income* and tagged with the vehicle's cost centre. Open it under Sales invoices to review and post it. A job is invoiced once.
8. **Print waybill** gives the driver a paper to be signed on delivery.

### Trips
A trip is one run of a vehicle and driver that carries **several jobs**: a groupage load, a delivery round, a long haul with drops on the way.
1. **Trips > New trip**: the vehicle, the driver, when it leaves, the **advance** given to the driver (and its currency) and the booked jobs to carry. Jobs can be added or taken off while the trip is only planned.
2. **Start the trip**: the vehicle, driver and the **total weight of all the jobs** are checked once, and every job goes on the road.
3. Each job is delivered or marked not delivered as usual. Record the road costs as they happen under **Add expense** (tolls, border fees, driver allowance, parking, repairs on the road).
4. **Complete the trip** when every job has been delivered or has failed. Enter the odometer at the end.
5. The **settlement** shows the advance less what was spent: *the driver returns 58* or *the driver is owed 12*. The trip also shows the income of its jobs and its expenses.

### Trip Expenses
Every cost of the road, of a trip, a job or a vehicle, with its date and kind from your list. Choose **Paid from** to post it to the books (*Trip costs*), against the vehicle's cost centre; leave it empty to only record it. Deleting a posted expense reverses its posting.

### Claims
Goods damaged, short or late: the job, the kind, the amount, what happened, and later how it was settled. Open claims show on the overview.

### The customer's tracking link
Open a job and choose **Copy link**. The customer can open it on any phone with no sign-in: they see the cargo, the route, the stage (booked, on the road, delivered), the expected date, who received it and the updates marked for them. They never see the price, extra charges, your internal notes or other customers' jobs. The link holds a 14-character random code, and a computer that keeps trying codes that do not exist is slowed down.

### Logistics Overview
- **Counts**: booked, on the road, **late**, delivered but not invoiced, open claims, and the **on-time percentage** of the last 30 days, with what was delivered.
- **Planning board**: each vehicle as *free*, *on the road* (with the driver, where it is going, its jobs and load against capacity) or *off the road*, and the booked jobs still **waiting for a vehicle**, soonest due first.
- **Performance** (choose dates): each vehicle's jobs, jobs on time, kilometres, income (freight and charges), the fuel, repairs and trip expenses it cost, and what is left; **hired-in carriers** with your margin; your **best customers**; and each driver's jobs and on-time deliveries.

- On time means delivered on or before the due date. A job with no due date counts as on time.
- Users who raise sales invoices are given the Logistics rights when the system is updated. Others can be given them under **Roles**.

### Fleet and Logistics in the accounts

Everything in Fleet and Logistics that involves money reaches the books, tagged to the right vehicle, and nothing is left outside them without you being told.

- **Costs of a vehicle or a trip** (fuel, repairs, tolls, border fees, allowances) are posted one of two ways when you enter them: **Paid from an account** (a bank, cash or payable account: the expense is posted at once) or **On a supplier's bill** (a draft supplier bill is made for the accountant to review and post). The expense is charged to the **vehicle's cost centre**. Entered with neither, the cost is only recorded, and **Fleet and the Books** (or **Logistics and the Books**) lists it so you can post it later.
- **Hired-in carrier**: **Raise the carrier's bill** on the job makes a draft supplier bill for what they charge, on *Subcontracted haulage*, so what you owe them is in the accounts and the margin on the job is real.
- **VAT on freight**: choose a VAT code on the job, or on the rate card (jobs booked from it take it). The freight and every extra charge on the invoice carry it.
- **Claims**: once the job is invoiced, **Raise a credit note** on a claim makes a draft credit note against the invoice for the amount claimed, so what you give back reduces what the customer owes.
- **Vehicles as assets**: a vehicle with a purchase date and cost can be **registered as a fixed asset**. Its depreciation is then posted every month with the monthly depreciation run, **charged to that vehicle's cost centre**, so depreciation is part of what the vehicle costs.
- **Books check**: the Books screen lists every kind of record not yet in the accounts: fill-ups, repairs and trip expenses not posted, supplier bills and freight invoices waiting to be posted, delivered jobs not invoiced, hired-in jobs whose carrier has no bill, and vehicles not on the asset register. An amber note on both overview screens tells you when there is something to do. Each cost listed has a **Post** button: choose the account or supplier.
- **Profit by vehicle, from the ledger**: for dates you choose, each vehicle's income (freight invoices), its costs by account (fuel, repairs, road costs, bills, depreciation) and its profit. It reads the posted journals by cost centre, so it is what the accounts say. It is in the base currency, and does not include costs not yet posted.
- Deleting a cost that was posted from an account reverses its journal. A cost that is on a supplier bill is not deleted from here: void or correct the bill.

## 112. Lists: the choices in the drop-down boxes

The choices in the drop-down boxes of Fleet, Logistics and Rentals are **not fixed**: each company keeps its own lists and adds to them. Find them under **Fleet Lists**, **Logistics Lists** and **Rental Lists**.

1. Open the lists screen. Each row is one choice. Use **List** (the filter at the top) to see just one list, such as *Cargo types*.
2. **Add**: choose the list, type the name (*Mining equipment*), and optionally the order it appears in. The choice is offered at once everywhere that list is used.
3. **Edit** a choice to rename it, change its order or switch it off. Renaming changes how it reads on every record that already uses it. A choice is **never deleted**, because records already use it: switch it off and it is no longer offered.
4. The first time a company uses a list, the usual choices are put in for it, so a new company starts with sensible lists and can change them.

**Fleet:** vehicle types, fuel types, ownership, kinds of service and repair, kinds of paper, kinds of incident, driving licence classes, tyre positions, pre-trip inspection checks.
**Logistics:** cargo types, service levels, package types, extra charges, trip expenses, reasons a delivery fails, kinds of claim, border posts.
**Rentals:** kinds of unit (flat, house, shop, office, warehouse, stand…) and kinds of meter.

- Choices that drive the system's own rules, such as the stages of a job (booked, on the road, delivered) or a vehicle's state (active, in the workshop, off the road), are not lists, because the program behaves differently for each.
- The same lists screens need the right to **view**, **add** and **edit** under Roles.

## 113. School fees

For schools, colleges and nurseries: enrol students, set the fees of each grade, bill every term to the parents with one invoice for each family, take the money like any other receipt, and chase the families who are behind. It is under **School Fees** in the menu. Choose a branch before you add students or bill.

### Set up (once)
1. **School Lists**: the choices in the drop-down boxes: grades and forms (ECD A to Form 6), kinds of fee, day or boarding, kinds of discount, reasons for leaving. Add your own (a "Form 5 Sciences", a "Computer lab" fee). See section 112.
2. **Customers**: every parent or guardian who pays is a **customer**. Add them with their phone number (it is used for reminders). One customer can have several children at the school.
3. **Terms**: each term with its start, end and the **date the fees are due**.
4. **Classes**: the class name (Form 1 Blue), its grade and the class teacher.
5. **Fee Structure**: what is charged each term. A fee can be for **one grade** or all, for **boarders only** or everyone, for **one term** or every term. *Tuition Form 1: 500. Boarding (boarders): 300. Development levy (everyone): 50.* A fee in a different currency is billed on its own invoice.

### Enrol students
**Students > Add**: name, gender, date of birth, class, **parent or guardian** (a customer) and day, boarder or flexi. The student gets an admission number (STU/…). Edit a student to change class, mark them *suspended*, or when they leave say **why** (transferred, fees, completed school). A student who has left is no longer billed.
**Discounts & Bursaries**: a percentage off all of a student's fees, for every term or one term: *sibling discount 10%, staff child 25%, bursary 50%, scholarship 100%*. Several discounts add up, up to 100%.

### Bill a term
1. **Bill a Term**: choose the term (and a class, or the whole school). The screen shows **exactly who will be billed and how much**: each student's fees, the discount and what is to pay, the number of families and the total.
2. Students for whom **no fee applies** are listed in amber, so a missing fee for a grade is not discovered later.
3. **Bill N students** raises **one sales invoice for each family**, with a line for every fee of every child (*Tuition: Rudo Moyo (Form 1 Blue)*), the discount on the lines, due on the term's due date. Tick *Post the invoices now* to post them; otherwise they stay drafts to review.
4. A student is billed **once for a term**. If you add a student later, bill the term again: only the new ones are billed. A closed term cannot be billed.
5. The fees are income on **School fees income**, and the invoices are ordinary sales invoices: they can be fiscalised, emailed and appear on the customer's statement.

### Taking the money
Take fees with **Receipts** like any other customer payment: choose the parent, the account the money went into, and the invoice. A part payment is fine. The student list shows what is **owing** for each student, and the parent's statement under Customers shows every invoice and payment.

### School Overview and reports
- **School Overview**: students enrolled, how many are **not yet billed** this term, how much has been billed, collected and is owing, and how many families are past the due date. **Move a class up** at the end of the year: everyone in *Grade 3A* moves to *Grade 4A* in one step, or the last year is marked as having completed school.
- **School Reports > Arrears**: every family that owes, with their children, phone number, how much, since when and how many days late. Tick *Only those past the due date* for the families who are behind.
- **Remind the parents by SMS**: *Preview the messages* shows exactly what each parent will get (*Dear Mrs Moyo, school fees of USD 575.00 for Rudo Moyo are outstanding at Hillside Academy…*). *Send the reminders* sends them using the organisation's SMS credits. A family never gets the same reminder twice in a day, and families without a phone number are counted so you can phone them. SMS must be switched on for your organisation.
- **Collected by class**: for a term, what each class was billed, has paid and still owes, with the percentage collected.
- **Enrolment**: active students counted by grade and by day or boarding, boys and girls.

- A discount is a percentage of the fees; a fixed-amount bursary is entered as the percentage it works out to.
- The roles that raise sales invoices are given the School Fees rights when the system is updated. Others can be given them under **Roles**.
- Fees are billed for the whole term. Part-term fees (a student who joins in week 6) are adjusted with a discount for that student and term, or with a one-off invoice.

### Examination entries (ZIMSEC and other boards)
For Grade 7, O-Level and A-Level sittings, and Cambridge or other boards.
1. **Examinations > Add**: the session (*November 2027 O-Level*), the board, the level, the **fee for each subject** (or one fee for the whole entry), a **late fee**, the day entries close and the school's centre number.
2. **Exam Entries**: choose the session and **Enter students**: choose a class, tick the students (or *everyone in the class*) and the **subjects**. The subjects come from a list you can add to (English Language, Mathematics, Shona, Ndebele, Combined Science, Principles of Accounts and the rest). Each candidate's fee is worked out (*5 subjects x 25 = 125*), plus the late fee if the entry is after the deadline.
3. Type each candidate's **candidate number** as the board gives it. Change one candidate's subjects (the fee follows) or **withdraw** them, until the entry is billed.
4. **Bill**: one invoice for each family. The fees are **not income**: they are collected for the board, so they go to **Examination fees held for the examining boards** (a liability) until you pay them over. When you pay the board, record the payment against that account.
5. The screen shows the candidates, subject entries, fees, how much is billed, collected (**the amount to pay over to the board**) and what parents still owe. **Print the candidate list** (with admission number, ID number, class, candidate number and subjects) or save it as a CSV for the board.
- Once an entry is billed its subjects and the fee cannot change: use a credit note on the invoice.

### Trips and tours
1. **Trips > Add**: the trip, where it goes, the dates, the **cost for each student**, the number of places, the day consent and payment are due, and the teacher in charge. Each trip gets **a cost centre of its own**.
2. **Trip Bookings**: choose the trip and **Book students** (a class at a time). Tick *the parents have consented* and say **who gave the consent**. A trip refuses bookings once it is full. A booking without consent shows *not yet*, and **Consent given** records it later.
3. **Bill**: students whose parents have consented are billed, one invoice for each family, to **Trip and excursion income**, with the lines tagged to the trip. Students without consent are not billed.
4. The teacher's list shows each student's **emergency contact and phone and medical notes** (print it for the trip). The trip's cards show what is billed, collected, the **costs** paid for it and its **surplus or loss**.
5. To record what the trip costs (the bus, meals, entry fees), enter the supplier's bill and **choose the trip's cost centre** on the line: the costs then appear against the trip.

### Boarding and accommodation
1. **Hostels**: each boarding house with its number of beds, **boys or girls**, and the warden.
2. Mark students as **boarder** (or flexi) on their record. **Accommodation > Add**: the student, the hostel, the room and the bed. A hostel that is **full**, one **for the other sex**, a bed that is **taken**, or a student who is not a boarder is refused. A student has one place at a time: to move them, edit the place; to end a stay, give the last day.
3. **School Reports > Hostels** shows how full each hostel is. **Boarders without a bed** lists boarders who have no place. The students list shows each student's hostel.
4. The boarding **fee** is set in the Fee Structure for boarders as usual; it goes to **Boarding and accommodation income**.

### What the school keeps about each student
The student's record holds the **birth certificate or ID number, previous school, emergency contact and phone, and medical notes** as well as the parent and class. The exam list uses the ID number; the trip list uses the emergency contact and the medical notes.

### Where each kind of fee goes: Fee Accounts
**Fee Accounts** shows the account every kind of fee is posted to, and lets you change it:
| Kind of fee | Usual account |
|---|---|
| Tuition, levy, sports and the rest | School fees income |
| Boarding | Boarding and accommodation income |
| Trips | Trip and excursion income |
| Examination fees | Examination fees held for the examining boards (a liability: money you owe the board) |
Choose any income or liability account of yours for a kind of fee and everything billed from then on goes there. Fees already billed stay where they were posted.

## 114. Licensing: plans, modules, users and trials

How the owner of the system decides what each organisation may use, and how an organisation sees and asks for more. The plan to run it as a business is in `docs/BUSINESS_MODEL.md`.

### What a licence is
Each organisation has a **subscription** with a **plan**. The plan decides:
- the **modules** it can use (the accounting essentials, sales, purchases, stock, customers, reports and settings are in every plan; the others, such as payroll, CRM, loans, rentals, fleet, logistics and school fees, are in the plan or bought as add-ons);
- how many **users** and **branches** it may have;
- whether it is on a **trial** that ends on a date.
What is not licensed **disappears from the menu and the system refuses it**, even if someone types its address. A new user or branch past the limit is refused, with a message that says what to do.

### The owner's side (Platform Control)
1. **Subscriptions and revenue**: the plans (price, setup fee, users, branches, storage), the add-ons, each organisation's subscription (plan, trial or active, billing cycle, discount, add-ons), monthly billing, payments, costs and the revenue overview.
2. **Licensing > Plans and modules**: tick the modules of each plan, or *Every module*. **Link each add-on to a module**: giving an organisation that add-on then switches the module on. The starting plans are Starter, Business, Lender, Property manager, Transport and fleet, School and Enterprise; change them freely.
3. **Licensing > Organisations**: for each organisation, its plan, status, **days left of a trial**, users and branches used against the limit (red when full), the modules it has, and what it owes. Tick **enforced** to apply its limits. Organisations that were subscribed **before** this arrived start **not enforced**, so nothing is switched off under them; an organisation with no plan is never limited.
4. **Licensing > Requests**: organisations ask for modules, more users or branches, or a different plan. **Approve** adds it to their subscription and switches it on at once; **Decline** tells them why. Agree the price with them first: it follows the add-on's price at the next billing.
5. **Licensing > New sign-ups**: choose a plan that new sign-ups try **free for a number of days**, and the sentence shown to them about how to carry on (how to pay). Leave the plan empty for no trial and no limits, as before.
6. A trial that has ended, or a cancelled or suspended subscription, **blocks the organisation** from working until you activate it again. It can still open *My Licence*, which says why. Their records are kept.

### The organisation's side: My Licence (Settings)
Shows the plan and its status (with the trial end date), **users and branches used against the limit**, every module with where it comes from (*in your plan*, *bought as an add-on*, *not in your licence* with the add-on's monthly price), and what is owed to the provider.
**Ask for more**: a module (press *Ask for it* beside it), more users, more branches or a different plan. The provider answers; the status shows under *Your requests*.

- A licence is worked out from the subscription each time someone works, and changes apply within seconds. Changing a plan's modules affects every organisation on it.
- The limits count **active users** and **branches**. A user who has left should be switched off to free the place.
- The first user of every organisation, the Super Admin, counts as a user.

## 115. Setup Assistant and module accounts

**Setup Assistant** (**Accounting → Setup Assistant**). Describe the business in your own words and press **Suggest my setup**. You get the parts of the system to set up accounts for, any extra accounts, the financial year and VAT. Untick what does not fit and press **Set it up**: it loads the standard chart (if you have none), adds the accounts, opens the year and adds VAT. Nothing already there is changed. The system owner can paste a Gemini key on this screen so the suggestions are written by AI; only the description is sent to Google. Without a key, simple rules make them.

**Module accounts** (**Accounting → Module Accounts**). Where each part of the system posts (sales, till, fleet, logistics, school fees, rentals, payroll). **Load system accounts** creates whatever is missing; the drop-down chooses another account of the same type; **+ Own** creates your own account and uses it. Old entries stay where they were posted.

**Front page.** People who are not signed in see a front page about the system, with **Sign in** and **Start free**.

## 116. Document Management

**Document Library** (**Document → Document Library**). Folders on the left, search on top. Search looks at titles, references, tags, file names, customer or supplier names and the words inside PDF, Word, Excel, PowerPoint and text files (not scanned pictures).

- **Upload:** choose the file, title, folder and type; optionally tags, a customer or supplier, and an expiry or review date. Each document gets a reference (DOC-00001).
- **Open** a document to download or preview it, see its versions, approvals and history.
- **Check out** stops others changing it while you work. **New version** keeps the old file and sends the document back to Draft.
- **Send for approval** on a route. Each step is a review, approval or signature, by a role or a named person, in order. Rejecting needs a reason. You cannot approve or sign what you sent yourself. Signing needs your name and password, and records the file's fingerprint.
- **Archive** keeps it but marks it finished. **Delete** hides it and keeps the history, and is refused while the folder's retention period runs.

**Folders and Approval Routes** (administrators). Make folders (a department each, with sub-folders), limit a folder to certain roles (read, or read and change), set how long to keep, and build approval routes.

**Document Lists** holds the document types. **Document Audit Trail** shows who did what, when and from where. The bell shows documents waiting for you, and the library shows those expiring within 60 days.

## 117. Retail at the till: cards, offers, loyalty, vouchers, accounts and scales

**Payment methods** (**Settings → Payment Methods**). Add EcoCash, Swipe, bank transfer and so on, each with the account its money goes into. **Kind at the till** = CARD for a swipe machine; the till then asks for the slip reference, which is kept and printed. Tick **Cashier must type the reference** for any other method. The till does not talk to the card machine: take the payment on the machine first, then type its reference.

**Promotions and coupons** (**Sales → Promotions & Coupons**). PERCENT (value % off), AMOUNT (value off each item), MULTIBUY (buy N for a price), BUY_GET (buy N get M free). Limit one to a product or a category, to dates, days of the week or hours. With a **coupon code** it applies only when the cashier types the code. The till picks the best offer for each line (offers are not added together, and a bigger manual discount wins). Offline, sales are taken without offers.

**Loyalty** (**Sales → Retail Settings**). Switch it on and set points per 1 spent, what a point is worth and the smallest balance that can be used. Give cards with **New card** at the till or under **Loyalty Members**. Scan the card into the search box, or choose the customer. **Loyalty points** then appears as a way to pay.

**Gift vouchers.** **Sell voucher** at the till takes the money and gives a number (valid one year). To spend it, type the number under **Gift voucher**. Any balance stays on it.

**Selling on account.** Set a **credit limit** on the customer. **On account** then appears at the till, and the system refuses to go over the limit. They pay later with a receipt.

**Returns.** Money is only given back up to what was paid in money. The rest goes back as a **gift voucher**, or comes **off the account** for sales on account. Points earned on returned goods are taken back.

**Weighing scale.** In Retail Settings give the two digits your scale's labels start with. Scanning a label adds the item with its weight.

**In the books.** Unused vouchers and points are money the shop owes (accounts 2290 and 2291); points given cost 6780. The accounts are made the first time they are needed.

## 118. Choosing modules, and giving change other ways

**At sign-up** the visitor can describe the business and press **Suggest for me** (Gemini when the owner has saved a key, otherwise simple word rules; limited to 10 tries an hour per computer). A new organisation ticks what it needs (lending, school fees, point of sale and so on) and sees only that, plus users, organisation, settings and audit. If Accounting is not ticked, the chart of accounts and this year and next are still made, and every transaction posts to them behind the scenes. A school, rental or transport business also gets the invoice, receipt and customer screens it needs. With only one module, its screens are listed directly in the sidebar.

**Switching on more** (system owner): **Licensing → Organisations → Menu modules** on the client's row, tick what they should see, or **Everything the plan allows**. Approving a client's module request under Licensing also switches it on. A plan's limits still apply. Organisations that existed before this keep everything.

**Change at the till.** On each payment method that may be used to hand back change (**Settings → Payment Methods**: EcoCash, InnBucks, Airtime…), tick **The till may give change this way**. Make Airtime a method whose account holds your airtime stock. When change is due, open **No small change? Give it another way**, enter how much goes each way (**Gift voucher** keeps it as a shop voucher) and the phone number where asked. The system does **not** send the money or airtime: send it from your phone or agent line first, then record it. The notes stay in the drawer, the wallet or airtime account is reduced, and the slip shows it.

## 119. Car rental

The cars are Fleet vehicles: add each under **Fleet → Vehicles**, then give it a price under **Car Rental → Cars and Rates** (per day, per week, free kilometres a day and the price of extra ones, the charge for each missing eighth of a tank, and the deposit). Categories and extras are yours to edit under **Car Rental Lists**.

**Bookings and Returns:**
1. **New booking:** car, customer, driver and licence, when it goes out and is due back, extras. Two bookings cannot overlap, and the licence must outlast the hire.
2. **Deposit:** take it into a cash or bank account. It is money you owe back, not income. The car cannot leave without it.
3. **Hand over:** odometer and fuel.
4. **Take back:** odometer, fuel, time and any damage. The system works out days or weeks, extra kilometres, fuel, extras and damage, and makes a **draft invoice**. Check it and post it under **Sales → Invoices**.
5. **Use deposit** pays the posted invoice from the deposit; **Refund** gives back the rest.

**More at the desk.** **Find a free car** lists what is available for any dates with the price. Tick **Quotation only** to price without holding the car, then **Confirm**. Click a booking number for its page: print the quotation or agreement, take the signature on screen, attach the ID, licence and damage photos, **extend** the hire, **swap** the car after a breakdown (kilometres add up), or **block** a customer. **Calendar** shows the fleet by day. **Fines and tolls** finds who had the car and invoices them with your fee. **Season and company rates**: a customer's own price wins, then a season, then the usual price. **Earnings and terms** shows days out, how busy, income, fuel, repairs and profit for each car, and holds the agreement terms, excess and youngest age.

Amounts are in your base currency.

## 120. Insurance brokerage

For brokers and agents selling insurers' policies (not for underwriters).

**Set up:** **Insurers** with their usual commission, **Agents** with their share of it, classes under **Insurance Lists**, and under **Money and reports** the stamp duty and levy rates (check them with your accountant), the days of grace and your wording.

**Quotations.** **New policy**, tick **Quotation only**. **Quote another insurer** adds a second price for the same risk; open one to print the comparison. **Client accepts this one** makes it a policy and sets the others aside.

**Premiums.** **Bill premiums due** invoices every period that has fallen due (from the start date), with duty and levies on top. Commission is your income; the rest is owed to the insurer. Record what clients pay as receipts. **Lapse unpaid** marks policies with premiums unpaid beyond the days of grace; open one to **Reinstate**.

**Changes.** Open a policy to **Endorse** it (the difference for the rest of the billed period is charged or credited), **Cancel** it with or without refunding the unused premium, attach proposal forms and IDs, and print the schedule or a renewal notice.

**Renewals** lists what ends soon; preview or send SMS reminders (needs an SMS account), then **Renew** from the list of policies.

**Claims:** record the claim, then **Update** it as it moves (approval needs an amount). Claim money that passes through you is recorded as received and paid on; it is held, never income.

**Money and reports:** pay each insurer what paid premiums leave due, with the **Schedule** to send along; pay agents their share; see business by insurer, class and agent, premiums owing by age, and claims experience.

## 121. Backups

**Database Backups** (system owner). A backup runs every night, and catches up if the computer was off. It saves the database and, when files are kept on this server, the uploaded files. Set **Second copy to** to another drive or a synced folder: a backup on the same disk is lost with the disk. A warning shows on the page and on the bell when a backup fails or none has succeeded for a day. Copies are kept 30 days. Test a restore from time to time.

## 122. Construction

For builders and contractors. Choose the **Construction** module for the organisation, and choose a branch at the top before anything that posts to the accounts.

**Projects and Job Costing** lists every tender and job with its progress, spend against budget and certified value. A job turns red when it is past its end date or over budget, amber when spending runs ahead of the work. **New project or tender** takes a code, client, type, site, manager, dates and retention percentage. Each job gets its own cost centre.

On a job:

- **Bill of quantities:** items with unit, quantity, your price, your cost and kind of cost. The cost is the budget. **Print quotation** shows prices only. **Import from Excel** adds many items at once (**Excel template** gives the headings). Enter *% done* as work proceeds. Items cannot be removed once a claim exists.
- **Programme:** activities with dates, who does them and progress. Tick what each one **starts after**: when an earlier one finishes later, the ones waiting move too. **Critical** marks those that cannot slip without delaying the finish.
- **Materials and plant:** materials from stock come off stock onto the job; plant is charged at a rate per hour or day. Materials bought straight for the site go on the supplier's bill with the job as cost centre.
- **Subcontractors:** an agreed price and retention. **Certify work** makes a draft supplier bill net of retention; **Release retention** bills it later. The job carries the cost as soon as the work is certified; posting the bill does not count it again.
- **Variations and claims:** an approved variation adds to the contract, budget and end date. **Claim for work done** makes a draft invoice for the work to date plus approved variations, less earlier claims, holding retention. **Release retention** invoices it at handover.
- **A job already running:** before its first claim, enter what was claimed before and the retention still held, so it is not billed again. Nothing is posted; put the balances in your opening balances.
- **Site diary** and **Drawings and files.**

**Timesheets:** choose the job and week, type hours and overtime, **Save the week**, then **Approve and charge to the job**. Approved days are locked. **Record wages paid** pays what is approved and unpaid, holding back NSSA and PAYE for employees (worked on everything paid that month) and charging the employer's share to the jobs. The month's figures for the returns download to Excel.

**Site Workers** holds names, trades and rates. **Claims and Certificates** lists every claim and what is owed. **Construction Lists** holds project types and trades.

The tax table under **Payroll > Tax Tables** must be checked and confirmed first. Tax credits and benefits are not applied to site wages.

## 123. Searching long lists

Any drop-down with more than a few choices opens with a search box. Type part of the name, then click it or press Enter. Arrow keys move through the list and Escape closes it.

## 124. Farming

For crop and livestock farmers. Choose the **Farming** module for the organisation, and choose a branch at the top before anything that posts to the accounts.

**Fields** holds your land: area in hectares, where it is and how you hold it. **Rainfall** is rain by day, for the whole farm or one field.

**Crops and Costs** lists each crop in a field for a season, with spend against budget, cost per hectare and what has been harvested. **New crop** takes a code, the crop, variety, season, field, hectares, planting and expected harvest dates, the expected yield per hectare and price, and three budgets: seed, fertiliser and chemicals; labour; and other costs. A crop turns red when it is over budget, and amber while a spray waiting period is running.

On a crop:

- **Overview:** budget against actual by kind of cost, cost per hectare, yield per hectare, what has been sold, the expected income and the margin so far.
- **Planned work:** plan the top dressing, spraying and harvest with due dates. Late and coming work shows at the top of Crops and Costs. **Mark done** keeps the record. **Start from an earlier crop** when adding a new one copies its budget, expected yield and price, and its plan moved to the new planting date.
- **Work and costs:** record what was done. Choose **Seed, fertiliser or chemical from stock** to take it out of stock at cost, with the **waiting days before harvest** for a chemical. Choose **Labour paid** or **Other cost paid** with the bank or cash account it was paid from. A supplier's bill can also be charged to the crop by choosing the crop as the cost centre on the line.
- **Harvests:** **Sell from stock** makes the customer a draft invoice with this crop as its cost centre, so what it earned and what it cost belong to it. Record the quantity, grade and value per unit. Harvesting inside a waiting period is stopped until you confirm. A harvest put into stock is valued at the price you give and counted as the value of the crop. Sell it from stock on an invoice as usual. **Print spray and chemical record** (under Work and costs) prints what was applied, when, how much and when it is safe to harvest.

**Farm Labour** records casual workers by the day or by the piece on the crop they worked. **Approve and charge to the crops** puts the week's wages on the crops and owes them to the workers; **Record wages paid** settles them from a bank or cash account. Set up each worker's day and piece rates under **Farm Workers**. For workers marked **Employee: deduct PAYE and NSSA**, **Record wages paid** holds back NSSA, PAYE and the AIDS levy from your payroll tax table (Payroll > Tax Tables, which must be checked and confirmed first), worked on everything paid to the worker that month, and charges the employer's NSSA and levy to the crops. The month's figures per worker download to Excel for the returns. Untick the box for anyone who is not an employee. Tax credits and benefits are not applied: staff who have them belong on the payroll.

**Farm Reports** compares the season's crops: cost by kind, cost per hectare, yield, value harvested, sales and margin, with totals and an Excel download.

**Livestock** keeps animals by tag, or a flock or herd as a group with a count. **Open** a record to weigh, vaccinate, treat, record births and deaths, eggs and milk, with drugs and feed taken from stock and charged to the livestock cost centre. A *Birth* on a single animal can give the calf its own record, linked to its dam. Each record shows losses, weight gain, laying rate, milk and the feed and health cost, worked out from what has been recorded. For *Served (breeding)* the screen suggests the expected birth date from the usual length of pregnancy, which you can change. Give a **next due** date and it appears under *Coming up*. **Make the invoice** sells some or all of a record to a customer as a draft invoice. Buying an animal, and losing one, are not posted to the accounts.

**Farm Lists** holds your crops, activities, grades, units of produce, kinds of livestock, livestock events and kinds of land tenure.

Births, deaths, eggs and milk are handled by the events named *Birth*, *Death*, *Eggs collected* and *Milk collected*; keep those in the list.

## 125. Bill payments

For a shop, agent or bureau that sells ZESA tokens, airtime, DStv, Nyaradzo and other bills. Choose the **Bill Payments** module for the organisation, and choose a branch at the top before selling.

**Provider Settings** holds the vending provider's address, user name, password and vendor number. Keep **Demonstration mode** ticked until the provider has switched you to live. The password is stored encrypted and is never shown again. **Test the connection** checks that the provider accepts the login. Akery does not supply a provider: the business signs up with one.

**Bill Services and Fees** lists what is sold. Each service has the provider's merchant and product names, the commission the provider gives (percent), the fee the business charges (a fixed amount and a percent of the sale), the smallest and largest amount, and whether it is switched on. Add your own services, or switch some off.

**Provider Float** is the money held with the provider to sell from. **Add to the float** when you send them money: it moves from the bank to the float. Each sale takes from the float, and a sale is refused if the float is too low.

**Sell Bills and Tokens** is the till. Choose the service, type the meter, smartcard, policy or phone number, and **Check account** where the service allows it. Enter the amount, who it is paid into, and the customer's phone if the token should be sent by SMS. The screen shows what to collect. **Sell** shows the token and offers **Print receipt**.

**Bill Transactions** lists every attempt: sold, not sold (the provider declined) or **no answer**. A sale with no answer is not guessed at: its float stays held and it cannot be sold again until you have asked the provider whether it went through and recorded what they said (it needs the Edit right on Bill Transactions). A sale that went through but could not be posted to the books says so on its line.

For each sale that goes through, the cash or bank account goes up by what the customer paid (amount plus fee), the float goes down by the amount less commission, and the fee plus commission is bill payment income.

## 126. Loans: credit file, security, appraisal, agreement and advance payments

These steps follow the usual microfinance process: onboard the client, check the people behind them, weigh the security, appraise the loan, send the agreement, and pay out only once it is signed.

**Client Onboarding.** Enter the first name, middle name, last name and nickname (the full name is made from them). Under **Next of kin** add each person's first name, surname, relationship, national ID, phone and address. Under **Guarantors** add first name, surname, address, phone, national ID and relationship; all of these except the ID are needed. Use **Check** after phoning the guarantor: type what the guarantor tells you, and the system compares it with the file and refuses if the name, phone or address do not match. Changing a guarantor's name, phone or address clears the check.

**Collateral Types and Discounts** is your own list of kinds of security and the percentage taken off the market value for a forced sale (for example Motor vehicle 30%). On the client's file each item takes the usual discount for its kind, which you can change for that item. What the lender could recover is the market value less the discount.

**Security and cover** (first tab on a loan). Tick the items pledged to this loan. The screen shows what they would recover if sold against everything to be repaid (capital and interest), and says whether the loan is covered or short and by how much. A product can set a minimum cover percent. For example, a car valued at 8,000 with a 30% discount counts as 5,600 of cover. Against a 5,000 loan that has 8,000 to repay in all, that is 70%, so with a 100% minimum the screen says it is short and shows how much more security is needed.

**5 Cs appraisal** (second tab). This follows the usual microfinance appraisal sheet. Enter the client's monthly figures (sales, purchases, operating costs, other income, household expenses, other instalments), the balance sheet (cash, bank, debtors, stock, fixed assets, creditors), the guarantor's income, the visit dates and who was called. Each of the five Cs is a list of criteria, each rated 1 to 5 against three descriptions (strong, meets requirements, weak) and weighted inside its C; the C's score is the weighted ratings out of 5. Some ratings are worked out from the figures: instalment as a share of the surplus (capacity), return on the loan, which is gross margin times stock turnover divided by the monthly cost of the loan (conditions), loan against capital and surplus against household costs (capital), and the guarantor's income or what the pledged security would recover (collateral). The officer rates the rest. The five scores are weighted 30, 25, 15, 20 and 10 into an overall percent and a grade (A1 to E, below 55% is not considered), all taken from **Credit Scorecard**, **Credit Grades** and **Appraisal Criteria**, which you can change. Press Save to refresh the ratings that come from the figures. The loan officer prepares it, the field officer can be named, and someone other than the preparer puts their name to it as the recommendation.

**Agreement and payout** (third tab). Choose how the client wants to be paid (EcoCash, bank, Mukuru, cash or any payment method you have) and the details to send it to. A loan can be approved but the money is **Disbursement pending** until: the agreement has been sent (**Send**, optionally by SMS), every guarantor is checked, and the signed agreement is recorded with its date, who signed, a witness and a scan. **Print the agreement** produces it from your wording under **Loan Agreement Wording**, with the client, schedule, charges, security and guarantors filled in. If the product requires an agreement, **Disburse** is refused until it is signed, and the payout is offered through the channel the client asked for.

**Money paid before its due date.** On a product whose advance policy is *Hold*, a client who pays more than what is due now is not credited against future instalments. Only what is due is applied. The rest is kept as **Advance Payments** (a liability account, not loan income) and moved onto each instalment when its due date arrives; this runs hourly and can also be run from **Advance Payments > Release now**. A client who wants to clear the whole loan early is charged the product's early-settlement percent on the amount paid ahead of the next instalment, and the rest is held in the same way. The charge is income. A held advance can be refunded (the charge is not), and a payment moved from an advance cannot be reversed by hand. Products set the policy under **Loan Products** (*Apply to the loan* keeps the older behaviour).

## 127. Loans: pipeline, field visit, credit review and the loan officer's work

**The road of a loan.** A loan moves through seven steps, shown at the top of its page: *Assessment* (the loan officer visits the client), *Credit review*, *Approval*, *Offer letter*, *Signature*, *Pay out*, and *Running*. On a product, tick **A credit officer must review and recommend it before it can be approved** to make the credit step compulsory. Without it, loans go straight to approval as before.

**Loan officer: capture and visit.** Capture the client (names, next of kin, guarantor, collateral) and the application. Then go and see the person, with the 5 Cs appraisal on the page (it works on a phone). Fill it in on the spot and add photographs under **Field photos**: the business, stock, the home, employees at work, receipts for bills being paid. Press **Send to credit**. If the product needs credit review, this is refused until every criterion of the appraisal is rated, the 5 Cs score is above the lowest grade the lender considers, and there is at least one photograph. If credit sends it back, the page says why, and you send it again once it is put right. Changing a loan's terms after it has gone to credit sends it back to assessment.

**Credit officer.** **Credit Review Queue** lists loans waiting for review. Open one and look at **Credit review**: how the client paid earlier loans (arrears, days late, penalties charged), other applications still open, the field photographs, the 5 Cs score and the security cover. Tick off the documents received (the list is yours: **Documents Credit Checks**). Things that must be put right (documents missing, a loan in arrears, the score too low, the client not approved) block the recommendation; others are shown as notes. Press **Recommend for approval** or **Send back to the loan officer**, each with a note. The credit officer must be someone other than the loan officer who sent the loan.

**After credit.** The approver approves, the offer letter (loan agreement) is sent, the client signs, and finance pays out through the channel the client chose. The loan is then *Running* and is followed from the day the money went out.

**Loan Pipeline.** The loan officer's weekly pipeline, as lenders keep it on paper: loans pending assessment, credit review, approval, offer letter, signature and disbursement, each with client, project, place, loan type, security, guarantor, amount applied, amount recommended, date submitted, days waiting, the 5 Cs grade, and whether the client is still interested. Each stage is totalled. Choose *My loans*, everyone's, or one officer's. **Print** produces the page for the supervisor.

**My Work and Activities.** Each loan officer's day. Tasks are made for you: one for each instalment due today or late on your loans (it closes itself when the instalment is paid), and one for each follow-up date and promise to pay you record. Add your own tasks, and mark each done with a note of what happened. **Record what you did** (a call, a visit, a message) against a loan, with what happened, the date the client promised to pay and how much, and a date to follow up. The types of activity are your own list (**Activity Types**). Managers with portfolio rights see, for every officer, the loans held, the money out, loans in arrears, **arrears that nobody has called about in the last 7 days**, activities in the period, the last activity, and open and late tasks, and can open any officer's tasks and activities.

**Reminders and notifications.** Clients are texted by the SMS module's daily reminders: on the days you choose before an instalment is due and after one is missed (**Settings > SMS**, the messages are yours to word), provided SMS is switched on for the organisation and credits are left. The bell shows each person what concerns them: tasks due, instalments due today and overdue on their loans, loans credit sent back, loans waiting for credit review, loans waiting for approval, agreements waiting for the client's signature and signed loans ready to pay out.

## 128. Loans: finding out what a person owes other lenders

A lender should not give a loan to someone who is already borrowing elsewhere. There are two checks.

**Your own books, as the ID is typed.** On **Client Onboarding**, as soon as the national ID is typed, the screen shows what your own records say about that ID: whether the person is already a client, whether they have a running loan or an open application (and at which branch, and whether they are in arrears), and whether they stand as guarantor on someone else's loan. A running loan in your own books is shown in red. It ignores capital letters and spaces, and the client's own file does not count against itself.

**Credit bureaus (FCB, XDS, Ndasenda and others).** Under **Credit Bureaus** you keep the list of bureaus you use. Each is one of two kinds:
- **Portal.** The officer looks the client up on the bureau's own site or report and records the answer on the client's file under **Credit bureau checks**: loans with other lenders, total owing, amount in arrears, worst status, score, report reference and what it says.
- **Web service.** Where the bureau has given you an agreement, an address and a key, add them here (the address must be https, the key is stored encrypted and never shown again, and you say where in the bureau's reply each answer is found). On the client's file, **Ask the bureau now** sends the client's ID and keeps the answer.

Each check is dated and kept with the client. On a product, tick **A recent credit bureau check showing no other loans is needed** and say how many loans with other lenders a client may have (0 means none). For such a product, a loan cannot be sent to credit or approved until there is a check from the last 30 days that shows no more other loans than allowed, no arrears elsewhere and no bad record. The credit officer sees the same lines under **Credit review**. Without the tick, the bureau result is shown as a note only.

Akery connects to a bureau only where the bureau supplies you with its web service details. Send the bureau's technical document and a test key to have a dedicated connection written for it.

## 129. Selling Akery: prospects, marketing e-mail and demo bookings (system owner)

For the system owner's own selling. The screens are under **Platform**: **Prospects**, **Outreach Campaigns** and **Demo Bookings**.

**The sender.** Marketing e-mail goes out from the platform's default e-mail provider. Under **Platform > Email Providers** add the sender (for example `info@daraerp.co.zw`, through your mail host's SMTP or an e-mail API), press the test button, and make it the default. Set up SPF and DKIM for the domain with your mail host first, or the messages are likely to land in spam.

**Prospects.** On **Prospects**, choose an Excel (.xlsx) or CSV file with a heading row. These headings are recognised: Name, Categories, City (or Municipality), Full Address, Phone, Email, Website. The sheets from the Google Maps scraper work as they are. You see how many businesses are in the sheet and how many have an e-mail address, name the list (for example "Zimbabwe schools"), and import it. Each address is kept once across every list. Where a business has several addresses, the likeliest person is kept (info@, sales@, contact@ and similar) and the rest are remembered; images and junk addresses are dropped. Anyone who has unsubscribed is left out. Each prospect has a status (new, contacted, replied, demo booked, demo done, not interested, unsubscribed, bounced) and a note, which you change as you hear back.

**Campaigns.** On **Outreach Campaigns** write a subject and a message. Fields filled in for each business: `{{name}}`, `{{category}}`, `{{city}}`, `{{booking_button}}` (a button, on a line of its own, that opens that prospect's booking page) and `{{booking_link}}`. Choose the list, and optionally a type (for example "school") and a city. The screen says how many would receive it: new prospects with an address, not unsubscribed and not written to in the last 30 days. **Send the test** goes to your own address, made from the first prospect, so you see exactly what arrives. **Start sending** queues everyone. Messages go out a few at a time, between 8 in the morning and 5 in the evening, Monday to Saturday (Harare time), up to **Most e-mails a day**. Start at about 50 a day and raise it over a few weeks. A campaign pauses itself if the provider refuses three in a row, and an address the provider says does not exist is marked bounced. You can pause and resume at any time.

Every e-mail says who it is from and why the person is receiving it, and ends with an unsubscribe link. Pressing it stops all e-mail to that address at once, for ever, even if it is imported again later. If someone replies asking to stop, set their status to unsubscribed and the same happens.

**Demo bookings.** The booking button opens a page that needs no account: the prospect picks a day and time from your free slots, gives a name, e-mail and phone, and is booked. They are sent a confirmation with how to join, and you are told at your sender address. A time cannot be booked twice, and a prospect who booked is marked **demo booked**. Under **Demo Bookings** you see every booking, mark it done, no-show or cancelled (a cancelled time becomes free again), and keep notes. You also set the days, the first and last hours, the length of a demo, the notice needed, how many days ahead can be booked, and the meeting link or place put in the confirmation. The same page (`/book`) can be sent to anyone who asks for a demo.
