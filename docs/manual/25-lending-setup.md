# Loan management: set-up, clients and products

Loan management is for a business that lends money to clients: a microfinance institution, a salary-lending business, a SACCO-style lender, a company that lends to staff or customers at scale. (A company that simply borrows, or lends a few simple loans, uses Company Loans in Chapter 19.)

It covers the whole life of a loan: onboarding the client, the application, approval, payout, repayments, arrears and collections, and what to do when things go wrong: waiving penalties, rescheduling, topping up, insurance, writing off and recovering. It is designed for **many branches**, with limits per branch and referral to head office.

FLOW: Client onboarding -> Application -> Approval -> Disbursement -> Repayments -> Arrears and follow-up -> Close, reschedule, top up, claim or write off

> WHY: A lender's business is risk. The system is built so that at any moment you can say how much is lent, to whom, by which branch and officer, how much is late, how much you should set aside, and who authorised what.

## What a lender's books look like

| Account | What it holds | Type |
|---|---|---|
| Loan portfolio | Principal owed by clients | Asset |
| Loan interest income | Interest received | Income |
| Loan fee income | Processing fees | Income |
| Loan penalty income | Penalties received | Income |
| Loan loss allowance | The amount set aside for loans that may not be repaid | Asset (reduces the portfolio) |
| Loan loss expense | The cost of setting aside, and of losses | Expense |
| Bad debts recovered | Money recovered after write-off | Income |
| Loan insurance payable | Premiums held for the insurer | Liability |
| Insurance claims receivable | Claims due from the insurer | Asset |
| Inter-branch clearing | Loans moved between branches | Clearing |

These are in the standard chart and are listed under posting accounts. **Penalties are income when received. Interest is income when received, unless the branch runs the month-end interest accrual (Chapter 27), which counts interest as it is earned and holds the unpaid part in account 1366, Interest receivable on client loans.** Agree with the client's accountant which basis they use.

## Before anything else

1. **Register the lender's bank and cash accounts** (Chapter 12): loans are paid out of, and repayments received into, registered accounts.
2. **Check the posting accounts** for the loan roles (Chapter 9).
3. **Choose a branch**. Everything in loan management belongs to a branch.
4. **Give roles** the loan permissions (Chapter 10): a loan officer role (clients, applications, repayments), a manager role (approve), a head office role (limits, referral decisions, transfers, write-offs).

## Loan products

**Loan Management → Loan Products → Add.** A product is a template of terms. New applications start from it, and the officer may change the terms within the product's limits.

![Loan products](images/s106-loan-products.png)

| Field | Meaning |
|---|---|
| Name, currency | The product and the currency it is lent in |
| Smallest and largest amount | An application outside the range is refused |
| **Processing fee** | Fixed, or a percentage of the loan; taken from the money paid out |
| **Interest rate** | A percentage per annum, month, week or day |
| **Method** | *Flat*: interest on the original amount for the whole term, shared evenly. *Reducing balance*: equal payments with interest on what is still owed |
| **Repayment frequency** | Daily, weekly, every two weeks, monthly |
| Instalments | How many |
| **Penalty** | A percentage of a base (overdue principal, overdue instalment, or all principal owed) or a fixed amount; charged once, or every working day, week or month |
| **Grace (working days)** | Penalties start on the first working day after the grace days |
| **Credit insurance premium (%)** | A percentage of the loan, kept from the money paid out and held for the insurer |
| Active | Inactive products are not offered |

> WHY: Lenders offer a few standard products (a salary loan, a trader's loan, an emergency loan). Defining the terms once means every officer offers the same product on the same terms, and the portfolio can be analysed by product.

### Worked example: flat and reducing

A loan of 900, interest 10% per month, three monthly instalments, flat: each instalment is 300 principal and 90 interest (10% of 900), a total of 390. On reducing balance the interest falls each month as the principal falls: month one 90, month two 60, month three 30, with principal 300 each month.

## Working days and holidays

**Loan Management → Working Days & Holidays**: say whether Saturday and Sunday are working days, and add public holidays.

![Working days and holidays](images/s107-loan-calendar.png)

A due date that falls on a non-working day or a holiday moves to the next working day. Penalties and grace days count working days.

**Standard Zimbabwe holidays.** Do not type the public holidays in by hand. On the same screen, **Zimbabwe public holidays** lists them for any year (Easter and Heroes' Day are worked out for you; a holiday on a Sunday is also kept on the next free day). Tick the years and import them. Dates already entered are left alone, so it is safe to import again. Look the list over each year, because the government can declare extra days by gazette.

## Client onboarding

**Loan Management → Client Onboarding → New loan client.** Record the identity: name, phone, email, address, city, national ID, date of birth, employer, monthly income, next of kin. A national ID is needed to approve.

![Loan clients](images/s104-clients.png)

![A new client](images/s105-client-new.png)

Then complete the client's file:

- **Documents**: upload KYC documents (PDF, JPG or PNG, up to 5 MB each): identity, proof of address, payslips.
- **Guarantors**: name, relationship, phone, ID.
- **Collateral**: type, description, value, currency.
- **Approve client.** Only approved clients can borrow. Changing the name or ID sends the client back to *Pending*.

> WHY: Lending to the wrong person is the cause of most loan losses. Requiring a documented, approved client before any application means identity and security are checked once, properly, and every loan after rests on it.

**Importing many clients.** On the client list, **Import template** gives the CSV and **Import clients** loads it. Clients come in as *pending*: add each one's documents and guarantors, then approve them. A national ID already in use, or repeated in the file, is refused with its row, and one wrong row saves nothing.

> NOTE: Loan clients are separate from trade customers. A person can be both, but they are two records.

## Giving the right people the right access

| Role | Typical permissions |
|---|---|
| Loan officer | Clients (create, edit), applications (create, edit, submit), repayments (create), risk view, follow-up notes |
| Branch manager | Applications (approve), disbursements, repayments, portfolio and risk view |
| Credit committee | Approve through the approval matrix |
| Head office | Lending limits, referral decisions, transfers, reschedule, write-off, provisioning, groups |

Run the **separation of duties** report (Chapter 10): it flags a person who can both capture and approve a loan, or approve and disburse one.

## What you have after this chapter

- Loan products with the terms the client offers.
- A calendar of working days and holidays.
- Approved clients with documents, guarantors and collateral.
- Roles for the people who will lend.

---pagebreak---

## Summary

- Penalties are income when received; interest is too unless the interest accrual is run.
- Products carry the standard terms, fee, penalty and insurance.
- Only approved, documented clients may borrow.
- The calendar governs due dates, penalties and grace.
