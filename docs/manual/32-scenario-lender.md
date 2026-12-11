% part: Part 4. Complete set-ups | Whole clients, set up from nothing, with the reason for every step.
# Scenario A: a lending company with several branches

**The client.** *Tumai Microfinance (Pvt) Ltd* lends small loans to traders and salaried workers through a head office in Harare and branches in Bulawayo and Mutare. It lends in USD. It has 25 staff, owns a few computers and a vehicle, rents its premises, and has one fiscal device at head office for fees it invoices to a few corporate clients. The owner wants to see the loan book of each branch every morning, to control what branches may lend, and to know how much to set aside for bad loans. Her accountant produces the VAT return and the annual accounts.

**What this scenario shows:** a complete set-up for accounting plus loan management, from the empty system to the first month end.

## What they will use

| Module | Why |
|---|---|
| Core accounting (chart, journals, periods, reports) | The books |
| Cash and bank | Loans are paid from, and repayments received into, bank and cash accounts |
| Sales (invoices, receipts) and fiscalisation | Fees to corporate clients |
| Purchases | Rent, vehicle, stationery |
| Payroll | 25 staff |
| Fixed assets | Computers and the vehicle |
| **Loan management** (all of it) | The business |
| Approvals, roles, separation of duties, two-step sign-in | Control |
| Stock, production, rentals, bureau, POS | Not needed |

## Day 1: decide

Meet the owner and the accountant. Settle in writing:

| Decision | Answer |
|---|---|
| Base currency | USD |
| Companies | One |
| Branches | Head Office (HO), Bulawayo (BYO), Mutare (MUT) |
| Year start | 1 January |
| Go-live | 1 February; cut-over date 31 January |
| Chart | Standard, with the accountant's renames |
| Tax | VAT registered: Standard 15%, Zero rated, Exempt |
| Interest and penalties | Penalties on receipt; interest on receipt, or as earned if the month-end accrual is run |
| Approvals | Loan over 500: credit committee. Journals over 5,000: accountant. Pay run: owner |
| **Branch limits** | HO 5,000 per loan; BYO and MUT 1,000 per loan; a client may owe at most 3,000 and have at most 2 loans |
| Allowance percentages | Default (1, 5, 25, 50, 100) |
| Two-step sign-in | Compulsory |
| Group lending | Yes, in Bulawayo's markets, with a group rule: no new loans to a group with a member over 30 days late |
| Loan insurance | 2% on salary loans |

> WHY: Every one of these answers is a setting somewhere. Deciding them together, on one page, with the owner's signature, avoids the owner changing her mind after the system is live.

## Day 2: organisation, company, branches, money, chart

FLOW: Organisation -> Company profile -> 3 branches -> Rates and periods -> Tax codes -> Numbering -> Chart and posting accounts

1. **Create the organisation** (Chapter 7), with the owner's email as the administrator. Company name *Tumai Microfinance (Pvt) Ltd*, base currency USD.
2. **Company profile**: legal and trading name, address, TIN, VAT number, logo.
3. **Branches**: BYO and MUT, with their addresses and phones, beside Head Office.
4. **Periods**: *FY2026* starting 1 January 2026.
5. **Tax codes**: Standard 15%, Zero rated, Exempt.
6. **Numbering**: keep the defaults; for the loan application format `LA/{BRANCH}/{YYYY}/{SEQ:5}` this gives `LA/BYO/2026/00001`.
7. **Chart of accounts**: load the standard chart. It already has *Loan portfolio*, *Loan interest income*, *Loan fee income*, *Loan penalty income*, *Loan loss allowance*, *Loan loss expense*, *Bad debts recovered*, *Loan insurance payable* and *Insurance claims receivable*. Rename to the accountant's wishes.
8. **Posting accounts**: open the list and check every loan role points to the right account.
9. **Bank accounts**: register the bank account of each branch, and a cash account for each branch's till (cash in hand for small disbursements and collections).

> WHY: Loans move through bank and cash accounts. A loan cannot be paid out, nor a repayment received, into an account that is not registered.

## Day 3: people and security

1. **Roles**:
   - *Administrator* (the owner): everything.
   - *Loan officer*: clients (create, edit), applications (create, edit, submit), repayments (create), portfolio risk view, follow-up notes.
   - *Branch manager*: the above, plus approve applications, disburse, reverse repayments.
   - *Credit committee*: approve (through the matrix).
   - *Head office credit*: lending limits (view, edit, approve), reschedule and waive, post (provisioning, write-off, recovery, insurance), groups, transfers.
   - *Accountant*: ledger, reports, reconciliation, period close.
   - *Accounts clerk*: invoices, receipts, bills, payments.
   - *Payroll officer*: employees, pay runs (prepare).
2. **Users**: staff with their own email addresses.
3. **Access**: loan officers and managers in their own branch; head office credit and the accountant for all branches.
4. **Approval matrix**: loan application over 500 needs the credit committee; journals over 5,000 the accountant; pay run the owner.
5. **Sign-in policy**: make **two-step** compulsory after everyone has set it up (the screen lists who has).
6. **Separation of duties**: run the report. Expect no loan officer to be able to approve or pay out; fix any finding.

## Day 3 afternoon: documents and email

1. Upload the logo; set colours.
2. Design an invoice (for the fee invoices), a loan schedule and a repayment receipt in the **Document Designer**.
3. Configure email.
4. Add the fiscal device at head office (test first).

