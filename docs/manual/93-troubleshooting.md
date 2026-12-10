# Appendix C. Troubleshooting

Find the message or symptom, read the cause, apply the fix. If it is not here, look at the **audit trail** and the document's own history first: they usually show what happened.

## Signing in

| Symptom | Cause | Fix |
|---|---|---|
| *Account locked* | Five wrong passwords | Wait 15 minutes, or an administrator resets the password |
| *Too many attempts from this computer* | 30 failed sign-ins in 15 minutes from one address | Wait; if an office shares an address, ask the administrator to raise the limit |
| Asked for a code and the phone is lost | Two-step sign-in | Use a recovery code; or an administrator uses the **shield** button on the Users page |
| Cannot sign in with the company account | Email not added under Users, or single sign-on not set up | Add the user with their company email; check the sign-in policy |
| Everything redirects to the profile page | Two-step is compulsory and you have not set it up | Set it up in My profile |
| *Forgot password* does nothing | The platform has no email provider | An administrator sets a new password |
| Signed out after a restart | Servers have no common sign-in key | Set the same sign-in key on every server |

## What you can see and do

| Symptom | Cause | Fix |
|---|---|---|
| A menu or button is missing | Your role lacks the permission | Ask the administrator |
| *Select a branch to add* | You are in the company-wide view | Choose a branch at the top right |
| A record is "not found" but exists | You are in a different branch from the one that holds it | Switch branch, or to company-wide to view |
| *You do not have permission* | The server refused an action your role does not allow | Ask the administrator |

## Posting documents

| Symptom | Cause | Fix |
|---|---|---|
| *The period is closed* | The document date is in a closed month | Change the date, or reopen the period |
| *No exchange rate for X on that date* | A foreign document without a rate | Add the rate under Exchange Rates |
| *Not enough stock* | Stock would go below zero | Receive stock, or correct the quantity |
| *Posting account X is not set* | A role has no account | Set it under Posting Accounts |
| *Debits and credits differ* | A journal that does not balance | Make the totals equal |
| *Needs approval* | An approval rule applies | Submit it; the approver decides |
| A fiscal invoice cannot be cancelled | It has been fiscalised | Raise a credit note |

## Customers, suppliers, stock

| Symptom | Cause | Fix |
|---|---|---|
| Customer ageing total differs from Customers control | A journal posted to the control account | Reverse it; use a document |
| *Goods received not invoiced* has a balance | Receipts with no bill | Bill from the receipt |
| Stock counted twice | A bill entered separately for goods already received | Reverse the stray bill |
| Cannot cancel a receipt | Its stock has been sold | Use a debit note or an adjustment |
| Batches do not add up to stock | Stock held before batches were on | Look at the yellow box; adjust to batch it |
| A transfer is stuck | The other branch has not received it | Receive it, or cancel it from the sender |

## Bank and cash

| Symptom | Cause | Fix |
|---|---|---|
| Reconciliation will not reach zero | An entry not ticked, a wrong amount, an unrecorded charge | List the unticked entries; record the charge |
| A bank account is not offered | It is not registered, or inactive | Register it; check it is active |
| Till shortage every day | Process problem | Look at times and cashiers |

## Loans

| Symptom | Cause | Fix |
|---|---|---|
| *Above the limit this branch may lend* | Branch limit | Refer to head office |
| A loan cannot be approved after referral | Head office has not decided | Head office approves from the all-branches view |
| Cannot reverse a repayment | A reschedule or move happened after it | Undo the reschedule first |
| *Only a loan that is behind can be written off* | The loan has no arrears | Not a write-off case |
| Group member cannot borrow | The group rule | Bring the late member up to date, or head office approves |
| Risk screen looks a day old | Snapshot refreshes nightly and on first view each day | **Refresh now** |
| Top-up refused | The new loan does not cover the old one | Increase the new loan, or settle separately |

## Production

| Symptom | Cause | Fix |
|---|---|---|
| Cannot start an order | Material short | Buy or adjust; see Material Planning |
| Cost per unit very high | Quantity made far below plan | Check the order |
| Log entry will not save | A required field is empty | Fill it in |
| Goods will not undo | The finished goods have been sold | Use an adjustment |

## Reports

| Symptom | Cause | Fix |
|---|---|---|
| VAT ledger check differs | A journal to a VAT account, or a document outside the period | Reverse and re-enter |
| General ledger shows no entries | The period is too big for the screen | Use **Show entries** per account, or **Download everything** |
| Report is slow | Very large period | Use report downloads |
| Group report names a missing rate | A company has no rate for the group currency | Add it in that company's exchange rates |

## System

| Symptom | Cause | Fix |
|---|---|---|
| *Something went wrong. Reference: …* | An unexpected error | Note the reference; the system owner can find it under System Errors |
| Backups fail | mysqldump not found, or no space | Set the path; free space; see System Errors |
| Slow with many people | Everything on one small machine | Separate the database; add a server |

> TIP: When you report a problem to support, give: what you were doing, the company and branch, the document number, and the reference code if the message shows one. With those, the cause can usually be found in minutes.
