# Akery Accounting: what is finished and what is left

This is the one place to track the work. When something is finished, change `[ ]` to `[x]`, write the date, and move on. Keep each line short and true. Do not record anything as finished until its test passes and it is committed.

Last updated: 11 December 2026. Test suites passing: 58 (the last full run, before the loader's final test tidy-up; that test was rerun alone and passes).

## 1. Waiting on you

| What | Why it is waiting |
|---|---|
| Push the loans-and-repayments loader (staged, not committed) | A commit and push needs your go-ahead |
| Should the pay run read the PAYE records, as the C# payroll does? | It changes how existing pay runs calculate, so it needs your decision. Today the PAYE screen is a separate worked schedule |
| SMS provider and the message wording | Needed before reminders can be built |
| The regulator's return layouts and the ZIMRA and NSSA file layouts, with a sample of each | A wrong layout is worse than none |
| The lender's loan agreement, offer letter and guarantor form wording | Needed for printable loan documents |
| Which channels carry repayments (EcoCash, bank statements, others) | Needed before automatic repayment capture |

## 2. Still to do, in the order to do it

Priority: 1 is what hurts a national lender most. Effort: S is about a day or two, M is about a week, L is more.

| Done | # | Item | Effort | Needs |
|---|---|---|---|---|
| [x] | 1 | **Lending dashboard** as the first screen for a lender: portfolio, arrears, the share more than 30 and 90 days late, collections today against target, disbursements this month | S | Nothing |
| [x] | 2 | **Reassign a loan officer's whole portfolio** in one step (today the officer is changed one loan at a time) | S | Nothing |
| [ ] | 3 | **Printable loan documents**: loan agreement, offer letter, guarantor form, in the lender's wording. Check what the current print already covers | S to M | Wording |
| [ ] | 4 | **Required documents for each product**: a loan cannot be approved until its checklist is attached | S to M | The checklist |
| [x] | 5 | **SMS reminders, receipts and payout notices**, resold as prepaid credits (Nhume, eSolutions, Twilio, Africa's Talking, custom). Built and tested against a stand-in gateway; **not yet tried against a real account of each**. WhatsApp is not built | M | Keys to try each gateway for real |
| [ ] | 6 | **Repayments arriving automatically** from mobile money and banks, matched to loans (bank statement matching already exists) | M to L | Channels |
| [ ] | 7 | **Returns for the regulator**, and the ZIMRA and NSSA return files | M | Layouts and samples |
| [ ] | 8 | **Loan quality over time**: PAR by month, and a movement report (disbursed, collected, written off) | M | Nothing |
| [ ] | 9 | **IFRS 9 staging** (stage 1, 2 and 3 expected loss) beside the percentage method | M | Auditors' requirement |
| [ ] | 10 | **Richer loan products**: balloon, grace period, seasonal repayments, early-settlement fee, compulsory security deposit | M | Product rules |
| [ ] | 11 | **Group lending depth**: meeting attendance, and collecting a late member's debt from the rest of the group | M | The group's rules |
| [ ] | 12 | **Savings and deposits** | L | Whether it is needed |

### Smaller gaps

- [ ] Import of guarantors, collateral and scanned documents from files
- [ ] Move a client from one branch to another
- [ ] Photo and fingerprint capture for clients
- [ ] A phone-friendly or offline view for field officers (check how the screens behave on a phone first)
- [ ] Credit bureau checks
- [ ] Shona and Ndebele screens

### Platform, payroll and accounting

- [ ] Link the pay run to the PAYE records (see section 1)
- [ ] Split USD and ZWG payroll tax, and leave records
- [ ] Asset revaluation
- [ ] Intercompany elimination in group consolidation
- [ ] Automatic revaluation of foreign balances
- [ ] Stock serial numbers
- [ ] FIFO is done; a different method for different products is not
- [ ] Archiving of old years
- [ ] Second-person sign-off of period close
- [ ] A real single sign-on test against Microsoft, Google or Okta, and SAML
- [ ] An outside security review
- [ ] A load test and a restore test on separate servers (the figures so far came from one laptop)
- [ ] Production stages in order within one recipe, and quality holds on batches
- [ ] Mining extras: royalties, grade pricing, refinery settlements, rehabilitation provisions

### To keep an eye on

- [ ] The live site (IIS) is on migration 68. After each new migration, run the installer from `C:\Users\Admin\Desktop\akery-iis-drop` again
- [ ] The Yambukai demonstration was loaded onto the live site once. Reload a fresh one only into a new company
- [ ] The manual (`docs/Akery-Accounting-Manual.pdf`) has not been rebuilt since the interest accrual, FIFO, document storage, stock reservations, PAYE processing and company-code work. Rebuild it when convenient
- [ ] Rotate the credentials that were in the other project's config file that was committed by mistake and then removed (the history was not rewritten)

## 3. Finished

Each line names what was built. Commit ids are given where known.

### Loan management

- [x] Clients, products, applications, approval, disbursement, repayments, penalties, early settlement
- [x] Portfolio risk by branch, officer, product and group; collections list with notes and promises; allowance for loan losses; write-off and recovery; repayments from a collection sheet
- [x] Lending limits by branch and referral to head office; rescheduling; waiving penalties; moving a loan to another branch; borrower groups
- [x] Restructured loans keep a higher grade for a period; part write-off; top-up; credit insurance; group guarantee rule (stops new lending) (`31fcbb9`)
- [x] Loan client import (`e32fc8a`), and bulk approval of imported clients (`118e3b3`)
- [x] Interest earned but not yet received: month-end accrual, interest receivable account, clearing, give-back on settlement, write-off, reschedule and branch move (`11535fc`)
- [x] Zimbabwe public holidays, importable for any year (`fac7338`)
- [x] Onboarding tool: standard roles that pass the separation-of-duties check, branches with limits, staff logins, customer files of any size, bulk approval (`118e3b3`)
- [x] **Loans-and-repayments loader** with a migration clearing account: checks the files, replays in date order, safe to rerun, never forces a refused repayment, optional month-end accruals. Tested (58 suites pass); **staged, not committed** (see section 1)

### Accounting and operations

- [x] Customer deposits in advance, applied to invoices (`b980d5f`)
- [x] Fixed asset disposal with gain or loss, and undo; moving an asset to another branch (`a483399`, `e32fc8a`)
- [x] Supplier opening balance import (`e32fc8a`)
- [x] Stock kept back for confirmed customer orders, optional by company (`f22e2f2`)
- [x] FIFO stock costing beside weighted average, optional by company (`11535fc`)
- [x] Document storage: company and branch folders, local disk or an S3-compatible bucket (Cloudflare R2 and others), per-organisation limits and storage billing (`f22e2f2`, `e229519`)
- [x] Company codes made from the company name and number instead of C01, and existing companies recoded (`b640352`)
- [x] Group consolidation, separation-of-duties report, material planning and standard costs, report downloads and large ledgers (`62238b7` and earlier)

### Payroll

- [x] Pay for part months by calendar days (`1f9828b`)
- [x] PAYE processing: benefits, deductions, credits, monthly records, monthly and yearly summaries and a payslip (`c6817bf`)

### Platform and deployment

- [x] Platform subscriptions and revenue for the system owner: plans, add-ons, invoices, costs, break-even, in US dollars (`660bad5`)
- [x] Several application servers behind one address
- [x] Running on the local IIS: live site at http://localhost:8100, update package in `akery-iis-drop` (migration 68 applied)

### Documents and demonstration

- [x] The user manual, about 266 pages with screenshots (rebuild it: see section 2)
- [x] The client onboarding guide for a presentation, with screenshots (`89f2baa`)
- [x] The large-lender implementation playbook: phases, gates, training plan, runbook, one master checklist, file layouts (`118e3b3`)
- [x] A microfinance demonstration company loader and a demonstration pack for Yambukai: process-flow guide, 100 clients, 238 loans, 988 repayments, month-end entries (`9921e3d`; the pack is on the Desktop in `yambukai-demo`, outside the repository because it names a client)

- [x] Production and accounting demonstration for a producer (bakery and butchery): set-up guide with screenshots, worked journals, 30-minute script, and `tools/demo/production-seed.mjs` (`docs/PRODUCTION_DEMONSTRATION.md` and its PDF)

- [x] Wallet: bank transfer and mobile money top-ups with proof and unique references, cash recorded by the owner, credits bought from the wallet (USER_GUIDE 102)
- [x] Connectors: any system's JSON mapped to this system's API with no code, safe to resend; webhooks that fetch and reshape the record (USER_GUIDE 103)
- [x] Bulk SMS and email to customers, suppliers and loan clients (USER_GUIDE 104)

- [x] Loan calculator and the formulas shown before a reschedule: flat and reducing side by side, true cost a year (USER_GUIDE 105)

- [x] Webhooks with the other system's own headers, codes in the invoice data, and Palladium starter templates; plain-http opt-in for public addresses (USER_GUIDE 106)
- [x] A public documentation page with guides and the integration how-to (USER_GUIDE 107)

- [x] Saved connections (base address and headers picked from a list); http and https both accepted (USER_GUIDE 106)
- [x] Connectors that fetch their own data, with public test APIs (USER_GUIDE 108)

- [x] A field mapper for connectors: choose fields from dropdowns instead of writing JSON (any of about 90 places records can be created, with exact-match lookups for linked records) (USER_GUIDE 109)

### Housekeeping

- [x] Fixed: a stray config file from another project was committed by mistake, then removed (`f335806`). Credentials in it still need rotating (see section 2)
- [x] Fixed: an ignore rule hid the new storage source package from a commit, found and repaired the same day (`e229519`); a clean checkout was built to prove it
