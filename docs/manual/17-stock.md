# Stock: quantities, costs, branches and batches

Stock is the largest asset of many businesses and the easiest to get wrong. This chapter explains how the system keeps it, and the screens for looking after it.

## How stock is valued

Each product has, in each branch, a **quantity** and a **value**. The **average cost** is value divided by quantity.

- When goods come in (a receipt, a bill, an adjustment, a customer return, production), the value and quantity are added, and the average is recalculated.
- When goods go out (a sale, a delivery, production use, an adjustment, a transfer), they leave at the **current average cost**. The cost of sale is posted at that cost.
- Stock cannot go below zero.

![Stock on hand: quantity, average cost and value](images/s32-stock.png)

**First in, first out (optional).** A company can cost stock first in, first out instead: **Settings → Inventory → How stock is costed**. Each receipt is then kept as its own layer, and goods leave at the cost of the oldest layer first (5 units from a layer bought at 10 cost 50, even if a later layer cost 20). Cancelling a sale puts the units back into the layer they came from, and the next sale is costed the same way again. Choose the method before go-live and change it only at the start of a period. Switching on later turns everything held into a single layer at its average cost, so only new purchases are costed by layer. The cost of stock is always one method for the whole company. LIFO is not offered: IAS 2 does not allow it.

> WHY: Weighted average is simple and does not need anyone to track which specific purchase a sale came from. It is acceptable for tax and accounts for most businesses. Businesses with batches (food, medicines) also have the batch record, which is a separate, finer record for expiry and tracing, not for costing.

> NOTE: The cost is the average **at the moment of posting**, so a back-dated sale uses today's average, not the average on its date. Do not back-date stock documents far if cost accuracy matters.

## Setting stock up

1. On each product tick **Track stock** (Chapter 12). Services cannot be stocked.
2. Set a **reorder level** if you want a low-stock alert.
3. Enter what you already hold, as an **opening stock adjustment** (Chapter 13).
4. Check the accounts: stock, cost of goods sold, goods received not invoiced, stock adjustments, inter-branch stock clearing (Posting Accounts).

## Stock on hand

**Product → Stock on Hand** lists quantity, average cost and value for each product in the selected branch (or all). Open a product for its movement history: every document that moved it, in order.

## Stock adjustments

**Product → Stock Adjustments → New adjustment.** Use it for a stock count difference, damage, theft or opening stock.

![Stock adjustments](images/s33-adjustments.png)

1. Choose the date and a reason.
2. Tick *This is opening stock* for the opening count (this uses the opening balances account, not stock adjustments).
3. Add lines: product, quantity (positive or negative), and, for additions, the unit cost.
4. **Post**.

| Case | Debit | Credit |
|---|---|---|
| Stock found (a gain) | Stock | Stock adjustments |
| Stock missing (a loss) | Stock adjustments | Stock |
| Opening stock | Stock | Opening balances |

> TIP: A stock count should be a routine: count, enter the differences as one adjustment, and look at the *Stock adjustments* total. A rising loss is the earliest sign of theft or waste.

## Stock transfers between branches

**Product → Stock Transfers.** Moving stock from one branch to another takes two steps, and the goods are *in transit* in between.

![Stock transfers](images/s34-transfers.png)

**Sending.** Choose your branch at the top, press **New transfer**, pick the other branch and what to send. It leaves your branch at once and shows as *In transit*.

**Receiving.** Switch to the receiving branch, open the **Incoming** tab and press **Receive**. Enter what actually arrived; any shortage is written off to stock adjustments. Roles need the *Receive* permission.

**Cancelling.** While in transit the sender can cancel, or the receiver refuse; the goods go back. Once received it cannot be cancelled: send them back with a new transfer.

| Moment | Sending branch | Receiving branch |
|---|---|---|
| Send | Debit inter-branch stock clearing, credit stock | |
| Receive | | Debit stock (and adjustments for any shortage), credit clearing |

Across the company, the clearing account shows only what is still in transit.

> WHY: Posting both sides, with a clearing account between them, keeps each branch's stock and its trial balance right at every moment, including goods on the road. A transfer that is sent and never received stays visible in the clearing account until someone chases it.

## Warehouses

Chapter 12 covered setting up warehouses. In daily use: pick the warehouse on a document where it matters; use **Move goods** to move between warehouses of the same branch. Nothing is posted by a warehouse move.

![Warehouses](images/s31-warehouses.png)

## Batches, expiry and tracing

For food, medicines and anything that expires, tick **Keep stock by batch, with expiry dates** on that product. Only ticked products are batched.

**How batches form.** Goods that come in (a receipt, an adjustment, a supplier bill, a customer return) become a batch named after that document. Production creates a batch named after the production order. A branch transfer keeps the batch and its expiry date at the other branch.

**How goods leave.** Sales, deliveries, production, adjustments and transfers take from the batch that **expires first**, then the oldest. Nobody has to choose.

![Batches with expiry](images/s35-batches.png)

**Product → Batches** lists each batch with what it started with, what is left, and its expiry. Use the tabs **In stock**, **Expiring in 30 days**, **Expired** and **All**. **Edit** sets the supplier's batch number, the expiry date and a note; do it when goods arrive so that recalls use the number on the pack.

**Trace.** The **Trace** button on a batch shows what it was made from (the batches used by the production order that made it, and theirs in turn), where it went (sold, with the customer; moved to another branch; used in production and then where those products went; returned or adjusted), and **Customers reached**, ready to print for a recall.

> WHY: When a supplier recalls a lot, the business must know within minutes which customers received it. Batches and trace give that answer without searching invoices by hand.

### Limits to know

- Stock held before batches were switched on belongs to no batch. It is listed in a yellow box and used up after the batches. Bring it in again with an adjustment to give it a batch.
- If staff hand over a different batch from the one the system chose, the customer list will be wrong until corrected.
- Batches are per branch, not per warehouse or bin.
- Cancelling a document puts goods back into the batches they came from.

## Reports and alerts

- **Stock on Hand** with value: for the balance sheet and for stock counts.
- The bell warns of products below their reorder level.
- **Expiring in 30 days** and **Expired** tabs on batches.
- **Reports → Transfer Report** lists stock transfers (and money transfers) with value in transit.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Invoice refused: not enough stock | Quantity on hand is lower | Receive stock or adjust the count if wrong |
| Stock value looks odd after a sale | Average cost changed after a back-dated receipt | Avoid back-dating stock documents |
| A branch shows less than expected | Goods in transit | Check the incoming list of that branch |
| Batch quantities do not add to stock on hand | Pre-batch stock | Look at the yellow box; adjust to batch it |
| Product cannot be stocked | It is a service | Change the type, or do not stock it |

---pagebreak---

## Summary

- Stock is quantity and value per product per branch, at weighted average cost, or first in, first out if the company chooses it.
- It cannot go negative; adjustments record counts and write-offs.
- Transfers are two steps with a clearing account between.
- Batches add expiry and tracing, where switched on.
