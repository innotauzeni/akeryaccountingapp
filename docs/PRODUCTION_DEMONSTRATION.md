# Production and Accounting: Set-up and Demonstration

Written for: you, when you set up and present Akery to a manufacturer or food producer.

This guide shows how to set up a producer from nothing, and, at each step, what reaches the accounts and why. Every screen and figure comes from a demonstration company, *Demo Foods Pvt Ltd*, loaded with a bakery and a butchery. The names, prices and quantities are made up. Reload the same company at any time with `tools/demo/production-seed.mjs` (Appendix B).

---pagebreak---

## 1. What you will show

**The company.** Demo Foods bakes bread and cuts beef carcasses into steak, mince and bones. It buys flour, yeast, salt, sugar, bags and carcasses; makes things in two places (an oven line and a cutting table); and sells to a supermarket and a restaurant group on credit. It started trading on 1 October 2026; today is 12 December 2026.

**The story in numbers (1 October to 12 December).**

| What happened | How many | Amount (USD) |
|---|---|---|
| Owner paid in capital | 1 | 60,000.00 |
| Purchases of materials | 2 bills | 17,415.00 plus VAT |
| Production orders finished | 20 (10 bread, 10 meat) | Cost 14,928.70 |
| Production order started, not finished | 1 | 345.50 of materials in work in progress |
| Orders planned and waiting | 2 | |
| Sales invoices | 7 | 17,375.00 plus VAT |
| Cost of what was sold | | 12,734.98 |
| Profit for the period | | 1,962.02 |

**The point of the demonstration.** A producer's accountant asks three things. *What does one unit cost to make? Where is the value of everything sitting in the factory? Does the profit I see include the stock I have not yet sold?* This guide answers all three from the screens and shows that the stock list, the production report and the ledger always agree.

> WHY: A manufacturer does not trust an accounting package until it sees that production and the ledger are one system. The demonstration is built to let you point at a number on a production screen and then find the same number in a journal.

---pagebreak---

## 2. How production and accounting fit together

FLOW: Buy materials -> Stock (Inventory) -> Start order (materials to Work in progress) -> Complete order (finished goods to Inventory, labour and overheads added) -> Sell (Cost of goods sold) -> Profit

Nothing here is posted by hand. Each step in the factory posts its own journal. You post by hand only for things the factory does not know about, such as wages and the owner's capital.

| What happens | Screen | Debit | Credit |
|---|---|---|---|
| Buy materials on credit | Purchase invoices | Inventory; VAT input | Trade payables |
| Pay the supplier | Payments | Trade payables | Bank |
| **Start** a production order | Production orders | Work in progress | Inventory (materials, at average cost) |
| **Complete** a production order | Production orders | Inventory (finished goods, at full cost) | Work in progress; Labour and overheads put into production |
| Sell | Invoices | Trade receivables | Sales; VAT output |
| Cost of that sale (automatic) | Invoices | Cost of goods sold | Inventory |
| Customer pays | Receipts | Bank | Trade receivables |
| Wages | Journals | Salaries and wages | Bank |

Four accounts do the work. Check that each exists and is the right one before the first order.

| Role | Demonstration account |
|---|---|
| Stock (inventory) | 1300 Inventory |
| Work in progress | 1320 Work in progress |
| Labour and overheads put into production | 6900 General expenses |
| Cost of goods sold | 5100 Cost of goods sold |

> WARNING: By default the labour-and-overheads credit goes to *General expenses*. That works, but the credit then hides inside an expense account. Most clients are better served by a separate account, for example *6950 Overheads absorbed into production*, so the absorbed amount can be compared with the real wages and running costs. Create it in the chart of accounts and point the posting role at it.

![Posting accounts: the roles stock and costs post to](images/production/13-posting-accounts.png)

The two production roles are not on the first page of that list. Search for them:

![The role for labour and overheads absorbed into stock](images/production/13b-posting-production.png)

![The role for work in progress](images/production/13c-posting-wip.png)

---pagebreak---

## 3. Setting up a producer, step by step

