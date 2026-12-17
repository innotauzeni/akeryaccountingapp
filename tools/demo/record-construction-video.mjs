// A captioned demonstration of the construction module: a tender priced and printed, a job on site, the programme, timesheets and wages, materials and plant,
// a subcontractor, a variation, a progress claim, the site diary and drawings, and cost against budget.
//
// Needs the backend, the screens (ng serve), a freshly seeded builder from tools/demo/construction-seed.mjs, and Playwright: run from a folder with playwright-core.
//
//   node tools/demo/record-construction-video.mjs --app http://localhost:4200 --email owner@build-demo.example --password ... --out ...\Akery-Construction-Video
import { crc32 } from 'node:zlib';
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password');
if (!email || !password) { console.error('Give --email and --password of the demonstration builder'); process.exit(1); }
const { page, wait, say, card, point, click, type, date, pick, scroll, signIn, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-construction-video') });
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
const job = async code => { await open('/construction'); await click(`a.card:has-text("${code}")`); await wait(2200); };
/** A long drop-down: open it, type a few letters, choose. */
async function search(selector, letters) {
  await click(selector); await wait(700);
  await page.locator('.ss-search').pressSequentially(letters, { delay: 160 }); await wait(900);
  await click('.ss-item >> nth=0'); await wait(600);
}
/** A one-sheet workbook, made here so that the demonstration needs no file of its own. */
function xlsx(rows) {
  const esc = v => String(v).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const sheet = '<worksheet><sheetData>' + rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join('')}</row>`).join('') + '</sheetData></worksheet>';
  const name = Buffer.from('xl/worksheets/sheet1.xml'), data = Buffer.from(sheet);
  const head = (sig, size, extra) => { const b = Buffer.alloc(size); b.writeUInt32LE(sig, 0); extra(b); return b; };
  const sizes = (b, at) => { b.writeUInt32LE(crc32(data), at); b.writeUInt32LE(data.length, at + 4); b.writeUInt32LE(data.length, at + 8); b.writeUInt16LE(name.length, at + 12); };
  const local = Buffer.concat([head(0x04034b50, 30, b => sizes(b, 14)), name, data]);
  const central = Buffer.concat([head(0x02014b50, 46, b => sizes(b, 16)), name]);
  const end = head(0x06054b50, 22, b => { b.writeUInt16LE(1, 8); b.writeUInt16LE(1, 10); b.writeUInt32LE(central.length, 12); b.writeUInt32LE(local.length, 16); });
  return Buffer.concat([local, central, end]);
}
const day = n => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA');

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Construction</span></h1><p>For builders and contractors: tenders, bills of quantities, programmes, timesheets, materials, subcontractors, variations, claims and retention, with the accounting done for you</p>', 6500);
await say('Matobo Builders has houses going up, a clinic extension, and a tender to price.', 4600);
await signIn({ email, password });
await chooseBranch(1);
await open('/construction');
await say('Every job on one page: how far it is, what has been spent against the budget, and what has been certified.', 6200);
await say('Red means look now: a job past its end date or over budget. Filter by stage or by type of project.', 6000);

await click('button:has-text("New project or tender")'); await wait(900);
await say('A new enquiry starts as a tender.', 3000);
await type('input[name=code]', 'T-019', 60);
await type('input[name=jobname]', 'Borehole and tank stand', 30);
await pick('select[name=client]', 'Mazoe Estates');
await say('Long lists are searchable: type a few letters instead of scrolling.', 4000);
await search('select[name=jobtype]', 'comm');
await type('input[name=site]', 'Mazoe Citrus Estate', 25);
await type('input[name=manager]', 'Tapiwa Banda', 25);
await date('input[name=start]', day(14));
await date('input[name=end]', day(56));
await click('.modal button:has-text("Create")'); await wait(2600);
await tab('Bill of quantities');
await say('Price it item by item. Your price goes to the client; your cost stays private and becomes the budget.', 6000);
for (const [section, what, unit, qty, rate, cost, kind] of [['Water', 'Drill and case borehole', 'm', '60', '55', '38', 'Subcontract'], ['Water', 'Steel tank stand and tank', 'sum', '1', '2400', '1750', 'Materials']]) {
  await type('input[name=section]', section, 30);
  await type('input[name=idesc]', what, 25);
  await type('input[name=unit]', unit, 40);
  await type('input[name=qty]', qty, 60);
  await type('input[name=rate]', rate, 60);
  await type('input[name=cost]', cost, 60);
  await pick('select[name=category]', kind);
  await click('button:has-text("Add item")'); await wait(2000);
}
await say('Already have the bill in Excel? Import it. There is a template with the right headings.', 5200);
await point('button:has-text("Excel template")'); await wait(700);
await point('label:has-text("Import from Excel")');
await page.locator('input[aria-label="Import from Excel"]').setInputFiles({ name: 'pump.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx([['Description', 'Unit', 'Quantity', 'Your price', 'Your cost', 'Kind of cost'], ['Pumping'], ['Submersible pump and pipework', 'sum', 1, 1650, 1180, 'Materials'], ['Electrical connection and controls', 'sum', 1, 620, 430, 'Subcontract'], ['Test pumping', 'day', 2, 150, 90, 'Plant']]) });
await wait(2800);
await click('button:has-text("Print quotation")'); await wait(2200);
await say('The quotation prints in sections with a place to sign. Cost rates are never shown.', 5200);
await closeDoc();

await job('J-101');
await say('Now a job on site: six staff houses. The overview compares budget with actual cost, taken from the books.', 6600);
await tab('Programme');
await say('The programme shows each stage, how far it is and who does it. Stages are linked: each one starts after what it waits for.', 6800);
await say('Critical marks the chain that decides the finish date. A day lost there is a day lost on the job.', 5800);
const walls = page.locator('input[aria-label="Progress: Walls"]');
await point(walls); await walls.fill('80'); await walls.press('Tab'); await wait(2200);

await open('/construction/timesheets');
await pick('select[name=job]', /Six staff houses/);
await say('Timesheets: one line per worker, one box per day, overtime underneath.', 4600);
for (const worker of ['Peter Sibanda', 'John Ncube', 'Mary Moyo']) {
  for (let i = 0; i < 3; i++) {
    const box = page.locator(`tr:has-text("${worker}") input[aria-label^="${worker} hours"]`).nth(i);
    await box.fill('8'); await wait(140);
  }
}
const extra = page.locator('input[aria-label^="Mary Moyo overtime"]').nth(2);
await point(extra); await extra.fill('2'); await wait(900);
await click('button:has-text("Approve and charge to the job")'); await wait(2800);
await say('Approving locks the days and charges the wages to this job. No separate journal to write.', 5600);
await scroll(500); await wait(800);
await pick('select[name=from]', /1110/);
await click('button:has-text("Record wages paid")'); await wait(2800);
await scroll(600); await wait(900);
await say('The month\'s PAYE and NSSA per worker, ready to download for your returns.', 4800);
await say('For employees, NSSA and PAYE are worked out from your payroll tax tables and held back. Casual workers can be left out.', 6800);

await job('J-101');
await tab('Materials and plant');
await say('Materials sent from the store come off stock and onto the job. Plant is charged by the hour or the day.', 6200);
await pick('select[name=product]', /Cement/);
await type('input[name=iqty]', '80', 90);
await click('button:has-text("Charge to the job")'); await wait(2400);
await pick('select[name=ikind]', 'Plant or vehicle');
await type('input[name=idescr]', 'Concrete mixer, days', 25);
await type('input[name=iqty]', '4', 90);
await type('input[name=irate]', '45', 90);
await click('button:has-text("Charge to the job")'); await wait(2600);

await tab('Subcontractors');
await say('Subcontractors: certify the work done and a draft supplier bill is made, with retention held back. The cost is on the job at once.', 6000);
await type('input[aria-label="Amount for Spark Electricals"]', '1500', 80);
await click('button:has-text("Certify work")'); await wait(2800);

await tab('Variations and claims');
await say('The client asked for verandahs. Once approved, the contract, the budget and the end date all move.', 6000);
await click('button:text-is("Approve")'); await wait(2600);
await say('At month end, claim for the work done. Akery takes what was claimed before off, holds retention, and drafts the invoice.', 7000);
await click('button:has-text("Claim for work done")'); await wait(3000);
await say('Retention stays on record until you release it at handover.', 4200);

await tab('Site diary');
await say('The site diary: weather, people, work done, delays and safety. Your record if there is ever a dispute.', 6000);
await type('input[name=weather]', 'Cloudy, rain after 3pm', 20);
await type('input[name=people]', '9', 90);
await type('input[name=done]', 'Ring beam cast on house 3', 20);
await type('input[name=delays]', 'Stopped one hour for rain', 20);
await click('button:has-text("Add to the diary")'); await wait(2600);

await tab('Drawings and files');
await say('Drawings, contracts, permits and site photos stay with the job.', 4400);
await type('input[name=fnote]', 'Site layout, revision B', 20);
await page.locator('input[aria-label="Add file or photo"]').setInputFiles({ name: 'site-layout-revB.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% demonstration drawing\n%%EOF\n') });
await wait(2600);

await tab('Overview');
await say('Back to the overview: labour, materials, plant and subcontract against budget, the expected margin and what has been certified.', 7200);
await open('/construction/claims');
await say('All claims across all jobs, and what each client still owes. Invoices are checked and posted under Sales.', 6000);
await open('/m/con-workers');
await say('Your workers and their hourly rates.', 3000);
await open('/m/construction-lists');
await say('And the lists are yours: add your own types of project and trades.', 4600);
await card('<h1>Akery <span>Construction</span></h1><p>Tenders, programmes, timesheets, materials, subcontractors, variations, claims, retention and cost against budget, in one set of books</p>', 6500);
await finish();
