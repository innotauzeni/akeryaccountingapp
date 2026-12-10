# Scenario B: a food producer

**The client.** *Zambezi Foods (Pvt) Ltd* makes milk, yoghurt and cheese from raw milk bought from farmers. It has a factory and cold store in Harare, and a depot in Bulawayo that sells to shops. It sells on credit to supermarkets and for cash at its own shop. It is VAT registered, uses a fiscal device, pays 60 staff, and keeps books in USD. The owner wants to know what each product costs, to trace a batch if a supermarket complains, to avoid running out of ingredients, and to see the profit of the factory and the depot separately.

**What this scenario shows:** accounting with sales, purchases, stock and production, set up from nothing.

## What they will use

| Module | Why |
|---|---|
| Core accounting, cash and bank | The books |
| Sales and fiscalisation | Invoices to supermarkets, credit notes |
| Point of sale | The factory shop |
| Purchases | Raw milk, packaging, spares |
| Stock with batches and expiry | Dairy products expire; recalls |
| **Manufacturing**: recipes, work centres, production orders, material planning, standard costs | What they make |
| Production fields | Fat %, temperature, tank number |
| Payroll | 60 staff |
| Fixed assets | Pasteurisers, vehicles, cold store |
| Approvals, roles, two-step sign-in | Control |
| Loans, rentals, bureau | Not needed |

## Day 1: decide

