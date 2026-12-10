# How work flows through the system

This chapter follows the main kinds of work from the first document to the ledger. Read it once to see the pattern. Each module's own chapter in Part 3 gives the screens and details.

## The pattern behind every module

Almost everything follows the same path.

FLOW: Enter a draft -> Check it -> Approve (if a rule requires it) -> Post -> Journal made -> Reports update

1. **Enter a draft.** Nothing is recorded in the books yet. You may edit or delete it.
2. **Approve.** If the company has an approval rule for this kind of document and amount, the draft goes to an approver (Chapter 20). Otherwise this step is skipped.
3. **Post.** The system gives the document its number, makes the journal, updates stock, balances and any sub-ledger, and writes to the audit trail.
4. **Correct by reversing.** A posted document is never edited.

> WHY: Separating *draft* from *post* gives people room to prepare and check, and gives the business a clear moment at which a number is issued and the books change. Numbering on post means there are no gaps in the sequence of invoice numbers, which the tax authority likes to see.

## Document numbers

Every document type has a number format, such as `INV/HO/2026/00001`: the type, the branch code, the year and a running number. The formats are set in **Settings → Document Numbering**. Numbers are given when a document is posted, in order, with no gaps. A sequence can restart each year or month, or never, and can be shared by branches or kept separate. The formats provided are only a starting point; Chapter 8 shows how to change them.

## The sales cycle

FLOW: Quotation -> Sales order -> Delivery note -> Invoice -> Receipt

| Document | What it means | Books | Stock |
|---|---|---|---|
| **Quotation** | An offer to a customer | Nothing | Nothing |
| **Sales order** | The customer has agreed | Nothing | Not reserved |
| **Delivery note** | The goods have left | Cost of sale | Stock reduced |
| **Invoice** | The customer is billed | Sale, VAT, customer owes | Reduced here, if no delivery note |
| **Credit note** | A reduction, a return, a correction | Reverses sale, VAT | Returned to stock |
| **Receipt** | The customer paid | Bank up, customer owes less | Nothing |

You can skip steps. A shop may only ever make invoices (or use the point of sale). A business that delivers in parts uses the full cycle. The rule to remember: **stock leaves once**, either on the delivery note or on the invoice, never both for the same goods. When an invoice is made from a delivery note, it does not take the stock out a second time.

## The purchase cycle

FLOW: Purchase order -> Goods received -> Supplier bill -> Payment

| Document | Books | Stock |
|---|---|---|
| **Purchase order** | Nothing | Nothing |
| **Goods received** | *Goods received not yet invoiced* (a liability) | Stock up |
| **Supplier bill** | Clears the above; supplier is owed; input VAT | Stock up if no goods received |
| **Payment** | Supplier's debt down, bank down | Nothing |
| **Debit note** | Returns goods or reduces the bill | Stock down |

> WHY: Recording goods received before the bill arrives matters because the goods are in your store and sold from it before the supplier's invoice comes. The temporary liability *Goods received not invoiced* makes stock and cost of sales right in the right month, and the bill, when it arrives, clears it. A price difference between the order and the bill is posted to *Stock adjustments and price differences* so you can see it.

## Stock

Stock is kept for each product in each branch, at **weighted average cost**: each time goods come in, the average cost is recalculated. When goods go out, they leave at the current average. Stock cannot go below zero: an invoice for more than the branch holds is refused. If a product keeps stock by **batch**, goods come in as batches with expiry dates and leave from the batch that expires first.

FLOW: Goods in -> Average cost recalculated -> Goods out at average cost -> Cost of sale posted

## Money

Money moves through bank, cash and mobile-wallet accounts you register as **bank accounts**.

| Event | Where you record it |
|---|---|
| A customer pays an invoice | Receipts |
| You pay a supplier | Payments |
| Money in or out that has no invoice or bill (bank charges, interest, owner's deposit) | Receive money, Spend money |
| Money between your own accounts | Bank transfer |
| Money between branches | Branch money transfer (sent, then received) |
| Checking the bank statement against the books | Bank reconciliation |

## Payroll

FLOW: Employees and pay items -> Work out the pay run -> Adjust -> Post -> Pay salaries

Posting a pay run charges salaries and employer contributions to expense, by cost centre, and records what you owe: net pay, PAYE, NSSA, ZIMDEF and deductions. Paying salaries clears *Net pay*. Paying ZIMRA and NSSA later clears the others.

## Lending

FLOW: Client onboarding -> Application -> Approval -> Disbursement -> Repayments -> Arrears and follow-up -> Close, reschedule or write off

Disbursement moves money from the bank to the loan portfolio (and takes the fee and any insurance premium). Each repayment splits into penalty, interest and principal: principal reduces the portfolio, interest and penalties are income. Chapters 25 to 27 cover lending in full.

## Production

FLOW: Bill of materials -> Production order -> Start (materials to work in progress) -> Complete (goods to stock) -> Cost per unit

Completing an order brings the finished goods into stock at the cost of the materials, plus the labour and overheads, spread over the quantity made. Chapters 28 and 29 cover production.

## What is common to all of them

### Approvals

A company can set rules such as *a purchase order over 5,000 needs the finance manager, then the director*. A document that matches a rule cannot be posted until it has been approved. By default, nobody approves their own document.

### The audit trail

Every create, change, post and reverse is written to the **audit trail**: who, what, when, from which device and address, and the values before and after. Nothing can be deleted from the audit trail.

### Notifications

The bell at the top lists what needs attention: approvals waiting, overdue customer invoices, supplier bills due, low stock, loans in arrears, investments maturing, late purchase orders, failed webhooks.

### Reversal everywhere

Almost every posted thing can be reversed: invoices, receipts, payments, repayments, productions, transfers. The rule in every case is that a reversal must not leave something inconsistent. For example, a goods receipt cannot be cancelled once its stock has been sold; a loan repayment from before a reschedule cannot be reversed afterwards. The system tells you why.

---pagebreak---

## A single transaction, from end to end

Take a customer order for 100 loaves at a branch with stock tracking, an approval rule on sales orders over 500, and a fiscal device.

1. The salesperson makes a **quotation**, marks it sent, and when the customer agrees converts it to a **sales order**.
2. The order is over 500, so it is **submitted**. The branch manager **approves** it. The salesperson confirms the order.
3. The store clerk **delivers** the goods. The delivery note takes 100 loaves out of stock at their average cost and posts the cost of sale.
4. The accounts clerk creates the **invoice** from the delivery note and **posts** it. The sale, the VAT and the customer's debt are posted. The invoice is **fiscalised**: it is sent to the ZIMRA through the fiscal service, and the QR code and fiscal number come back and print on the invoice.
5. The customer pays by transfer. The clerk records a **receipt** against the invoice. The bank goes up and the customer's debt falls to nil.
6. At month end, the **customer ageing** shows nothing owing; the **VAT return** includes the invoice; the **trial balance** shows the sale, the cost of sale and the bank.

Every one of these steps left a record in the audit trail, and every step can be followed back from any figure on any report.
