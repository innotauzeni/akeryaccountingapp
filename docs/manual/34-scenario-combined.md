# Scenario C: accounting with loans and production together

**The client.** *Mazowe Agro-Processing (Pvt) Ltd* buys groundnuts and sunflower seed from about 800 smallholder farmers, presses oil and makes peanut butter and cake, and sells to wholesalers. To keep farmers supplying, it **lends them inputs money** (seed, fertiliser, small cash loans) at the start of the season and recovers it as **deliveries of crop** and cash after harvest. It has a factory and two collection depots (Mazowe, Bindura), books in USD, is VAT registered and has a fiscal device. The owner wants to know what each product costs, who owes the company for loans, how much of the loan book is at risk, and to control what the depots may lend.

**This is the scenario in the question "an accounting system with loans and production": two specialist modules on one accounting core.**

## The picture

FLOW: Season starts -> Lend to farmers (loan management) -> Farmers deliver crop (purchases) -> Crop is pressed (production) -> Sold to wholesalers (sales) -> Cash comes in -> Farmers' loans are recovered

| Part of the business | System module |
|---|---|
| Lending inputs and cash to farmers | Loan management |
| Buying crop from farmers | Purchases, stock with batches |
| Pressing oil, making butter and cake | Manufacturing |
| Selling | Sales, fiscalisation |
| Paying farmers | Payments, or **netting** (below) |
| Wages | Payroll |
| The books | Accounting |

## Where the two meet

Two decisions make the combined set-up work.

### 1. Farmers are both clients and suppliers

A farmer is a **supplier** of crop and a **loan client**. They are two separate records (Chapter 25 says loan clients are not trade customers; the same is true of suppliers). Keep a note on both records, with the farmer's national ID, so staff can cross-refer.

### 2. How a loan is recovered from deliveries

When a farmer delivers crop worth 600 and owes 400 on a loan, the company pays 200 in cash and treats 400 as the loan repaid. In the system:

1. Enter the crop as a purchase (receipt and bill) in the normal way: the supplier balance rises by 600.
2. Pay the supplier **200** in cash with a normal payment.
3. For the other 400, record the supplier payment as a **payment against the supplier bill** from the account *Clearing – farmer loans*, and a **loan repayment of 400** from the same clearing account, in the same step by the same clerk.

> WHY: Two documents (a supplier payment and a loan repayment), both using one clearing account that is nil when both are done, is how real set-offs are recorded without a special feature. The two records, supplier and loan, each show the settlement. A balance left in the clearing account means one was done and the other not.

> NOTE: This is a set-up using existing documents, not a dedicated netting screen. Agree the procedure with the accountant and put it in the staff instructions. The clearing account is a normal bank-type account you register for this purpose.

## Day 1: decide

| Decision | Answer |
|---|---|
| Base currency | USD |
| Companies and branches | One company; branches *Factory* (FAC), *Mazowe depot* (MAZ), *Bindura depot* (BIN) |
| Loan products | *Input loan* (seed and fertiliser, in cash value): 4–15% for the season, repayable in one or two instalments after harvest; *Cash loan*: 120 days |
| Limits | Depots may lend up to 300 to one farmer, 40,000 in all; head office above; a farmer may owe 1,000 and have 2 loans |
| Groups | Farmers' clubs, so a club with a late member cannot take new loans |
| Allowance percentages | 2%, 8%, 30%, 60%, 100%; rescheduled loans graded 31 days late for 180 days (a season) |
| Production | Oil pressing (groundnut oil and cake, co-products) and peanut butter |
| Batches | Yes, for finished goods and for crop |
| Insurance | Crop and life insurance: 1.5% on loans over 100 |

## Day 2–3: the foundations

Organisation, company, three branches, periods, tax codes, numbering, chart (add: *Clearing – farmer loans*, *Crop stock*, *Oil and cake stock*), posting accounts, bank and cash accounts for each depot (with a till each), **cost centres** Factory, Depot lending, Depot buying.

Roles: *Depot officer* (loan clients, applications, repayments, receive crop, payments to farmers *prepared* not approved), *Depot manager* (approve), *Credit head office* (limits, referral, allowance, write-off), *Production supervisor*, *Store keeper*, *Accountant*, *Director*. Approvals as decided; run **separation of duties** and make sure a depot officer cannot both capture and approve a loan, nor both receive crop and pay for it.

## Day 3–4: master data

