# Scenario D: a group of companies with branches

**The client.** *Chitepo Holdings* owns three companies: *Chitepo Retail (Pvt) Ltd* (six shops in four towns), *Chitepo Transport (Pvt) Ltd* (a fleet of trucks) and *Chitepo Properties (Pvt) Ltd* (rental buildings). Each is a separate legal entity with its own VAT registration. The group finance director wants one view of the whole group, in USD; each company's managers want to see only their own; the group's auditors want to know who can approve what. The group already uses Microsoft 365 for staff sign-in.

**What this scenario shows:** one organisation with several companies, group reporting, separation of duties and single sign-on.

## The structure

FLOW: Organisation (Chitepo Holdings) -> Company Retail (6 branches) -> Company Transport (2 branches) -> Company Properties (1 branch)

| Company | Branches | Base currency | Modules |
|---|---|---|---|
| Retail | Harare CBD, Avondale, Bulawayo, Mutare, Gweru, Masvingo | USD | Accounting, sales, POS, purchases, stock, fiscalisation, payroll |
| Transport | Harare depot, Beitbridge | USD | Accounting, sales, purchases, assets, payroll, projects (a project per contract) |
| Properties | Head Office | USD | Accounting, rentals, sales, assets |

> WHY: Each company is a legal entity with its own tax registration, so each needs its own books and VAT return. Because they are in **one organisation**, the same people can work in several of them, and the group report can read all of them.

## Set-up in order

1. **Create the organisation** *Chitepo Holdings* with the group finance director as administrator and the Retail company as the first company, base currency USD.
2. **Add the other two companies** (Organisation → Companies → Add company), each USD. Switch into each and add its branches.
3. For **each company**, repeat the standard steps (Chapters 8 and 9): fiscal year, tax codes, exchange rates, chart (load the standard chart in each), numbering, bank accounts, posting accounts.

> TIP: Make the **chart of accounts the same in all three companies** where the roles are the same, with the same codes. The group consolidation matches accounts by **code**, so identical codes line up in columns.

4. **Roles** (organisation-wide), with one role per job per company type:
   - Group finance director, group accountant, internal auditor (view all);
   - Retail: shop manager, cashier, store keeper, accounts clerk;
   - Transport: fleet manager, workshop clerk;
   - Properties: property manager.
5. **Access**: per user, per branch, and per company. The group finance director has company-wide access in all three companies, which also lets the group report include each company. A shop manager has access only in his branch.
6. **Approval rules** per company (they are per company), for example: Retail purchase orders over 5,000 need the group accountant.
7. **Single sign-on**: register the application in Microsoft Entra ID; enter client id, secret, issuer and the email domains on the Sign-in Policy; add each user with their company email; one person signs in successfully; make it **compulsory**.
8. **Two-step sign-in** is then handled by Microsoft, not by the system.
9. **Separation of duties**: run the report for each company; fix findings; keep the output for the auditors.

## Customers, suppliers and products across companies

Customers, suppliers and products belong to **one company**. A supplier that serves two companies is two supplier records (one in each). If the group wants one price list, import the same product sheet into each company.

> NOTE: There is no automatic elimination of dealings between group companies. When Retail pays Properties rent, Properties' receipt and Retail's expense are both in their own books. For the group report to be meaningful, use agreed accounts for intercompany dealings (for example *Due from group companies*, *Due to group companies*) and check that they net to nothing across the group.

## Exchange rates and groups with different currencies

If one company kept its books in ZWG, enter its rate for USD in **that company's** exchange rates: **how many ZWG one USD is worth**. The group report translates each company at its **own** rate on the end date.

## The group view

The finance director opens **Reports → Group Consolidation**, chooses USD and the period, and sees every account with a column per company and a group total, with the group's profit. She clicks **Excel** for the board pack.

![Group consolidation across companies](images/s77-group.png)

She also opens each company's own trial balance, profit and loss and balance sheet by switching company.

## What each person sees

| Person | Sees |
|---|---|
| Group finance director | All companies, all branches, group consolidation |
| Group accountant | All companies' ledgers; no payroll detail |
| Shop manager, Bulawayo | The Bulawayo branch of Retail only |
| Fleet manager | Transport only |
| Auditor | View-only everywhere, the audit trail, the separation of duties reports |

## The group month end

1. Each company's accountant closes the month in their own company (Chapter 36).
2. The group accountant checks the **intercompany accounts net to nil** in the group report.
3. The group report is run for the month and for the year to date, exported to Excel and reviewed.
4. The group finance director reviews the **audit trail** for unusual items and the **separation of duties** report quarterly.
5. At year end each company closes its own year.

## Growing the group

Adding a fourth company later is Organisation → Companies → Add company, then the standard steps. People who already exist are given access to it with Branch Access. The group report picks it up automatically.

## Why this set-up works

- One organisation means one set of people, one sign-in policy and one audit trail.
- Separate companies mean separate books, VAT and statements, as the law requires.
- Same chart codes mean the group report lines up.
- Branch access keeps shop staff inside their shop.
- Single sign-on means leaving the group removes access in one place.

---pagebreak---

## Questions the auditors will ask

| Question | Where the answer is |
|---|---|
| Who can approve a journal in Gweru? | Branch Access, filtered by branch; Roles for the permission |
| Can the same person raise and approve a supplier bill? | Separation of duties report |
| Who changed this invoice's due date? | Audit trail: record history |
| Who signed in from outside the country? | Login history, only-unusual filter |
| Were all companies closed before the group accounts were drawn? | Fiscal Periods per company |
| Do intercompany balances agree? | Group consolidation |
| Can the system be restored if the server is lost? | Backups: show the last successful restore rehearsal |
