# Implementing Akery Loan Management for a national lender: the step-by-step playbook

> Written for the person leading the implementation. It assumes a lender with branches across Zimbabwe, more than 200 users and about 6,000 customers, and it tells you what to do, in what order, and why. Every phase ends with a gate: do not start the next phase until the gate is passed. The last section is one master checklist so that nothing is missed.

## 1. How to use this playbook

Read sections 2 and 3 once. Then work through sections 4 to 12 in order, ticking the boxes. Section 13 is the one-page checklist to keep open during the project. The annexes hold the file layouts, the tool commands, the training outline and the cut-over runbook.

A lender of this size does not fail because the software cannot do the sums. It fails for three reasons, and the plan is built around them:

| Risk | What goes wrong | What the plan does about it |
|---|---|---|
| **Dirty data** | Duplicate customers, missing identity numbers, opening balances that do not agree with the old system, so nobody trusts the new numbers | A data phase of its own, with agreed file layouts, cleaning rules, loading in batches and a reconciliation that must agree to the cent before go-live |
| **People** | Two hundred staff who were never trained, who keep using the old way, or who press buttons they should not | Role-based training with a practical test, access switched on only after a pass, a champion in every branch and a support desk during the first weeks |
| **Control and scale** | Staff approving their own loans, a branch lending more than it should, a slow system on month-end morning, no tested backup | Roles and limits designed before users are created, a segregation-of-duties check, a load test during the pilot and a restore test before go-live |

The recommended shape is a **pilot in three branches, then waves of branches**, never all branches on one day. That is slower on paper and much faster in practice, because every problem is found in the pilot, when it affects 25 people and not 200.

## 2. What to settle before anything is installed (discovery)

Do this in the first two weeks. Hold workshops with the managing director, the credit manager, the finance manager, the head of operations and the head of IT. The aim is a short signed scope document. Each item below changes how the system is set up, so a wrong answer found late means redoing work.

### 2.1 Decisions to record

| Decision | Why it matters | Usual answer |
|---|---|---|
| One company or several | A company has its own books and its own chart of accounts. Branches share one company's books and are reported separately or together | One company with one branch per outlet. Several companies only if there are separate legal entities |
| Reporting currency and loan currencies | The company has one base currency. Loans in another currency need an exchange rate on every date they are used | USD as base. Add ZWG as a second currency only if the lender lends in it |
| Interest basis | Interest can be counted when received, or as it is earned with a month-end run | Ask the auditors. Accrual (as earned) is the IFRS-style answer |
| Allowance for bad loans | The percentage held for each group of days late | Start from 1%, 5%, 25%, 50% and 100% and agree it with the auditors |
| Write-off rule | When a loan may be written off, and who may do it | After 120 to 180 days late, credit manager only |
| Lending limits | The largest loan a branch may approve, and the most it may have out | By branch, set by the credit manager. Above the limit the loan goes to head office |
| Who captures, who approves, who pays out | The three must be different people | Loan officer captures, branch manager approves, teller or cashier pays out |
| Products | The rate, fee, penalty, instalments and insurance of each loan type | List every product on the price list. Each becomes one product in the system |
| Holidays and working days | Due dates move off non-working days | Standard Zimbabwe public holidays, Saturday and Sunday not working |
| Document numbers | Receipts, loans and journals carry numbers built from the branch code | Keep the branch codes short and final. They cannot sensibly be changed later |
| Where the system runs | Speed, backups and who looks after it | Section 3 |
| Reports the board and the regulator need | The reports must exist before go-live, not after | List each one with its layout and who reads it |

### 2.2 Documents to collect from the lender

- ☐ The list of branches: code, name, address, phone, manager.
- ☐ The staff list: name, job, branch, work email, the system access each person needs.
- ☐ The loan product price list and the credit policy.
- ☐ The current chart of accounts and the latest trial balance.
- ☐ The loan register: every running loan with client, product, amount, dates, rate and balance.
- ☐ Every repayment of every running loan, with dates.
- ☐ The customer list, as complete as it exists.
- ☐ The forms used today (application, approval, receipt, agreement) so the printed documents can match.
- ☐ The monthly and board reports used today.
- ☐ The auditors' and the regulator's requirements.

> WHY: Most delays in a project like this come from waiting for these documents. Ask for all of them in the first week, with a date.

### 2.3 Gate 0: scope signed

☐ The decisions in 2.1 are written down and signed by the managing director. ☐ The documents in 2.2 are promised with dates. ☐ A project team is named: a sponsor, a project lead at the lender, the finance lead, the credit lead, the IT lead and a champion from each pilot branch.

## 3. Where the system will run, and how big it must be

### 3.1 Choices

- **Servers.** One application server and one database server is enough to start. The system supports several application servers behind one address if the lender grows, but it needs a shared place for files (the bucket below).
- **Files.** Identity documents and signed agreements are kept in the company's folders. For a lender of this size use a cloud bucket such as Cloudflare R2, and not a disk on one server. The platform owner sets it under Platform Control, File Storage, and tests it there.
- **Secure address.** The site must be served over https before real customers' data goes in. The staff reach it by a name such as `loans.lender.co.zw`.
- **Email.** Set an email provider so that password resets and approval notices work.
- **Backups.** A nightly database backup, copied to another place every day, and a restore test.

### 3.2 What was measured, and what was not

