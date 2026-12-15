# Demonstrating Akery Logistics and Fleet

Written for you, the person showing the system to a haulage company, a distributor with its own trucks, or a courier. It is not for the customer. It gives you the video, a way to repeat the demonstration live in about fifteen minutes, what to say at each step, and the answers to the questions buyers ask.

## 1. What is in the kit

| What | Where |
|---|---|
| The logistics demonstration video (about 10 minutes) | `Akery-Logistics-Video.webm` on the Desktop, captions burnt in |
| The captions as subtitles | `Akery-Logistics-Video.srt` (for YouTube or a video editor) |
| What to say, line by line | `Akery-Logistics-Video-narration.txt` (read it aloud over the video if you want a voice) |
| A demonstration freight company | made by `tools/demo/logistics-seed.mjs`: "Zambezi Freight", with three customers, a hired-in haulier, three drivers, three vehicles with maintenance plans, papers and a little fuel history |
| The script that records the video again | `tools/demo/record-logistics-video.mjs` |
| This guide | `docs/LOGISTICS_DEMO.md` |

## 2. Who buys it, and what they are afraid of

| Customer | What they worry about | What to show |
|---|---|---|
| **Haulage company** | Trucks out with no record, drivers' cash advances never reconciled, jobs never invoiced | Trips, trip settlement, "delivered but not invoiced" on the overview |
| **Distributor with its own fleet** | Vehicles breaking down or papers expiring, fuel disappearing | Fleet overview alerts, maintenance plan, fuel use alerts |
| **Courier or freight forwarder** | Customers phoning to ask where the goods are; cross-border papers; work given to other hauliers | Tracking link, cross-border job, hired-in carrier with margin |

The sentence to say first: **"Every morning this tells you what is on the road, what is late, what needs servicing, and what has been delivered but not yet invoiced."**

## 3. Setting up the demonstration

1. Start the system (backend and screens).
2. Make the demonstration company, once for each showing:

```
node tools/demo/logistics-seed.mjs --api http://localhost:8195 --email manager@zambezi-demo.example --password <choose one>
```

3. Sign in and choose the branch **Head Office** in the box at the top right (jobs are recorded in a branch).
4. The company has its fleet but **no jobs, no rate cards and no trips**: you create them in front of the customer.

To record the video again: `node tools/demo/record-logistics-video.mjs --app http://localhost:4200 --api http://localhost:8195 --email ... --password ... --out C:\path\to\video`, from a folder where Playwright is installed, on a freshly made company.

## 4. The demonstration, step by step

### Step 1. The fleet at a glance (1 minute)

Menu **Fleet > Fleet Overview**.

![The fleet overview shows what needs attention](images/demo/logistics-fleet.png)

*Say:* "Logistics runs on the fleet, so I start here. It already tells me what needs attention: the insurance on truck T01 runs out in ten days, a driver's licence expires soon, and T01 is almost due for a service. Nobody has to remember. The system works out what is due from the odometer and the dates."

### Step 2. Your own lists (1 minute)

**Logistics > Logistics Lists > Add**: list *Cargo types*, name *Building materials*.

![A new cargo type is added by the company](images/demo/logistics-lists.png)

*Say:* "Every drop-down box in the system comes from a list your company keeps. Nothing is fixed in the program: cargo types, service levels, extra charges, expense types, border posts. You add what your business needs, and it is offered at once."

### Step 3. A rate card (1 minute)

**Rate Cards > Add**: Harare to Bulawayo, 300 a trip, minimum 250, 440 km.

![A rate card](images/demo/logistics-rate.png)

*Say:* "A rate card is your price list. It can charge per trip, per kilometre, per tonne or per kilogram, with a minimum. Sales staff quote from it, so the same load is priced the same way by everyone."

### Step 4. Booking a job (2 minutes)

**Transport Jobs > New job**: Hardware World, cement and paint, building materials on pallets, 600 kg, 12 packages, Harare to Bulawayo, who receives it. Choose the rate card and press **Price it from the rate card**. Book. Then **Add a stop**: a drop in Gweru.

![A job priced from the rate card](images/demo/logistics-job.png)

*Say:* "The price came from the rate card. The job has a number and a tracking code the customer can use. A load that collects or drops in several places gets a stop for each, and the job cannot be closed until every stop is done or skipped."

### Step 5. A cross-border job (1 minute)

A second job for Farm Fresh Produce: fresh vegetables, perishable, express, tick **Crosses a border**, border post Beitbridge, customs reference.

*Say:* "Cross-border work needs the border post and the customs reference, and they print on the waybill."

### Step 6. Giving a job to another carrier (1 minute)

A third job, Dube Mining Supplies. **Give to another carrier**: Kalahari Haulage, their truck, what they charge: 280.

*Say:* "When your trucks are busy you hire another haulier. The job is followed like your own, and you can see your margin: you charge 400, they charge you 280, so 120 is yours."

### Step 7. A trip (2 minutes)

