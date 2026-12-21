# Demonstrating Akery Bill Payments

Written for you, the person showing the system to a shop, agent or bureau that sells ZESA tokens, airtime, DStv or insurance premiums. It is not for the customer.

## 1. What is in the kit

| What | Where |
|---|---|
| The video (about 3 minutes) | `Akery-Bills-Video.webm` in `Desktop\Akery Demo Kit\Videos` |
| Subtitles and narration | in `Desktop\Akery Demo Kit\Subtitles and narration` |
| A stand-in provider, so nothing real is sold | `node tools/demo/bills-stub-provider.mjs` |
| A demonstration bill shop | `node tools/demo/bills-seed.mjs` |
| Record the video again | `node tools/demo/record-bills-video.mjs --email ... --password ...` |

## 2. How it works

The shop buys a **float** from a vending provider (an aggregator that sells ZESA, airtime, DStv and other bills). Each sale is paid for from that float. The customer pays the amount and any fee into the till (a cash or bank account). Akery asks the provider to check the account, then to sell, and shows the token.

The books are done for you. For each sale the cash account goes up by what the customer paid, the float goes down by the amount less the commission the provider gives, and the difference (fee plus commission) is the shop's income.

## 3. The live demonstration (about 15 minutes)

Ask first: *what do you sell today, how do you know how much float is left, and how do you know what you earned on the day?*

1. **Sell bills and tokens:** the float on show. Choose **ZESA**, type a meter number, **Check account**, enter the amount. Show the fee and the amount to collect. **Sell**, then **Print receipt**.
2. **Airtime:** sell Econet airtime. Show the balance before and after.
3. **A declined sale:** use the account `99999` on the demonstration provider. *Say:* "Nothing was sold and the float is untouched."
4. **Bill sales:** every attempt, with filters. Open one. Explain **no answer**: the provider did not reply, so the sale is held and cannot be repeated until it is settled by hand.
5. **Provider float:** the balance, what was put in, what was sold, what the shop earned. Add money to the float.
6. **Bill services and fees:** fee and commission per service, smallest and largest amount, switch services off, add their own.
7. **Provider settings:** the address and login, demonstration mode, **Test the connection**.

## 4. Before the client goes live

- A vending provider account with its address, user name, password and vendor number. **Akery does not supply these: the client signs up with a provider** (an aggregator that sells ZESA, airtime and so on).
- The provider's **demonstration** address and login first. Sell some test tokens, then switch off demonstration mode and enter the live vendor number.
- The commission the provider gives on each service, and the fee the client will charge. Check them against the provider's rate card: the system starts them at nothing.
- A float with the provider, recorded under **Provider float**.
- A bank or cash account for the till (the screen asks which one each sale is paid into).
- SMS credits, if tokens are to be sent to customers' phones.

## 5. Questions buyers ask, answered honestly

**"Which providers does it work with?"** Providers that use the same message format as the one it was built against (a single address with a user name and password, one message to check an account and one to buy). Others need a small change.
**"Can my customers buy online, from their own phones?"** Not yet. Today a person at the till sells. A customer page that takes EcoCash or card first and then sells is the next step.
**"What if the provider does not answer?"** The sale is held, the float is kept back for it, and nobody can sell it again until you have asked the provider and recorded what they say.
**"Can it work in ZiG?"** It sells in the company's main currency.
**"Does it print on a till slip?"** It prints a receipt from the browser, narrow enough for a slip printer.
**"Does it connect to the point of sale?"** Not yet: bills are sold on their own screen.
