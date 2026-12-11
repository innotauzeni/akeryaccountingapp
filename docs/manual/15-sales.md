% part: Part 3. Working in each module | The daily and monthly work of every module, one chapter each.
# Sales

Sales covers everything from the first quotation to the money arriving: quotations, sales orders, delivery notes, proforma invoices, invoices, credit and debit notes and receipts. The point of sale is in Chapter 22.

Choose a branch before entering anything. Each document belongs to one branch.

## Customers

Customers are covered in Chapter 12. In this module, each customer's profile shows what they owe, their invoices and receipts, and their ageing.

![Customers](images/s26-customers.png)

## Quotations

**Sales → Quotations → New quotation.** Choose the customer, add lines (product or description, quantity, price, discount, tax), and set the currency and validity. **Save**, then **Mark as sent**.

![Quotations](images/s36-quotations.png)

- When the customer agrees, press **Accepted: make a sales order**. Otherwise mark it **Declined**.
- A quotation posts nothing and does not reserve stock.
- Print it from the document designer's *Quotation* design.

> WHY: A quotation is an offer, not an accounting event. Keeping it separate means the books show only real sales, while the sales team can still see what they offered and the conversion rate.

## Sales orders

**Sales → Sales Orders.** An order can come from a quotation or be entered directly. Check the draft and **Confirm order**. If an approval rule for sales orders applies, submit it first.

![Sales orders](images/s37-sales-orders.png)

An order posts nothing. It records what the customer has agreed to buy, so that deliveries and invoices can follow it, in parts if needed.

## Delivery notes

From a confirmed order press **Deliver goods**, all at once or in parts. This makes a **delivery note**, takes stocked goods out of stock at their average cost, and posts the **cost of sale**.

![Delivery notes](images/s38-deliveries.png)

- A delivery can name the **warehouse** the goods leave from.
- **Delivery Notes → Create invoice** makes a draft invoice for what was delivered. It does not take the stock out a second time.
- A delivery with an invoice cannot be cancelled until the invoice is deleted or cancelled.

> WHY: Goods leave on the day they are handed over, but the sale is recognised when the customer is invoiced. The delivery note moves the stock and its cost on the day; the invoice records the sale on its date. If the two fall in different months, the cost and the sale are in different months. Invoice in the same month where you can.

## Proforma invoices

**Sales → Proforma Invoices** ask for payment or approval before goods are supplied. A proforma posts nothing and is not a tax invoice. **Mark as sent**, then **Accepted: make a sales order** when the customer agrees.

![Proforma invoices](images/s39-proformas.png)

## Invoices

**Sales → Invoices → New invoice.** Choose the customer, the date, and add lines. For each line pick a product (which fills in the price, tax and account) or type a description and choose an account. Choose the currency and, if the company has them, a cost centre and warehouse.

![Invoices, with status and what is still owed](images/s40-invoices.png)

1. **Save draft** keeps it, editable.
2. **Post** gives it its number and makes the entries: the sale, the tax, the customer's debt, and (for stocked goods, if no delivery note was made) the cost of sale and the stock out.
3. **Fiscalise**, for a fiscal device: sends it to ZIMRA and brings back the fiscal number and QR code.
4. **Print** or **Email**.

What posting does for a stocked sale of 10 loaves at 2.00 + 15% VAT:

| Debit | Credit | Amount |
|---|---|---|
| Customers control | Sales | 20.00 |
| Customers control | Tax output | 3.00 |
| Cost of goods sold | Stock | 12.00 (at average cost) |

> WARNING: Stock cannot go below zero. An invoice for more than the branch holds is refused with a message saying how many are available. Receive stock first, or correct the quantity.

### Invoice, no delivery note

A shop that does not use delivery notes just makes invoices. Posting an invoice takes the stock out. **Do not use both** a delivery note and a direct invoice for the same goods, or the stock is taken out twice.

### Prices that include tax

If the product's price includes tax, the line is flagged and the system works out the tax from the total. Check that the client's price lists are consistently inclusive or exclusive.