These figures come from the system's own tests, run on one laptop that was also running the test program and the database. A real server should do better. They are a floor, not a promise.

| Test | Result |
|---|---|
| 15,000 running loans, month-end snapshot of every loan | 13 seconds, every risk report under half a second |
| 50 users working at once | Median response 0.1 to 0.2 seconds, the slowest 5% under 1.4 seconds, no failures |
| 200 users working at once | Median 0.7 to 2.2 seconds, the slowest 5% 5 to 7 seconds, no failures |
| Restoring a database of 714 MB (2.9 million ledger lines) | 7 minutes 19 seconds. Allow about one minute for every 100 MB |
| Backing it up | 13 seconds |

> NOTE: 6,000 customers and the loans that follow are a small database for this system. The load comes from 200 people working at once at month end. Not tested: separate machines for the program, the database and the load. Repeat the 50 and 200 user tests on the real servers during the pilot (section 8) and keep the results.

### 3.3 Sizing to start with

| Part | Starting size | Why |
|---|---|---|
| Application server | 8 CPU cores, 16 GB memory | The program is given 1 GB by default; raise it to 4 GB for 200 users |
| Database server | 4 to 8 cores, 16 GB memory, fast solid-state disk | The disk matters more than the processor |
| Backup space | Ten times the database size | Thirty days of nightly backups |
| Network | Every branch needs a steady connection | Check each branch's link before its wave. A branch with a poor line is the most common cause of complaints |

### 3.4 Gate 1: environment ready

☐ The system opens over https from a branch computer. ☐ Email test passes. ☐ The file storage test passes. ☐ A backup has been taken **and restored to a second place**, and the people who will do it know how. ☐ The platform owner has the organisation set up, with a plan and a storage limit that fit.

## 4. Setting up the company

Do this in the order given. Each step needs the one before it.

### 4.1 The organisation and the company

- ☐ Sign up the organisation with the company's legal name and the base currency. Sign-up creates the company, a head office branch (code HO), the Super Admin role and the first user.
- ☐ Fill in the company profile: address, tax number, phone, email.
- ☐ Check the company code that was made for it. It is built from the name and its own number, for example `ABC-0012`.

> WHY: The first user is the only person who can open everything. Use a named person, not a shared login, and keep that login for the project lead and the system administrator only.

### 4.2 Branches and their lending limits

Prepare `branches.csv` with one line for each branch (Annex B). Load it with the tool:

```
node tools/onboarding/bulk.mjs branches branches.csv --api https://loans.lender.co.zw --email <admin> --password <password> --dry-run
node tools/onboarding/bulk.mjs branches branches.csv --api https://loans.lender.co.zw --email <admin> --password <password>
```

The first line checks the file and changes nothing. The second loads it. The head office line renames the head office that sign-up made and keeps its code, HO, because document numbers are built on it. Use HO for it in the users and clients files. Each branch's largest loan and its largest total can be in the same file.

- ☐ Branch codes are short, final and unique (BYO, MUT, GWE). The head office keeps the code HO that sign-up gave it: write HO for it in every other file.
- ☐ Every branch has its name, address and phone, because they print on receipts and loan documents.
- ☐ Lending limits agree with the credit policy.

> WHY: Clients, loans, cash and reports are all kept by branch. A branch added later is easy. A branch with the wrong code, whose documents have already been numbered, is not.

### 4.3 Chart of accounts and financial years

- ☐ Load the standard chart of accounts, then walk through it with the lender's accountant. Add the accounts the lender uses that are missing. Do not delete the loan accounts (loans to clients, loan loss allowance, interest receivable, interest, fee and penalty income, bad debts recovered, loan insurance payable).
- ☐ Create the financial years from the first one that will hold data. If the cut-over is in the middle of a year, create that year too.
- ☐ Set the number sequences, if the lender wants a particular style.

> WHY: Every loan step posts to these accounts by name. If they are missing, the first disbursement fails.

### 4.4 Cash and bank accounts, branch by branch

- ☐ In Cash and Bank, create each branch's till or cash account and each bank account, tied to the right ledger account and branch.
- ☐ Create the inter-branch cash transfer arrangements the lender uses.

> WHY: A teller records a repayment into an account. If a branch has no account, it cannot take money.

### 4.4a Loan set-up

- ☐ **Working days and holidays.** Loan, Working Days and Holidays: set Saturday and Sunday as not working. Use Zimbabwe public holidays, then check the list against the government gazette for each year.
- ☐ **Loan products.** One product for each product on the price list: currency, smallest and largest amount, fee (amount or percent), interest rate and its period (per month or per year), flat or reducing balance, how often instalments fall due, the number of instalments, penalty, grace days and credit insurance.
- ☐ **Penalty rules** are agreed in writing with the credit manager.
- ☐ **Allowance percentages.** Loan, Portfolio Risk: set the percentage for each group of days late.
- ☐ **Interest basis.** Decide whether to run the month-end interest accrual (section 11).
- ☐ **Posting accounts.** Check that each loan step posts to the accounts the finance manager expects.

> WHY: The product is where the rules live. A wrong rate on a product is copied onto every loan made from it.

### 4.5 Roles, then users

**Roles first.** Run:

```
node tools/onboarding/bulk.mjs roles --api https://loans.lender.co.zw --email <admin> --password <password>
```

