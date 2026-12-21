// A captioned demonstration of selling ZESA tokens, airtime and bills: the till, checking an account, the token and receipt, a declined sale, the sales list,
// the float and the fees and commission.
//
// Needs the backend, the screens (ng serve), the stand-in provider (tools/demo/bills-stub-provider.mjs), a freshly seeded shop from tools/demo/bills-seed.mjs,
// and Playwright: run from a folder with playwright-core.
//
//   node tools/demo/record-bills-video.mjs --app http://localhost:4200 --email owner@bills-demo.example --password ... --out ...\Akery-Bills-Video
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password');
if (!email || !password) { console.error('Give --email and --password of the demonstration shop'); process.exit(1); }
const { page, wait, say, card, point, click, type, pick, scroll, signIn, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-bills-video') });
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 300) console.log('HTTP', r.status(), r.request().method(), r.url(), (await r.text().catch(() => '')).slice(0, 200)); });
await page.addInitScript(() => {
  window.open = () => {
    const frame = document.createElement('iframe');
    frame.id = '__doc';
    frame.style.cssText = 'position:fixed;top:30px;left:34%;width:32%;height:calc(100% - 60px);background:#fff;border:1px solid #888;box-shadow:0 20px 60px rgba(0,0,0,.4);z-index:2147480000';
    document.body.appendChild(frame);
    return frame.contentWindow;
  };
});
const closeDoc = () => page.evaluate(() => document.getElementById('__doc')?.remove());
const open = async path => { await page.goto(APP + path); await wait(2400); };
const tile = name => click(`button[role=option]:has-text("${name}")`);

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Bill Payments</span></h1><p>Sell ZESA tokens, airtime, DStv, Nyaradzo and more over the counter, with the float, fees, commission and accounts handled for you</p>', 6500);
await say('Mutare Bill Point sells electricity tokens, airtime and bills from a prepaid float with its provider.', 5000);
await signIn({ email, password });
await chooseBranch(1);
await open('/bills');
await say('One till for everything. The float left with the provider is always on show, and the amber bar says this is demonstration mode.', 6600);

await tile('ZESA');
await say('A customer wants electricity. Type the meter number and check it before taking any money.', 5200);
await type('input[name=account]', '04100556677', 60);
await click('button:has-text("Check account")'); await wait(2400);
await say('The provider tells us whose meter it is, so a wrong number is caught at the till.', 5000);
await type('input[name=amount]', '20', 100);
await type('input[name=cphone]', '0772 555 666', 50);
await say('The fee, if any, is added, and the screen shows exactly what to collect. The token can be sent to the customer by SMS.', 6600);
await click('button:text-is("Sell")'); await wait(3000);
await say('The token, ready to read out or print on a slip. The sale is already in the books.', 5600);
await click('button:has-text("Print receipt")'); await wait(2400);
await say('A till slip with the token, the units and the amount.', 4200);
await closeDoc();
await click('.modal button:text-is("Done")'); await wait(1200);

await tile('Econet airtime');
await type('input[name=account]', '0772123456', 60);
await type('input[name=amount]', '5', 100);
await click('button:text-is("Sell")'); await wait(3000);
await say('Airtime works the same way: the number is converted for the provider and the balance before and after is shown.', 6200);
await click('.modal button:text-is("Done")'); await wait(1200);

await tile('ZESA');
await type('input[name=account]', '99999', 60);
await type('input[name=amount]', '30', 100);
await click('button:text-is("Sell")'); await wait(3000);
await say('If the provider declines, nothing is sold, the float is untouched, and the reason is shown.', 5800);
await click('.modal button:text-is("Done")'); await wait(1200);

await open('/bills/transactions');
await say('Every attempt is kept: sold, declined, or no answer. A sale with no answer is held until you have checked with the provider, so no one is sold twice.', 7600);
await click('tr:has-text("ZESA") button:has-text("Open") >> nth=0'); await wait(2200);
await click('.modal button:text-is("Close")'); await wait(1000);

await open('/bills/float');
await say('The float: what is left, what was put in, what has been sold from it and what the shop has earned in fees and commission.', 7000);
await say('Sending more money to the provider is recorded here. It moves from the bank to the float.', 5200);

await open('/m/bill-services');
await say('Each service has its own fee and commission, and its own smallest and largest amount. Add your own services, or switch some off.', 7000);
await open('/bills/setup');
await say('The provider\'s address and login are set once. The password is stored encrypted and never shown again.', 6000);
await card('<h1>Akery <span>Bill Payments</span></h1><p>Tokens, airtime and bills sold from one till, with the float, fees, commission and accounts in one set of books</p>', 6500);
await finish();
