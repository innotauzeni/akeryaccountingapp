# Cash and bank

Cash is the one asset everybody understands and the one most easily lost. This chapter covers the screens that record it, and the monthly check that proves the books agree with the bank.

## Bank accounts

Every bank, cash box and mobile wallet is registered under **Accounting → Cashbook → Bank Accounts** (Chapter 12).

![Bank accounts](images/s51-bank-accounts.png)

- *Balance* is in the account's own currency; *Balance (base)* is what the ledger carries it at.
- Invoices print the marked accounts in the invoice's currency.
- To replace an account, make it inactive and add another.

## Receive money and spend money

**Accounting → Cashbook → Receive Money** and **Spend Money** are for money that is neither a customer receipt nor a supplier payment: bank charges, interest received, an owner's deposit, petty cash expenses, a refund.

![Spend money](images/s52-spend.png)

![Receive money](images/s53-receive.png)

1. Choose the bank account, the date and, for each line, the account (or product) and amount. Amounts include tax; choose a tax code if the line carries VAT.
2. Optionally a cost centre.
3. **Post**: it posts immediately. **Cancel** reverses it.

| Case | Debit | Credit |
|---|---|---|
| Spend money: bank charges 15 | Bank charges | Bank |
| Receive money: interest 40 | Bank | Interest earned |

> WHY: Customer money must go through receipts and supplier money through payments so that the customer and supplier balances are right. Spend and receive money are for everything else; using them for a customer payment would leave the customer owing and the bank showing the money, a mismatch the ageing would expose.

## Bank transfers

**Bank Transfers** move money between two of your own bank or cash accounts of the same currency, in one step: debit the destination, credit the source.

![Bank transfers](images/s54-bank-transfer.png)

## Branch money transfers

**Branch Money Transfers** move money between branches in two steps, like stock: the sending branch sends, the receiving branch receives into one of its accounts. In between, the inter-branch clearing account holds the amount.

![Branch money transfers](images/s57-branch-transfers.png)

| Moment | Sending branch | Receiving branch |
|---|---|---|
| Send | Debit inter-branch clearing, credit bank | |
| Receive | | Debit bank, credit clearing |

While in transit the sender can cancel or the receiver refuse. The money received uses the exchange rate at which it was sent.

## Bank reconciliation

A **reconciliation** proves that the bank balance in the books matches the bank's own statement, by ticking each book entry that appears on the statement.

![Bank reconciliation](images/s55-reconciliation.png)

1. Open **Accounting → Cashbook → Bank Reconciliation**.
2. Choose the account, the statement date, and the closing balance **on the statement**.
3. Tick every entry that appears on the statement.
4. When the difference is zero, **Complete reconciliation**.
5. Anything unticked stays for next time. Only the most recent reconciliation can be reopened.

Reconciliation needs access to all branches.

> WHY: The books record what you think happened; the bank statement records what the bank thinks happened. Differences are cheques not yet cleared, bank charges you have not recorded, or errors. A monthly reconciliation finds them while they are small, and is the best defence against both mistakes and fraud in the cashbook.

### Importing a bank statement

Under **Bank Reconciliation → Import bank statement**:

![Bank statements](images/s56-statements.png)

1. Choose the bank account and **Import statement**. CSV, OFX, QFX, QIF and MT940 are accepted; save an Excel statement as CSV first.
2. Check the preview. For CSV, correct what each column means if needed. Dates are read day first unless you tick month first.
3. Lines with exactly one possible book entry (same amount, within 7 days, or quoting its number or reference) **match by themselves**.
4. For the rest: **Match** to one or more entries that add up to the amount; **Record** to enter money not yet in the books (bank charges, interest); or **Ignore**. For customer and supplier money, use receipts and payments first, then match.
5. Open **Reconciliation**: matched entries are already ticked. Enter the closing balance and complete.

Importing the same period again adds nothing.

### Automatic feed

A bank or another system can send statement lines automatically with a system key (Chapter 30): `POST /api/bank-statements` with the account and lines. Money in is positive, in the bank account's currency.

## Cash-up of tills

Point-of-sale tills and bureau-de-change tills have their own **cash-up**: count the drawer, record it, and any shortage or surplus posts to a differences account (Chapters 22 and 24).

## Petty cash

Register petty cash as a **cash** bank account. Fund it with a bank transfer from the bank; spend from it with Spend Money; count it and reconcile it like a bank.

> TIP: Keep the petty cash float small and replenish it by a bank transfer of exactly what was spent. The transfer slip and the spend entries then match, and the float is always the same amount.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Reconciliation will not reach zero | An entry not ticked, a wrong amount, or an unrecorded bank charge | List the unticked entries; record the charge |
| Customer money entered with Receive Money | Wrong screen | Reverse it; use a receipt |
| Bank balance differs in two currencies | Entries of another currency posted to the same ledger account | Compare the base figures |
| A transfer stuck in the clearing account | Not received | Receive it, or cancel it from the sender |

---pagebreak---

## Summary

- Register every account; use receipts and payments for customers and suppliers, spend and receive for the rest.
- Transfers between your accounts are one step; between branches, two.
- Reconcile every bank account every month, to zero difference.
