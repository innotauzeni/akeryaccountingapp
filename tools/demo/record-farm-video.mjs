// A captioned demonstration of farming: the season's crops against budget, a new crop, spraying with a waiting period, labour and inputs from stock,
// a harvest into stock, rainfall, fields and livestock with what is due, and the farm's own lists.
//
// Needs the backend, the screens (ng serve), a freshly seeded farm from tools/demo/farm-seed.mjs, and Playwright: run from a folder with playwright-core.
//
//   node tools/demo/record-farm-video.mjs --app http://localhost:4200 --email owner@farm-demo.example --password ... --out ...\Akery-Farming-Video
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password');
if (!email || !password) { console.error('Give --email and --password of the demonstration farm'); process.exit(1); }
const { page, wait, say, card, point, click, type, date, pick, scroll, signIn, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-farming-video') });
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 300) console.log('HTTP', r.status(), r.request().method(), r.url(), (await r.text().catch(() => '')).slice(0, 200)); });
await page.addInitScript(() => {
  window.open = () => {
    const frame = document.createElement('iframe');
    frame.id = '__doc';
    frame.style.cssText = 'position:fixed;top:30px;left:16%;width:68%;height:calc(100% - 60px);background:#fff;border:1px solid #888;box-shadow:0 20px 60px rgba(0,0,0,.4);z-index:2147480000';
    document.body.appendChild(frame);
    return frame.contentWindow;
  };
});
const closeDoc = () => page.evaluate(() => document.getElementById('__doc')?.remove());
const open = async path => { await page.goto(APP + path); await wait(2400); };
const top = () => page.evaluate(() => { scrollTo(0, 0); document.querySelectorAll('*').forEach(e => { if (e.scrollTop > 0 && !e.closest('aside, nav')) e.scrollTop = 0; }); });
const tab = async name => { await top(); await click(`[role=tablist] button:text-is("${name}")`); await wait(1600); };
const crop = async code => { await open('/farm'); await click(`a.card:has-text("${code}")`); await wait(2200); };
/** A long drop-down: open it, type a few letters, choose. */
async function search(selector, letters) {
  await click(selector); await wait(700);
  await page.locator('.ss-search').pressSequentially(letters, { delay: 160 }); await wait(900);
  await click('.ss-item >> nth=0'); await wait(600);
}
const day = n => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA');

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Farming</span></h1><p>For crop and livestock farmers: every field and crop costed per hectare, spraying and waiting periods, harvests into stock, rainfall and livestock, with the accounts done for you</p>', 6500);
await say('Chigumba Farm grows maize and soya, and keeps layers, goats and cattle.', 4400);
await signIn({ email, password });
await chooseBranch(1);
await open('/farm');
await say('The season at a glance: hectares under crop, livestock, rain since 1 October, and what needs attention.', 6200);
await say('Each crop shows spend against its budget, cost per hectare, and what has come off the land. Amber means a spray waiting period is running.', 7000);

await say('Planned work that is late or due soon is at the top, so nothing is forgotten.', 5400);
await click('button:has-text("New crop")'); await wait(900);
await say('A new crop for the season. Start it from an earlier crop to copy its budget and its plan, moved to the new planting date.', 6800);
await pick('select[name=copyFromId]', /M-2526-B/);
await say('A new crop for the season. Long lists are searchable: type a few letters instead of scrolling.', 5600);
await type('input[name=code]', 'T-2627-A', 60);
await search('select[name=cropCode]', 'tob');
await type('input[name=variety]', 'KRK26', 40);
await pick('select[name=fieldId]', /Paddock/);
await type('input[name=expectedYield]', '2600', 80);
await type('input[name=expectedPrice]', '3.2', 80);
await type('input[name=budgetInputs]', '9000', 80);
await type('input[name=budgetLabour]', '4500', 80);
await type('input[name=budgetOther]', '2500', 80);
await say('Budget the seed and chemicals, the labour and the rest, so every dollar is judged against the plan.', 5600);
await click('.modal button:has-text("Create")'); await wait(2600);

