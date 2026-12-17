# Setting up Akery for a supermarket or shop

For you, when you set up a new shop or show one how. The video `Akery-Supermarket-Video.webm` (about 6 minutes, in `Desktop\Akery Demo Kit\Videos`) follows these steps.

## Before the till (once)

1. **Products** (**Product → Products**): code, name, price, **barcode**, tax code. Tick stock tracking for goods you count. Many products can be loaded with the import on that screen.
2. **Stock**: enter purchase invoices from suppliers, or a stock adjustment for opening stock.
3. **Accounts**: load the chart of accounts (**Accounting → Setup Assistant**).
4. **Users**: one sign-in per cashier. Give only supervisors the *change price or discount* and *Reverse* (void and return) rights.

## Step 1. Payment methods
**Settings → Payment Methods → Add**. EcoCash, Swipe, bank transfer, each with its account. For the card machine choose kind **CARD**, so the till asks for the slip reference. The till does **not** talk to the machine: take the payment there first, then type the reference.

## Step 2. Offers and coupons
**Sales → Promotions & Coupons → Add**.

| Kind | What you type | Example |
|---|---|---|
| PERCENT | value = percent | 10 off all drinks |
| AMOUNT | value = money off each | 0.50 off each soap |
| MULTIBUY | buy quantity, value = bundle price | 3 for 2.50 |
| BUY_GET | buy and free quantities | buy 2 get 1 |

Leave product and category empty for the whole shop. Add dates, days (1 = Monday) or hours for a happy hour. A **coupon code** makes the offer apply only when typed. The till takes the best single offer on each line.

## Step 3. Loyalty
**Sales → Retail Settings (POS)**. Switch on, set points per 1 spent, what a point is worth and the minimum to use.
![Loyalty settings](images/demo/retail-loyalty.png)

Read the line under the boxes before saving: it says what the scheme costs you per 100 of sales. If the shop has a weighing scale, also set the two digits its labels start with.

## Step 4. Tills
**Sales → Tills & Cash-up (POS)**: one till per counter, with its cash account. For ZWG or rand as well, add a cash account for each and keep the exchange rate current.

## Step 5. Open and sell
**Sales → Point of Sale**, choose the till, enter the float.

- **Scan** items; offers apply by themselves. Type a coupon code if the customer has one.
- **Loyalty card:** scan it into the search box. **New card** gives one.
- **Pay:** any mix. **Exact** fills the rest.
![Paying by swipe](images/demo/retail-swipe.png)
![The slip](images/demo/retail-slip.png)

- **Gift voucher:** **Sell voucher** takes money and gives a number to write on the card. To spend it, type the number under Gift voucher.
![A voucher number](images/demo/retail-voucher.png)

- **On account:** only for a customer with a **credit limit** (set on the customer).

## Step 6. During and after the day
- **Returns** (supervisor): cash back only for what was paid in money; otherwise a voucher or off the account.
- **Cash in/out:** every dollar leaving the drawer with a reason.
- **Sales & cash-up:** X report any time; count the drawer and close at the end of the shift.
![The shift](images/demo/retail-shift.png)

## Checklist for go-live
- [ ] Barcodes scan and prices are right (scan 20 items at random)
- [ ] One test sale by each payment method, then voided
- [ ] Slip prints on the shop's printer from the browser
- [ ] Each cashier signs in and cannot void or discount
- [ ] A database backup is scheduled
- [ ] The shop knows what offline means: keep selling, no offers, sales sent when the line returns
