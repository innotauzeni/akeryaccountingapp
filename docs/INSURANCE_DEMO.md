# Demonstrating Akery Insurance

Written for you, the person showing the system to an insurance broker or agent. It is not for the customer. **It is for brokers and agents, not for insurers that underwrite their own risk** (no reserving or reinsurance).

## 1. What is in the kit

| What | Where |
|---|---|
| The video (about 5 minutes) | `Akery-Insurance-Video.webm` in `Desktop\Akery Demo Kit\Videos` |
| Subtitles and narration | in `Desktop\Akery Demo Kit\Subtitles and narration` |
| A demonstration broker | `node tools/demo/insurance-seed.mjs` |
| Record the video again (freshly seeded) | `node tools/demo/record-insurance-video.mjs --email ... --password ...` |

## 2. The live demonstration (about 25 minutes)

Ask first: *how many policies, which insurers, how do you know what to pay each one, and how do you chase renewals?*

1. **The policy list:** who owes, what ends soon.
2. **Quotations:** one, then *Quote another insurer*, then **Print quotation comparison**, then **Client accepts this one**.
3. **Bill premiums due.** *Say:* "Commission is your income; the rest is shown as owed to the insurer."
4. **Endorse** the policy and show the extra charge for the days left. Mention cancellation with refund.
5. **Renewals:** preview reminders; print a renewal notice.
6. **Claims:** move one through submitted and approved; record money received and paid on.
7. **Money and reports:** the insurer's **Schedule**, **Record payment**, agent commission, the reports. This is what wins the sale.
8. **Settings:** their levies, days of grace and wording.

## 3. Before the client goes live

- Insurers with their commission rates, agents with their share.
- Stamp duty and levy rates, **confirmed with their accountant**.
- Days of grace and the wording on quotations and schedules.
- Existing policies entered with their real start dates (check what *Bill premiums due* would raise before pressing it: it bills every period from the start date).
- An SMS account on the platform if they want reminders sent.

## 4. Questions buyers ask, answered honestly

**"Do you connect to the insurers' systems?"** No. Policy numbers and claim progress are typed in.
**"Can clients pay online?"** Payments are recorded; the system does not collect them.
**"Is there a client portal?"** Not yet.
**"Can it email quotations?"** Save as PDF from the print window and send it.
**"Does it calculate premiums from rating tables?"** No. The premium is the insurer's figure, typed in.
**"Different currencies per policy?"** Amounts are in the company's base currency.