| Decision | Answer |
|---|---|
| Base currency | USD (a few ZWG prices at the shop: the till takes ZWG too) |
| Companies, branches | One company; branches *Factory* (FAC), *Depot* (BYO) |
| Stock method | Weighted average (the system's) |
| Batches | Yes for all finished goods and for raw milk |
| Cost sharing | Not needed for these products (single-output recipes); whey and cream by-products valued at a fixed price |
| Costs per hour | Pasteuriser 18/hour; packing line 9/hour |
| Approvals | Purchase orders over 2,000: finance manager; journals over 5,000: accountant; pay run: owner |
| Cost centres | Factory, Depot, Shop |

## Day 2: the foundations

1. **Organisation, company, branches, periods, tax codes, numbering, chart** (Chapters 7 to 9), with these additions to the chart: separate accounts for *Raw milk*, *Packaging* and *Finished goods* if the accountant wants them (otherwise one stock account), *Work in progress* and *Labour and overheads put into production* as a separate account.
2. **Posting accounts**: check *Work in progress* and *Labour and overheads put into production* point to the right accounts.
3. **Bank accounts**, including the till's cash account at the shop.
4. **Cost centres**: Factory, Depot, Shop. Tag purchases and expenses with them from the start.

## Day 3: people

Roles: *Administrator*, *Accountant*, *Accounts clerk*, *Store keeper* (receive goods, deliveries, adjustments, transfers), *Production supervisor* (production orders, log; **no** cost rates), *Sales*, *Cashier* (till), *Finance manager* and *Director* (approve). Approval matrix as decided. Two-step sign-in for managers and accountants.

## Day 3: products and master data

1. **Units**: litre, kg, each, tray.
2. **Categories**: Raw materials, Packaging, Finished goods.
3. **Products** (all with **Track stock**; finished goods and raw milk with **batches**):
   - Raw: Raw milk (litre), Culture (kg), Rennet (litre), Salt (kg).
   - Packaging: 1-litre pouch, Yoghurt cup, Cheese wrap.
   - Finished: Fresh milk 1 L (selling price 1.20), Yoghurt 500 ml (1.80), Cheddar 1 kg (7.50). By-products: Cream, Whey.
4. **Customers**: supermarkets, with payment terms of 30 days. **Suppliers**: farmers' cooperative, packaging supplier.
5. **Import** products from Excel with quantities for opening stock.
6. **Warehouses**: *Cold store*, *Dry store*, in the Factory branch.

## Day 4: the production set-up

1. **Work centres** (Manufacturing → Schedule): *Pasteuriser* (8 hours a day, 18/hour), *Packing line* (8 hours, 9/hour), *Cheese vat* (6 hours, 12/hour).
2. **Production fields**: on production orders: *Fat %* (number, required), *Tank* (list); on batches: *Lab certificate no.* (text).
3. **Recipes** (bills of materials):
   - *Fresh milk, 1,000 litres*: makes 1,000 pouches of 1 L; raw milk 1,030 litres (3% waste), 1,000 pouches; work centre Pasteuriser, 3 hours; keeps 5 days; standard cost 0.72.
   - *Yoghurt, 200 L*: makes 400 cups of 500 ml; raw milk 206 L, culture 2 kg, 400 cups; Pasteuriser 2 hours, Packing line 2 hours; keeps 21 days.
   - *Cheddar, 100 kg*: makes 100 kg; raw milk 1,050 L, culture 3 kg, rennet 1 L, salt 2 kg, wrap; Cheese vat 6 hours. Extra outputs: **By-product** Whey (700 L, valued 0.05 each) and **Co-product** Cream (30 kg), cost shared by selling price × quantity.

## Day 5: opening balances and checks

1. Customer opening balances by import; supplier bills for what is owed; **opening stock** by adjustment, with batch numbers and real expiry dates edited afterwards; bank opening balances; asset register with accumulated depreciation journal; the opening journal for the rest.
2. Compare the trial balance with the old books.

## Day 6: test

Make a **planned production order** for 1,000 litres of fresh milk: check the shortage warnings. **Material planning**: show next week's orders; confirm what to buy. Receive raw milk against a purchase order (batch with expiry), then **Start** and **Complete** the order with a quantity made of 980 (some loss). Check:

- Raw milk out of stock into work in progress, then finished goods in at material cost plus 3 hours × 18 labour and overheads.
- The cost per unit (`(materials + 54) / 980`) against the standard of 0.72: the variance.
- A batch of fresh milk with an expiry 5 days ahead.
- Sell some on an invoice; use **Trace** on the batch to see which customer received it.

Run a **user acceptance** session and sign it off.

## Day 7: train

- **Production supervisors**: planned orders, job cards, start and complete, entering the fat % and tank, undoing a wrong completion.
- **Store keepers**: receiving, batches, expiry dates, transfers to the depot, stock counts.
- **Cashiers**: the till, cash-up.
- **Purchasing**: material planning each Monday, then orders.
- **Accountant and owner**: the production report, the cost against standard, batches expiring.

## The week in the life of the factory

| Day | Work |
|---|---|
| Monday | Purchasing opens **Material Planning** for the next two weeks: orders for what is red. Production plans the week's orders; the schedule grid shows capacity |
| Daily | Store keeper receives milk and edits the batch expiry; supervisor starts and completes orders; shop sells; depot receives transfers |
| Friday | Owner opens the **Production Report**: output percentage and cost per unit; **cost against standard** shows variances |
| Weekly | **Batches → Expiring in 30 days**: discount or move stock before it expires |

## Month end for a producer

1. Receive and bill everything; a **goods received not invoiced** balance means bills are missing.
2. Stock count in each store; post differences as one adjustment; look at the loss.
3. Look at **production report**: any order not finished?
4. Check that *Work in progress* is nil unless orders are still running.
5. Check the *Labour and overheads put into production* account against real labour and overheads: if the absorbed amount is persistently above or below the real cost, change the work-centre rates.
6. Payroll, depreciation, bank reconciliation, VAT return.
7. Close the period.

## Why this set-up works

- The **recipe** captures what the factory knows (yield, waste, time) in a form the system can cost.
- The **work-centre rate** spreads labour and overheads without a separate costing exercise.
- **Batches** answer the recall question in a minute.
- **Material planning** stops line stoppages without over-buying.
- **Standard costs** show a problem in days, not at the year-end count.
- **Cost centres** give the owner the profit of the factory, the depot and the shop from the same books.

---pagebreak---

## Variation: a mine or quarry

The same pattern with the **production log** instead of orders: products *Run-of-mine ore* and *Concentrate*; work centres Pit, Crusher, Plant (cost per hour at 0); production fields grade and moisture; a rate per tonne for each stage; a month-end check of the rate against real costs. The step-by-step set-up is in Chapter 29.