This creates eight standard roles: Loan officer, Teller, Branch manager, Credit manager, Collections officer, Finance officer, Internal auditor and System administrator. Open each in Security, Roles, and compare it with the credit policy. Change what does not fit. Annex D lists what each role may do.

**Then users.** Prepare `users.csv` with one line for each person: email, full name, role, and the branches they work in (`ALL` for head office staff, or branch codes separated by a semicolon). Check it, then load it:

```
node tools/onboarding/bulk.mjs users users.csv --api ... --email ... --password ... --dry-run
node tools/onboarding/bulk.mjs users users.csv --api ... --email ... --password ... --out credentials.csv
```

The tool gives each person a long random password and writes the list to `credentials.csv`. Hand the passwords out, then delete the file. Do not create the users' logins until the people are in training (section 9), so that nobody has a login and no skill.

- ☐ Every staff member has a work email. The system needs one for every user.
- ☐ A loan officer has one branch. Head office staff have ALL.
- ☐ **The same person is never the one who captures, approves and pays out.** Run Security, Separation of Duties and clear every line.
- ☐ Switch on the sign-in policy the lender wants: password rules, how long a session lasts, two-step sign-in for head office and finance.
- ☐ Keep a record of who was given what and when.

> WHY: Roles are the controls. A teller who can approve loans removes the control the lender is paying for. The separation check finds mistakes before they cost money.

### 4.6 Gate 2: set-up reviewed

☐ The finance manager has looked at the chart and the posting accounts and agrees. ☐ The credit manager has looked at the products, limits and roles and agrees. ☐ The separation of duties report is clear. ☐ A test loan has been taken from capture to repayment in a **training company** (section 9.3), and the ledger entries are what the finance manager expects.

## 5. Preparing the data

This is the slowest part and the part that decides whether the lender trusts the system. Start it in week 2, not after set-up.

### 5.1 What goes in, and how

| Data | How it is loaded | Notes |
|---|---|---|
| Branches and limits | `bulk.mjs branches` | Section 4.2 |
| Roles and users | `bulk.mjs roles` and `users` | Section 4.5 |
| Customers (loan clients) | `bulk.mjs clients`, one file for each branch | Up to any size: it sends them in batches |
| Client approval | `bulk.mjs approve-clients` | After the checks in 5.3 |
| Guarantors, collateral, scanned documents | By hand for each client | No import. Load them for the running loans first |
| Opening balances (bank, equity, payables, fixed assets) | One opening journal at the cut-over date | From the old trial balance, excluding the loan accounts if the loans are loaded one by one |
| Running loans and their repayments | `bulk.mjs loans`, see 5.5 | The biggest decision. Clients must be loaded and approved first |
| Staff for payroll | By hand or a script | Only if the system will run payroll |

### 5.2 Customers

1. Export the customer list from the old system or spreadsheet.
2. Split it by branch. A client is kept in one branch.
3. Put it in the layout in Annex B (`FullName, NationalId, DateOfBirth, Phone, Email, Address, City, Country, Employer, MonthlyIncome, NextOfKin`).
4. Clean it. The rules below are what the loading tool checks.

| Rule | Why |
|---|---|
| Every row has a full name and a monthly income that is a number | The system will not load a row without them |
| A national identity number is never repeated in the file or in another branch | The system refuses a second client with the same number. A customer who borrows in two branches must be one client |
| A client with no national ID can be loaded, but cannot be approved | So collect the missing numbers before approval |
| Dates are written year-month-day (1985-04-27) | A wrong date format is the commonest rejected row |
| Phone numbers are text with the leading zero | A spreadsheet that drops the leading zero damages the number |
| Save as CSV with commas, not semicolons | The tool reads commas |

5. Test the file without loading it:

```
node tools/onboarding/bulk.mjs clients harare.csv --branch HO --dry-run --api ... --email ... --password ...
```

It lists every repeated national ID and every bad row, and stops. Fix the file and run it again until it is clean.
6. Load it. It sends 500 rows at a time. If a batch is refused, nothing from that batch is saved, the message says which line to fix, and you run it again from there. The screen's own **Import clients** button also works, but accepts only 2,000 rows at a time, which is why the tool is better for a big branch.

> WHY: Loading one branch at a time, with the file checked first, means a mistake spoils one branch's file and not 6,000 records. The system refuses duplicates because two records for one person is how a client gets two loans without anyone noticing.

### 5.3 Approving the customers

Imported clients start as **pending**. A client must be approved before a loan can be made. For 6,000 people this cannot be done one at a time, so it is done in bulk, **but only after someone has checked a sample**.

- ☐ For each branch, the branch manager checks at least 30 customers against the paper file (name, identity number, address, income).
- ☐ If more than 2 in 30 are wrong, do not approve the branch. Send the file back to be cleaned.
- ☐ Approve a branch: `node tools/onboarding/bulk.mjs approve-clients --branch HO --note "Checked at migration" ...`. Clients with no national ID stay pending.
- ☐ The approval is recorded for each client with its note and the name of the person who ran it.

> WHY: Approval is a control. Doing it in bulk is only honest if someone has first looked at the records. The note and the audit trail show that it was done on purpose.

### 5.4 Opening balances

- ☐ Agree the **cut-over date**, which should be the first day of a month, so that the first month in the new system is a whole month.
- ☐ Take the old system's trial balance as at the end of the day before.
- ☐ Post one opening journal dated the cut-over date, for everything that is not a loan: bank, cash, fixed assets, payables, equity.
- ☐ Reconcile each bank account to its statement.

