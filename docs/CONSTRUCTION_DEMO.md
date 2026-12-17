# Demonstrating Akery Construction

Written for you, the person showing the system to a builder or contractor. It is not for the customer.

## 1. What is in the kit

| What | Where |
|---|---|
| The video (about 6 minutes) | `Akery-Construction-Video.webm` in `Desktop\Akery Demo Kit\Videos` |
| Subtitles and narration | in `Desktop\Akery Demo Kit\Subtitles and narration` |
| A demonstration builder | `node tools/demo/construction-seed.mjs` |
| Record the video again (freshly seeded) | `node tools/demo/record-construction-video.mjs --email ... --password ...` |

## 2. Set the company up

When the organisation signs up (or when you change its modules), choose **Construction**. It brings the construction screens, products and stock, customers, suppliers and billing, with the accounting behind them.

Choose a **branch** at the top before approving, issuing or claiming. "All branches" is for looking only.

## 3. The live demonstration (about 25 minutes)

Ask first: *how many jobs are running, how do you know today which one is losing money, and how long does a progress claim take you?*

1. **Projects:** every job with progress, spend against budget and what has been certified. Point at the red one. Filter by stage and type.
2. **A tender:** *New project or tender*, then two or three lines on **Bill of quantities** with price and cost, or **Import from Excel** (the **Excel template** button gives the headings), then **Print quotation**. *Say:* "Your cost never prints."
3. **Winning it:** change the stage from *Tender* to *On site*.
4. **Programme:** the bars, today's line, the links between stages and **critical**. **Change** one stage's end date and show what follows move.
5. **Timesheets:** type a few days, **Approve and charge to the job**. Show NSSA, PAYE and the amount to pay, **Record wages paid**, then the month's returns and **Download Excel**.
6. **Materials and plant:** send cement from stock; charge a mixer by the day.
7. **Subcontractors:** **Certify work**. The job cost moves at once. Then open Purchases and show the draft bill to post.
8. **Variations and claims:** approve the variation (contract, budget and end date move), then **Claim for work done**. Show the draft invoice under Sales.
9. **Site diary** and **Drawings and files**.
10. **Overview:** budget against actual for materials, labour, plant and subcontract. This is what wins the sale.
11. **Construction Lists** and **Site Workers:** their own types of project, trades and rates.

## 4. Before the client goes live

- Customers, suppliers and subcontractors (subcontractors are suppliers).
- Products with stock on hand, if materials go out from a store.
- Workers with hourly and overtime rates and NSSA numbers. Untick **Employee: deduct PAYE and NSSA** for casual workers only if their accountant agrees.
- The tax table under **Payroll > Tax Tables**, **checked against the current ZIMRA and NSSA figures** and confirmed. Employees cannot be paid until it is.
- For each running job: the bill of quantities with cost rates, and progress to date.
- **Jobs already running:** on *Variations and claims*, enter **claimed before** and **retention still held** before the first claim, then set the progress on the bill of quantities. Nothing is posted by this; their accountant enters what is owed (including retention) in the opening balances.
- Tax codes, if claims carry VAT.

## 5. Questions buyers ask, answered honestly

**"Where does the cost figure come from?"** From the books: approved timesheets, issues to site, certified subcontract work and posted supplier bills with the job's cost centre. A draft materials bill does not count until posted.
**"Does it do payroll?"** Site wages come from hours and rates, with PAYE, AIDS levy, NSSA and the training levy from the confirmed tax table, worked on the month so far. Tax credits and benefits are not applied to site wages: anyone who has them belongs on the monthly payroll, and nobody should be paid through both.
**"Can it import our bill of quantities from Excel?"** Yes, the first sheet of an .xlsx file with Description, Quantity and Your price columns. A line with only a description becomes a section heading.
**"Is there a full Gantt with dependencies?"** Stages can wait for others, move later by themselves and show the critical chain. It works in whole calendar days, with no lag times, holidays or resource levelling: it is not a replacement for MS Project on a large contract.
**"Can the foreman use it on a phone?"** The screens work in a phone browser with a connection. There is no offline app.
**"Plant and vehicle maintenance?"** Plant is charged to jobs here; servicing and fuel are in the fleet module.
