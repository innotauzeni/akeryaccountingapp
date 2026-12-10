# Production: planning, batches, the log, fields and standard costs

Chapter 28 covered recipes and orders. This chapter covers what a larger producer needs: planning what to buy, standard costs and variances, extra information on each record, and the daily production log used by mines, quarries, farms and plants.

## Material planning: what to buy

**Manufacturing → Material Planning.** Choose a period and press **Show**. Every **planned** order that starts in the period (by its scheduled start, or its order date if it has none) is broken into materials, using the recipe's quantities and waste allowance. For each material you see:

| Column | Meaning |
|---|---|
| **Needed** | What the planned orders will use |
| **In stock** | What the branch holds |
| **On order** | Purchase orders that are open or part-received, not yet delivered |
| **To buy** | Needed less in stock less on order, never below zero |

Red means buy; green means covered.

![Material planning: what to buy](images/s124-planning.png)

> WHY: Running out of an ingredient stops a line and costs more than the ingredient. Buying too much ties up cash. Planning from the real orders, the real stock and the orders already on their way gives a shopping list that is neither.

Work through the list with the purchasing officer each week: for each red line, raise a purchase order (Chapter 16).

## Standard costs and variances

On a recipe, fill in **Standard cost per unit**: what one unit of the main product *should* cost to make. Below the planning table, **Cost against standard** lists finished orders in the last 90 days whose recipe has a standard cost, with the standard and actual cost per unit and in total.

The **variance** is actual less standard. A positive figure means it cost more than it should have.

> WHY: A standard turns the cost per unit from a number into a question. If the actual is above the standard, either prices of materials have risen, or yield is down, or time is longer. It is how a manager notices a problem in a week instead of at the year-end count.

## Production fields: extra information

**Manufacturing → Production Fields.** Add the information your business needs recorded beyond quantities and costs: grade, moisture, assay, carcass weight, pit, batch of feed and so on.

![Production fields](images/s123-production-fields.png)

| Setting | Meaning |
|---|---|
| **Record on** | Production orders, production log entries or batches |
| **Kind** | Text, number, date, or a list of choices (separated by commas) |
| **Must be filled in** | The record cannot be saved without it |
| In use | Untick to stop asking; the values already recorded are kept |

A field is asked for wherever that kind of record is made: when you complete a production order, on a new log entry, and when you edit a batch. Values show on the log list and in its Excel export. The kind of a field cannot be changed once it exists.

## Batches with production

Products with batches get a batch for each production order, named after the order, with an expiry date that many days after production as the recipe's **Keeps (days)** says. Sales and deliveries take the batch that expires first. The **Trace** screen follows a batch from its materials to its customers (Chapter 17).

## The production log (mining, quarrying, farming, plants)

**Manufacturing → Production Log**, for work that goes on every day or shift rather than order by order.

![The production log](images/s122-production-log.png)

**An entry** records the date, the shift, the work centre, **what was produced** and how much, **hours run** and **hours lost**, and any production fields. It can list **materials used** (for example ore fed to a plant).

- The product made goes into stock at the cost of the materials used **plus a rate per unit** that you enter for everything else (labour, fuel, running costs).
- With no materials, the value is quantity × rate.
- Stock and the ledger are updated at once: inventory is debited and the rate part is credited to *Labour and overheads put into production*.
- **Cancel** takes an entry back while its output is still in stock: the materials return and the output leaves.

### Cost against the rate

Choose the expense accounts that belong to the work (fuel, labour, explosives) for the period. **Do not** choose the account the rate is credited to. The screen shows, for the period and optionally one product: tonnes produced, hours run and lost, the share of time running, output per hour, the rate used, what was put into stock, what the accounts really cost, the real cost per unit, and the difference.

- If the work cost more than was put into stock, **raise the rate**.
- If it cost less, **lower** it.

This keeps the value of your stockpile close to what it really cost.

> WHY: In a mine or a plant, cost is incurred daily but the value of stock must be known daily too. A standard rate per tonne gives a daily value; the monthly comparison with real costs corrects it. The difference stays visible in the expense accounts until you adjust the rate.

### Things to know

- Quantities of different products are added together in the totals, so pick one product when units differ.
- Products must have stock tracking on. With batches, each entry's output is a batch named after the entry.
- Mining accounting (grades, stockpile valuation) is specialised; have a mining accountant review the set-up.

## Setting up a mine, step by step

A small mine or quarry digs ore, treats it in a plant and sells a concentrate. Budget a day for set-up and a morning to train pit and plant staff.

![A mine's production log and fields](images/s122-production-log.png)

1. **Accounts** (Chapter 9): one expense account for each kind of cost you want to see: fuel, explosives, labour, reagents, plant power (for example 6410 to 6450).
2. **Products**: *Run-of-mine ore* (what the pit produces) and *Concentrate* (what the plant produces and you sell), both tracked, with a selling price on what you make; also diesel, explosives and reagents if you hold stock.
3. **Places** (work centres): Pit, Crusher, Plant, with their hours a day. Leave **Cost per hour** at 0: the log uses a rate per tonne instead.
4. **Production fields**: *Grade g/t* (number, must be filled in), *Moisture %*, *Pit or block* (list), *Supervisor* (text) on log entries; *Assay certificate no.* on batches.
5. **Opening stockpile**: opening stock adjustment, before the first log entry.
6. **Daily recording**, each shift:
   - Pit: produced *Run-of-mine ore*, tonnes, work centre Pit, hours run and lost, rate per tonne (start with the budget for fuel, explosives and labour), grade, moisture, pit.
   - Plant: produced *Concentrate*, tonnes; **+ Material used** *Run-of-mine ore*, tonnes fed; rate per tonne of concentrate; work centre Plant and hours.
7. **Month end**: record the month's costs (spend money, bills, payroll); open the log, choose the month and the product, choose the expense accounts, and read the result; raise or lower the rate accordingly.
8. **Selling**: an ordinary invoice for the concentrate, tonnes and the buyer's price from the assay settlement.

**Worked example.** The pit logs 500 t at 12.50 a tonne: ore in stock 6,250. The plant uses 400 t of it (5,000) and makes 20 t of concentrate at 100 a tonne processing (2,000): concentrate is worth 7,000, or 350 a tonne. 100 t of ore remain on the stockpile.

> NOTE: Not covered: royalties and levies on mineral sales (record as expenses), grade-based pricing and refinery settlements (enter the final price), stockpile write-down and rehabilitation provisions (journals), resource reporting (JORC) and mine planning, several ordered process stages on one machine plan (log each stage as its own entry).

## What is not built in production

Ordered stages per recipe (each with its own work centre and time), and quality checks with hold and release of batches. A producer who needs them should log each stage as its own entry and record checks in production fields.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Planning shows no materials | No planned orders in the period | Check the period and the order dates |
| To buy is zero but stock is short | Open purchase orders cover it | Check the "on order" column |
| Variance very large | Standard out of date | Update the standard on the recipe |
| Log entry will not save | A required field is empty | Fill in the production field |
| Stockpile value looks wrong | The rate is not right | Do the month-end cost-against-rate check |

---pagebreak---

## Summary

- Plan what to buy from planned orders, stock and open orders.
- Standard costs turn cost per unit into variance.
- Production fields record what your business needs beyond quantity and cost.
- The production log suits daily and shift-based production; the rate is a standard to be corrected each month.
