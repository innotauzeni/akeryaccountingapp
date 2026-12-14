# Akery Accounting: pre-launch checklist

Work through this in order. Tick each box only after you have seen it work, not after you have read that it should.

## Part 1. Before the first customer is charged

### Server and security
- [ ] The site opens at https with a valid certificate and no browser warning.
- [ ] http redirects to https (install with `-RequireHttps`).
- [ ] Sign in as the platform owner, change the owner password, and turn on two-step sign-in.
- [ ] The owner email is a mailbox you can actually read. Send a password-reset email to it and confirm it arrives.
- [ ] Delete the deployment zip from the server (it holds passwords in plain text).
- [ ] Only ports 80 and 443 are open to the internet. MySQL (3306) is not reachable from outside.
- [ ] Windows Update is on, and you know who applies updates.

### Backups (do the restore test, not just the backup)
- [ ] A scheduled backup runs every night.
- [ ] A copy goes **off the server** (another machine, cloud storage, or external disk).
- [ ] Restore one backup into a spare database and open it. Write down how long it took.
- [ ] The uploaded-files folder (`C:\akery\storage`) is backed up as well as the database.

### Legal and commercial
- [ ] Terms of service written (price, billing, what happens on non-payment, data ownership, termination).
- [ ] Privacy policy written. The Cyber and Data Protection Act applies because you hold clients' financial data.
- [ ] A price list, and a decision on how a customer pays you (wallet top-up, bank, EcoCash).
- [ ] Platform owner set-up done: bank and EcoCash accounts under Wallet Top-ups, SMS and email prices.

### Support
- [ ] A phone number or WhatsApp line and an email address for support, and a named person who answers.
- [ ] A promised response time (for example, same business day).
- [ ] A way to record problems (even a shared spreadsheet).

### Accountant review
- [ ] A qualified accountant checks, against one real company's books: trial balance, income statement, balance sheet, VAT return, aged debtors and creditors, PAYE and NSSA figures.
- [ ] Write down every difference and fix or explain each one.

## Part 2. First things to test on the live server

Create a test company called "Test Trading" and use it for every item. Do not use a customer's company.

### A. Sign-up and set-up (15 minutes)
- [ ] Sign up a new company. Add a second branch and a second currency.
- [ ] Add a user with a limited role and confirm they cannot see what they shouldn't.
- [ ] Upload a logo and check it appears on a printed invoice.

### B. The sales cycle
- [ ] Create a customer, a product with an opening quantity, and a sales invoice.
- [ ] Record a receipt against the invoice. Check the customer balance and the stock fall as expected.
- [ ] Issue a credit note against the invoice.
- [ ] Print the invoice as PDF and email it to yourself.

### C. The buying cycle
- [ ] Create a supplier, a purchase bill, and a payment. Check stock rises and the supplier balance is right.

### D. Books and period control
- [ ] Trial balance: total debits equal total credits.
- [ ] Post a journal, then close the month and try to post into it. It must be refused.
- [ ] Reopen the month and back-date an invoice into it. Check the earlier reports change.
- [ ] Run a VAT report and compare it by hand with three invoices.

### E. Multi-currency
- [ ] Invoice in USD and ZWG (or your second currency) and receive payment on a different day at a different rate. Check the exchange gain or loss is posted.

### F. Payroll (if you sell it)
- [ ] Run payroll for 3 employees. Compare PAYE, NSSA and net pay with a manual calculation.

### G. Messaging and wallet
- [ ] Top up the wallet with a test proof of payment, approve it as owner, and check the balance.
- [ ] Send one SMS and one email to yourself. Check the wallet is charged the right amount.

### H. Integrations (only promise what you have tested live)
- [ ] Webhook to a real receiving address: fires, retries on failure, shows in the log.
- [ ] Palladium or fiscal device: one live invoice accepted with the provider's real credentials.

### I. Safety and speed
- [ ] Sign in from a phone and a second computer at the same time.
- [ ] Three people post invoices at once with no errors.
- [ ] Open the biggest report you have. Note how long it takes.
- [ ] Reboot the server. Everything (site, backend, scheduled jobs) comes back by itself.
- [ ] Look at the application log after all of the above: no unexplained errors.

## Part 3. Pilot (first 4 to 6 weeks)

- [ ] Choose 5 to 10 friendly businesses of different types (shop, services, a lender if you sell lending).
- [ ] Run them **in parallel** with their old books for one full month-end. Compare totals.
- [ ] Meet each one at the end of week 1, week 2 and month-end. Ask what they could not do and what confused them.
- [ ] Keep a list. Fix anything that blocks daily work before onboarding more.
- [ ] Sell openly only when two month-ends have closed with no balance disputes.

## Part 4. Go-live signs-off

| Item | Done by | Date |
|---|---|---|
| Server and security | | |
| Backups and a restore test | | |
| Legal documents | | |
| Support plan | | |
| Accountant review | | |
| Live-server tests (Part 2) | | |
| Pilot complete (Part 3) | | |