Plan on about a day for a small producer and several days for one with many products. Each step says why you do it.

### Step 1: Company, branch, year, tax and chart

Create the organisation and company, set the base currency, add the fiscal period, the tax code (VAT 15%) and the standard chart of accounts. Chapters 7 to 9 of the manual cover each of these.

> WHY: The ledger refuses to post without an open period and a chart, and VAT is built into every bill and invoice from the first document.

### Step 2: Posting accounts

Open **Accounting → Posting Accounts** and confirm Inventory, Work in progress, Cost of goods sold and Labour and overheads (see Section 2). This is the most common cause of a wrong first journal.

### Step 3: Products

**Product → Products → New.** For every material and every finished good switch **Track stock** on. Give materials a purchase price and finished goods a selling price.

![Products: materials and finished goods, each with stock tracking](images/production/02-products.png)

| Code | Name | Kind | Purchase price | Selling price |
|---|---|---|---|---|
| FLR | Flour | Material | 0.90 | |
| YST | Yeast | Material | 4.00 | |
| SLT | Salt | Material | 0.40 | |
| SGR | Sugar | Material | 1.10 | |
| BAG | Bread bag | Material | 0.05 | |
| CAR | Beef carcass | Material | 4.20 | |
| LOF | Bread loaf | Finished good | | 1.20 |
| STK | Steak | Finished good (main product) | | 9.50 |
| MNC | Mince | Finished good (co-product) | | 6.00 |
| BON | Bones | Finished good (by-product) | | 0.80 |

Give each product a unit of measure (kilograms, each). The demonstration leaves units blank and counts in kilograms and pieces.

> WHY: Only products that track stock create stock movements and journals. A product that does not track stock is treated as a service, and the cost of making it would never reach the books.

### Step 4: Suppliers and customers

Add the suppliers you buy materials from and the customers you sell to, with payment terms and credit limits. Demo Foods has three suppliers (a mill, a livestock dealer and a landlord) and two customers.

![Suppliers](images/production/03-suppliers.png)

### Step 5: Buy materials

**Procurement → Purchase Invoices → New.** Add one line for each material, with the product, quantity and price, and post. Stock goes up the moment the bill posts, at the price on the bill.

![Purchase invoices, posted](images/production/14-bills.png)

The two purchases of 1 and 2 October produced these journals:

| Journal | Account | Debit | Credit |
|---|---|---|---|
| JNL/HO/2026/00002 (bill from the mill) | 1300 Inventory | 4,815.00 | |
| | 1450 VAT input | 722.25 | |
| | 2100 Trade payables | | 5,537.25 |
| JNL/HO/2026/00004 (bill for 3,000 kg of carcass) | 1300 Inventory | 12,600.00 | |
| | 1450 VAT input | 1,890.00 | |
| | 2100 Trade payables | | 14,490.00 |

> WHY: Purchases of materials are not an expense. They are stock, an asset, until the materials are used. They become cost only when the goods made from them are sold.

### Step 6: Work centres

**Manufacturing → Schedule → New machine or work centre.** A work centre is a machine, line or bench. Give it the **hours a day** it runs and a **cost per hour**: the wages of the people at it, the power, the wear on the machine. Demo Foods has a bakery oven line at 6.00 an hour and a butchery cutting table at 4.00 an hour.

![Work centres on the production schedule](images/production/04-schedule.png)

> WHY: Materials have a price on a bill. Labour and overheads do not. The hourly rate is how they are spread over the goods made, so each unit carries its share.

### Step 7: Recipes (bills of materials)

**Manufacturing → Bills of Materials → New.** Say what goes into how many of what.

![The two recipes](images/production/05-boms.png)

**The bread recipe** makes 100 loaves from 60 kg of flour (with a 5% allowance for waste, so 63 kg is used), 1.2 kg of yeast, 1 kg of salt, 2 kg of sugar and 100 bags. It runs on the oven line for 3 hours. Its **standard cost** is 0.85 a loaf.

