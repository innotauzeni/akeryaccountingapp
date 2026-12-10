# Production: recipes, orders and costing

The production module turns materials into finished goods and works out what each unit cost. It suits food and drink producers, butcheries and meat processors, bakeries, millers, timber and similar processors, and, with the production log (Chapter 29), mines, quarries, farms and plants.

FLOW: Materials in stock -> Production order -> Start (materials to work in progress) -> Complete (goods to stock, labour and overheads added) -> Cost per unit

> WHY: A business that makes things must know what each unit costs, or it cannot price, cannot value its stock, and cannot tell whether a product makes money. This module gives a cost per unit from the real consumption of materials and the real time and overheads, in the same books as everything else.

## What you need first

1. **Products** for the materials and for the finished goods, each with **Track stock** switched on (Chapter 12).
2. **Opening stock** of materials (Chapter 13) and purchases recorded the usual way (Chapter 16).
3. **Posting accounts** for *Work in progress* and *Labour and overheads put into production* (Chapter 9). By default the second is general expenses; many clients make a separate account so the absorbed amount is visible.

## Work centres

**Manufacturing → Schedule → New machine or work centre.** A work centre is a machine, bench, line or work area with the **hours a day** it runs and whether it works weekends. Give it a **cost per hour**: the rate of labour and overheads for an hour of that centre. A change applies to orders completed from then on.

![The production schedule, with work centres](images/s120-schedule.png)

> WHY: Materials are easy to cost: they have a price. Labour and overheads are not. A cost per hour of the work centre (wages of the people on it, electricity, depreciation of the machine) is the usual way to spread them over what is made.

## Bills of materials (recipes)

**Manufacturing → Bills of Materials → New.** A bill of materials (BOM) says what goes into how many of a product.

![Bills of materials](images/s118-boms.png)

| Field | Meaning |
|---|---|
| Name | The recipe, for example *Standard loaf* |
| **Makes** | The product made, and how many the recipe makes (for example 10) |
| **Materials** | Each material and the quantity for the recipe |
| **% waste** | A percentage added on top of the recipe quantity: with 10% on flour, a recipe that lists 5 kg uses 5.5 kg |
| Work centre and hours | Where it is made and how long it takes |
| **Keeps (days)** | Shelf life, for products with batches |
| **Standard cost per unit** | What one unit should cost (Chapter 29) |
| **Share the cost** | By quantity, or by selling price × quantity (for several products) |

### Several products from one recipe

A recipe can make more than one product. Set **Makes** to the main product, list the inputs, then click **+ Another product made** for each extra output and choose its kind:

- **Co-product**: a product that shares the cost (steak and mince from a carcass; flour and semolina from wheat).
- **By-product**: a minor product with a fixed **value each** (bones, bran). Its value is taken off the total cost first, so it lowers the cost of the other products.

**Share the cost between products** says how the remaining (joint) cost is divided: **By quantity** or **By selling price × quantity**. By quantity suits products that sell for similar prices per kilogram; by selling price means a dearer cut carries more of the cost. If none has a selling price it falls back to quantity.

> WARNING: This choice changes the profit shown for each product. Agree it with the accountant.

**Worked example.** 100 kg of carcass at 5 = 500, plus 50 other costs = 550. Bones: 10 kg at 0.50 = 5, so the joint cost is 545. Steak 40 kg at 10 = 400 and mince 35 kg at 6 = 210. Steak carries 545 × 400 / 610 = 357.38; mince 187.62; bones 5.00. Together, the full 550.

## Production orders

**Manufacturing → Production Orders → New order.** Choose the recipe, the quantity and the date. Shortages of materials show in red.

![Production orders](images/s119-production-orders.png)

- An order is **Planned** until started. A planned order posts nothing. Each new order takes the first free hours at its work centre; change the date to move it.
- **Start** moves the materials out of stock into **work in progress** at their average cost.
- **Complete** brings the finished goods into stock.
- **Undo** reverses a started or completed order while the goods are still in stock.
- **Cancel** removes a planned order.

| Step | Debit | Credit |
|---|---|---|
| Start | Work in progress | Stock (materials, at average cost) |
| Complete | Stock (finished goods), at cost | Work in progress; Labour and overheads put into production |

### Completing an order

Click **Complete**. Enter the **quantity actually made** (it starts at the plan) and any **other costs**. The system adds **labour and overheads** itself: the order's hours at the work centre's rate. The whole cost (materials, labour, other) is spread over the quantity made, so a short batch costs more per unit.

For a recipe with several products, you are asked for the quantity of **each** product actually made. Every product goes into stock at its share of the cost. **Undo** takes all of them out of stock again.

### Job card

The **Job card** button on an order opens a printable sheet: what to make, the work centre and dates, each material with the quantity needed (including waste), what is in stock, and spaces for the quantity made, rejects and a signature. Give it to the supervisor.

## The schedule

**Manufacturing → Schedule** shows how full each day is at each work centre. Add machines or benches with their hours a day, then give a recipe a work centre and the hours it takes. A grid shows capacity used.

## The production report

**Manufacturing → Production Report** lists orders finished in the period with planned and made quantity, output percentage, materials, labour, other costs, total and cost each, plus orders started but not finished. For recipes with several outputs, a section shows each order's outputs with quantity, cost and cost each. Excel (with formulas) and PDF.

![The production report](images/s121-production-report.png)

> TIP: Look at "output percentage" first. A recipe that regularly makes 90% of the plan means either the waste allowance is too low or something is going wrong in the process.

## Losses and waste

Losses are not recorded as a separate output: they are the gap between what went in and what came out. Use the **waste allowance** for normal losses, so the cost per unit is right. Abnormal losses (a spoiled batch) show up as a short quantity made, and therefore a higher cost per unit, which is a signal to investigate.

## A food-producer example

A bakery makes bread. Materials: flour, yeast, salt. Finished good: loaf.

1. **Products**: Flour (kg), Yeast (kg), Loaf (each, selling price 1.00), all tracked; Loaf with batches and 3 days' shelf life.
2. **Work centre**: Oven, 8 hours a day, cost per hour 5.00.
3. **Recipe** *Standard loaf*: makes 10; flour 5 kg (10% waste), yeast 1 kg; work centre Oven, 2 hours.
4. **Order** for 20 loaves: planned for tomorrow. Material needs: flour 11 kg, yeast 2 kg.
5. **Start** and **Complete** with 18 made and 1.00 other costs. Materials at average cost 30 (11 kg flour at 2 and 2 kg yeast at 4), labour 4 hours at 5 = 20, other 1: total 51, so each loaf costs 2.83.
6. Sell the bread through invoices or the point of sale; each sale takes the loaf out of stock at 2.83 and posts the cost of sale.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Cannot start: not enough material | Stock below the need | Buy or adjust |
| Cost per unit very high | Quantity made far below the plan, or too many hours | Check the order's quantity made; the work centre's hours |
| Goods will not undo | The finished goods have been sold | Use a stock adjustment |
| Material appears in red on the order | Short of stock | See Material planning (Chapter 29) |

---pagebreak---

## Summary

- Recipes say what goes into what; work centres say where and at what hourly cost.
- Start takes materials into work in progress; complete brings goods into stock at the full cost.
- Several outputs share the cost by quantity or by selling price, with by-products valued first.