## Day 4: loan set-up

1. **Working days and holidays**: Saturday a working day for a lender that opens on Saturdays; add the public holidays.
2. **Loan products**:
   - *Trader loan*: 100–1,000 USD, 8% per month reducing, 6 monthly instalments, fee 3%, penalty 5% of overdue instalment, grace 2 days.
   - *Salary loan*: 100–2,000 USD, 5% per month flat, 3 monthly instalments, fee 2%, **insurance 2%**, penalty 5% of overdue principal once, grace 2 days.
3. **Limits** (Loan → Lending Limits): company default 2,000 per loan, a client may owe 3,000 and have 2 loans; **BYO and MUT**: 1,000 per loan, and a limit on each branch's book (for example 60,000 each); the policy fields: rescheduled loans graded 31 days late for 90 days; group block 30 days; at most 2 reschedules.
4. **Groups**: create the Bulawayo market groups (name, meeting day, officer); add their members after onboarding.

## Day 4–5: clients, then opening balances

1. **Onboard the existing clients**: import is not available for loan clients, so officers capture each client (identity, KYC documents, guarantors, collateral) and head office approves them. For 400 existing clients this is the longest task; split it between officers.
2. **Existing loans**: for each running loan, capture the application with the original terms, approve, and **disburse** it with its original date. Then enter its repayments so far in date order, so the schedule shows what is paid. The principal, the interest income to date and the repayments will then be in the loan ledger.

> NOTE: Loading running loans one by one with their repayments produces income and bank movements dated in the past. If the cut-over is the day before go-live, post these into a closed prior period only if the accountant wants them in the old books; otherwise load only each loan's **outstanding balance** on the cut-over date by creating a new application of the balance dated at cut-over, and record the old loan as closed outside the system. Agree this with the accountant before starting.

3. **Opening journal**: for what remains (equity, VAT balances, accruals, accumulated depreciation, the existing allowance if any), one journal dated at the cut-over date.
4. **Compare**: the trial balance as at cut-over equals the old books, the *Loan portfolio* equals the sum of principal owed on running loans, and the portfolio screen's principal owed equals the ledger's portfolio account.

## Day 6: test

Post one of each: a loan application through approval, a disbursement, a repayment, a reversed repayment, a penalty (back-date a test loan to make it late), a waiver, a reschedule and its undo, a write-off of a tiny loan against the allowance, a recovery, an insurance claim and its payment, a loan over the branch limit referred and approved by head office, a bulk sheet of repayments with one wrong number, a loan moved to another branch. After each, look at the trial balance.

Then run **user acceptance testing** (Chapter 14) for the lending areas, and sign off.

## Day 7: train

- **Loan officers**: client onboarding, applications, repayments, the sheet, follow-up notes.
- **Branch managers**: approvals, disbursement, the portfolio risk screen for their branch.
- **Head office credit**: limits, referrals, allowance, write-off, groups, risk reports.
- **Accountant**: the ledger side of lending (the table of postings in Chapters 25 to 27), month end for lenders (below).

## Go-live and the first morning

The owner opens **Portfolio Risk**: running loans, principal owed, PAR 30 and 90 by branch and officer. She opens **Lending Limits** to see anything waiting for her.

## A day in the life, after go-live

| Time | Who | Does |
|---|---|---|
| Morning | Head office credit | Opens Lending Limits: decides referrals. Opens Portfolio Risk: PAR by branch |
| Morning | Branch manager | Looks at his branch's arrears; assigns loans behind to officers |
| Through the day | Loan officers | Take applications; record repayments from the sheet when back from collections; write follow-up notes |
| Afternoon | Branch manager | Approves applications; disburses |
| End of day | Cashier | Counts cash; the day's cash is banked |

## Month end for a lender

1. All repayments, disbursements and fees for the month entered; every bank reconciled.
2. **Refresh** the portfolio risk snapshot.
3. **Review the percentages**; **Post the allowance** (one journal per branch).
4. Review loans behind: follow-up notes up to date; rescheduled loans checked; waivers reviewed.
5. Decide **write-offs**; record recoveries.
6. **Remit insurance premiums** to the insurer; chase unpaid insurance claims.
7. Payroll run; depreciation run.
8. VAT return for the fee invoices.
9. Run **trial balance**, check that *Loan portfolio* in the ledger equals principal owed on the Portfolio Risk screen (they differ only by loans written off in part, which are reflected in both).
10. Close the period.

## What the owner gets

- Each branch's loans, PAR and allowance on one screen.
- Control: branches cannot lend beyond their limits; exceptions come to her.
- A trail: every approval, waiver, reschedule, write-off and referral has a name and a date.
- A record that satisfies an auditor: every loan from application to closure.

---pagebreak---

## What could go wrong in this client, and how to prevent it

| Risk | Prevention |
|---|---|
| Officers disburse to themselves | Separation of duties: officers cannot approve or disburse |
| A branch lends beyond its authority | Limits and referral; the approval is refused by the system |
| Loans quietly rescheduled to hide arrears | Rescheduling needs a special permission; the loan stays graded 31+ days for 90 days; the reschedule count is capped |
| Penalties waived informally | Waiving is an authorised, noted action; use the audit trail |
| Group members pile on loans while one is late | The group rule |
| Allowance forgotten | Month-end checklist step 3 |
| Cash collected but not entered | Daily sheet entry and cash count; follow-up on loans that show no repayment |
