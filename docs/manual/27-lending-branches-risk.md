# Lending across many branches: limits, risk, provisioning and groups

A lender with one branch can manage by walking round the office. A lender with twenty cannot. This chapter covers the tools that make a large, many-branch loan book controllable: authority limits, referral to head office, officers, portfolio at risk, collections, the allowance for losses, groups, and branch collections sheets.

## Lending limits and referral to head office

**Loan → Lending Limits** sets what each branch may lend on its own.

![Lending limits](images/s116-limits.png)

For the company (the default) and for each branch you can set:

| Limit | Meaning |
|---|---|
| **Most for one loan** | The largest single loan the branch may approve and pay out on its own |
| **Most the branch may have lent** | The most its running loans may come to |
| **Most one client may owe** | Across all branches |
| **Most running loans for a client** | How many at once |
| **Most reschedules of a loan** | Two if left blank; 0 means never |

A blank limit means no limit. A branch's own limit wins; where it sets none, the company's default applies. Amounts are in the company's currency.

### What happens when a loan is over a limit

The branch cannot **approve** it or **pay it out**. The message says which limit it breaks, for example *the loan of 800 is above the 500 this branch may lend to one client. Refer it to head office.* The branch presses **Refer to head office**; the loan shows as *Referred* and appears under **Waiting for head office** on the Limits screen.

FLOW: Over the limit -> Refer to head office -> Head office decides -> Approved (branch may now pay out) or Rejected

Someone with head office authority (the permission *Approve Lending Limits*), working in the **all-branches view**, chooses **Approve** or **Reject**. If approved, the branch can pay the loan out even though it is above its limit. If the loan is later edited, the approval is withdrawn. If a limit is lowered after a loan was approved, the payout is stopped in the same way.

> WHY: A branch manager has authority up to a point. Above it the decision belongs to someone who can see the whole book. Making the system refuse, rather than relying on a policy document, means the control works on the busiest day and for the most persuasive client.

### How limits combine with the approval matrix

The approval matrix (Chapter 10) says **who** must approve a loan of a given size. Limits say **where** it may be approved. A loan can need both: the credit committee approves it by the matrix, and head office approves it because it exceeds the branch limit. Use the matrix for the policy and the limits for the branch authority.

## Loan officers

Every loan has an **officer**: by default the person who captured it. On the risk screen, someone with permission to edit applications can **hand a loan to another officer**. Reports show the portfolio by officer, so each officer's book and arrears are visible.

## Portfolio risk

**Loan → Portfolio Risk** shows where every loan of the company stands, across all branches (choose one branch at the top right to see only that branch).

![Portfolio risk: PAR, days late, branches, officers, collections, allowance](images/s115-risk.png)

- **Cards**: running loans, principal owed, arrears, and **portfolio at risk (PAR)**: the share of principal on loans more than 30 days, and more than 90 days, behind.
- **By days late**: loans and principal in each group (not late, 1–30, 31–60, 61–90, over 90) with the percentage to set aside.
- **By branch, officer, product and group**: loans, principal, arrears and PAR 1, 30, 60 and 90 for each. Click a name to see its loans below.
- **Loans behind on payments**: a page at a time, oldest first. Filter by days late, officer or a search. Loans that were rescheduled are marked.

> WHY: PAR is the standard measure of the health of a loan book. PAR 30 above 5% is a warning; PAR 90 above 2% is serious. Seeing it by branch and officer shows exactly where the problem is.

### Why it is quick: the snapshot

Working out where 50,000 loans stand takes time. The system keeps a **snapshot** of every loan: principal, arrears, days late and grade. It is brought up to date each night at 01:30 (by one server only) and whenever someone opens the screen on a new day. **Refresh now** brings it up to date at once. With 15,000 loans a refresh takes about 13 seconds and every report opens in under half a second.

> NOTE: The refresh holds a company's loans and instalments in memory. A book of several hundred thousand loans would need the refresh done in batches.

## Collections: following up

On the list of loans behind, each loan has a **Notes** button. Record what was said or done, a **promised date** and a **promised amount**. The list shows the last note and the promise. Anyone with permission can read the notes; adding one needs the permission to record follow-ups.

> TIP: Run a daily meeting from this screen: sort by days late, go through the oldest, and look for promises that were broken.

## The allowance for loan losses (provisioning)

The percentages beside each group of days late say how much to set aside. Default: 1% for loans not late, 5% for 1–30 days, 25% for 31–60, 50% for 61–90, 100% over 90. Change them and press **Save these percentages** (permission to post).

The table at the bottom shows, **for each branch**, what it should hold, what it holds now, and the difference. **Post the allowance** makes one journal for each branch that needs a change:

| When the allowance rises | When it falls |
|---|---|
| Debit loan loss expense, credit loan loss allowance | Debit allowance, credit expense |

