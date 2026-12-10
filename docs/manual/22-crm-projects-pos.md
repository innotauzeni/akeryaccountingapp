# CRM, projects and point of sale

## CRM

CRM keeps track of people who might buy, before they are customers.

- **Leads** (CRM → Leads): people who might buy. **Follow up** adds a call to the list; **Make customer** adds them to your customers; **Email** a lead (needs email set up).
- **Pipeline** (CRM → Pipeline): opportunities by stage with value and chance of winning. Drag a card, or pick its stage.
- **Follow-ups** (CRM → Follow-ups): calls, meetings, visits and tasks, with overdue ones in red.
- **Calendar**: download follow-ups as a file, or get a private address to subscribe to from Google Calendar, Outlook or a phone. It is one way: changes made in the calendar do not come back.

![The sales pipeline](images/s82-crm-pipeline.png)

![Leads](images/s83-leads.png)

![Follow-ups](images/s84-followups.png)

> WHY: Most sales are lost not because the offer was wrong but because nobody followed up. A visible list of overdue follow-ups, per salesperson, is a simple fix.

## Projects

**Projects → New project.** Each project gets a cost centre with the same code. Choose it on invoices, bills, expenses and journals, and the project shows its income, cost and profit from your books, against the contract value and cost budget.

![Projects](images/s85-projects.png)

- **Tasks** and **time** are for managing the job. Time is costed here but not posted: post wages through payroll.
- **Bill time** charges the hours not yet billed at your hourly rate, as a draft invoice to check and post. Cancelling or deleting that invoice makes the hours billable again.

> WHY: A project business needs to know whether each job made or lost money. Tagging every invoice and cost with the project's cost centre gives that answer from the same books, without a separate spreadsheet.

## Point of sale

For shops, restaurants and any till.

### Set up (once)

1. **Sales → Tills & Cash-up (POS)**: add a till with its cash account, and say whether product prices include tax.
2. Add EcoCash, swipe and the like under **Settings → Payment Methods**, each with an account.
3. For other currencies (USD and ZWG), on the till choose a cash account for each further currency, and keep an exchange rate. Each currency has its own float and is counted at cash-up.
4. Optionally design a **Till receipt (point of sale)** in the Document Designer.

![Tills](images/s81-pos-tills.png)

### Selling

**Sales → Point of Sale**, with a branch selected.

![The point of sale](images/s80-pos.png)

1. Choose the till and enter the cash already in the drawer.
2. Scan a barcode, or type a name or code and press Enter, or click the product.
3. Enter what was received, split across methods if needed. Change is given from cash only.
4. **Complete sale**. The slip appears.

Each sale is a **posted invoice with its receipt**, so stock, VAT and the books update at once. Anyone may sell at the product's price; changing a price or giving a discount needs the Point of Sale *Edit* permission, and **Void** needs *Reverse*.

### Fiscal receipts at the till

The sale goes to ZIMRA first when the branch has an active fiscal device with **Fiscalise point of sale sales** ticked. Otherwise the till works without fiscalising, and the top of the screen says which. If ZIMRA cannot be reached, the sale still stands, the slip says **Not yet fiscalised**, and you send it later from **Sales & cash-up**. A fiscalised sale cannot be voided: raise a credit note.

### Cash-up

**Sales & cash-up** shows what the drawer should hold. Enter what you counted; any shortage or excess is posted to *Point of sale till differences*, and the till closes.

### Other currencies

Buttons appear on the selling screen for each currency the till takes: prices are converted at the latest rate, and the whole sale, its payments and its change are in that currency. One sale cannot be paid partly in each. A payment method is offered only in the currencies its account takes.

> WHY: A till is where most small businesses lose money, through mistakes and theft. Posting every sale immediately, with a recorded cash-up and a differences account, makes shortages visible by till, by day and by person.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Till will not sell: no stock | Stock tracked and quantity zero | Receive stock |
| Not yet fiscalised on the slip | ZIMRA unreachable | Send from Sales & cash-up later |
| Cash-up shortage every day | A till process problem | Look at which cashier, which times |
| Prices wrong at the till | Prices include or exclude tax inconsistently | Check the till's tax setting and product prices |

---pagebreak---

## Summary

- CRM tracks leads and follow-ups; projects use a cost centre for profit per job.
- The till posts every sale at once; the cash-up posts the difference.
