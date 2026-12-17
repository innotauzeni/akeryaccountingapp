# Demonstrating Akery Car Rental

Written for you, the person showing the system to a car rental business. It is not for the customer.

## 1. What is in the kit

| What | Where |
|---|---|
| The video (about 6 minutes), enquiry to final invoice | `Akery-CarHire-Video.webm` in `Desktop\Akery Demo Kit\Videos` |
| Subtitles and narration | in `Desktop\Akery Demo Kit\Subtitles and narration` |
| A demonstration firm with cars, hires and policies | `node tools/demo/hire-seed.mjs` |
| Record the video again (freshly seeded) | `node tools/demo/record-carhire-video.mjs --email ... --password ...` |

## 2. The live demonstration (about 20 minutes)

Ask first: *how many cars, how do you take bookings today, what goes wrong most?* Then show the part that answers it.

1. **Find a free car** for their dates. *Say:* "No double bookings, ever."
![Which cars are free](images/demo/car-free.png)

2. **Quotation**, then **Confirm**. Show a season rate and a company rate.
3. **Deposit** and **Hand over**. Attach an ID and a damage photo from your phone.
4. **Signature** on the screen, then **Print agreement**. Let them read it.
![The agreement](images/demo/car-agreement.png)

5. **Calendar.** *Say:* "The whole fleet at a glance."
![Calendar](images/demo/car-calendar.png)

6. **Extend** the hire, and show **Swap car** for a breakdown.
7. **Take back**: extra kilometres, missing fuel and damage appear on the invoice by themselves. Post it, **Use deposit**, **Refund**.
8. **Fines and tolls:** record a ticket and invoice the hirer.
9. **Earnings by car.** This is what owners buy.
![Earnings](images/demo/car-earnings.png)

## 3. Before the client goes live

- Cars under **Fleet → Vehicles**, with insurance and licence papers so renewals are warned.
- Prices under **Cars and Rates**, seasons and company rates.
- **Earnings and terms:** their own terms (a lawyer should check them; the wording supplied is only a starting point), the excess and youngest age.
- One account for deposits to be paid into, and users with only the rights they need.

## 4. Questions buyers ask, answered honestly

**"Can customers book online?"** Not yet. Staff take the booking.
**"GPS tracking?"** Not connected.
**"Can it take card payments for deposits?"** It records them; it does not charge the card.
**"Does it send the agreement by WhatsApp or e-mail?"** Save it as PDF from the print window and send it.
**"Is the signature legally binding?"** It is a recorded picture of the signature with name and time. Ask a lawyer what they need.
**"Does it check the driver's age?"** The minimum age is printed on the agreement; staff check the ID. The system checks the licence has not expired.
**"Can one booking have several cars?"** No, make one booking per car.