### 5.5 The running loans: the biggest decision

There is no import screen for loans, but the loader tool (below) loads them from files. There are two ways to bring the running loans over. Decide with the finance manager and the auditors, because they give different books.

| | **A. Cut over at a date** | **B. Replay the history** |
|---|---|---|
| What is loaded | Each running loan is re-created as it stands on the cut-over date: the balance still owed, the instalments still to come, the rate | Each running loan is created with its **original** terms and date, and every repayment is entered in date order |
| Arrears and days late | Start again from the cut-over date. Past lateness is lost | Exactly as it was. Portfolio at risk is right from day one |
| Interest and penalties | Interest from the cut-over date only | The full history, with the penalties and receipts |
| Effort | Less | More: one record for every repayment |
| Risk | The first months' reports show arrears that look better than they are | Any error in the old repayment list shows up. That is useful, but it takes time |
| Best when | The old loans are about to finish and history is not needed | The lender wants one continuous record and accurate risk reports |

**Recommendation for a lender of this size: B for every loan that is running at the cut-over date, with no history for loans that were already closed.** The old system, or a read-only copy of it, keeps the closed history.

How B is done, with the loader. The loader reads two files and replays them through the same steps as the screens (create the application, approve it, pay it out, record each repayment), so every rule and every ledger entry applies and every action is in the audit trail. It works in date order across all loans, so interest, penalties and days late come out as they would have.

1. **Create the clearing account once:** `node tools/onboarding/bulk.mjs clearing ...`. It makes a cash account called Migration clearing. Loans are paid out of it and repayments are paid into it, so the real bank accounts are not touched.
2. **Create a migration product** in Loan, Products: no fee, no insurance, a smallest amount of 1 and a very large largest amount, so that old loans outside today's product limits are not refused. The file chooses the rate, method, instalments and frequency for each loan, and blanks take the product's values.
3. **Check the files without loading anything:** `node tools/onboarding/bulk.mjs loans loans.csv repayments.csv --dry-run ...`. It checks every row and lists every problem with its line number and reason: an unknown branch or national ID, a client who is not approved yet or belongs to another branch, an unknown product, a date that is not a date or is in the future, a repayment dated before its loan, a repayment for a loan that is not in the file. It writes the list to `loader-report.csv` and loads nothing until the files are clean.
4. **Load:** the same command without `--dry-run`. Add `--accrue` if the lender counts interest as it is earned: it runs the month-end interest accrual as the history is replayed. Loans above a branch's limit are sent to head office and approved there with a note, and the loan is given the officer named in the file.
5. **If it stops or some rows are refused, run the same command again.** A loan is recognised by the old reference kept in its notes, and a repayment by its date and amount, so nothing is entered twice. A refused repayment (for example, more than the system thinks is owed because the old system charged a penalty or interest differently) is listed in the report and is **never forced**. Each one has to be understood and the difference agreed with the lender.
6. **Do the branches one at a time**, reconcile each (5.6), and only then load the next.

Timing, measured on a laptop that was also running the database: 150 loans with 450 repayments loaded in 36 seconds, about 17 records a second. At that speed 5,000 running loans with an average of 6 repayments each (35,000 records) take about 35 minutes. Allow double for a busy server, and more with `--accrue`. Run it outside working hours. The financial years must already exist back to the earliest loan, because history is posted on its true dates.

**After the replay**, the Migration clearing account holds the net cash effect of the loans. It is cleared by the opening journal (5.4): post it from the old trial balance for every account **except** the ones the loader rebuilt (loans to clients, loan interest, fee and penalty income, interest receivable, loan allowance), take the retained earnings **less the loan income that was replayed** (or it is counted twice), and add one line that sets Migration clearing back to zero. If the journal does not balance by exactly that line, the replayed loans differ from the old books, and the reconciliation in 5.6 will show where. Agree this journal with the lender's accountant on one branch first.

### 5.6 Reconciliation: the proof that the data is right

For each branch, and then for the whole company, compare the new system with the old, at the cut-over date. Agree to the cent or explain the difference in writing.

| Check | New system | Old system | Difference |
|---|---|---|---|
| Number of running loans | Portfolio and Arrears | Loan register | |
| Principal outstanding | Portfolio and Arrears | Loan register | |
| Arrears | Portfolio and Arrears | Loan register | |
| Loans by days late (the five groups) | Portfolio Risk | Aged report | |
| Interest owed | Loan view | Loan register | |
| Customers | Client Onboarding count | Customer list | |
| Bank balances | Trial balance | Statements | |
| Trial balance | Whole | Old trial balance | |

> WHY: The managing director will compare the first month-end report with the old one. If it does not agree, nobody will believe the system whatever else it does right. Reconcile first and the argument never starts.

### 5.7 Gate 3: data ready

☐ Every branch's customers are loaded and checked. ☐ The loans for the pilot branches are loaded and reconcile to zero difference. ☐ Opening journal posted and the bank accounts reconcile. ☐ The lender's finance manager has signed the reconciliation sheet for the pilot branches.

## 6. The training company

Before a single user is trained, make a **training company** that looks like the real one but holds invented data.