**The meat recipe** breaks 100 kg of carcass into 40 kg of steak (the main product), 35 kg of mince (a co-product that shares the cost) and 10 kg of bones (a by-product worth 0.50 a kilogram, taken off the cost first). It runs on the cutting table for 2 hours. The cost is shared **by selling value**, because steak and mince sell at very different prices.

> WARNING: How the cost is shared between steak and mince changes the profit shown on each. Agree the method (by quantity or by selling value) with the client's accountant before the first order, and write it down.

> WHY: A carcass does not cost 4.20 for steak and 4.20 for mince. The meat is one cost that must be divided. Selling value makes each product carry cost in proportion to what it earns, so neither shows a false loss.

### Step 8: Plan what to buy

**Manufacturing → Material Planning.** Pick the period and press **Show**. Every planned order is broken into materials and set against stock and purchase orders.

![Material planning on 12 December: 100 kg of carcass still to buy](images/production/07-planning.png)

The two planned orders (160 kg of steak and 600 loaves) need 400 kg of carcass, 378 kg of flour and small amounts of yeast, salt, sugar and bags. Of everything, only the carcass is short: 300 kg in stock against 400 needed. The screen shows **100** in red.

> WHY: A line that stops for want of one ingredient costs more than the ingredient. Planning from the real orders, the real stock and what is already on order gives a shopping list that is neither short nor padded.

### Step 9: Production orders

**Manufacturing → Production Orders → New order.** Choose the recipe, the quantity and the date.

> NOTE: Stand in a branch (top right) before you plan, start or complete an order, or add a document. The company-wide view is for reading only, which is why the screens in this guide say *Choose a branch*.

![Production orders: planned, in progress and completed](images/production/06-orders.png)

- **Planned:** nothing is posted. The order only reserves the work centre's hours.
- **Start:** the materials leave stock and enter work in progress.
- **Complete:** enter the quantity actually made and any other costs. The finished goods enter stock at the full cost.

The **Job card** button prints the pick list for the people on the floor.

### Step 10: Sell, collect and pay

Raise invoices from **Sales** and post. Each invoice posts the sale and, separately, the cost of the goods sold at their average cost.

![Invoices to the supermarket and the restaurants](images/production/15-invoices.png)

![Receipts from customers](images/production/16-receipts.png)

---pagebreak---

## 4. From one order to the ledger: worked examples

### 4.1 A bread order (MO/HO/2026/00001)

An order for **200 loaves** on 5 October, of which **196** were made, with 3.00 of other costs.

| Material | Used (with waste) | Price | Cost |
|---|---|---|---|
| Flour | 126 kg (120 plus 5%) | 0.90 | 113.40 |
| Yeast | 2.4 kg | 4.00 | 9.60 |
| Salt | 2 kg | 0.40 | 0.80 |
| Sugar | 4 kg | 1.10 | 4.40 |
| Bags | 200 | 0.05 | 10.00 |
| **Materials** | | | **138.20** |
| Labour: 6 hours on the oven line at 6.00 | | | 36.00 |
| Other costs entered when completing | | | 3.00 |
| **Total cost** | | | **177.20** |
| **Cost per loaf: 177.20 ÷ 196 made** | | | **0.9041** |

Two journals result:

| Journal | Account | Debit | Credit |
|---|---|---|---|
| JNL/HO/2026/00006 (Start) | 1320 Work in progress | 138.20 | |
| | 1300 Inventory | | 138.20 |
| JNL/HO/2026/00007 (Complete) | 1300 Inventory | 177.20 | |
| | 1320 Work in progress | | 138.20 |
| | 6900 General expenses (labour and overheads put into production) | | 39.00 |

> WHY: The goods are not made until Complete, so for a while the materials sit in work in progress, neither raw stock nor finished goods. At Complete the work in progress is cleared into finished stock, and the 39.00 of labour and other costs is added to the stock value. The credit of 39.00 is the amount of the factory's expenses that has been *put into stock* instead of being charged to this month's profit.

### 4.2 A meat order with three products (MO/HO/2026/00011)

