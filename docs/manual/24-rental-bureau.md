# Rentals and bureau de change

## Rentals

For property owners: properties, units, leases, rent billing, deposits and a rent roll. Tenants are your **customers**: add them there first. Choose a branch.

### Set up

1. **Rental Management → Properties & Units**: add each property and its units with their asking rent.

![Properties and units](images/s90-rental-properties.png)

2. **Let it** on a vacant unit (or **Leases → New lease**): tenant, dates, rent, whether billed monthly, quarterly or yearly, yearly increase, deposit and tax.

![Leases](images/s91-rental-leases.png)

3. Open the lease to **Receive** the deposit. Later you can **Refund** it, or **Keep** part for damage or arrears.

### Each period

1. **Rent Billing** lists every rent period that has started and has no invoice. Tick them and **Create invoices**.

![Rent billing](images/s92-rental-billing.png)

2. Take rent through **Receipts** as for any invoice. Fiscalise the invoices if required.
3. **Rent Roll** shows rent per month, deposits held and who owes what.

![The rent roll](images/s93-rent-roll.png)

### How it posts

| Event | Debit | Credit |
|---|---|---|
| Deposit received | Bank | Tenant deposits held (a liability) |
| Rent invoice | Customers control | Rental income, tax |
| Deposit refunded | Tenant deposits held | Bank |
| Part of the deposit kept | Tenant deposits held | Rental income |

> WHY: A deposit belongs to the tenant until refunded, so it is a liability. Keeping part of it for damage turns that part into income. Keeping it does not settle an invoice: to apply a deposit to unpaid rent, refund it and record the receipt.

### Things to know

- Rent rises by the percentage on each anniversary of the start date.
- A period is billed whole: there is no part-month charge when a lease starts or ends mid-period. Enter a one-off invoice if you need one.
- Cancel or delete a rent invoice and its period can be billed again.
- Billing is run by you; it does not happen automatically.

> TIP: Put "run rent billing" in the first-of-the-month checklist, and print the rent roll for the owner.

## Bureau de change

Dealing in foreign currency against your base currency. Choose a branch first.

### Set up (once per branch)

1. Under **Bank Accounts**, register a **Cash** account for each currency you will hold, including your base currency.
2. **Bureau de Change → Tills & Cash-up → Add till** for each. A foreign till must start empty.

![Bureau tills](images/s96-bureau-tills.png)

3. **Move float** to put money in. For foreign money, enter what each unit cost.
4. **Rate Board**: optionally set the amount from which customer name and ID are required.

### Each day

1. **Rate Board**: set today's **buying and selling rate** for each currency, quoted either way round (for example ZAR 18.50 to USD 1). Dealing is refused on yesterday's rate, and rates that would lose money are refused.

![The rate board](images/s95-bureau-rates.png)

2. **Dealing Desk**: choose *We buy* or *We sell*, the currency and amount, any commission and the customer details. The screen shows what to pay or collect. Print the receipt.

![The dealing desk](images/s94-bureau-desk.png)

3. A mistake can be **reversed** the same day, unless the money bought has already been sold.
4. **Cash-up**: count each till and record it. Shortages and surpluses post to *Till differences*.

### Reports

**Dealing Report** shows amounts bought and sold, exchange profit, commission, and the foreign money held with its cost and value at today's buying rate.

![The dealing report](images/s97-bureau-report.png)

> WHY: The profit of a bureau is the spread between buy and sell rates plus commission. Holding foreign money at weighted average cost means the profit on each sale is what the customer paid less what that money cost, so profit is computed honestly even when rates move during the day.

### Things to know

- Deals are against the base currency only, dated today. Cashiers cannot override the board rate.
- The system does not file regulatory returns or screen customers against sanctions lists. Confirm your licence's record-keeping rules.

---pagebreak---

## Summary

- Rentals: properties, leases, billing you run, deposits as liabilities, a rent roll.
- Bureau de change: a daily rate board, a dealing desk, tills with cash-up, and a report.
