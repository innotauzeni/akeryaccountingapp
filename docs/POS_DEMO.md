# Demonstrating Akery Point of Sale

Written for you, the person showing the system to a shop owner, a restaurant, a pharmacy or a retail chain. It is not for the customer. It gives you the video, a way to repeat the demonstration live in about ten minutes, what to say, and answers to the questions buyers ask.

## 1. What is in the kit

| What | Where |
|---|---|
| The point-of-sale video (about 8 minutes) | `Akery-POS-Video.webm` in `Desktop\Akery Demo Kit\Videos`, captions burnt in |
| The captions as subtitles | `Akery-POS-Video.srt` in `Subtitles and narration` |
| What to say, line by line | `Akery-POS-Video-narration.txt` (read it aloud over the video if you want a voice) |
| A demonstration shop | made by `tools/demo/pos-seed.mjs`: "Mbare Corner Store", six products with barcodes and stock, EcoCash, and no till and no sales |
| The script that records the video again | `tools/demo/record-pos-video.mjs` |
| This guide | `docs/POS_DEMO.md` |

## 2. Who buys a till, and what they are afraid of

| Customer | What they worry about | What to show them |
|---|---|---|
| **Corner shop or supermarket** | Staff stealing from the drawer; the cash never matching | Cash-up with a shortage posted, every refund and void with a reason, the X report |
| **Restaurant, bakery, bottle store** | A queue that stops when the internet drops | Selling offline, then sending by itself |
| **Pharmacy, hardware, boutique** | Goods coming back; stock and VAT going wrong when they do | A return: credit note, stock back, VAT reversed, refund counted in the drawer |
| **Owner with several tills** | "What happened in the shop while I was away?" | X report from anywhere, each cashier's totals, voids with reasons |

The one sentence to say first: **"Your till and your books are the same thing, so when the shift ends, the cash, the stock and the VAT are already right."**

## 3. Setting up the demonstration

1. Start the backend and the screens (see the developer guide).
2. Make the shop: `node tools/demo/pos-seed.mjs --api http://localhost:8195`. It prints the sign-in and a password.
3. Sign in. Nothing else is needed: the video creates the till and does the selling on screen.
4. To record the video again on a fresh shop: `node tools/demo/record-pos-video.mjs --app http://localhost:4200 --api http://localhost:8195 --email ... --password ... --out ...` (run from a folder where Playwright is installed). It makes real records, so use a freshly seeded shop each time.

## 4. The demonstration, step by step

### Step 1. The till (1 minute)
**Sales, Tills & Cash-up.** Add **Counter 1**, choose its cash account, tick that shelf prices include VAT. *Say:* "A till is a cash drawer with its own account. Every dollar of cash sales lands there."

### Step 2. Open the day (1 minute)
**Sales, Point of Sale**, choose the till, type the **float**: the cash already in the drawer. *Say:* "The float is where the cash-up starts, so nobody can say how much was there."

### Step 3. Scan and sell (2 minutes)
![The till with a sale on the screen](images/demo/pos-sell.png)

Type `6001001` and press Enter twice, then `6001002`. Show the total and the VAT inside it. Type 5 under **Cash**: the change appears. **Complete sale**. *Say:* "This is a real invoice with a real receipt. Stock, VAT and the ledger are already updated."

Then sell a maize meal and cooking oil: type 10 under **EcoCash**, press **Exact** beside Cash. *Say:* "Any mix of cash, EcoCash, swipe. Change only ever comes from cash."

### Step 4. Park and recall (1 minute)
Scan a few items, press **Park** (F8), name it. Serve someone else. **Parked**, **Recall**. *Say:* "No queue stops while a customer fetches something."

### Step 5. A return (2 minutes). This is the one buyers remember.
![Taking goods back](images/demo/pos-return.png)

**Returns**, pick the sale, enter 1 milk, type a reason, **Give back the money**. *Say:* "A credit note for exactly that milk, stock back on the shelf, VAT reversed, and the cash taken out of what the drawer should hold. It will not take back more than was sold, or the same goods twice."

### Step 6. Void and cash out (1 minute)
In **Sales & cash-up**, **Void** one sale: it asks for a reason. Then **Cash in/out**: paid out 5 for delivery fuel to *Shop running costs*. *Say:* "Every void and every dollar out has a reason and a name."

### Step 7. Offline (1 minute)
In the browser's developer tools turn the network off (or unplug the cable), sell something, turn it back on. The yellow bar counts waiting sales, then they send themselves. *Say:* "A shop that stops selling when the internet drops loses money. This one does not."

### Step 8. X report and cash-up (2 minutes)
![The shift list before cash-up](images/demo/pos-xreport.png)

**Print X report**. Then count the drawer and type one dollar less than expected. *Say:* "It tells her she is short, posts the shortage where the owner can see it, and keeps the Z report of the shift."

### Supermarket and retail extras (show live, about 5 minutes)

The video was recorded before these. Set them up beforehand, or while the client watches.

- **Offer:** add *buy 2 get 1 free* on bread under Promotions, scan three: the till takes it off by itself.
- **Loyalty:** switch it on in Retail Settings, give a card, scan it, show points earned on the slip and then spent.
- **Swipe:** a payment method of kind CARD asks for the slip reference.
- **Voucher:** sell one, then pay with it.
- **On account:** give a customer a credit limit and sell to them.

*Do not promise:* a direct connection to a card machine or mobile-money push (the cashier types the reference), lay-by, supervisor PIN approval at the till, a customer display or a receipt-printer driver.

## 5. Accounting in plain words

- **Float:** the cash already in the drawer when the day starts.
- **Cash-up:** counting the drawer at the end and comparing it with what the system says it should hold.
- **X report:** the shift so far, safe to print any time. **Z report:** the same report once the shift is closed.
- **Credit note:** a document that undoes part of a sale; the customer's money goes back and the stock comes back.
- **Void:** cancelling a sale entirely, only on the open shift, and not once it has been sent to ZIMRA.
- **Paid out, drop, top-up:** cash that leaves or enters the drawer without being a sale.

## 6. Questions buyers ask

**"What if the internet goes off?"** The till keeps selling with the last product list, saves each sale on the computer, and sends them when the connection returns. Each sale has its own reference, so sending twice cannot sell twice. Say honestly: while offline the stock count and the slip number come only when the sale is sent, so write a paper slip.

**"Does it work with a barcode scanner?"** Yes: a scanner types the code and presses Enter. Any USB scanner works.

**"Can a cashier cheat with discounts?"** Only people with the *change price or discount* right can. Voids and returns need the *Reverse* right and a reason, and every one is listed on the shift report.

**"Is it ZIMRA-ready?"** When the branch has an active fiscal device with fiscalise-at-till ticked, each sale goes to ZIMRA and the slip carries the QR code. A sale that has been fiscalised cannot be voided; a return on it tells the cashier to raise a fiscal credit note.

**"Can I use US dollars and ZWG?"** Yes: give the till a cash account for each currency, keep the exchange rate up to date, and the cashier switches currency above the cart. Each drawer is counted on its own.

**"Does it run on a tablet?"** It runs in any modern browser, tablets included.

## 7. What to offer, and what not to promise

- **Offer:** the Point of Sale as part of the Sales plan; training a cashier takes about ten minutes.
- **Do not promise** a built-in receipt printer driver (it prints through the browser to any printer), cash drawer pop-up, customer display or table service for restaurants. Say they are not part of it yet.
- **Do not promise** that offline mode can sell a product with a price set after the list was loaded, or take a new customer, while offline.