An order to break **100 kg** of carcass on 6 October, with 5.00 of other costs. It gave 40 kg of steak, 38 kg of mince and 10 kg of bones.

| Line | Working | Amount |
|---|---|---|
| Carcass used | 100 kg at 4.20 | 420.00 |
| Labour | 2 hours at 4.00 | 8.00 |
| Other costs | | 5.00 |
| **Total cost** | | **433.00** |
| Less the by-product | 10 kg of bones at 0.50 | (5.00) |
| **Joint cost to share** | | **428.00** |

Shared by selling value:

| Product | Made | Selling value | Share of 428.00 | Cost each |
|---|---|---|---|---|
| Steak | 40 kg | 40 × 9.50 = 380.00 | 267.50 | 6.6875 |
| Mince | 38 kg | 38 × 6.00 = 228.00 | 160.50 | 4.2237 |
| Bones | 10 kg | fixed value | 5.00 | 0.50 |
| **Total** | | 608.00 | **433.00** | |

The journals are the same shape as for bread: Start debits Work in progress 420.00 and credits Inventory; Complete debits Inventory 433.00, credits Work in progress 420.00 and credits the labour and overheads account 13.00. The split across three products is held in stock, not in the journal: three products go into stock at 267.50, 160.50 and 5.00.

> TIP: Notice that steak cost 6.69 a kilogram in that order and 6.83 in the last. The carcass price and the share are the same; what moves is the number of kilograms of steak a carcass gives. The production report shows that yield order by order.

### 4.3 A sale (INV/HO/2026/00001)

On 15 October Corner Fresh bought 600 loaves, 60 kg of steak and 80 kg of mince for 1,770.00 plus 265.50 VAT.

| Journal | Account | Debit | Credit |
|---|---|---|---|
| JNL/HO/2026/00046 (the sale) | 1200 Trade receivables | 2,035.50 | |
| | 4100 Sales | | 1,770.00 |
| | 2300 VAT output | | 265.50 |
| JNL/HO/2026/00047 (what it cost) | 5100 Cost of goods sold | 1,304.26 | |
| | 1300 Inventory | | 1,304.26 |

The gross profit on that sale is 1,770.00 less 1,304.26, which is 465.74 (26%). The second journal is posted by the system at the average cost of what left the stock; nobody types it.

---pagebreak---

## 5. Reading the results

### 5.1 The production report

**Manufacturing → Production Report.** For the period it lists every finished order with planned and made quantity, the output percentage, materials, labour, other costs, the total and the cost of each unit, and what is started but not finished.

![The production report for October to December](images/production/08-report.png)

For Demo Foods: 20 orders finished, total cost 14,928.70, output 98.2% of plan, and one order in work in progress holding 345.50 of materials.

> TIP: Look at **output** first. A recipe that regularly makes 95% of the plan means either the waste allowance is too low or something is going wrong in the process. Here bread runs at 95% to 99.8% and steak at 95% to 101%.

### 5.2 Cost against standard

Below the planning table, **Cost against standard** compares the actual cost of each finished order with the recipe's standard.

Every bread order cost more than its standard of 0.85 a loaf, from 0.88 to 0.93. The total variance over nine orders is **163.85** over standard.

A positive variance means it cost more than it should have. There are three honest explanations to look for, in this order:

1. **The standard was wrong.** It was set from the recipe and prices, not from what the oven actually costs. If every order is over, the standard may simply be too low. Here the recipe at today's prices costs about 0.87 a loaf before any loss of yield (materials 69.10 and labour 18.00 for 100 loaves), so the standard of 0.85 was optimistic.
2. **Prices rose.** Compare the flour price on the latest bill with the price in the standard.
3. **Yield fell.** Loaves made against the plan, on the report. Orders 7 and 4 (95% and 96%) are the two worst variances.

> WHY: A standard turns a cost per unit from a number into a question. It is how a manager notices a problem in a week, not at year end.

### 5.3 Stock: the list and the ledger agree

**Inventory → Stock On Hand** lists every product with its quantity and value.

![Stock on hand](images/production/09-stock.png)

