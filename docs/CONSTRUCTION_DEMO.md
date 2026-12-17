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
2. **A tender:** *New project or tender*, then two or three lines on **Bill of quantities** with price and cost, then **Print quotation**. *Say:* "Your cost never prints."
3. **Winning it:** change the stage from *Tender* to *On site*.
4. **Programme:** the bars, today's line, what is overdue.
5. **Timesheets:** type a few days, **Approve and charge to the job**, then **Record wages paid**.
6. **Materials and plant:** send cement from stock; charge a mixer by the day.
7. **Subcontractors:** **Certify work**. Then open Purchases and show the draft bill. Post it and show the job cost move.
8. **Variations and claims:** approve the variation (contract, budget and end date move), then **Claim for work done**. Show the draft invoice under Sales.
9. **Site diary** and **Drawings and files**.
10. **Overview:** budget against actual for materials, labour, plant and subcontract. This is what wins the sale.
11. **Construction Lists** and **Site Workers:** their own types of project, trades and rates.

## 4. Before the client goes live

- Customers, suppliers and subcontractors (subcontractors are suppliers).
- Products with stock on hand, if materials go out from a store.
- Workers with hourly and overtime rates.
- For each running job: the bill of quantities with cost rates, and progress to date.
- **Jobs already running:** on *Variations and claims*, enter **claimed before** and **retention still held** before the first claim, then set the progress on the bill of quantities. Nothing is posted by this; their accountant enters what is owed (including retention) in the opening balances.
- Tax codes, if claims carry VAT.

## 5. Questions buyers ask, answered honestly

**"Where does the cost figure come from?"** From the books: approved timesheets, issues to site, posted supplier bills with the job's cost centre. A draft bill does not count until posted.
**"Does it do payroll?"** Site wages are calculated from hours and rates. PAYE and NSSA on them are not calculated here; use the payroll module for staff on the payroll.
**"Can it import our bill of quantities from Excel?"** Not yet; lines are typed in.
**"Is there a full Gantt with dependencies?"** No. It is a bar programme with progress and overdue marks, not a critical path tool.
**"Can the foreman use it on a phone?"** The screens work in a phone browser with a connection. There is no offline app.
**"Plant and vehicle maintenance?"** Plant is charged to jobs here; servicing and fuel are in the fleet module.
