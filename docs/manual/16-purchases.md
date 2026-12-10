# Purchases and payments

Purchases mirror sales: orders to suppliers, goods received, supplier bills, payments and debit notes. The difference that matters is that goods usually arrive *before* the supplier's bill, and the system handles that.

## Suppliers

Covered in Chapter 12. A supplier's profile shows what you owe and the history.

![Suppliers](images/s27-suppliers.png)

## Purchase orders

**Procurement → Purchase Orders → New order.** Choose the supplier, the date, the expected delivery date and the lines. An order posts nothing.

![Purchase orders](images/s45-purchase-orders.png)

- If an approval rule for purchase orders applies, **Submit** it; the approver sees it under My Approvals. Otherwise press **Issue to supplier**.
- Print the order from the *Purchase order* design to send to the supplier.
- Late orders raise a notification.

> WHY: A purchase order is a commitment, not an expense. Keeping it out of the books means the books show only what has actually happened, while the order list shows what is on its way. Material planning (Chapter 29) also reads open orders, so it does not tell you to buy what is already coming.

## Goods received

When the goods arrive, open the order and press **Receive goods**; enter what came (part deliveries are fine). Or use **Procurement → Purchase Receipts → New purchase receipt** for goods without an order, unless your approval rules require an order for that amount.

![Purchase receipts](images/s46-purchase-receipts.png)

Receiving adds the stock, at the order's price, and records the value as **Goods received not invoiced**, a liability.

| Debit | Credit |
|---|---|
| Stock | Goods received not invoiced |

A receipt can name the **warehouse** the goods go into. For products with batches it creates a batch named after the receipt; **Edit** it to set the supplier's batch number and the real expiry date.

## Supplier bills

**Purchase Receipts → Create invoice** makes a draft bill. Or **Procurement → Purchase Invoices → New** for a bill on its own. Correct it to match the supplier's document (number, date, prices, tax) and **Post**.

![Supplier bills](images/s47-bills.png)

Posting a bill made from a receipt:

| Debit | Credit |
|---|---|
| Goods received not invoiced | Suppliers control |
| Tax input | Suppliers control |
| Stock adjustments and price differences | (if the price differs from the order) |

A bill entered on its own, without a receipt, posts stocked products straight into stock.

> WARNING: Do not enter a bill on its own for goods you already received against an order: the goods would be counted twice. Make the bill *from the receipt*.

> WHY: The temporary account *Goods received not invoiced* makes the stock and the liability right on the day the goods arrive. When the bill comes it replaces the temporary liability with a real one. A balance left in the temporary account at month end means goods were received and never billed: a useful thing to chase.

### Price differences

If the supplier's bill price differs from the order price, the difference is posted to *Stock adjustments and price differences*, so it is visible, instead of silently changing the stock cost.

## Payments

**Procurement → Payments → New payment.** Choose the supplier, the bank account (or method), and enter how much settles each open bill. Post. The supplier's debt falls and the bank falls.

![Payments](images/s48-payments.png)

- A payment can settle part of a bill, or several bills.
- Foreign-currency exchange differences post automatically.
- A payment can be cancelled, which re-opens the bills.

## Debit notes

**Procurement → Debit Notes** return goods to a supplier or reduce a bill. A debit note reduces what you owe, takes stocked goods out of stock, and reverses the input tax.

![Debit notes](images/s49-debit-notes.png)

> NOTE: A goods receipt or a bill cannot be cancelled once its stock has been sold. Use a debit note or a stock adjustment.

## Supplier ageing

**Procurement → Supplier Ageing** lists what you owe, by days overdue. It is the cash planner's report: it tells you what must be paid this week, and what can wait.

![Supplier ageing](images/s50-supplier-ageing.png)

## A month's routine for the accounts payable clerk

1. Enter each supplier bill when it arrives, from the receipt if goods came.
2. Weekly: open the supplier ageing, choose what to pay, prepare payments.
3. Have the approver check and the cashier pay.
4. Month end: reconcile the supplier statements with the ageing; chase any receipt without a bill.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Stock counted twice | A bill entered separately for goods already received | Reverse the stray bill; bill from the receipt |
| *Goods received not invoiced* never clears | Bills not entered | List the receipts without bills and chase them |
| Supplier's price differs | Order price was old | The difference goes to the price-difference account; update the product's price |
| Cannot cancel a receipt | Its stock has been sold | Use a debit note or an adjustment |
| Payment bigger than the bill | Over-payment | Pay only what is owed; record advances separately |

---pagebreak---

## Summary

- Orders post nothing; goods received post stock and a temporary liability; the bill clears it.
- Bill from the receipt, not separately.
- Price differences have their own account.
- Payments settle bills; exchange differences post automatically.
- The supplier ageing drives what to pay.
