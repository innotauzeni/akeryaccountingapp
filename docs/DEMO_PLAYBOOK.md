# Demonstrating Akery Accounting when you are not an accountant

This is for you, the person showing the system, not for the customer. It gives you four things: the accounting you need to know, in plain words; a demonstration you can follow word for word; a way to let someone test the system themselves and sign it off; and a captioned video you can post or play.

## 1. What is in the kit

| What | Where | What it is for |
|---|---|---|
| The business demonstration video | `Akery-Demo-Video.webm` on the Desktop (about 5 minutes) | A sale, the stock, the profit and the CRM. Captions burnt in. |
| The loan demonstration video | `Akery-Loan-Video.webm` on the Desktop (about 6 minutes) | One loan, from the first visit to the first repayment, and the portfolio. For lenders. |
| The rental demonstration video | `Akery-Rental-Video.webm` on the Desktop (about 7 minutes) | A block of flats: landlord, lease, deposit, rent invoices, the landlord's statement, a repair, a water meter and the reports. Its guide is `docs/RENTAL_DEMO.md`. |
| **The whole-system tour** | `Akery-Tour-Video.webm` in `Desktop\Akery Demo Kit\Videos` (about 6 minutes) | Front page, trading, supermarket, school, transport, microfinance, car rental, insurance, documents. Show this first, then the module video the client needs. Record again with `tools/demo/record-tour-video.mjs` |
| The car rental video | `Akery-CarHire-Video.webm` in `Desktop\Akery Demo Kit\Videos` (about 6 minutes) | Enquiry to final invoice, fines and profit per car. Guide: `docs/CAR_RENTAL_DEMO.md` |
| The insurance broking video | `Akery-Insurance-Video.webm` in `Desktop\Akery Demo Kit\Videos` (about 5 minutes) | Quotations compared, billing, endorsement, renewals, claims, paying insurers and agents. Guide: `docs/INSURANCE_DEMO.md` |
| The point-of-sale video | `Akery-POS-Video.webm` in `Desktop\Akery Demo Kit\Videos` (about 8 minutes) | A till: scan, split payment, park and recall, a return, a void, cash out, selling offline, X report and cash-up. Guide: `docs/POS_DEMO.md` |
| The supermarket setup video | `Akery-Supermarket-Video.webm` in `Desktop\Akery Demo Kit\Videos` (about 6 minutes) | Card reference, offers, coupon, loyalty, vouchers, on account, X report. Guide: `docs/SUPERMARKET_SETUP.md` |
| The accounting setup video | `Akery-Setup-Video.webm` in `Desktop\Akery Demo Kit\Videos` (about 5 minutes) | Front page, setup assistant, chart and module accounts, opening balance, first invoice, reports. Guide: `docs/SETUP_DEMO.md` |
| The document management video | `Akery-Documents-Video.webm` in `Desktop\Akery Demo Kit\Videos` (about 4 minutes) | Folders and access, search inside files, upload, versions, review and signature, audit. Guide: `docs/DMS_DEMO.md` |
| The logistics demonstration video | `Akery-Logistics-Video.webm` on the Desktop (about 10 minutes) | Rate card, jobs, a cross-border job, a hired-in carrier, a trip, a failed delivery, trip settlement, the invoice, tracking and claims. Its guide is `docs/LOGISTICS_DEMO.md`. |
| The school fees demonstration video | `Akery-School-Video.webm` on the Desktop (about 7 minutes) | Lists, a new term and fee, a new student with a sibling discount, billing the school for a term, arrears with SMS reminders and the reports. Its guide is `docs/SCHOOL_DEMO.md`. |
| The construction demonstration video | `Akery-Construction-Video.webm` on the Desktop (about 6 minutes) | A tender priced and printed, the programme, timesheets and wages, materials and plant, a subcontractor, a variation, a progress claim, the site diary and cost against budget. Its guide is `docs/CONSTRUCTION_DEMO.md`. |
| The farming demonstration video | `Akery-Farming-Video.webm` on the Desktop (about 5 minutes) | The season's crops against budget, a new crop, spraying with a waiting period, labour and inputs from stock, a harvest into stock, livestock with what is due, fields, rainfall and the farm's own lists. Its guide is `docs/FARMING_DEMO.md`. |
| The bill payments demonstration video | `Akery-Bills-Video.webm` on the Desktop (about 3 minutes) | Selling a ZESA token with the account checked first, the receipt, airtime, a declined sale, the sales list, the provider float, fees and commission, and the provider settings. Its guide is `docs/BILLS_DEMO.md`. |
| The captions as subtitles | `Akery-Demo-Video.srt` | For YouTube or any video editor. |
| What to say, line by line | `Akery-Demo-Video-narration.txt` | Read it aloud over the video if you want a voice. |
| A demonstration business | made by `tools/demo/shop-seed.mjs` | "Sunrise General Dealers": three months of real-looking trading, so every report has something to show. |
| A demonstration lender | made by `tools/demo/microfinance-seed.mjs` | "Kwayedza Microfinance": three branches, loan officers, a credit manager, clients with loans, repayments, late loans and a portfolio. |
| A demonstration CRM | made by `tools/demo/crm-seed.mjs` | "Bulawayo Building Supplies", with leads, deals, salespeople and a discount waiting for approval. |
| The CRM demonstration guide | `docs/CRM_DEMONSTRATION.md` and its PDF | A fuller script for the sales side. |
| This playbook | `docs/DEMO_PLAYBOOK.md` | Everything else. |

