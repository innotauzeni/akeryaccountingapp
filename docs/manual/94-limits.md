# Appendix D. What the system does not do

Tell the client these before they sign, not after. Each one is something a client may reasonably expect. Where there is a workaround it is given.

## Accounting and tax

| Not covered | What to do |
|---|---|
| Deposits in advance on receipts | Invoice first, or use Receive Money to a deposits account |
| Statutory returns for ZIMRA, NSSA, ZIMDEF in their own file formats | Use the schedules and reports to complete them |
| Automatic revaluation of foreign balances | Post a revaluation journal |
| Automatic removal of dealings between group companies | Use agreed intercompany accounts and check they net to nil |
| Averaging of exchange rates for profit and loss in a group | The group report uses each company's closing rate |
| Disposal and revaluation of fixed assets, transfers between branches | Post a journal; make the asset inactive |
| Interest accrual on company loans and investments | Interest is recorded when paid |
| Documents without a tax code in the VAT return | Always choose a tax code |
| Cash-book entries before 9 December 2026 in the VAT return | Invoices and bills are not affected; adjust by journal |

## Stock and purchasing

| Not covered | What to do |
|---|---|
| Costing methods other than weighted average | Tell the client early |
| Stock reservations on quotations and orders | Not reserved; check stock before promising |
| Batches by warehouse or bin | Batches are per branch |
| Serial numbers | Use batches or notes |

## Payroll

| Not covered | What to do |
|---|---|
| Split USD and ZWG salaries taxed on the USD table | Calculate outside; enter as adjustments |
| Bonus exemption, medical credit, benefits-in-kind, leave, pro-rating of part months, annual cumulative tax | Calculate outside; enter as adjustments |
| ZIMRA and NSSA return files | Use the schedule |

## Lending

| Not covered | What to do |
|---|---|
| Interest and penalty accrual | Income is recorded when received (cash basis); agree with the accountant |
| Credit scoring, SMS or email reminders to clients | Use follow-up notes; send reminders outside |
| Import of loan clients | Capture each client |
| Restructuring with new fees; refinancing across branches or currencies | Handle as a new loan and a settlement |
| Group guarantee that recovers one member's debt from the others | The rule stops new lending only |
| Dedicated netting of loans against deliveries (agro-processors) | Use a clearing account (Chapter 34) |

## Production

| Not covered | What to do |
|---|---|
| Ordered stages on one recipe, each with its own work centre and time | Log each stage as its own entry or order |
| Quality checks with hold and release of batches | Record checks in production fields |
| Royalties and levies on mineral sales, refinery settlements, stockpile write-down, rehabilitation provisions | Expenses and journals |
| Mine planning and resource reporting | Not accounting |

## Bureau de change

| Not covered | What to do |
|---|---|
| Regulatory returns and sanctions screening | Confirm the licence's record-keeping rules |
| Deals in two foreign currencies against each other | Deals are against the base currency only |

## Sign-in and security

| Not covered | What to do |
|---|---|
| SAML single sign-on | OpenID Connect only |
| A confirmed test against every identity provider | Confirm against the client's own tenant at set-up |

## Scale and operations

| Not covered | What to do |
|---|---|
| Archiving of old years out of the live database | Every year stays live; plan storage |
| Testing on separate machines at thousands of users | Tested at hundreds on one machine; test the client's own set-up |
| A refresh of the loan snapshot in batches for several hundred thousand loans | Needed only for very large books |
| An outside security review | Recommended for a large client before go-live |
| A second person's sign-off of period close | Use the approval matrix on journals and the separation of duties report |

## Points of principle

- A posted document is never edited, only reversed.
- The system does not give legal, tax or accounting advice. Rates, ceilings and rules set up in it (VAT, PAYE, NSSA, ZIMDEF) must be checked by someone who knows the current law.
- Penalties and interest figures shown are calculations from the terms entered; the contract with the client governs.
- It does not replace the accountant's judgement; it gives the accountant better, faster, traceable information.

> WHY: A client who is told the limits at the start plans around them. A client who finds them in month three feels misled, however good the rest of the system is.
