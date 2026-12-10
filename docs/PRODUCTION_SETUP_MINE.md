# Setting up production for a mine

This sets up a small mine or quarry that digs ore, treats it in a plant and sells a concentrate. Change the names to suit (gold, chrome, lithium, limestone). Budget a day for the setup and a morning to train the pit and plant staff.

The idea in one paragraph: each day the pit records the tonnes of ore it produced, and the plant records the ore it used and the concentrate it made. Each product goes into stock at a **rate per tonne** you set. At month end you compare that rate with what the work really cost, and adjust it. Stock, the stockpile value and the profit then stay close to reality all year.

## 1. Before you start

- A company with its chart of accounts, fiscal year and (if VAT registered) tax codes. See the main guide.
- A branch for the mine. Choose it at the top right before recording production.
- Decide the **products**, the **places** and the **extra information** to record (sections 3 to 5). Ask the mine manager and the accountant.

## 2. Accounts for the costs of the work

Accounting > Chart of Accounts > Create account. Make one expense account for each kind of cost you want to see, for example:

| Code | Name |
|---|---|
| 6410 | Mining fuel |
| 6420 | Explosives |
| 6430 | Mining and plant labour |
| 6440 | Reagents and consumables |
| 6450 | Plant power |

Spend Money, supplier bills and payroll for the mine are coded to these. The monthly check in section 8 adds them up. Depreciation of mining equipment (6600) can be included too.

## 3. Products

Product > Products > Add. For each, tick **Track stock quantities and cost**, and choose the unit (tonne, litre).

| Product | Notes |
|---|---|
| Run-of-mine ore | What the pit produces |
| Concentrate | What the plant produces and you sell. Set a selling price |
| Diesel | Tick **Keep stock by batch** if you want to trace deliveries |
| Explosives, reagents | Bought and used up; track them if you hold stock |

Set a **Sales price** on the products you make even if it is only a guide.

## 4. Places

Manufacturing > Schedule > **New machine or work centre**. Add the Pit, the Crusher and the Plant with the hours a day each runs. Leave **Cost per hour** at 0: the production log uses a rate per tonne instead. Work centres are only labels on the log, and show hours.

## 5. The extra information to record

Manufacturing > **Production Fields**. Typical fields for a mine:

| Record on | Name | Kind |
|---|---|---|
| Production log entries | Grade g/t (or % content) | Number, must be filled in |
| Production log entries | Moisture % | Number |
| Production log entries | Pit or block | List: North pit, South pit |
| Production log entries | Supervisor | Text |
| Batches | Assay certificate no. | Text |

These show on the log screen and in its Excel export.

## 6. Opening stockpile

If there is ore or concentrate already on hand, bring it in once: Product > **Stock Adjustments**, tick **This is opening stock**, enter the tonnes and the cost per tonne the accountant agrees. Do this before the first log entry.

## 7. Daily recording

Manufacturing > **Production Log** > New entry. Choose the branch first.

**Pit, each shift**

- Produced: Run-of-mine ore, with the tonnes.
- Work centre: Pit. Hours run and hours lost (breakdowns, waiting).
- Rate per unit: the rate per tonne for mining (start with the budget figure, for example fuel, explosives and labour per tonne).
- Fill in the grade, moisture and pit.

**Plant, each shift**

- Produced: Concentrate, with the tonnes.
- **+ Material used**: Run-of-mine ore, with the tonnes fed to the plant.
- Rate per unit: the processing cost per tonne of concentrate.
- Work centre: Plant, with its hours.

The plant entry takes the ore out of stock at its cost, and the concentrate goes in at that cost plus the processing rate. Stock on Hand and the ledger update at once.

**Worked example.** The pit logs 500 t at 12.50 a tonne: ore in stock 6,250. The plant uses 400 t of it (5,000) and makes 20 t of concentrate at 100 a tonne processing (2,000): concentrate is worth 7,000, or 350 a tonne. 100 t of ore remain on the stockpile.

A mistake in an entry is fixed with **Cancel** (while its output is still in stock) and a new entry.

## 8. Month end: is the rate right?

1. Make sure the month's fuel, explosives, labour and power are recorded (Spend Money, supplier bills, payroll).
2. Manufacturing > Production Log. Set From and To to the month. Pick **Run-of-mine ore** in Product.
3. In **Cost against the rate**, select the mining expense accounts (6410 to 6450). Do not select the account the rate is credited to (labour and overheads put into production).
4. Read the result: tonnes, hours run and lost, time running, tonnes per hour, the rate you used, what was put into stock and what the work really cost.
   - "Spent more than was put into stock": raise the rate for next month.
   - "Put more into stock than was spent": lower it.
5. Repeat for Concentrate with the plant's accounts.

Small differences are normal. A large one means the stockpile is over or under valued, so correct the rate and tell the accountant.

## 9. Selling

Sales > Invoices. Choose the concentrate, enter the tonnes and the price from the buyer's assay settlement. The stock leaves the batch that expires first (batches matter little for ore). Use Receipts when the buyer pays. If a buyer pays in another currency, use the invoice currency and exchange rate.

## 10. Reports to give the manager

| Question | Where |
|---|---|
| How much did we produce, and how much time was lost? | Production Log (Excel export) |
| What did a tonne cost? | Production Log, Cost against the rate |
| How much ore and concentrate is on hand and what is it worth? | Product > Stock on Hand |
| Are we profitable? | Reports > Profit and Loss, Profit by Year |
| Did production meet the plan? | Reports > Budget vs Actual |

## 11. People and roles

Users & Security > Roles & Permissions. A pit supervisor needs **Production Log: View and Create**; the plant manager the same plus **Reverse** (cancel); the accountant also Production Fields and the reports. Nobody on site needs the ledger.

## 12. What this does not cover

Confirm each with the mine's accountant before relying on the system for it:

- **Royalties and levies** on mineral sales. Record them as expenses or on the invoice yourself.
- **Grade-based pricing**, refinery or smelter settlements and provisional pricing. Enter the final price on the invoice.
- **Stockpile write-down** when ore is worth less than it cost, and rehabilitation provisions. Make these with journals.
- **Mineral resource reporting** (JORC and similar), blasting plans and survey volumes. This is accounting, not mine planning.
- **Several ordered process stages** on one machine plan. Log each stage as its own entry instead.
- The rate is a **standard**; the difference stays in the expense accounts until you adjust it.