- ☐ Build it with the demonstration loader: `node tools/demo/microfinance-seed.mjs --api ... --company "Training Microfinance" --email trainer@lender.co.zw`. It takes about five minutes and builds three branches (HO, BYO, MUT), 100 clients, 238 loans with their repayments, groups, payroll and the month-end entries.
- ☐ Give every trainee a login to the training company with the **users tool** (section 4.5), using the roles and branch codes the loader made (HO, BYO, MUT). Two hundred logins take a minute or two.
- ☐ **Give trainees a different email address for training**, such as `name+train@lender.co.zw` (most mail systems deliver this to the same mailbox). An email address can belong to only one login in the whole system, so the address used for the live login cannot be used again here.
- ☐ Teach the live roles' work in the training company: the loader's own logins are `loan officer` and `credit manager` roles, and the roles tool adds the rest.
- ☐ When the data has been spoilt by practice, build a new training company (another five minutes), create the next course's trainees in it, and stop using the old one.

> WHY: People learn by pressing buttons. They must be able to press every button without touching a real loan. The same data gives every trainer the same screens to teach from on every course. A new training company is cheaper than trying to put an old one right.

## 7. Training: how to train 200 people

### 7.1 The principles

1. **Train by role, not by module.** A teller needs to master three screens, not the whole system.
2. **Practise on the training company with real scenarios**, not on slides.
3. **Test before access.** Nobody gets a live login until they have passed the practical test for their role.
4. **Train the trainers.** One champion in each branch, trained first and longest, is the first person staff ask.
5. **Train close to go-live.** Training given three months before go-live is forgotten. Train in the fortnight before each branch's wave.

### 7.2 Who is trained for how long

| Role | Number (about) | Course length | What they must be able to do |
|---|---|---|---|
| Branch champions | 1 per branch (40) | 3 days, then 1 day on supporting others | Everything a loan officer and a teller does, plus how to find and report a fault |
| Loan officer | Largest group | 1.5 days | Register a client, take an application, read the schedule, record a follow-up note, find a client's file |
| Teller or cashier | One or two per branch | 1 day | Record a repayment and print a receipt, reverse a mistake, pay out an approved loan, close the day's cash |
| Branch manager | 1 per branch | 2 days | Approve clients and loans within the limit, refer above it, read the branch's risk reports, watch the collections list |
| Collections officer | Few | 1 day | Work the late-loans list, record visits and promises, waive a penalty, reschedule |
| Credit manager and head office credit | A few | 3 days | Limits, head office approvals, write-offs, allowance, interest run, risk reports |
| Finance officer and finance manager | A few | 3 to 4 days | Month-end routine, reconciliations, journals, payroll, all reports, closing a period |
| Internal auditor | 1 or 2 | 1 day | Read every report, the audit trail, the separation of duties report |
| System administrator | 2 | 3 days | Users, roles, branches, passwords, sessions, backups, the support routine |

### 7.3 How a course runs

- **Class size 12 to 15**, in a room with a computer for each person.
- Morning: the trainer shows each task once on the training company, in the order a person does it in a day.
- Afternoon: trainees do the same tasks on a **scenario sheet** with their own clients. Example for a loan officer: "Register Mrs Moyo, take a 6-month 1,500 application, find the schedule, record that she promised to pay on Friday."
- **Practical test at the end**: five tasks, done alone and timed. Pass mark 80%. A failed test means a second session, not a login.
- Give every trainee the **one-page job aid** for their role (the steps of their five most common tasks) and a printed list of whom to call.

### 7.4 The materials

The material already exists. Use it.

| Material | Use |
|---|---|
| The demonstration company and the loader | The training company |
| The user manual (Akery-Accounting-Manual.pdf), chapters on lending, branches and risk, and on month end | Reference for champions, finance and credit |
| The process-flow document with screenshots | Handout for managers and directors |
| USER_GUIDE.md | Where the exact screen is written down |
| Job aids (to write, one page each) | Taken home and kept at the desk |

> NOTE: Write the job aids from the lender's own wording, with their product names and their forms. A one-page aid written for this lender is read. The manual is not.

### 7.5 The champion network

- One champion in each branch, named in discovery, trained first, and given time in their week for this.
- A weekly 30-minute call with all champions during the rollout. Faults and questions go on a shared list.
- Champions are the first support. They solve what they can, and send what they cannot to the support desk with the branch, the user, the screen and what happened.

### 7.6 Gate 4: people ready (for each wave)

☐ Every user in the wave has passed their practical test. ☐ The champion has been trained. ☐ Job aids are printed and at the desks. ☐ The support contacts are on the wall. ☐ Only then are the live logins issued.

## 8. The pilot

### 8.1 Choose three branches

One large, one small or rural with a poorer connection, and one far from head office. Add the head office users. About 25 people in all.

### 8.2 Run it for one month-end

- ☐ Load the pilot branches' customers and loans (section 5), reconciled.
- ☐ Train the pilot users (section 7) and issue their logins.
- ☐ **Go live in the pilot branches on the first day of a month.** Keep the old system running in parallel for the month, and enter the same transactions in both.
- ☐ Keep a **fault log**: date, branch, user, screen, what happened, how serious, fixed or not.
- ☐ Run the month-end routine (section 11) with the finance team, and compare every report with the old system.
- ☐ Run a **load test** on the real servers at 50 and then 200 users and keep the figures. The repository has the test program (`tests/load-test.mjs`).
- ☐ **Test a restore** from last night's backup into a second place, and time it.