## 2. Accounting in plain words

You do not need to be an accountant to demonstrate this. You need to be able to say what each screen is for in one sentence. Here is each one, with the figures from the demonstration business, so your examples are real.

**The story in one sentence.** Sunrise buys groceries from wholesalers, sells them to shops, a school and a clinic on credit, and pays rent, wages and electricity. The system records all of that and answers five questions: *What did we sell? Who owes us? What is in stock? Are we making money? What do we own and owe?*

![The owner's dashboard](images/demo/dashboard.png)

| Word | What it means | In the demonstration |
|---|---|---|
| **Invoice** | A bill you send a customer for what they bought. | Dube's Tuckshop buys 50 bags of maize meal and 40 bottles of oil: an invoice of 719.90. |
| **Posting** | Pressing the button that makes the invoice final. Before that it is a draft and changes nothing. After it, it is in the books. | "Save draft", then "Post". |
| **Receipt** | Money coming in from a customer, matched to their invoices. | Hope Primary School paid its October invoice. |
| **Customer ageing** (debtors) | Who owes you money, and how late they are. Late money is where businesses fail. | 17,204 is owed in total; 3,682 of it is already late. |
| **Purchase invoice** (bill) | What a supplier charges you. It brings stock in. | The wholesaler's bills for maize meal, oil, sugar, rice, soap and candles. |
| **Stock on hand** | What is on the shelf and what it cost. It goes down when you sell and up when you buy. | Maize meal and cooking oil are below their reorder level. |
| **VAT** | Tax you add when you sell (output VAT) and tax you pay when you buy (input VAT). You pay the tax office the difference. | Charged on sales 1,258; paid on purchases 1,162; to pay 95 (November). |
| **Profit and loss** | Sales, minus what the goods cost, minus running costs, is **profit**. | Sales 21,949, goods cost 16,880, other costs 2,860: profit 2,209. |
| **Balance sheet** | A photograph of the business on one day: what it **owns** (bank, money owed to it, stock), what it **owes** (suppliers, VAT), and what is left for the owner. It must balance, and the system checks it. | Owns 35,501: bank 10,262, owed by customers 17,204, stock 4,595, VAT paid 3,440. |
| **Trial balance** | A list of every account with its debits and credits. The two columns must be equal. Accountants check this first. | |
| **Journal** | An accounting entry written by hand, for things that are not invoices (wages, the owner putting in money). | The owner's 30,000 and the wages. |
| **Debit and credit** | The two sides of every entry. Every entry has equal amounts on both sides, which is how mistakes are caught. You never have to enter them for an invoice: the system does. | |
| **Period close** | Locking a month once it is checked, so nobody changes old figures. | Under Accounting, Fiscal Periods and Year End. |

**The idea that impresses most owners: profit is not cash.** Sunrise made a profit of 2,209, but there is only 10,262 in the bank, and 17,204 is sitting with customers who have not paid. The profit and loss says "you are making money"; the customer ageing says "go and collect it". An owner who only looks at the bank balance does not see this.

**The idea that impresses accountants: you never enter debits and credits for a sale.** Press "Post" and the system makes the entries. They can still see every entry in the General Ledger, check the trial balance, and see in the audit trail who did what and when.

## 3. Get the demonstration ready

You need the system running, and a demonstration company in it. Do this the day before, not on the day.

1. **Make the business.** From the project folder, with Node installed (use your own server's address):
   ```
   node tools/demo/shop-seed.mjs --api https://akeryaccounting.daraerp.co.zw --email demo1@yourname.example --password "choose-a-password"
   node tools/demo/crm-seed.mjs  --api https://akeryaccounting.daraerp.co.zw --email demo2@yourname.example --password "choose-a-password"
   ```
   And, for lenders:
   ```
   node tools/demo/microfinance-seed.mjs --api https://akeryaccounting.daraerp.co.zw --email admin@lender-demo.example --password "choose-a-password" --clients 30
   ```
   (about a minute; it also makes the loan officer `nomsa@lender-demo.example`, the credit manager `rudo@lender-demo.example`, and two more officers, all with the same password). The first two take about twenty seconds each and print the logins. Write the password down: it is not stored anywhere. Use a different email each time: a fresh company for every demonstration means every demonstration starts the same and nothing you did last time is left behind. (Sign-ups are limited to five an hour from one computer, so do not make more than that in one go.)
2. **Open it once yourself** and click through the screens in section 4, so nothing surprises you. Look for the **Reorder** tags on Stock on Hand and the **Not fiscalised** tags on invoices.
3. **For the CRM:** the system owner can add an AI key (Settings, Document Designer) if you want to show the AI helpers. If you do not, they do not appear, and nothing is broken.
4. **A second window**, signed in as a salesperson, if you want to show that people see only what their role allows (CRM demonstration guide, step 8).
5. **The day itself:** a full battery, the internet checked, notifications turned off, browser zoomed so text is large, one window, one tab.

## 4. The 15-minute demonstration

Say these things in your own words; the point is the order. Sunrise's numbers are on the screen, so you do not have to remember them.

**Open (1 minute).** "How do you know right now whether you are making money? Who owes you? What is in the store?" Wait for the answer. Most will say the notebook, a spreadsheet, or "I think so".

**1. The dashboard (1 minute).** Sign in as the owner of Sunrise.
*Do:* open **Dashboard**. *Say:* "This is the owner's page. What customers owe you, what you sold and bought this month, and how many customers and products you have. Every number here comes from the work your staff do."

**2. Make a sale (3 minutes).** *Do:* choose the branch (top right), then **Sales, Invoices, New invoice**. Choose **Dube's Tuckshop**; add **Maize meal 10 kg**, quantity **50**, tax **STD (15%)**; **Add line**, **Cooking oil 2 L**, quantity **40**, same tax. Press **Save draft**, then **Post**.

![Making an invoice](images/demo/new-invoice.png)

*Say:* "The price and the description come from your product list. The VAT and the total are worked out for you. Until I press Post it is a draft and nothing has happened. Now I press Post." Then: **"In that one click the system recorded the sale, the VAT, what Dube's now owes, and took the goods out of stock. Nobody wrote an accounting entry."**

**3. Who owes us (2 minutes).** *Do:* **Customer, Customer Ageing**.

![Customer ageing](images/demo/customer-ageing.png)

*Say:* "Dube's has gone up by the invoice I just made. This shows each customer and how late they are: not yet due, 1 to 30 days late, and so on. Nyamandlovu Clinic has money that is already late. This is the list you phone on Monday morning." Then **Sales, Receipts**: "When they pay, you record a receipt here and their balance goes down."

**4. Stock (1 minute).** *Do:* **Product, Stock on Hand**.

![Stock on hand](images/demo/stock-on-hand.png)

*Say:* "The stock came down by itself. See the orange tag? Maize meal and cooking oil are below the level you set, so the system tells you to buy more before you run out."

**5. Are we making money? (3 minutes).** *Do:* **Reports and Analytics, Profit and Loss**.

![Profit and loss](images/demo/profit-and-loss.png)

*Say:* "Sales at the top. Below that, what the goods cost us, then rent, wages and electricity. What is left is the profit. It is there any day you ask, not at the end of the year." Then **Balance Sheet**:

![Balance sheet](images/demo/balance-sheet.png)

*Say:* "This is a photograph of the business today: what it owns, what it owes, and what is left for the owner. See the green line? It says Balanced. The system checks that for you." Then **VAT Return**: "And this is the VAT you take to the tax office, ready whenever you need it." Then the key sentence: **"We made a profit of about 2,000, but only about 10,000 is in the bank, because 17,000 is still with customers. This is why you look at both."**

**6. Selling more: the CRM (3 minutes, optional).** Sign out, sign in to Bulawayo Building Supplies. *Do:* **CRM, Overview**, then **Leads**, then **Pipeline**. *Say* what the CRM demonstration guide says (it is in `docs/CRM_DEMONSTRATION.md`).

**Close (1 minute).** "Tell me how many invoices you make a week and who does your books, and I will show you how this fits you." Agree the next step before you leave: a trial with their own data, or a follow-up date.

### If the person is an accountant

They care about control, not convenience. Show them, in this order: **the Trial balance** (debits equal credits; click a line to see the entries behind it); **the General Ledger** (every entry in an account); **the Audit Trail** (every change, by whom and when); **Fiscal Periods** (locking a month; the guide, section 'Accounting'); **Journals** (entering and reversing by hand); **Chart of Accounts** (theirs can be changed); **Exchange Rates** (more than one currency). Let them click. If they ask something you cannot answer, say "I will find out and tell you tomorrow", and then do.

### If the person lends money (the 12-minute loan demonstration)

Lenders care about control, cost to the client, and what is going wrong in the book. The video follows one loan; here it is as a live script. Use the lender company, signed in first as **Nomsa** (loan officer, Bulawayo branch) and then as **Rudo** (credit manager).

**The idea to say first:** "Two people touch every loan. One prepares it, a different one approves and pays it out. Nobody can lend money to a client they registered themselves without someone else agreeing."

| # | Who | Do | Say |
|---|---|---|---|
| 1 | Nomsa | **Loan, Client Onboarding, New loan client.** Fill in a new person (any name and a made-up ID) and press **Start onboarding**. | "Every borrower is registered first, with their identity, where they live and what they earn." |
| 2 | Nomsa | On the client's page, point at **KYC documents**, then add a **guarantor** and a **collateral** item. | "Papers, a guarantor who promises to repay if they cannot, and something of value the lender can claim. The client is *Pending*: nobody can lend to them yet." |
| 3 | Nomsa | **Loan Calculator.** Start from a product, type the amount, **Calculate**, then scroll through the formulas. | "Before promising anything, show the client the true cost. Every formula is on the screen, for flat and for reducing balance, so nobody can say the arithmetic is hidden." |
| 4 | Rudo | Sign in as Rudo, choose the branch, open the client, press **Approve client**. | "A manager checks the papers and approves. A client without a national ID number cannot be approved." |
| 5 | Rudo | **Applications, New application.** Choose the client, the product and the amount; watch the schedule appear. **Save application.** | "The rate, the fee and the number of instalments come from the product. Each due date that falls on a weekend or holiday moves to the next working day." |
| 6 | Rudo | Point at **Approve**, **Reject** and **Refer to head office**, then **Approve**. | "Within the branch's limit the manager approves. Above it, the loan is referred to head office. The limits are set under Lending Limits." |
| 7 | Rudo | **Disburse**: choose the bank account, **Post**. | "The processing fee is kept from the money paid out, so the client receives 1,455 of the 1,500. The accounts are updated at that moment." |
| 8 | Rudo | **Record repayment**, choose the bank account, **Post**. | "Each payment settles the oldest instalment first: penalty, then interest, then principal. The client gets a printed receipt." |
| 9 | Rudo | **Portfolio & Arrears**, then **Portfolio Risk**, then **Dashboard**. | "Every running loan and how late it is. PAR 30 is the share of the book more than 30 days late. And how much to set aside for loans that may not be repaid. This is what a lender looks at every morning." |

**If they ask:** reschedule, waive penalties, write off, top-up, settle early, and borrower groups are all on the loan's own page (the buttons beside Record repayment) and in **Borrower Groups**. A client can be imported from a spreadsheet (**Import clients**). More in `docs/LARGE_LENDER_IMPLEMENTATION.md` and the loan sections of the user guide.

**Do not claim:** automatic credit scoring of applicants, automatic reminders sent to borrowers before each instalment (you can send an SMS or email to loan clients by hand from Customer, SMS and Bulk Email), or that interest is accrued daily into the books unless you have switched on interest accrual and checked it with your accountant.

## 5. Say this, and do not say that

You can be caught out, and one wrong claim costs you the trust of a customer. These are the facts as they stand.

**You can say:**
- It keeps proper double-entry books, and the reports (trial balance, profit and loss, balance sheet, VAT return, customer and supplier ageing) come from the same entries.
- It handles several companies, branches and currencies, and people see only what their role allows.
- Every change is recorded in an audit trail.
- Stock, sales, purchases, payroll, lending and a CRM are in the same system.
- It has been tested with 4,000 invoices and 30,000 CRM leads on an ordinary computer, and the screens still open in under a second or two.

**Do not say, until it is true:**
- "Approved by ZIMRA" or "certified". The invoices show a **Not fiscalised** tag; the fiscal-device connection exists but has not been tried against a live ZIMRA device in front of you. Say "it is built to connect to fiscal devices, and we set that up with you".
- That payment gateways (EcoCash and others), SMS, and mail work for a customer until you have tried one with their real account.
- That the AI is always right. It suggests; people check.
- That it has been in use by many companies. It has not yet had a pilot. Say that it is ready to be piloted.
- Anything about a feature you have not clicked yourself.

If someone asks something you do not know, the honest answer ("let me find out") is better than a guess.

## 6. Letting someone test it, and sign it off

A customer will trust it more if they try it themselves. The system has a feature for exactly this: **Settings, User Acceptance Testing**. It keeps a list of tests, lets you mark each Pass, Fail or Not applicable, and makes a PDF with signature lines for both of you.

**Before the session (30 minutes):**
1. Make a fresh demonstration company (section 3), or better, a company with *their* customers and products imported from their spreadsheet (Customers and Products both have an Import).
2. Make a user for the tester with the role that matches their real job, so they test what they will really use.
3. In **Settings, User Acceptance Testing**, choose **New session**: put in their company name, the version, your name, and tick the areas they will use.

**The session (60 to 90 minutes), with the tester at the keyboard and you watching, saying nothing unless they are stuck.** Give them these tasks one at a time and write down where they hesitate; hesitation is the most useful feedback you will get.

| # | Task | A good result |
|---|---|---|
| 1 | Sign in and find the dashboard | They do it without help |
| 2 | Add a new customer | The customer is in the list |
| 3 | Add a new product with a price and a quantity in stock | It shows in Stock on Hand |
| 4 | Make an invoice for that customer and post it | Status POSTED; the stock went down |
| 5 | Print the invoice as a PDF | A PDF with their logo and details (Settings, General Settings and Document Designer) |
| 6 | Record a receipt for it | The customer's balance is zero |
| 7 | Find who owes the most and is the most late | They use Customer Ageing |
| 8 | Buy stock from a supplier (a purchase invoice) | Stock goes up |
| 9 | Look at this month's profit | They find Profit and Loss |
| 10 | Check the VAT for the month | They find the VAT Return, and the figures agree with their invoices |
| 11 | Make a mistake on purpose (a wrong price on a posted invoice) and fix it correctly | They raise a credit note rather than editing; you explain why |
| 12 | Add a second user with fewer rights and see what they can and cannot do | The menu follows the role |

**Afterwards:** mark each test in the system, add a comment to every failure, and press **PDF report**. Print it; both of you sign it. Anything that failed stays on the sheet as an open problem; that is honest, and customers like it. Then write down, from the tester's face and not just their words, the three places they were confused. Those are the next three things to improve.

**Ask the tester at the end:**
1. What would you use it for first?
2. What did you expect to find that was not there?
3. Where did you get lost?
4. Would you trust the numbers? What would you need to see to trust them? (A good answer is "run it next to my old books for one month".)
5. What would you pay for it, and per month or per year?

## 7. Using the video

The two videos were recorded from the real system by scripts, so they can be made again after any change (commands at the end).

**Playing it.** The file is WebM: it plays in Edge, Chrome, Firefox and VLC. Windows Media Player on some computers does not. If you need an MP4 for WhatsApp or a phone, open the video in **Clipchamp** (it comes with Windows 11), or in **CapCut**, or **HandBrake** (free), and export as MP4.

**Adding your voice.** The captions already carry the message, so a voice is optional. To add one: open the video in Clipchamp, press **Record and create, Audio**, and read the lines from `Akery-Demo-Video-narration.txt` while the video plays. Or use the narration file with a text-to-speech voice. Keep the music low or leave it out.

**Posting it.** YouTube: upload the file, then add `Akery-Demo-Video.srt` as subtitles. Facebook and WhatsApp: use the MP4 and keep it under about 5 minutes. For a short advert, cut out a 30 to 60 second piece: the sale (from "Let's make a sale" to "Nobody had to write a single accounting entry") is the best part by far.

**Putting your name on it.** The last card says "Ask for a demonstration" with no contact details, on purpose, so you can add yours: in Clipchamp, add a text box on the last card with your name, phone and email.

**Making it again** (after a change to the screens, or with different data). With the system running, from a folder where Playwright is installed:
```
node tools/demo/shop-seed.mjs --api http://localhost:8195 --email owner@a1.example --password "pw"
node tools/demo/record-demo-video.mjs --app http://localhost:4200 --shop-email owner@a1.example --shop-password "pw" --crm-email admin@b1.example --crm-password "pw" --out C:\Users\Me\Desktop\Akery-Demo-Video
```
It takes about six minutes and makes one invoice in the shop company, so use a fresh company each time.

The loan video is made the same way. Seed a lender, then:
```
node tools/demo/record-loan-video.mjs --app http://localhost:4200 --domain lender-demo.example --password "pw" --out C:\Users\Me\Desktop\Akery-Loan-Video
```
It makes one client and one loan, so use a freshly seeded lender each time.

**The loan video** (`Akery-Loan-Video.webm`, with its own `.srt` and `-narration.txt`) is used in the same way. It follows Thandiwe, a tuckshop owner, through registration, the calculator, approval, the application, pay-out, her first repayment and the portfolio. Show it to anyone who lends money. It does not show borrower groups, rescheduling, write-offs, lending limits being hit, importing clients, or the AI.

**What the business video does not show:** the AI helpers (they need the system owner's key, and I did not want to show invented answers in an advertisement), payroll, lending, rentals, the bureau de change, fiscal devices, and mobile money. Show those live if a customer asks.

## 8. The checklist for the morning of a demonstration

- [ ] The system opens, and I can sign in to both demonstration companies.
- [ ] I have clicked through section 4 once today.
- [ ] I know the one sentence for each screen and the "profit is not cash" idea.
- [ ] Zoom is large enough for the back of the room, or for a phone call.
- [ ] Notifications are off. Only one window is open.
- [ ] I have a fallback: the video file on my computer, in case the internet fails.
- [ ] I know what I will not claim (section 5).
- [ ] I have a printed list of the test tasks (section 6), a pen, and the PDF of the CRM demonstration guide.
- [ ] I know what I will ask for at the end: a trial, a date, or a decision.