| Product | Quantity | Value (USD) |
|---|---|---|
| Beef carcass | 300 | 1,260.00 |
| Steak | 218 | 1,507.15 |
| Mince | 69 | 301.33 |
| Bones | 270 | 135.00 |
| Bread loaf | 278 | 250.24 |
| Flour | 1,354 | 1,218.60 |
| Yeast | 69.6 | 278.40 |
| Sugar | 166 | 182.60 |
| Salt | 108 | 43.20 |
| Bread bag | 3,800 | 190.00 |
| **Total** | | **5,366.52** |

The total is exactly the balance of **1300 Inventory** in the trial balance. Show this to a client's accountant: the stock list and the ledger are not two records to reconcile, they are the same record.

Work in progress of 345.50 (account 1320) is the materials of the one order that was started on 11 December and not finished.

> WHY: At the end of a month the accountant counts the stock and compares it with the ledger. Because every movement posts a journal, the difference is the real losses and gains, never a mismatch between two systems.

### 5.4 The journals

![Journals](images/production/10-journals.png)

Every journal made by production shows its order number in the description, so the accountant can trace a figure from the ledger back to the order.

---pagebreak---

## 6. The trial balance and the profit

![Trial balance, 1 January to 31 December 2026](images/production/11-trial-balance.png)

| Code | Account | Balance (USD) | |
|---|---|---|---|
| 1110 | Bank | 48,517.00 | asset |
| 1200 | Trade receivables | 7,440.50 | asset |
| 1300 | Inventory | 5,366.52 | asset |
| 1320 | Work in progress | 345.50 | asset |
| 1450 | VAT input | 2,898.75 | asset |
| 2300 | VAT output | (2,606.25) | liability |
| 3100 | Share capital | (60,000.00) | equity |
| 4100 | Sales | (17,375.00) | income |
| 5100 | Cost of goods sold | 12,734.98 | cost |
| 6100 | Salaries and wages | 1,800.00 | expense |
| 6200 | Rent | 1,200.00 | expense |
| 6300 | Utilities | 710.00 | expense |
| 6900 | General expenses (labour and overheads put into production) | (1,032.00) | credit |

**Profit for the period:**

| | USD |
|---|---|
| Sales | 17,375.00 |
| Less cost of goods sold | (12,734.98) |
| **Gross profit** | **4,640.02** |
| Wages 1,800.00, rent 1,200.00, utilities 710.00 | (3,710.00) |
| Add back labour and overheads put into stock | 1,032.00 |
| **Net profit** | **1,962.02** |

![Balance sheet](images/production/12-balance-sheet.png)

**Why the 1,032.00 matters.** The wages, rent and utilities were all paid or billed as expenses (3,710.00). Of that, 1,032.00 went into making goods that are still in stock or work in progress, so it has been taken *out* of this period's expenses and held in Inventory and Work in progress until the goods are sold. The credit on the production account is that transfer. Without it, a producer that builds stock would show a loss for the cost of goods it has not yet sold.

> WARNING: If a client keeps a separate wages budget, the absorbed amount will look like a mistake the first time they see a credit in an expense account. Explain it, and put it in its own account (Section 2).

---pagebreak---

## 7. What the accountant checks every month

| Check | How | What it should show |
|---|---|---|
| Stock list agrees with the ledger | Stock On Hand total against 1300 in the trial balance | Equal |
| Work in progress is real | Production Report, *Started but not finished*, against 1320 | Equal |
| Every finished order has a sensible cost per unit | Production Report | No unit far from the others |
| Yield | Production Report, output % | Steady; investigate drops |
| Cost against standard | Material Planning, *Cost against standard* | Small variances; if all one way, review the standard |
| Labour and overheads absorbed against real | The absorbed account against wages, rent and utilities | Over time they should be close |
| What to buy | Material Planning | A short list of red lines, each turned into a purchase order |
| Stock count | A physical count against Stock On Hand, differences by a stock adjustment | Small and explained |