### 8.3 Success measures for the pilot

| Measure | Pass |
|---|---|
| Month-end figures agree with the old system | To the cent, or each difference explained and accepted |
| Faults of high severity open | None |
| Pilot users who say they can do their job unaided | At least 80% |
| Response time at 50 users | Median under half a second |
| Restore time | Within the time the lender can accept without trading |

### 8.4 Gate 5: pilot passed

☐ The measures are met. ☐ The fault log has no open high-severity faults. ☐ The training is adjusted for what the pilot showed. ☐ The cut-over runbook (Annex E) has been rehearsed once. ☐ The managing director signs that the rollout may start.

## 9. The rollout in waves

### 9.1 The plan

After the pilot, roll out in waves of 8 to 10 branches, a fortnight apart. Put branches with a poor connection in later waves, once the routine is proven. Each wave repeats the same pattern.

| When | What |
|---|---|
| Wave minus 14 days | The customers and loans for the wave's branches are loaded, reconciled and signed |
| Wave minus 10 to minus 3 days | Training for the wave's users, with the practical test |
| Wave minus 3 days | The wave's champions meet, the job aids are at the desks, the connections are checked |
| Wave minus 1 day | A final extract of the last loans and repayments of the old system, loaded and reconciled |
| **Day 0** | The old system is made read-only for these branches. The new system is opened. Logins issued. Champions on the floor |
| Day 1 to 10 | Daily 15-minute call, fault log reviewed each evening |
| Day 10 | Wave review: figures, faults, what to change for the next wave |

### 9.2 The day of the cut-over

The runbook for the day is in Annex E. In short: stop the old system for the branch at a set time, take the final extract, load what changed since the last load, reconcile to zero, open the new system, and record the time each step finished.

> WHY: If the old system keeps taking entries after the extract, the branch has two sets of books. Stopping it on a set hour, and announcing the hour, is the only way to prevent that.

### 9.3 A way back

Decide before the first wave what would make the lender stop and go back (for example, reconciliation failing on the day, or a fault that stops repayments being taken). For the pilot and the first wave the old system stays on, read-only, for the branch for one month, so that a return is possible. After that it is archived.

### 9.4 Gate 6: all waves live

☐ Every branch is live. ☐ Every branch has had a clean first month-end. ☐ The old system is read-only and archived.

## 10. After go-live: hypercare and handover

### 10.1 The first six weeks

- ☐ A support desk (a phone number and a shared mailbox) answered during working hours. The vendor's consultant and the lender's champions share it.
- ☐ A daily list of what was raised, who is on it and how long it has been open.
- ☐ A weekly report to the sponsor: users working, loans captured, repayments recorded, faults open, response times.
- ☐ A second round of short training at week 4 for what people got wrong, using real examples from the fault log.

### 10.2 Handover

- ☐ The system administrator can create a user, change a role, reset a password, end a session, and run and restore a backup without help.
- ☐ The finance team has done month-end alone once.
- ☐ A support routine is agreed: champions first, the lender's administrators second, the vendor third, with response times.
- ☐ A change routine is agreed: no change to products, limits, roles or the chart without a written request signed by the credit manager or finance manager.
- ☐ Every quarter: review who has access to what, and run the separation of duties report.

### 10.3 Gate 7: project closed

☐ The sponsor has signed that the system is in use in every branch. ☐ A review has been held: what went well, what did not, what to do differently for the next client. ☐ Notes from the review are added to this playbook.

## 11. The month-end routine

Teach this to finance and the credit manager early, and use it in the pilot.

1. **Capture every repayment** from every branch up to the last day (use the collection sheet for busy branches).
2. **Reconcile each bank account** to its statement.
3. **Count the interest earned.** Loan, Portfolio Risk, Interest earned not yet received: preview, then post. It makes one journal for each branch and can be repeated safely.
4. **Post the allowance for loan losses.** The system works out what each branch should hold and posts the difference.
5. **Write off** the loans that meet the policy, with a note.
6. **Run payroll** and pay the statutory amounts.
7. **Post the branch running costs.**
8. **Read the reports**: portfolio at risk by branch and officer, the late-loans list, profit and loss, balance sheet, cash flow, trial balance.
9. **Close the period** when the reports are agreed.

## 12. What the system does not do

Tell the lender these on the first day. A client who learns them at go-live loses trust.

- It does **not produce the returns required by the regulator.** The reports give the figures and the return is completed from them.
- It sends **SMS** (reminders, receipts, payout notices and messages to clients) through a gateway the platform owner connects, and each organisation buys credits. It does **not send WhatsApp messages**.
- It does **not collect money from mobile wallets or banks automatically.** Repayments are recorded by staff, one at a time or from a collection sheet. Bank statement lines can be matched to receipts.
- It does **not check credit bureaus.**
- It does **not give customers a login** to see their own loans.
- It does **not import guarantors, collateral or scanned documents** from files. Loans and repayments are loaded by the loader tool (5.5).
- It does **not collect a late group member's debt from the rest of the group.** The group rule only stops new lending.
- It does **not undo a whole month-end interest run.** A wrong run is corrected with a journal.
- Single sign-in with the company's own accounts has been tested only against a test provider, not Microsoft, Google or Okta.

## 13. The master checklist