Posting twice in a day changes nothing the second time.

> WHY: The allowance recognises a loss when the risk appears, not when the loan is finally abandoned. Doing it per branch makes each branch's own profit and loss carry the cost of its own arrears, which is a powerful incentive.

A **rescheduled** loan is graded at least 31 days late for 90 days, so it keeps attracting a 25% allowance in that period, instead of dropping back to 1%.

## Interest earned but not yet received

By default interest becomes income when the client pays. To count it as it is earned, post **Portfolio Risk → Interest earned, not yet received** at each month end. For every running loan the run works out the interest earned up to the date (each instalment earns evenly from the previous due date, or the day the money was paid out, to its own due date) and adds what has not been counted to income and to **account 1366, Interest receivable on client loans**. One journal is posted for each branch, in the company's currency.

- **When the client pays**, interest already counted clears the receivable; only the rest of what was received becomes income then. Reversing a repayment puts both back.
- **Running it twice** for the same date adds nothing.
- **Loans far behind** earn no more once they pass the number of days set in Settings → Lending (90 by default; 0 means never). What was already counted stays on the books.
- **Settling early, writing a loan off, or rescheduling** give back the interest counted but never received (when rescheduling, what is carried into the new schedule is kept).
- **Moving a loan to another branch** moves its interest receivable with it.
- **Currency:** interest on a foreign-currency loan is counted at the rate on the run date; when the client pays at another rate, the difference goes to exchange gain or loss.

A run is not undone as a whole. If a run was posted for the wrong date, correct it with a journal.

## Group lending and the group guarantee

**Loan → Borrower Groups.** A **group** has a name, a day it meets, an officer and members (approved clients; one may be chair or treasurer).

![Borrower groups](images/s117-groups.png)

- Put a loan into its borrower's group from the loan's own page.
- A group shows its members, what each owes, and all its loans with days late.
- **Portfolio Risk** has a **By group** table.
- A member with a running loan in the group cannot be removed, and a group with loans cannot be deleted: close it instead.

### The guarantee

In group lending the members are responsible for each other. The system supports this with a **group rule** on the Lending Limits screen: *members of a group may not borrow while a loan of the group is more than N days late.* When one member is behind by more than N days, the other members cannot have a new loan **approved or paid out** until the group is up to date (unless head office approves it). The message names the group. Leave it blank for no rule.

> NOTE: The rule stops new lending; it does not collect the late member's debt from the others. Whatever the group has agreed about sharing losses is a matter for the group's own agreement and the lender's policy.

## Repayments from a collections sheet

Branches collect many small repayments each day. **Portfolio Risk → Repayments from a sheet**: choose the date and the account the money went into, and paste one loan on each line: **loan number, amount, reference** (optional).

![Repayments from a sheet](images/s113-bulk-repayments.png)

Each line is recorded on its own, so a wrong loan number is refused with its reason and the others are still recorded. You must be working in the branch that holds the loans. Up to 500 lines at a time.

> WHY: A loan officer who collects fifty repayments in a village markets must be able to enter them in one go. Because each line stands alone, one typing error never loses the day's work.

## Moving loans between branches

Covered in Chapter 26: with head office authority, in the all-branches view, **Move to another branch**. The books settle through the inter-branch clearing account.

## Permissions for lending, at a glance

| Permission | Allows |
|---|---|
| Lending clients: create, edit, approve | Onboarding |
| Applications: create, edit, submit, approve | The application |
| Applications: *Reschedule loans and waive penalties* | Rescheduling, undo, waiving |
| Disbursements: post, reverse | Pay out, cancel |
| Repayments: create, reverse | Taking repayments, bulk sheets |
| Portfolio risk: view, create (notes), post, export | The risk screen; follow-ups; allowance, write-off, recovery, insurance |
| Lending limits: view, edit, approve | See, set limits; decide referrals and move loans |
| Borrower groups: view, create, edit, delete | Groups |

## A checklist for a head office credit manager

Daily:

- Look at **Waiting for head office** and decide.
- Open **Portfolio risk**: PAR 30 and 90 by branch.
- Go through the oldest loans behind with their officers.

Monthly:

- Check each branch against its limit (lent now against maximum).
- **Post the allowance.**
- Review rescheduled loans and the number of waivers.
- Review written-off loans and recoveries.
- Run the separation of duties report.

---pagebreak---

## Summary

- Limits are per branch; referral and head office approval handle exceptions.
- Every loan has an officer; PAR by branch, officer, product and group shows where the problem is.
- The allowance is set per branch by days-late groups; a rescheduled loan keeps a higher grade for a while.
- Groups can stop their members borrowing while one is late.
- Sheets let branches enter a day's collections in one go.