A producer's month-end therefore runs: finish or cancel stale orders, count stock, review the report and the variances, review absorbed against real costs, close the period.

---pagebreak---

## 8. A 30-minute presentation

Open the company *Demo Foods Pvt Ltd* and walk the client through the sequence of a month.

| Minutes | Where to click | What to say |
|---|---|---|
| 0 to 3 | Dashboard | "This is a producer's company. Sales, purchases, stock, receivables." |
| 3 to 7 | Products, Bills of Materials | "Each material and each finished product tracks stock. A recipe says what goes into what, with waste, a work centre and a standard cost." |
| 7 to 10 | Purchase invoices | "Buying materials adds to stock and the bill goes to the supplier. It is not an expense yet." |
| 10 to 14 | Production orders, open a Job card | "Plan the order. The job card is the floor's pick list. Start moves materials to work in progress. Complete brings goods into stock at the true cost." |
| 14 to 18 | Journals | "Here are the journals the order made. The order number is in the description." |
| 18 to 21 | Production Report | "Cost per unit, yield and what is still in progress." |
| 21 to 24 | Material Planning | "Based on the planned orders, stock and purchase orders, here is what to buy. The carcass is short by 100." |
| 24 to 26 | Cost against standard | "Bread costs more than its standard. The system tells you before the year-end." |
| 26 to 29 | Stock On Hand, Trial Balance | "The stock total is the Inventory balance. The profit already allows for what is not yet sold." |
| 29 to 30 | Close | "Next step: your recipes, your products, your accounts. One day to set up." |

### Questions a producer will ask

| Question | Answer |
|---|---|
| Can I cost stock first in, first out? | Yes. The default is the weighted average; first in, first out is a setting under **Settings → Inventory → How stock is costed**. Last in, first out is not offered: IFRS does not allow it. |
| Can an order hold material back from sales? | Yes. Switch on **Keep stock back for confirmed customer orders** in the same settings. |
| Can one recipe make several products? | Yes: co-products share the cost; by-products have a fixed value that is taken off first. |
| What about batches and expiry? | Switch on batches for a product and give the recipe **Keeps (days)**. Sales take the batch that expires first. |
| Can I record mining, quarrying or farming output? | Yes: the **Production Log** records output by shift against a rate per unit. |
| Do you handle quality checks? | Not yet. There are no quality holds on batches. |
| Do recipes have ordered stages (mix, then bake, then pack)? | Not yet. One recipe is one step; a multi-step product is made with one order for each step. |
| Serial numbers? | Not yet. |
| Can the system fix the cost of a product without a recipe? | Yes, with a stock adjustment at a chosen cost, but the recipe route is the one that gives a cost you can defend. |

---pagebreak---

## Appendix A. Set-up checklist for a producer

1. Company, branch, fiscal period, tax code and chart of accounts.
2. Posting accounts: Inventory, Work in progress, Cost of goods sold, Labour and overheads put into production (preferably its own account).
3. Roles and users: a store keeper, a production supervisor (production orders and the log, but not the cost rates), an accountant and the owner.
4. Units, categories and products, with **Track stock** on. Opening stock by a stock adjustment marked as opening.
5. Suppliers and customers, with terms and credit limits.
6. Work centres with hours a day and a cost per hour.
7. Recipes, with waste, work centre and hours, and a standard cost once a few orders have been run.
8. Material planning: set a weekly routine.
9. Test: one purchase, one order from start to complete, one sale. Compare the stock list with the ledger.
10. Train the store keeper, the supervisor and the accountant. Go live at the start of a period.

## Appendix B. Reloading the demonstration

```
node tools/demo/production-seed.mjs --api http://localhost:8195 --company "Demo Foods Pvt Ltd" --email admin@demo-foods.example --password <choose one>
```

The script signs up a new company, loads the chart, products, suppliers, customers, work centres and recipes, buys the materials, runs 20 production orders, raises 7 invoices with their receipts, books wages, rent and utilities, then leaves one order started and two planned. It uses fixed figures, so the same company comes out each time. Run it only against a development system: it creates a new organisation each time.