Keep this open for the whole project. Tick as you finish.

### Discovery (weeks 1 to 2)
- ☐ Workshops held with the managing director, credit, finance, operations and IT
- ☐ Decisions in 2.1 recorded and signed
- ☐ Documents in 2.2 requested with dates
- ☐ Project team named, including a champion for each pilot branch
- ☐ **Gate 0**

### Environment (weeks 2 to 3)
- ☐ Servers sized and ready; https working
- ☐ Email provider set and tested
- ☐ File storage chosen, set and tested
- ☐ Backup taken and restored to a second place
- ☐ **Gate 1**

### Set-up (weeks 3 to 5)
- ☐ Organisation, company, profile, company code
- ☐ Branches loaded (dry run first) with limits
- ☐ Chart of accounts reviewed with the accountant
- ☐ Financial years created
- ☐ Cash and bank accounts for every branch
- ☐ Working days and holidays
- ☐ Loan products, penalties, insurance
- ☐ Allowance percentages; interest basis decided
- ☐ Roles created and compared with the credit policy
- ☐ Users prepared (not yet created for live)
- ☐ Sign-in policy and two-step set
- ☐ Separation of duties report clear
- ☐ **Gate 2**

### Data (weeks 2 to 6, in parallel)
- ☐ Customer files cleaned, one per branch; dry runs clean
- ☐ Customers loaded
- ☐ Sample check by each branch manager (30 each); approved in bulk
- ☐ Cut-over date chosen (first of a month)
- ☐ Opening journal posted; banks reconciled
- ☐ Loan path chosen (A or B); loan and repayment files received and checked
- ☐ Migration clearing account (`clearing` command) and migration product created
- ☐ Loan and repayment files pass `loans --dry-run`; loaded branch by branch; refused repayments explained; reconciliation signed
- ☐ **Gate 3**

### Training (weeks 5 to 14, by wave)
- ☐ Training company built; trainees' training logins (name+train@...) created; a new one can be made in minutes
- ☐ Trainers trained; job aids written for each role
- ☐ Champions trained (3 days)
- ☐ Each wave's users trained; every one passed the practical test
- ☐ Live logins issued only to those who passed
- ☐ **Gate 4** for each wave

### Pilot (weeks 7 to 11)
- ☐ Pilot branches live on the first of a month; parallel run
- ☐ Fault log kept
- ☐ Month-end done and compared with the old system
- ☐ Load tests at 50 and 200 users; restore tested and timed
- ☐ Runbook rehearsed
- ☐ **Gate 5**

### Rollout (weeks 12 to 22)
- ☐ Wave plan agreed; each wave repeats minus 14, minus 10 to minus 3, minus 1, day 0, day 10
- ☐ Go-back criteria agreed
- ☐ Each wave reconciled, trained, live, reviewed
- ☐ **Gate 6**

### Hypercare and handover (after the last wave)
- ☐ Support desk running; daily and weekly reports
- ☐ Second training round at week 4
- ☐ Administrator can do user, role, backup and restore alone
- ☐ Finance has closed a month alone
- ☐ Support and change routines agreed
- ☐ Quarterly access review in the calendar
- ☐ **Gate 7**; review held

## Annex A. Timeline at a glance

| Weeks | Work |
|---|---|
| 1 to 2 | Discovery and scope |
| 2 to 3 | Environment |
| 3 to 5 | Company set-up |
| 2 to 6 | Data preparation and loading for the pilot branches |
| 5 to 7 | Training company, champions, pilot training |
| 7 to 11 | Pilot, including one month-end |
| 11 to 12 | Pilot review and fixes |
| 12 to 22 | Waves of 8 to 10 branches, a fortnight apart |
| 22 onward | Hypercare, handover, closure |

A national lender with 40 or more branches should expect five to six months from the start of discovery to the last branch live.

## Annex B. File layouts

Save every file as CSV with commas. The first line holds the headings. Quote any value that contains a comma.

**branches.csv**

| Code | Name | Address | Phone | Email | HeadOffice | MaxLoan | MaxPortfolio |
|---|---|---|---|---|---|---|---|
| HO | Harare Head Office | 1 Samora Machel Avenue, Harare | 0242000001 | | yes | 10000 | |
| BYO | Bulawayo | 5 Fife Street, Bulawayo | 0292000002 | | no | 5000 | 150000 |

**users.csv**

| Email | FullName | Role | Branches |
|---|---|---|---|
| credit@lender.co.zw | Head Credit Manager | Credit manager | ALL |
| lo.byo@lender.co.zw | Nomsa Dube | Loan officer | BYO |
| coll@lender.co.zw | Collections Lead | Collections officer | HO;BYO |

**clients.csv** (one file for each branch)

| FullName | NationalId | DateOfBirth | Phone | Email | Address | City | Country | Employer | MonthlyIncome | NextOfKin |
|---|---|---|---|---|---|---|---|---|---|---|
| Tendai Moyo | 63-123456 A 42 | 1985-04-27 | 0771234567 | | 12 Main Street | Harare | Zimbabwe | Self-employed | 450 | Rudo Moyo (spouse) |