- **Suppliers**: the farmers who deliver. **Import** them from a spreadsheet, with the national ID as a reference.
- **Loan clients**: the same farmers, onboarded with ID, KYC photo, guarantor and collateral (usually none or a group guarantee). The depot officers capture them.
- **Borrower groups**: the farmers' clubs; put each farmer in his club.
- **Products**: *Groundnuts (raw)*, *Sunflower seed (raw)* with batches; *Groundnut oil (litre)*, *Groundnut cake (kg)*, *Peanut butter 400 g (each)* with batches.

## Day 4: the lending set-up

1. **Loan products** and the **calendar** (Chapter 25), **limits** and **policy fields** (Chapter 27), **group rule**.
2. **Insurance**: the product's insurance percentage; the insurer's remittance routine.
3. **Opening**: each farmer's outstanding input loan, loaded as an application of the balance at the cut-over date.

## Day 4–5: the production set-up

1. **Work centres**: *Press* (8 hours, cost per hour 22), *Roaster* (6 hours, 14), *Packing* (8 hours, 7).
2. **Recipes**:
   - *Press groundnuts, 1,000 kg*: raw groundnuts 1,000 kg (2% waste), Press 10 hours. **Co-products**: oil 350 litres and cake 600 kg, with cost shared by selling price × quantity; **by-product** shells valued at a fixed price.
   - *Peanut butter, 200 kg*: groundnuts 210 kg, salt 2 kg, jars; Roaster 4 hours, Packing 3 hours.
3. **Production fields**: moisture % on crop batches; *Aflatoxin test ref* on batches.

## Day 6: opening balances and checks

Customers, suppliers' balances, **opening stock** (crop, oil, cake), loans, bank, assets, opening journal. Compare the trial balance. Run **user acceptance** for lending and production.

## Test the connection

Do a complete test cycle:

1. **Lend**: a farmer's input loan of 300 at the Mazowe depot: apply, approve, disburse. (A loan of 500 is refused by the depot's limit: refer it, approve at head office, disburse.)
2. **Buy crop**: receive 800 kg of groundnuts from the same farmer, bill it (value 600).
3. **Recover**: pay the farmer 300 in cash, and repay the loan 300 through the clearing account. Check the clearing account is nil, the supplier balance is nil and the loan is closed.
4. **Press**: a production order for the groundnuts; complete it; check oil and cake in stock with their share of the cost, and the batch trace back to the farmer's delivery.
5. **Sell** oil to a wholesaler, fiscalise the invoice, record the receipt.
6. **Risk**: open **Portfolio risk**; look at PAR by depot and by group. Make one loan late (back-dated) and see the effect on the allowance; **post the allowance**.

## The season

| When | Lending | Production | Accounting |
|---|---|---|---|
| Planting (Oct–Dec) | Many loans disbursed; depots watch their limits; head office decides referrals | Factory idle: maintenance | Loan portfolio rises; bank falls |
| Growing (Jan–Mar) | Arrears are normal; officers visit; follow-up notes | | **Allowance** reviewed monthly |
| Harvest (Apr–Jul) | Farmers deliver; loans recovered through the clearing account | Raw crop bought and stored in batches | Stock rises; payables rise and fall |
| Processing (Jun–Oct) | Reschedule hardship cases (graded risky 180 days) | Presses and roasters busy | Cost per unit watched against standard |
| Sales (all year) | | | Invoices, receipts, VAT |

## Month end for this client

1. Capture all crop receipts, bills, payments and loan repayments for the month.
2. **Clearing – farmer loans** account must be nil. If it is not, one half of a set-off is missing.
3. Bank and cash reconciliations at each depot.
4. Loan side (Chapter 32): refresh the snapshot, **post the allowance**, decide write-offs, remit insurance premiums.
5. Production side (Chapter 33): the production report, cost against standard, the *Work in progress* account nil unless orders are running, material planning for the next fortnight.
6. Stock counts of crop and finished goods; post differences.
7. Payroll, depreciation, VAT.
8. Close the period.

## What this client gets

- The farmer's loan and delivery in one picture: ask "what does Mr X owe, and what has he delivered?" from two screens that agree.
- A loan book controlled by depot limits, with exceptions going to head office.
- A cost per unit for oil, cake and butter, and a traceable batch from field to wholesaler.
- One set of books for all of it, so profit is the true result of lending, buying, pressing and selling together.

---pagebreak---

## Variations

| If the client is… | Change |
|---|---|
| A mine that lends to contractors | Production log instead of orders; loans to contractors repaid by deliveries of ore |
| A school-fees lender | Loan product with insurance; groups are classes; no production |
| A retailer with a loyalty-credit scheme | Lending for small loans; sales and POS for retail |
| A cooperative | Groups with the guarantee rule; members' deliveries and loans as above |