## Credit notes

**Sales → Credit Notes.** Choose the **original invoice** and write the reason in the notes. A credit note reduces what the customer owes, reverses the sale and the tax, and puts returned stocked goods back into stock at the cost they left at.

![Credit notes](images/s42-credit-notes.png)

A credit note against a fiscalised invoice is fiscalised too.

> WHY: You never edit or delete a posted invoice, even to correct a typing error. A credit note and a fresh invoice leave a trail the customer, the tax authority and the auditor can follow.

## Customer debit notes

**Sales → Customer Debit Notes** are for an invoice that charged too little (wrong price, an extra fee). They add to what the customer owes, to sales and to VAT, and are paid through receipts like an invoice. They do not move stock: sell extra goods on a new invoice.

![Customer debit notes](images/s43-customer-debit-notes.png)

To fiscalise one, choose the original (already fiscalised) invoice and write the reason in the notes.

> NOTE: The **Debit Notes** in Procurement are a different thing: those are raised on suppliers and are not sent to ZIMRA.

## Receipts

**Sales → Receipts → New receipt.** Choose the customer and the bank account (or a payment method, which fills in the account). Enter how much settles each open invoice; a credit note reduces the amount. Post.

![Receipts](images/s41-receipts.png)

- A customer's money can settle several invoices at once, and part of an invoice.
- If the receipt is in a different currency or at a different rate from the invoice, the **exchange difference** posts automatically.
- A receipt can be cancelled; its invoices become open again.

## Customer deposits (money paid in advance)

When a customer pays before there is an invoice, use **Sales → Customer Deposits → Receive a deposit**: the customer, the bank or cash account, the date and the amount. The bank goes up and the money is held as a liability, *Customer deposits (paid in advance)*; it is not sales, and the customer's balance does not change.

When the invoice exists, open the deposit and **Apply to invoices**: type how much goes to each open invoice of that customer in the same currency. The invoices are settled and the customer's debt falls, with no money moving. A deposit can be used in parts, over several invoices and several days. If the rate moved between the deposit and the invoice, the difference posts as an exchange gain or loss.

| Step | Debit | Credit |
|---|---|---|
| Deposit received | Bank | Customer deposits |
| Deposit applied to an invoice | Customer deposits | Customers control |

**Undo** on an application puts the invoice back as open and the money back as a deposit. A deposit with nothing applied can be cancelled.

> WHY: Money received before a sale is a promise to deliver, not income. Holding it as a liability until it is applied keeps sales and profit right, and shows exactly how much of the customers' money you are holding.

> NOTE: Unused deposits are not netted against the customer's ageing: they are shown on the deposits screen and in the trial balance.

## Customer ageing and statements

**Customer → Customer Ageing** lists what is open today by days overdue: current, 1–30, 31–60, 61–90, over 90.

![Customer ageing](images/s44-customer-ageing.png)

It is the first report a credit controller opens each day. Click a customer to see the invoices that make up each column.

> TIP: Print or email customer statements at month end: it prompts payment and catches disagreements while they are small.

## Notifications for sales

The bell warns of overdue customer invoices. Combine it with the ageing for a morning routine: look at the bell, open the ageing, ring the oldest.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Cannot post: no stock | Stock would go below zero | Receive stock or reduce the quantity |
| Cannot post: no rate | Foreign document without an exchange rate | Add the rate for that date |
| Cannot post: period closed | The document date is in a closed month | Reopen the period or change the date |
| Invoice total differs from price list | Tax-inclusive vs exclusive prices | Check the product's price type |
| Stock taken out twice | Delivery note and direct invoice for the same goods | Reverse one; use only one route |
| Customer disputes a figure | Open the customer's profile and show the documents | Credit note if the dispute is right |

---pagebreak---

## Summary

- Choose a branch; quotations and orders post nothing; deliveries and invoices post.
- Stock leaves once: on the delivery note, or on the invoice.
- Correct by credit note, never by editing.
- Receipts settle invoices; exchange differences post automatically.
- Ageing is the credit controller's daily report.