**Trips > New trip**: truck T01, driver Tapiwa, an advance of 100, and the two jobs. **Start the trip**.

![A trip with two jobs](images/demo/logistics-trip.png)

*Say:* "A trip puts several jobs on one truck. When it starts, the system checks the truck, the driver's licence and the total weight, 900 kilograms, against what the truck can carry. Every job goes on the road at once. The driver was also given 100 for the road, and we will account for it at the end."

### Step 8. The planning board (1 minute)

**Logistics Overview**.

![The planning board](images/demo/logistics-board.png)

*Say:* "The board shows every vehicle: free, on the road, or off the road. T01 is out with Tapiwa and 900 kilograms. The jobs that are still waiting for a vehicle are listed underneath, soonest first."

### Step 9. On the road: updates, extra charges, delivery (2 minutes)

Open the cement job. **Add an update** (Kadoma). **Add a charge**: waiting time, 40. Mark the Gweru stop **Done**. **Mark delivered**: who received it, their ID, kilometres.

![Proof of delivery and extra charge](images/demo/logistics-deliver.png)

*Say:* "Updates reach the customer's tracking page. Waiting at a customer's depot is chargeable, so it goes on the job as an extra charge. At the end we keep the proof: who signed, their ID, the time."

### Step 10. When delivery fails (1 minute)

Open the vegetables job: **Not delivered**, reason *Documents missing*. **Reschedule**.

*Say:* "The reason comes from your own list, so after a few months you can count why deliveries fail and fix the cause."

### Step 11. Settling the trip (1 minute)

**Trips** > open the trip. Add **Tolls 12** and **Driver allowance 30**. **Complete the trip**.

![The trip settlement](images/demo/logistics-settlement.png)

*Say:* "The driver had 100. He spent 42 on the road. He brings back 58. Without this, cash advances disappear into 'sundry'."

### Step 12. Invoice and tracking (2 minutes)

Open the delivered cement job and press **Raise invoice**. Then open the tracking link.

![The customer's tracking page](images/demo/logistics-track.png)

*Say:* "One click makes the draft invoice: the freight and a line for the waiting time, tagged to truck T01 so its income sits beside its fuel and repairs. The customer gets a link that opens on any phone: where it is, who received it, with no prices and no other customers' jobs. They do not phone you."

### Step 13. A claim, and the overview (1 minute)

**Claims > Add**: damaged goods, 80. Then the overview and its **Performance** report.

![Performance by vehicle, carrier, customer and driver](images/demo/logistics-performance.png)

*Say:* "Claims are recorded against the job. And at the end of the week: each truck's income against its fuel, repairs and road costs, your margin on hired-in work, your best customers, and how each driver did."

## 5. Words you will need

| Word | What it means here |
|---|---|
| **Consignee** | The person or business that receives the goods. |
| **Waybill** | The paper that travels with the goods and is signed on delivery. |
| **Trip** | One run of a truck and driver that carries one or more jobs. |
| **Advance** | Cash given to a driver for road costs, which he accounts for afterwards. |
| **Settlement** | The advance less what was spent: what the driver returns or is owed. |
| **Hired-in carrier** | Another haulier you give work to. They are a supplier. |
| **Margin** | What you charge the customer less what you pay. |
| **Cost centre** | A way of tagging money to one thing, here one vehicle, so its income and costs can be read together. |

## 6. Questions buyers ask

**Can we have our own cargo types and charges?** Yes. Every drop-down box in Fleet, Logistics and Rentals is a list the company keeps and adds to under its Lists screen.

**Does it do cross-border?** It records the border post, the customs reference and the cross-border permit on the vehicle, and warns before the permit expires. It does not file customs declarations.

**Does it track the truck by GPS?** Not yet. A driver or dispatcher enters updates, and the customer sees them. The vehicle record keeps the tracker's id for when a tracking service is connected.

**Does it work in two currencies?** Yes. A job, a rate card, an expense or a trip advance each has its own currency.

**Can the driver use it on a phone?** The screens work on a phone browser. There is no separate driver app yet.

**What does the invoice look like?** It is an ordinary sales invoice, with a line for the freight and each extra charge. It can be fiscalised and emailed like any other.

**Can it stop a driver with an expired licence?** Yes: it refuses to send out a driver whose licence has expired, a vehicle that is off the road, or a load over the truck's capacity.

**What about fuel theft?** It compares each fill-up with how far the vehicle went, and warns when a vehicle's fuel use jumps more than a quarter above what it usually burns.

## 7. What to offer, and what not to promise

- Offer: fleet (vehicles, drivers, plans, tyres, inspections, fuel, repairs, papers), logistics (rate cards, jobs, stops, trips, hired-in carriers, expenses, claims, tracking, invoices), and the lists to fit them to the business.
- Do not promise yet: live GPS maps, a driver phone app, customs declarations, route optimisation, or automatic invoicing at the moment of delivery.
- Everything shown is in the user guide: sections 110 (Fleet), 111 (Logistics) and 112 (Lists).
