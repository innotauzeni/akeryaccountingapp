// Records a captioned video on setting up and running a supermarket till: card payments, offers and a coupon, loyalty, a till, then selling with a
// swipe reference, a loyalty card, a gift voucher, points, a sale on account, and the X report.
//
// It needs: the system running (backend and screens), a freshly seeded shop from tools/demo/pos-seed.mjs, and Playwright with Microsoft Edge:
// run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-retail-video.mjs --app http://localhost:4200 --email owner@mbare-demo.example --password ... --out C:\Users\Me\Desktop\akery-retail-video
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password');
if (!email || !password) { console.error('Give --email and --password of the demonstration shop'); process.exit(1); }
const { page, wait, say, card, click, type, pick, scroll, signIn, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-retail-video') });

const open = async path => { await page.goto(APP + path); await wait(2200); };
const add = async () => { await click('button.btn:has-text("Add")'); await wait(900); };
const save = async () => { await click('button:has-text("Save")'); await wait(1800); };
const scan = async (code, times = 1) => { for (let i = 0; i < times; i++) { await type('input[aria-label="Find a product"]', code, 40); await page.keyboard.press('Enter'); await wait(800); } };
const exact = async method => { await click(`div:has(> input[aria-label="${method} received"]) button:has-text("Exact")`); await wait(700); };
const complete = async () => { await click('button:has-text("Complete sale")'); await wait(2600); };
const closeSlip = async () => { await click('.btn-light:text-is("Close")'); await wait(700); };

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Supermarket till</span></h1><p>Set up card payments, offers, coupons, loyalty points and gift vouchers, then sell</p>', 5200);
await say('Chipo runs a supermarket. The products, their barcodes and EcoCash are already in. Now she sets up the rest, one step at a time.', 6200);
await signIn({ email, password });
await chooseBranch(1);

await open('/m/payment-methods');
await say('Step one: the card machine. A payment method for Swipe, the bank account its money goes into, and the kind Card. The till will then ask for the slip reference.', 8000);
await add();
await type('input[name=name]', 'Swipe', 70);
await pick('select[name=accountId]', /1110/);
await pick('select[name=posKind]', 'CARD');
await save();

await open('/m/pos-promotions');
await say('Step two: offers. Buy two loaves of bread and get the third free. The till will apply it by itself.', 6000);
await add();
await type('input[name=name]', 'Bread buy 2 get 1', 40);
await pick('select[name=kind]', 'BUY_GET');
await type('input[name=buyQty]', '2', 90);
await type('input[name=getQty]', '1', 90);
await pick('select[name=productId]', 'Bread loaf');
await save();
await say('And a coupon: one dollar off cooking oil, only when the cashier types the code SAVE1.', 5200);
await add();
await type('input[name=name]', 'Oil coupon', 40);
await pick('select[name=kind]', 'AMOUNT');
await type('input[name=value]', '1', 90);
await pick('select[name=productId]', /Cooking oil/);
await type('input[name=couponCode]', 'SAVE1', 70);
await save();

await open('/pos/retail');
await say('Step three: loyalty points. One point for every dollar spent, each worth five cents, usable once a card has ten points. The screen shows what the scheme costs.', 8500);
await click('input[name=loyalty]');
await click('input[name=earn]'); await page.keyboard.press('Control+A'); await page.keyboard.type('1'); await wait(300);
await click('input[name=worth]'); await page.keyboard.press('Control+A'); await page.keyboard.type('0.05', { delay: 80 }); await wait(300);
await click('input[name=minimum]'); await page.keyboard.press('Control+A'); await page.keyboard.type('10', { delay: 80 }); await wait(600);
await click('button.btn:has-text("Save")'); await wait(1800);

await open('/pos/tills');
await say('Step four: a till, with the account that holds its cash. Shelf prices include VAT.', 5000);
await type('input[name=name]', 'Lane 1', 60);
await pick('select[name=account]', /1100/);
await click('input[name=inclusive]');
await click('button:has-text("Add till")'); await wait(1800);

await open('/pos');
await say('The setup is done. At the counter she opens the till with fifty dollars of float.', 5000);
await click('button:has-text("Lane 1")'); await wait(1200);
await type('input[name=float]', '50', 80);
await click('button:has-text("Open till")'); await wait(2200);

await say('First customer. Three loaves, two bags of maize meal and cooking oil.', 4600);
await scan('6001001', 3); await scan('6001003', 2); await scan('6001004');
await say('The bread offer has already taken off the third loaf. Now she types the coupon the customer brought.', 6000);
await type('input[name=coupon]', 'SAVE1', 90); await page.keyboard.press('Tab'); await wait(1800);
await say('The customer would like to collect points, so Chipo gives a new loyalty card: a name, and the card number.', 6000);
await click('button:has-text("New card")'); await wait(1200);
await type('input[name=joinname]', 'Mai Rudo', 50);
await type('input[name=joincard]', 'C100', 90);
await click('button:has-text("Give the card")'); await wait(2500);
await say('She pays by swipe. Chipo takes the payment on the card machine, then types the slip reference here.', 6000);
await exact('Swipe');
await type('input[aria-label="Swipe reference"]', 'RRN 88213', 60);
await complete();
await say('The slip shows what she saved, the points she earned and the swipe reference.', 5400);
await closeSlip();

await say('Next, a gift voucher. Ten dollars, paid in cash.', 3800);
await click('button:has-text("Sell voucher")'); await wait(1200);
await type('input[name=voucheramount]', '10', 90);
await click('button:has-text("Take the money")'); await wait(2500);
const code = (await page.locator('.font-mono.text-3xl').innerText()).trim();
await say('The till gives the voucher a number to write on it. The shop owes that money until it is spent, and the books show it that way.', 7000);
await click('button.modal-close'); await wait(1000);

await say('Mai Rudo is back. Scanning her loyalty card finds her, and shows her points.', 5000);
await scan('C100'); await wait(1200);
await scan('6001005'); await scan('6001002');
await say('She pays with her points first, then with the voucher for the rest.', 4600);
await exact('Loyalty points');
await type('input[aria-label="Gift voucher received"]', '1', 50);
await type('input[aria-label="Gift voucher reference"]', code, 60);
await exact('Gift voucher');
await complete();
await say('Paid without a cent of cash, and the voucher keeps what is left on it.', 4800);
await closeSlip();

await say('A school buys on account. It has a credit limit, so On account appears. The till will not let it go over that limit.', 7000);
await pick('select[name=customer]', 'Kopje School'); await wait(1500);
await scan('6001003', 3);
await exact('On account');
await complete(); await closeSlip();

await click('button:has-text("Sales & cash-up")'); await wait(1500);
await say('At any time, the X report shows what came in by each method, the discounts given and what the drawer should hold.', 6400);
await click('button:has-text("Print X report")'); await wait(2500);
await scroll(400); await wait(2500);
await closeSlip();
await click('button.modal-close'); await wait(900);

await open('/m/gift-vouchers');
await say('The voucher list shows what is still to be spent.', 4200);
await open('/m/loyalty-members');
await say('And the members list shows every card and its points.', 4200);
await card('<h1>Akery <span>Supermarket till</span></h1><p>Card references, offers and coupons, loyalty, vouchers and accounts, all posting to your books by themselves</p>', 6000);
await finish();
