# Production module: plan for any sector

Goal: one production engine that a bakery, an abattoir, a quarry or a mine can each set up themselves, without code changes. The end user describes their process; the system handles stock, cost and accounting.

## What every sector shares

Whatever is produced, the same few things happen: materials (or none) go in, work happens on machines or lines for some hours, one or more products come out, some of it is lost, and the cost of everything has to land on what came out.

| Sector | Pattern | Inputs | Outputs |
|---|---|---|---|
| Bakery, furniture, bottling | **Assembly**: many inputs, one product | flour, yeast, packaging | loaves |
| Meat processing, milling, timber | **Breakdown**: one input, many products | one carcass, a tonne of grain | cuts, offal, bones; flour, bran |
| Mining, quarrying, farming | **Extraction / continuous**: little or no bought input, output measured by weight and grade | fuel, explosives, labour, hours | ore, concentrate, waste rock |

One engine with three switches covers all of them: *inputs required?*, *one output or many?*, *produced per order or per shift?*

## Principles

1. **Configure, don't customise.** Terms (order, batch, shift), stages, extra fields, costing method and tolerances are settings per company, not code.
2. **Cost follows the accounts that exist.** Work in progress, finished goods, absorbed overheads, variances and scrap each post to a clear account, and a period end can be checked against the ledger.
3. **Every phase ships whole**: screens, tests, guide and an accountant-checkable report. No half features.
4. **Prove one sector at a time with a real customer** before generalising further.

## Phases

| # | What | Why it matters | Status |
|---|---|---|---|
| 0 | Assembly orders: recipes, work in progress, completion, scheduling | basic manufacturing | done |
| 1 | **Costing**: work centre hourly rate, waste allowance, actual quantity made, job card, production report | cost per unit is right even when output falls short | done |
| 2 | **Multiple outputs**: main product, co-products and by-products; joint cost shared by quantity or by sales value; by-products lower the cost; actual quantities per output. Losses are the gap between input and output, with a waste allowance for normal loss | meat, milling, timber | done |
| 3 | **Batches and traceability**: batch numbers, expiry, oldest-expiry-first, trace from supplier or production to customer | food, pharmaceuticals | done |
| 4 | **Extra fields**: user-defined fields (grade, moisture, assay, carcass weight) on production orders, log entries and batches. Ordered stages with their own machine and hours are not built: they need the schedule to plan each stage separately | mining grades, any sector | fields done, stages later |
| 5 | **Production log**: daily or per-shift output and machine hours without an order, optional inputs, output costed at a rate, cost per unit against the real cost of the period | mining, quarry, farm | done |
| 6 | **Standards and variances**: standard cost per recipe, price, usage and efficiency variances, quality checks | control and improvement | |
| 7 | **Sector starter packs**: ready-made setups (bakery, meat, mining, general) loaded in one click; dashboards | selling it to a new sector in an afternoon | |
| 8 | **Shop-floor entry**: tablet-friendly screens, barcode and scale input | where the work actually happens | |

## Data model (target)

- `production_process` (company, name, type ASSEMBLY / BREAKDOWN / CONTINUOUS, costing basis, tolerance %)
- `process_input` (process, product, quantity, waste %) and `process_output` (process, product, role MAIN / CO / BY / WASTE, expected yield %, cost share rule)
- `process_stage` (process, sequence, work centre, hours)
- `production_run` (an order or a shift: process, quantity, dates, status, branch) with `run_input` and `run_output` holding the actual quantities and costs
- `production_batch` (output line, batch number, expiry, attributes) and `field_definition` / `field_value` for user-defined fields
- Today's `mfg_bom`, `mfg_bom_line`, `mfg_order` become the ASSEMBLY case of this model, migrated rather than replaced.

## Accounting (all phases)

- Issue materials: debit work in progress, credit inventory.
- Add conversion: hours at the work centre's rate, credited to overheads absorbed.
- Finish: debit inventory for each output at its share of the cost; by-products may instead reduce cost, and waste goes to a loss account.
- Variances (phase 6): difference between standard and actual, in separate accounts, so the owner sees efficiency problems rather than a blended cost.

## Risks

- Joint-cost allocation is a policy choice that changes profit by product; the setting must be explicit and explained.
- Mining grades and stockpile accounting are specialised; get a mining accountant to review before selling to that sector.
- Batches add real data-entry work; make them optional per product.

## Where we are

A setup guide for mines is in [PRODUCTION_SETUP_MINE.md](PRODUCTION_SETUP_MINE.md). Phases 0 to 5 are built and tested, except stages (see phase 4): costing, multiple outputs, batches with traceability, your own fields, and a production log with cost per unit. That covers bakeries, meat processors, mills, dairies, and the basics of quarries, mines and farms. Standards and variances (phase 6), starter packs (7) and shop-floor entry (8) remain.
