// Records a captioned walkthrough of the point of sale as a video: setting up a till, opening it, scanning, cash and split payments, parking a sale, taking goods back,
// a void with its reason, cash paid out, selling while the connection is down, the X report and the cash-up.
//
// It needs: the system running (backend, and a way to open the screens, for example `ng serve --proxy-config proxy.dev.json`), the demonstration shop made by
// tools/demo/pos-seed.mjs, and Playwright with Microsoft Edge: run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-pos-video.mjs --app http://localhost:4200 --api http://localhost:8195 --email owner@mbare-demo.example --password ... --out C:\Users\Me\Desktop\akery-pos-video
//
// It makes real records (a till, sales, a return), so run it once on a freshly seeded demonstration shop.
// It writes <out>.webm (the video, with captions burnt in), <out>.srt (the captions as subtitles) and <out>-narration.txt.
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password'), API = arg('api', 'http://localhost:8195').replace(/\/$/, '');
if (!email || !password) { console.error('Give --email and --password of the demonstration shop'); process.exit(1); }
const { page, wait, say, card, click, type, pick, menu, signIn, chooseBranch, finish, dialogAnswer, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-pos-video') });

/** What the drawer should hold, asked of the system, so the cash-up can be typed in on screen. */
async function drawerShouldHold() {
  const login = await (await fetch(API + '/api/public/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email, password }) })).json();
  const me = await (await fetch(API + '/api/me', { headers: { Authorization: `Bearer ${login.accessToken}` } })).json();
  const headers = { Authorization: `Bearer ${login.accessToken}`, 'X-Company-Id': me.companyId, 'X-Branch-Id': me.companies[0].branches[0].id };
  const tills = (await (await fetch(API + '/api/pos/tills', { headers })).json()).tills;
  return (await (await fetch(API + `/api/pos/tills/${tills[0].id}/summary`, { headers })).json()).expected;
}

const scan = async code => { await type('input[aria-label="Find a product"]', code, 70); await page.keyboard.press('Enter'); await wait(700); };
const closeSlip = async () => { await click('.btn-light:text-is("Close")'); await wait(500); };
const closeModal = async () => { await click('button.modal-close'); await wait(500); };
const tender = async (method, amount) => { await type(`input[aria-label="${method} received"]`, String(amount), 60); };
const complete = async () => { await click('button:has-text("Complete sale")'); await wait(2200); };

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Point of sale</span></h1><p>A fast till for shops and counters: scan, take cash or mobile money, take goods back, and cash up with the books always right</p>', 5600);
await say('Mbare Corner Store sells groceries over the counter. Chipo, the owner, will set up a till and then run a busy morning on it.', 6200);
await signIn({ email, password });
await chooseBranch(1);

// ================= the till
await menu('Sales', 'Tills & Cash-up (POS)');
await say('A till is a cash drawer. First Chipo adds one, and says which account holds its cash. Every sale that is paid in cash goes into that account.', 7000);
await type('input[name=name]', 'Counter 1', 60);
await pick('select[name=account]', /1100|Cash/);
await click('input[name=inclusive]');
await say('Shelf prices already include VAT, as they do in most shops, so she ticks that. EcoCash was set up earlier as a way to be paid, with its own account.', 6400);
await click('button:has-text("Add till")'); await wait(1800);

// ================= opening
await menu('Sales', 'Point of Sale');
await say('At the counter, Chipo chooses the till and opens the day. She counts the cash already in the drawer, the float, so that the cash-up at the end has something to start from.', 7200);
await click('button:has-text("Counter 1")'); await wait(1200);
await type('input[name=float]', '20', 80);
await click('button:has-text("Open till")'); await wait(2200);

// ================= selling
await say('The till is open. Products are found by scanning a barcode or typing a name. A scanner types the code and presses Enter, which is just what happens here.', 7000);
await scan('6001001'); await scan('6001001'); await scan('6001002');
await say('Two loaves of bread and a litre of milk. The total, and the VAT inside it, update as items are added. Quantities can be changed with the plus and minus buttons.', 7000);
await tender('Cash', 5);
await say('The customer hands over five dollars. The till shows the change straight away.', 4400);
await complete();
await say('The slip appears, ready to print. Behind the scenes this was a real invoice with a real receipt: stock went down, VAT was recorded, and the books are up to date.', 7000);
await closeSlip();

await say('Now a customer who pays part by EcoCash and the rest in cash. Mobile money cannot give change, so the till makes sure it is paid exactly.', 6400);
await scan('6001003'); await scan('6001004');
await tender('EcoCash', 10);
await click('button:has-text("Exact") >> nth=0'); await wait(800);
await say('Ten dollars on EcoCash, and Exact fills in the rest as cash. Any mix of methods works.', 5000);
await complete(); await closeSlip();

// ================= parking
await say('A customer realises she forgot something and goes to fetch it. Chipo does not make the queue wait. She scans what is there so far and parks the sale.', 7000);
await scan('6001006'); await scan('6001006'); await scan('6001005');
dialogAnswer.text = 'Mrs Dube';
await click('button:text-is("Park")'); await wait(1800);
await say('The sale is kept aside under a name. The screen is clear for the next customer.', 4600);
await scan('6001001'); await click('button:has-text("Exact") >> nth=0'); await wait(600); await complete(); await closeSlip();
await click('button:has-text("Parked")'); await wait(1200);
await say('Mrs Dube is back. Parked lists everyone waiting, and Recall puts her sale back on the screen exactly as it was.', 6000);
await click('button:text-is("Recall")'); await wait(1500);
await click('button:has-text("Exact") >> nth=0'); await wait(600);
await complete(); await closeSlip();

// ================= returns
await say('A customer comes back with the milk: it is the wrong kind. Returns finds the sale by its slip number, or lists the latest sales.', 6800);
await click('button:text-is("Returns")'); await wait(1200);
await click('button:text-is("Return") >> nth=3'); await wait(1500);
await say('Chipo chooses how many of each item are coming back, how to pay the customer, and why. The reason is required, and it is kept.', 6600);
await type('input[aria-label^="Quantity of Fresh milk"]', '1', 80);
await type('input[name=retreason]', 'Wrong kind of milk', 40);
await click('button:has-text("Give back the money")'); await wait(2400);
await say('The system raised a credit note for exactly that milk, put it back in stock, reversed the VAT on it, and took the refund out of what the drawer should hold, so the cash-up will still balance. It will not allow more to come back than was sold.', 9000);

// ================= void
await click('button:has-text("Sales & cash-up")'); await wait(1500);
await say('A sale rung up by mistake is voided from the shift list. It needs a reason, and a sale with a return against it cannot be voided.', 6200);
dialogAnswer.text = 'Rung up by mistake';
await click('button:text-is("Void") >> nth=0'); await wait(2200);
await closeModal();

// ================= cash out
await say('The delivery man wants fuel money. Cash in and out records money that is not a sale: paid out, moved to the safe, or added to the drawer.', 6800);
await click('button:has-text("Cash in/out")'); await wait(1200);
await type('input[name=cashamount]', '5', 80);
await pick('select[name=cashaccount]', /6490/);
await type('input[name=cashreason]', 'Delivery fuel', 40);
await click('button:has-text("Record")'); await wait(2200);
await say('Five dollars out of the drawer, charged to shop running costs, and posted to the books at once. The drawer total goes down by the same amount.', 6600);
await closeModal();

// ================= offline
await say('The connection drops. This happens, so the till does not stop. Chipo keeps selling.', 5200);
await scan('6001006');
await page.context().setOffline(true);
await page.evaluate(() => window.dispatchEvent(new Event('offline'))); await wait(600);
await click('button:has-text("Exact") >> nth=0'); await wait(600);
await complete();
await say('The sale is saved on the computer and a yellow bar counts the sales waiting. The customer is served and goes home happy. The slip can be written by hand.', 7200);
await page.context().setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(3500);
await say('The connection is back, and the waiting sale is sent by itself. Each sale carries its own reference, so sending it twice can never sell it twice.', 6600);

// ================= X report and cash-up
await click('button:has-text("Sales & cash-up")'); await wait(1500);
await say('The shift list shows every sale, and what the drawer should hold.', 4600);
await click('button:has-text("Print X report")'); await wait(2200);
await say('The X report is the shift so far: sales, tax, discounts, what came in by each method, voids and returns with their reasons, cash paid out, and the cash expected in the drawer. Chipo can print it at any time without closing.', 9400);
await closeSlip();
const should = await drawerShouldHold();
await type('input[name=counted]', String(Math.round((should - 1) * 100) / 100), 60);
await type('input[name=note]', 'End of morning shift', 30);
await say('At the end of the shift she counts the drawer. One dollar less than the system expects, so the till will tell her she is short.', 6200);
await click('button:has-text("Cash up and close")'); await wait(2600);
await say('The shortage is posted to a cash difference account, so it is never hidden, and the till is closed. A closed shift keeps its report as the Z report.', 7400);
await card('<h1>Akery <span>Point of sale</span></h1><p>Scan, take any mix of payments, take goods back, park and recall, cash out, keep selling offline, and cash up with every dollar accounted for</p>', 6000);
await finish();
