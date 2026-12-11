# Fixed assets and approvals

## Fixed assets

A fixed asset is something the business owns for more than a year: vehicles, machinery, buildings, computers, furniture. Its cost is not charged to profit when bought; instead it is spread over its useful life as **depreciation**.

### Buying an asset

Buy the asset with a supplier bill or Spend Money, using its **asset account** (for example *Motor vehicles*). That puts the cost on the balance sheet.

### Registering it

**Fixed Assets → Asset Register → Add**: a name, the asset account, cost, purchase date, value at end of life (residual value), useful life in months, and the two depreciation accounts (the *depreciation expense* account and the *accumulated depreciation* account).

![The asset register](images/s65-assets.png)

Registering does not post anything. It tells the system how to depreciate.

### Running depreciation

**Fixed Assets → Depreciation:** choose a month and **Run**. All months not yet charged, up to that month, are posted (straight line), for the selected branch.

![Depreciation](images/s66-depreciation.png)

| Debit | Credit |
|---|---|
| Depreciation expense | Accumulated depreciation |

**Reverse** undoes the most recent run.

> WHY: Depreciation is how a purchase of 12,000 for a vehicle that lasts five years becomes 200 of cost each month, matching the cost to the months that benefit. Without it, profit would collapse in the month of purchase and be overstated afterwards.

### Opening balances for assets

Register each existing asset with its original cost and purchase date. The accumulated depreciation already charged comes in with the opening journal (Chapter 13); the monthly run then continues from where it left off.

### Disposing of an asset

**Fixed Assets → Asset Disposal** (with a branch selected). Run depreciation up to last month first. Choose the asset, the date, the money received (if any, and the account it went into), the asset's **cost account**, and the income or expense account that takes the **gain or loss**. The screen shows the gain or loss before you confirm.

| Debit | Credit |
|---|---|
| Bank (money received) | Asset cost account |
| Accumulated depreciation | Gain on disposal (or the loss is a debit) |

The asset becomes inactive and is no longer depreciated. **Undo** reverses the entry and puts the asset back. An asset scrapped for nothing is a loss of its book value.

### Moving an asset to another branch

On the same screen, **Move an asset to another branch**: its cost and the depreciation so far leave one branch and enter the other, settled through the inter-branch clearing account (nil across the company). Depreciation carries on in the new branch.

> NOTE: Revaluation of assets is not built.

## Approvals

Approvals turn the client's spending policy into a rule the system enforces. The set-up is in Chapter 10; this section covers the daily use.

### For the person who enters

1. Enter the document and **Save draft**.
2. If a rule applies, the button reads **Submit for approval**. Press it. The document is *Submitted* and cannot be edited.
3. When it is approved, it appears ready to post (or is posted, depending on the type). If rejected, it comes back with the reason, to be edited and resubmitted.

### For the approver

**Approvals → My Approvals** lists the documents waiting for you.

![My approvals](images/s25-approvals.png)

Open one, check it (the amounts, the supplier or customer, the lines, any attached notes), and **Approve** or **Reject** with a reason. The bell shows how many wait. Approvers are emailed if email is set up.

### The rules

![The approval matrix](images/s24-approval-rules.png)

- A rule applies to a document type, an amount range, and a scope (a branch or the whole company).
- A rule has one or more **steps**; each step is approved by **roles** or **named users**. All steps must be passed in order.
- The rule with the highest priority wins; a *default* rule applies only when no other does.
- By default nobody approves their own document.

Document types that can have rules include journals, sales and purchase documents, supplier bills, pay runs, loan applications, budgets and more. Document types that are for loans also go through **lending limits** (Chapter 27).

> TIP: Keep the number of rules small. Two or three rules (an amount threshold for purchases, one for journals, one for pay runs) catch nearly everything. A matrix with twenty rules becomes something nobody can explain.

### When nobody can approve

If the only approver is away, an administrator can add another user to the step's list. For urgent approvals, set up a role with two or more members so there is always someone.

> WARNING: Do not let the approver be the same person who prepared the document. The system prevents it by default; if you turn that off for a small client, the separation of duties report will flag it.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| A document says *needs approval* but nobody sees it | No approver holds the role | Give the role to someone, or name a user in the step |
| Cannot approve my own document | The default rule | Ask another approver |
| Depreciation not posted | The run was not done | Run it for the month |
| Asset depreciates for too long | Useful life too long | Correct the asset's life and re-run from the next month |

---pagebreak---

## Summary

- Assets are bought with a bill, registered in the register, then depreciated monthly.
- Approvals are enforced by the system; keep the rules few.
