# Demonstrating Akery Rental Management

Written for you, the person showing the system to a landlord, an estate agent or a property company. It is not for the customer. It gives you the video, a way to repeat the demonstration live in about ten minutes, what to say, and answers to the questions buyers ask.

## 1. What is in the kit

| What | Where |
|---|---|
| The rental demonstration video (about 7 minutes) | `Akery-Rental-Video.webm` on the Desktop, captions burnt in |
| The captions as subtitles | `Akery-Rental-Video.srt` (for YouTube or a video editor) |
| What to say, line by line | `Akery-Rental-Video-narration.txt` (read it aloud over the video if you want a voice) |
| A demonstration property company | made by `tools/demo/rental-seed.mjs`: "Msasa Property Management", with three people who will become tenants and nothing else |
| The script that records the video again | `tools/demo/record-rental-video.mjs` |
| This guide | `docs/RENTAL_DEMO.md` |

## 2. Who buys a rental system, and what they are afraid of

| Customer | What they worry about | What to show them |
|---|---|---|
| **Estate agent** managing flats for landlords | "Which money is mine and which is the landlord's?" and monthly statements that take a day to type | Owner Statements: fee kept, repairs deducted, amount to send, one click |
| **Landlord with 5 to 50 flats** | Tenants who are behind and nobody noticing; empty flats | Rent Roll, Arrears and Occupancy reports, the bell for leases about to end |
| **Property company** | Deposits, service charges, water bills, repairs, all on different sheets | One lease with deposit, extra charges, meter readings and repairs together |

The one sentence to say first: **"Every month this tells you who has paid, who has not, what you owe the landlord, and it makes the invoices for you."**

## 3. Setting up the demonstration

1. Start the system (backend, and the screens).
2. Make the demonstration company, once for each showing:

```
node tools/demo/rental-seed.mjs --api http://localhost:8195 --email owner@msasa-demo.example --password <choose one>
```

3. Sign in with that email and password. Choose the branch **Head Office** in the box at the top right (rentals are recorded in a branch; "All branches" is for looking only).
4. The company is empty on purpose. You create the property, the landlord and the lease in front of the customer: that is the demonstration.

To make the video again: `node tools/demo/record-rental-video.mjs --app http://localhost:4200 --api http://localhost:8195 --email ... --password ... --out C:\path\to\video`, from a folder where Playwright is installed. Use a freshly made company each time.

## 4. The demonstration, step by step

The video follows exactly this order. Each step has the words to say.

### Step 1. The property and its units (1 minute)

Menu **Rental Management > Properties & Units**. Add the property (code AVN, Avondale Flats), then two units: F1 at 400 and F2 at 350.

![The property and its units](images/demo/rental-units.png)

*Say:* "A property has units, the flats you let. Each has the rent you are asking. At any moment this list shows what is let and what is empty."

### Step 2. The landlord (1 minute)

**Owners > Add**: Mrs Grace Moyo, fee 10%. Then on the property choose her as the owner.

![The landlord is chosen on the property](images/demo/rental-owner.png)

*Say:* "If you manage flats for other people, you record the landlord and the percentage you keep. If you own the flats yourself, leave this out."

### Step 3. The lease, deposit and service charge (2 minutes)

**Leases > New lease**: unit F1, tenant Tendai Ncube, from 1 October for a year, 10% rise each year. Create it. Receive the deposit of 400 into the bank. Then **Add a charge**: service charge and refuse, 30. **Save charges**.

![The lease, with the deposit and the extra charge](images/demo/rental-lease.png)

*Say:* "The deposit is not your money. It is held as a liability until it is refunded or kept for damage, so your books do not overstate your profit. The service charge is added to every invoice from now on."

### Step 4. Rent invoices (1 minute)

**Rent Billing**: October, November and December are waiting. Tick all, create the invoices.

![Three months waiting to be billed: rent 400 plus charge 30](images/demo/rental-billing.png)

*Say:* "The system knows which months have started and have not been billed, so nobody is billed twice and no month is forgotten. Each invoice is rent plus the service charge: 430."

