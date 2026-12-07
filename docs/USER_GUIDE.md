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