**loans.csv** (one line for each running loan; the terms may be left blank to take the migration product's values)

| LoanRef | Branch | NationalId | Product | Amount | Currency | DisbursedOn | FirstDueOn | InterestRate | RateFrequency | Method | Instalments | Frequency | OfficerEmail | Purpose |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OLD-0001 | BYO | 63-123456 A 42 | Migration loan | 1000 | USD | 2026-01-10 | 2026-02-10 | 5 | per month | reducing | 4 | monthly | lo.byo@lender.co.zw | Stock |

Dates are written year-month-day. RateFrequency is per month, per annum, per week or per day. Method is flat or reducing. Frequency is daily, weekly, fortnightly or monthly. LoanRef is the old system's own number and is kept in the loan's notes.

**repayments.csv** (every payment of every running loan; the loader puts them in date order)

| LoanRef | PaidOn | Amount | Reference |
|---|---|---|---|
| OLD-0001 | 2026-02-10 | 300 | RCPT 5512 |

**Opening journal** (one line for each account): account code, debit, credit, as at the cut-over date.

## Annex C. The tool

All commands are run from the project folder with Node. Every command takes `--api <address> --email <login> --password <password>`. Add `--dry-run` to check a file and change nothing.

| Command | What it does |
|---|---|
| `roles` | Creates the eight standard roles, leaving any that already exist |
| `branches branches.csv` | Creates the branches and sets their lending limits. A head office row renames the one that sign-up made |
| `users users.csv --out credentials.csv` | Creates the users with random passwords, gives them their role at their branches, and writes the passwords to a file |
| `clients clients.csv --branch HO [--chunk 500]` | Loads a branch's customers in batches. It stops before loading if any national ID is repeated or any row is bad |
| `approve-clients [--branch HO] [--note "..."]` | Approves the pending clients that have a national ID |
| `clearing` | Creates the cash account Migration clearing that moved loans are paid out of and repaid into |
| `loans loans.csv [repayments.csv] [--accrue] [--skip-bad] [--clearing "name"] [--report file.csv]` | Checks, then replays loans and repayments in date order. Run again to continue: nothing is entered twice |

Because the tool calls the same programme interface as the screens, every rule applies, every action is in the audit trail, and a user who may not do something on the screen may not do it with the tool.

## Annex D. What each standard role may do

| Role | Captures | Approves | Pays out | Takes repayments | Reads | Sets up |
|---|---|---|---|---|---|---|
| Loan officer | Clients, applications | No | No | No | Portfolio, risk for the branch | No |
| Teller | No | No | Yes (approved loans) | Yes | Clients, portfolio | No |
| Branch manager | Clients | Clients and loans within the branch limit | No | Yes | Branch risk, portfolio | Groups |
| Credit manager | No | Clients, loans, head office referrals | Can reverse a payout, not make one | Reverse | All risk, exports | Products, limits, holidays, write-off, allowance |
| Collections officer | Follow-up notes | No | No | Yes | Portfolio, risk | No |
| Finance officer | Journals | No | No | No | All financial reports; reconciles banks | Accounts, periods (view) |
| Internal auditor | Nothing | No | No | No | Everything, read only | Nothing |
| System administrator | Nothing | No | No | No | Security | Users, roles, access, sign-in policy, numbering |

The standard roles pass the system's own separation of duties report when each person has one role: nobody both captures and approves a loan, both approves and pays it out, or both spends cash and reconciles the bank. Change a role to fit the lender's policy, then run the report again.

## Annex E. Cut-over runbook for a wave

Print this and tick it on the day.

| Time | Step | Who |
|---|---|---|
| T minus 2 days | Confirm every user has passed and has a login ready; confirm connections | Project lead, champions |
| T minus 1 day | Last extract from the old system for the wave's branches; load it; reconcile to zero | Data lead, finance lead |
| T minus 1 hour | Announce the stop. Branches stop entering in the old system at the set hour | Project lead |
| T | Make the old system read-only for the wave's branches. Take the final extract of the last hour | IT |
| T plus 30 minutes | Load the last transactions. Reconcile. Sign the reconciliation | Data lead, finance lead |
| T plus 1 hour | Issue the logins. Open the system. Champions on the floor | Project lead |
| T plus 2 hours | First repayment recorded and receipted in every branch. First loan paid out | Champions |
| End of day 0 | Daily cash and receipts agree to the paper. Fault log read | Branch managers, project lead |
| Day 1 to 10 | Daily call, fault review | Project lead |

Go-back criteria: written before the first wave. Record the exact time each step finished.

## Annex F. Top risks

| Risk | Likelihood | What to do |
|---|---|---|
| The old data is worse than expected | High | Start cleaning in week 2. Use the dry run. Never load a file that fails it |
| Customer files with no national ID | High | Load them, but do not approve. Collect the numbers branch by branch |
| The loan and repayment files arrive late | High | Ask in week 1. Agree the layout in Annex B. Test the loader on a pilot sample as soon as the first file arrives |
| Branches with poor connections | Medium | Check each link before its wave. Put those branches last |
| Staff do not use the system | Medium | Switch the old system to read-only on the day. Champions on the floor. Management reads the new reports |
| Month-end figures do not match the old | Medium | Reconcile before go-live, not after. Document every accepted difference |
| Staff change roles | Medium | Tell the administrator on the day. Review access every quarter |
| Slow response at month end | Medium | Load test on the real servers. Run the interest and allowance runs after hours |
| Backups fail silently | Low | Restore a backup in the pilot, and again each quarter |
| A key person leaves | Medium | Two administrators, two champions for each large branch, notes written down |