Then say that Tendai paid October and November at the bank (the video enters these receipts quietly, as you would from **Receipts**). **Rent Roll** shows 430 owing: December.

![Rent roll after two months are paid](images/demo/rental-rentroll.png)

### Step 5. The landlord's statement (2 minutes). This is the selling point.

**Owner Statements**: choose Mrs Moyo, from 1 October.

![The landlord's statement](images/demo/rental-statement.png)

*Say:* "Rent collected was 860, two months of 430. The agency keeps 10 percent, 86. After repairs charged to the owner, what is left to send her is 774. December is not in it, because Tendai has not paid it yet. You never pay a landlord money you have not received." Press **Record payout** and say: "That is kept as a record, and the same period cannot be paid out twice."

### Step 6. A repair (1 minute)

**Maintenance > Add**: flat F1, leaking tap, urgent, plumber Moyo Plumbing.

![A repair request](images/demo/rental-maintenance.png)

*Say:* "Every repair is logged with its priority, the plumber and the cost, and you choose who pays: the landlord, the tenant or you. If the tenant pays, one tick makes a draft invoice to the tenant. Urgent repairs stay on the bell at the top until they are done."

### Step 7. Water (1 minute)

**Meters**: a water meter on F1 at 2.50 a cubic metre. **Meter Readings**: 112 (it started at 100). **Bill unbilled readings**.

![The meter reading becomes an invoice](images/demo/rental-readings.png)

*Say:* "12 units at 2.50 is 30 dollars. The system finds who held the lease on the day of the reading and makes the invoice for them. If you have forty flats, this is forty invoices in one click."

### Step 8. Reports (1 minute)

**Rental Reports**: Occupancy, Arrears, Property performance.

![Arrears in bands of thirty days](images/demo/rental-arrears.png)

*Say:* "Occupancy shows which flats are empty and how much rent that costs you. Arrears shows who owes and for how long. Performance shows what each property billed, collected, and spent on repairs."

## 5. Accounting in plain words

| Word | What it means here |
|---|---|
| **Deposit** | The tenant's money that you hold. You owe it back. It is a liability, not income. |
| **Invoice** | The bill for one month's rent (and charges). |
| **Posting** | Making the invoice final so it counts in the books. |
| **Arrears** | Rent that was due and is not paid. |
| **Management fee** | The percentage of rent collected that the agency keeps. |
| **Collected** | Rent actually received, as opposed to invoiced. Statements use collected. |

## 6. Questions buyers ask

**Does it work in US dollars and Zimbabwe dollars?** Yes. A unit has its own currency, so one landlord can have flats in both. Statements are shown for each currency separately.

**Does the tenant get an invoice with VAT?** Yes: choose a tax code on the lease. The landlord's statement leaves VAT out, because it is not the landlord's money or yours.

**Can the rent go up each year?** Yes, by a percentage on the anniversary of the lease, automatically.

**What if a lease is extended?** Open the lease and choose Extend lease: a new end date and, if wanted, a new rent.

**What happens when a tenant leaves?** End the lease. The deposit can be refunded, or part kept for damage; the unit becomes vacant again.

**Can the landlord see their own statement?** The agency prints it or saves it as PDF and sends it. A landlord portal is not part of the system yet.

**Can it send the invoices to the tenant?** Yes, by email, from the invoice, like any invoice in the system.

**What does the tenant pay with?** Receipts record cash, bank transfer, EcoCash and any method you set up. They settle the rent invoice and the arrears update.

**How many flats can it handle?** Hundreds. Billing is per month, and meter readings are billed in one click.

## 7. What to offer, and what not to promise

- Offer: properties, units, leases, deposits, extra charges, rent billing, owner statements, repairs, meters and utilities, and the reports.
- Do not promise yet: a landlord or tenant portal, automatic sending of statements, part-month rent when a lease starts mid-month (a one-off invoice does it), or a bank feed.
- Everything shown is also in the user guide: section 29, *Rentals*, including *Running rentals for landlords and larger portfolios*.
