# Demonstrating Akery Farming

Written for you, the person showing the system to a farmer or an agribusiness. It is not for the customer.

## 1. What is in the kit

| What | Where |
|---|---|
| The video (about 5 minutes) | `Akery-Farming-Video.webm` in `Desktop\Akery Demo Kit\Videos` |
| Subtitles and narration | in `Desktop\Akery Demo Kit\Subtitles and narration` |
| A demonstration farm | `node tools/demo/farm-seed.mjs` |
| Record the video again (freshly seeded) | `node tools/demo/record-farm-video.mjs --email ... --password ...` |

## 2. Set the company up

When the organisation signs up (or when you change its modules), choose **Farming**. It brings the farming screens, products and stock, customers, suppliers and billing, with the accounting behind them.

Choose a **branch** at the top before recording a cost, a harvest or a sale. "All branches" is for looking only.

## 3. The live demonstration (about 20 minutes)

Ask first: *which crops and how many hectares, what did the last crop cost you per hectare, and how do you keep track of sprays and vaccinations?*

1. **Crops and costs:** the season's crops with spend against budget and cost per hectare. Point at the amber badge (a spray waiting period is running) and at *Planned work* with something late.
2. **New crop:** choose the crop (type a few letters in the list), the field, the hectares, the expected yield and price, and the three budgets. Show **Start from an earlier crop**: the budget and the plan carry over.
   **Planned work:** plan a top dressing, mark one done.
3. **Work and costs:** record a spray from stock with waiting days, then labour paid from the bank. Show that the cost lands on the crop.
4. **Print spray and chemical record:** *Say:* "This is what a buyer or inspector asks for."
   **Harvests:** try to record a harvest inside the waiting period. Show the warning and confirm. *Say:* "The grain is now in stock." Then **Sell from stock** against the crop.
5. **Overview:** yield per hectare, cost per tonne, sales and margin so far.
   **Farm Labour:** add a day, **Approve and charge to the crops**, then **Record wages paid**. **Farm Reports:** the season by crop and the Excel download.
6. **Livestock:** the herd by kind and what is due in 30 days. Open a flock: losses, weight gain and laying rate are worked out. Vaccinate from stock, then **Make the invoice** for some of them. Open a cow with a calf to show the family link.
7. **Fields, Rainfall and Farm Lists:** their own land, rain by day, and their own crops, grades and kinds of livestock.

## 4. Before the client goes live

- Their fields with hectares and how the land is held.
- Products with stock on hand: seed, fertiliser, chemicals, drugs, feed and the produce they sell.
- Each crop of the season with its budget, and what has been spent so far (record the work with the real dates).
- Their animals: one by one with tags, or as groups with a count.
- Their casual workers with day and piece rates, NSSA numbers, and whether each is an employee.
- The tax table under **Payroll > Tax Tables**, checked and confirmed, before employees can be paid.
- Tax codes if invoices carry VAT.

## 5. Questions buyers ask, answered honestly

**"Where does the cost per hectare come from?"** From the books: stock used on the crop, labour and other costs paid for it, and supplier bills where the crop is chosen as the cost centre.
**"How is the harvest valued?"** At the value per unit you give on the day, usually the market price. It is shown as the value of the crop and goes into stock at that value. Selling it later takes it out of stock at that value. This follows the idea of valuing crops at harvest; their accountant should confirm it suits them.
**"Are growing crops and animals valued in the accounts?"** No. Only costs, harvests and sales are posted. Buying animals, or losing them to death, is recorded in the register but is not posted: record a purchase as a supplier bill.
**"Do you do contract farming, out-growers or tobacco floor sales?"** Not as separate screens. A grower's crop is a crop; floor sales are an invoice.
**"Can it show yield by field or variety?"** Each crop shows its field, variety, yield and cost per hectare, and you can filter by season. There are no charts across seasons, no field map and no satellite view.
**"Does it know the right spray or dose?"** No. It records what was applied and enforces the waiting period you enter from the label.
**"Does it work out PAYE and NSSA on farm wages?"** Yes, for workers marked as employees: NSSA, PAYE and the AIDS levy come from the confirmed payroll tax table and are worked on the month's pay so far, with the employer's share charged to the crops and the month's figures downloadable for the returns. Tax credits and benefits are not applied, so anyone who has them belongs on the monthly payroll. The suggested rates in the tax table must be checked against current ZIMRA and NSSA figures.
**"Is there a tobacco floor, contract farming or input-loan module?"** No. A contract grower's crop is a crop, and floor sales are an invoice. Input loans from a contractor are a supplier bill.
**"Can the foreman use it on a phone?"** The screens work in a phone browser with a connection. There is no offline app.