await crop('M-2627-A');
await say('The maize crop: spent against budget by kind of cost, cost per hectare, and the expected income and margin.', 6600);
await tab('Planned work');
await say('Plan the season: top dressing, spraying, harvest. Late work shows in red, and ticking it done keeps the record.', 6200);
await click('button:has-text("Mark done") >> nth=0'); await wait(2200);
await tab('Work and costs');
await say('Every job in the field is recorded. Seed, fertiliser and chemicals come out of stock at cost.', 5600);
await pick('select[name=wkind]', 'Spraying');
await pick('select[name=wproduct]', /Dimethoate/);
await type('input[name=wqty]', '2', 80);
await type('input[name=wwait]', '14', 80);
await type('input[name=wdesc]', 'Second spray, armyworm', 20);
await click('button:has-text("Add")'); await wait(2600);
await say('A chemical has a waiting period. Harvesting inside it is stopped, because the crop is not safe to sell or eat.', 6400);
await pick('select[name=wkind]', 'Weeding');
await pick('select[name=wcat]', /Labour paid/);
await type('input[name=wamount]', '240', 80);
await pick('select[name=waccount]', /1110/);
await type('input[name=wdesc]', 'Six casuals, two days', 20);
await click('button:has-text("Add")'); await wait(2600);
await say('Labour and other cash costs are paid from a bank or cash account, and land on the crop.', 5200);
await click('button:has-text("Print spray and chemical record")'); await wait(2400);
await say('The spray and chemical record buyers and inspectors ask for: what, when, how much and when it is safe to harvest.', 6400);
await closeDoc();
await tab('Harvests');
await say('Harvest time. The waiting period from the spray is still running.', 4200);
await type('input[name=hqty]', '1000', 80);
await pick('select[name=hgrade]', 'Grade A');
await type('input[name=hvalue]', '0.3', 80);
await pick('select[name=hproduct]', /Maize grain/);
await click('button:has-text("Record harvest")'); await wait(3000);
await say('Confirming records it anyway, and the grain goes into stock at the value given, ready to sell on an invoice.', 6000);
await say('Sell from stock against the crop, and the sale and its cost belong to that crop.', 5400);
await type('input[name=sqty]', '600', 80);
await type('input[name=sprice]', '0.35', 80);
await click('button:has-text("Make the invoice")'); await wait(2800);
await tab('Overview');
await say('The overview now shows the harvest, the yield per hectare and the margin so far.', 5200);

await open('/farm/labour');
await say('Casual labour: by the day or by the piece, on the crop worked. The week\'s wages are approved onto the crops, then paid.', 6600);
await type('input[name=ldays]', '1', 60);
await click('button:has-text("Add")'); await wait(2400);
await click('button:has-text("Approve and charge to the crops")'); await wait(2800);
await say('Approving charges the wages to the crops they were worked on. Paying settles what is owed.', 5400);
await scroll(500); await wait(1200);
await open('/farm/reports');
await say('The season by crop: cost, cost per hectare, yield, harvest value, sales and margin, with totals and an Excel download.', 7000);
await open('/farm/livestock');
await say('Livestock: animals by tag, or a flock or herd as a group with a count. What is due in the next 30 days is listed first.', 7000);
await click('tr:has-text("Layers house 1") button:has-text("Open")'); await wait(1600);
await say('Each record shows losses, weight gain, laying rate and feed and health cost, worked out from what was recorded.', 6400);
await say('Open a record. Weigh, vaccinate, treat, record births and deaths. Drugs and feed come from stock and are costed.', 6600);
await pick('select[name=ekind]', 'Vaccinated');
await pick('select[name=eproduct]', /Newcastle/);
await type('input[name=epq]', '794', 60);
await date('input[name=enext]', day(60));
await type('input[name=enotes]', 'Newcastle booster', 20);
await click('.modal button:text-is("Add")'); await wait(2600);
await say('Selling some or all makes the customer a draft invoice, and the group shrinks by that many.', 5400);
await type('input[name=sqty]', '120', 80);
await type('input[name=sprice]', '6.5', 80);
await pick('select[name=scust]', /Mutare/);
await click('button:has-text("Make the invoice")'); await wait(2800);
await click('button.modal-close'); await wait(1200);

await open('/m/agr-fields');
await say('Your fields: area, place and how you hold the land.', 4200);
await open('/m/agr-rain');
await say('Rainfall by day, for the farm or one field.', 4200);
await open('/m/farm-lists');
await say('And the lists are yours: crops, activities, grades, units, kinds of livestock and land tenure.', 5200);
await card('<h1>Akery <span>Farming</span></h1><p>Fields and crops costed per hectare, spraying and waiting periods, harvests into stock, rainfall and livestock, in one set of books</p>', 6500);
await finish();
