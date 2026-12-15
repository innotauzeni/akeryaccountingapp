// Records a captioned walkthrough of setting up and running a rental business, as a video: the property and its units, the landlord, the tenant's lease and deposit,
// rent invoices, the landlord's statement, a repair, a water meter, and the reports.
//
// It needs: the system running (backend, and a way to open the screens, for example `ng serve --proxy-config proxy.dev.json`), the demonstration company made by
// tools/demo/rental-seed.mjs, and Playwright with Microsoft Edge: run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-rental-video.mjs --app http://localhost:4200 --api http://localhost:8195 --email owner@msasa-demo.example --password ... --out C:\Users\Me\Desktop\akery-rental-video
//
// It makes real records (a property, an owner, a lease, invoices), so run it once on a freshly seeded demonstration company.
// It writes <out>.webm (the video, with captions burnt in), <out>.srt (the captions as subtitles) and <out>-narration.txt.
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password'), API = arg('api', 'http://localhost:8195').replace(/\/$/, '');
if (!email || !password) { console.error('Give --email and --password of the demonstration company'); process.exit(1); }
const { page, wait, say, quiet, card, click, type, date, pick, menu, scroll, signIn, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-rental-video') });

/** Money paid in at the bank is not part of what is being taught, so it is entered behind the scenes. */
async function tenantPays(count) {
  const login = await (await fetch(API + '/api/public/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email, password }) })).json();
  const me = await (await fetch(API + '/api/me', { headers: { Authorization: `Bearer ${login.accessToken}` } })).json();
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${login.accessToken}`, 'X-Company-Id': me.companyId, 'X-Branch-Id': me.companies[0].branches[0].id };
  const options = await (await fetch(API + '/api/rentals/options', { headers })).json();
  const bank = options.accounts.find(a => a.name.startsWith('1110 ')).id;
  const invoices = (await (await fetch(API + '/api/trade/invoices', { headers })).json()).items.sort((a, b) => a.date.localeCompare(b.date));
  for (const inv of invoices.slice(0, count)) {
    await fetch(API + '/api/payments/receipts', { method: 'POST', headers, body: JSON.stringify({ partyId: inv.partyId, bankAccountId: bank, paymentDate: inv.date > '2026-12-15' ? '2026-12-15' : inv.date, currencyCode: inv.currencyCode, amount: inv.total, allocations: [{ documentId: inv.id, amount: inv.total }] }) });
  }
}

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Rental management</span></h1><p>From a new property to the landlord\'s statement: tenants, deposits, rent, repairs and water bills in one system</p>', 5600);
await say('Msasa Property Management looks after flats for landlords. Rudo, the manager, will set up a block of flats and run it for a quarter.', 6000);

await signIn({ email, password });
await say('Rudo signs in. The Rental Management menu holds everything: properties, landlords, leases, billing, repairs, meters and reports.', 5200);

// ================= the property and its units
await chooseBranch(1);
await menu('Rental', 'Properties & Units');
await say('First the property. Rudo gives it a short code, a name and an address.', 4200);
await type('input[name=code]', 'AVN', 60);
await type('input[name=name]', 'Avondale Flats', 40);
await type('input[name=address]', '12 King George Road, Harare', 30);
await click('button:has-text("Add property")'); await wait(1800);
await say('The property exists. Now its units: the flats that can be let, each with the rent the manager is asking.', 5000);
await click('button:has-text("Add a unit")'); await wait(600);
await type('input[name=unitCode]', 'F1', 60);
await type('input[name=description]', 'Two bedroom flat, ground floor', 25);
await type('input[name=askingRent]', '400', 80);
await click('button:has-text("Add unit")'); await wait(1500);
await type('input[name=unitCode]', 'F2', 60);
await type('input[name=description]', 'One bedroom flat, first floor', 25);
await type('input[name=askingRent]', '350', 80);
await click('button:has-text("Add unit")'); await wait(1500);
await say('Two units, both vacant. The list always shows which flats are let and which are empty.', 4800);

// ================= the landlord
await menu('Rental', 'Owners');
await say('The flats belong to Mrs Moyo, and Msasa manages them for a fee. Landlords are recorded under Owners, with the percentage of rent the agency keeps.', 7000);
await click('button.btn:has-text("Add")'); await wait(900);
await type('input[name=name]', 'Mrs Grace Moyo', 40);
await type('input[name=phone]', '0772 400 111', 30);
await click('input[name=feePercent]'); await page.keyboard.press('Control+A'); await page.keyboard.type('10', { delay: 80 }); await wait(300);
await type('input[name=bankDetails]', 'CBZ account 1234 5678', 25);
await click('button:has-text("Save")'); await wait(1800);
await say('The fee is 10 percent of rent collected. Back on the property, Rudo says whose it is.', 4800);
await menu('Rental', 'Properties & Units');
await pick('select[name^=owner]', /Moyo/);
await say('Avondale Flats now belongs to Mrs Moyo. Everything collected on it will appear on her statement.', 4800);

// ================= the lease
await menu('Rental', 'Leases');
await say('Tendai Ncube wants flat F1. A lease records who rents what, from when, for how much, and how often it is billed.', 5600);
await click('button:has-text("New lease")'); await wait(1200);
await pick('select[name=unitId]', /F1/);
await pick('select[name=customerId]', /Tendai/);
await date('input[name=startDate]', '2026-10-01');
await date('input[name=endDate]', '2027-09-30');
await say('The lease runs for a year from the first of October. The rent and the deposit are filled in from the asking rent of the flat.', 6000);
await type('input[name=escalationPercent]', '10', 60);
await say('Rent will rise by 10 percent each year, automatically.', 3600);
await click('button:has-text("Create lease")'); await wait(2200);

await say('The lease is open. Tendai pays the deposit first. Rudo records it against a bank account.', 5000);
await pick('select[name=accountId]', /1110|Bank/);
await type('input[name=amount]', '400', 60);
await click('form button:text-is("Post")'); await wait(2000);
await say('The deposit is held as a liability: it belongs to the tenant until it is refunded or kept for damage.', 5400);

await say('The flat also has a service charge. Charges added here are put on every rent invoice.', 5000);
await click('button:has-text("Add a charge")'); await wait(500);
await type('input[name=xd0]', 'Service charge and refuse', 30);
await type('input[name=xa0]', '30', 80);
await click('button:has-text("Save charges")'); await wait(1800);
await page.keyboard.press('Escape');
await click('button[aria-label="Close"]'); await wait(1000);

// ================= rent invoices
await menu('Rental', 'Rent Billing');
await say('Rent Billing lists every month that has started and has not been invoiced yet. It is October, November and December.', 6200);
await click('input[aria-label="Select all"]'); await wait(800);
if (await page.locator('tbody input[type=checkbox]:checked').count() === 0) { await click('tbody tr:nth-child(1) input[type=checkbox]'); await click('tbody tr:nth-child(2) input[type=checkbox]'); await click('tbody tr:nth-child(3) input[type=checkbox]'); }
await say('Each line is the rent of 400 plus the service charge of 30. Rudo ticks them all and creates the invoices.', 5600);
const post = page.locator('input[name=post]'); if (!(await post.isChecked())) await click('input[name=post]');
await click('button:has-text("invoices")'); await wait(3000);
await say('Three invoices were raised and posted to the books. A month can never be billed twice.', 5000);

await tenantPays(2);
await menu('Rental', 'Rent Roll');
await say('Tendai paid October and November at the bank. The rent roll shows each tenant, what was billed and what is still owing: December.', 6400);

// ================= the landlord's statement
await menu('Rental', 'Owner Statements');
await say('At month end Mrs Moyo needs her money. Owner Statements works out what is hers.', 4800);
await pick('select[name=owner]', /Moyo/);
await date('input[name=from]', '2026-10-01');
await wait(1500);
await say('Only rent that was actually paid counts. From it, the agency fee of 10 percent is taken, and repairs charged to the owner are deducted. What is left is what to send her.', 8200);
await scroll(300);
await say('Owing rent is shown for each flat but is not paid out until the tenant pays it.', 4800);
await click('button:has-text("Record payout")'); await wait(2200);
await say('Recording the payout keeps a record, and the same period cannot be paid out twice.', 4800);

// ================= a repair
await menu('Rental', 'Maintenance');
await say('The tap in flat F1 is leaking. Every repair is logged, so none is forgotten and the cost goes to the right person.', 6000);
await click('button.btn:has-text("Add")'); await wait(900);
await pick('select[name=propertyId]', /AVN/);
await pick('select[name=unitId]', /F1/);
await type('input[name=title]', 'Leaking kitchen tap', 40);
await pick('select[name=priority]', 'URGENT');
await type('input[name=assignedTo]', 'Moyo Plumbing', 30);
await click('button:has-text("Save")'); await wait(2000);
await say('It is marked urgent, so it also appears on the bell at the top until it is done. When the plumber finishes, the cost is entered and the repair is charged to the owner, the tenant or the agency.', 8600);

// ================= water
await menu('Rental', 'Meters');
await say('Water is billed to the tenant by the meter. A meter is set up once for the flat, with the price of a cubic metre.', 5600);
await click('button.btn:has-text("Add")'); await wait(900);
await pick('select[name=unitId]', /F1/);
await type('input[name=name]', 'Water meter', 35);
await type('input[name=measure]', 'm3', 80);
await type('input[name=rate]', '2.5', 80);
await click('input[name=openingReading]'); await page.keyboard.press('Control+A'); await page.keyboard.type('100', { delay: 80 });
await click('button:has-text("Save")'); await wait(2000);
await menu('Rental', 'Meter Readings');
await say('Each month the caretaker reads the meter. Rudo enters this month\'s reading.', 4600);
await click('button.btn:has-text("Add")'); await wait(900);
await pick('select[name=meterId]', /F1/);
await date('input[name=readOn]', '2026-12-14');
await type('input[name=reading]', '112', 80);
await click('button:has-text("Save")'); await wait(2000);
await say('The system works out 12 units used at 2.50 each: 30 dollars, and finds who held the lease that day.', 5800);
await click('button:has-text("Bill unbilled readings")'); await wait(2500);
await say('One click turns every unbilled reading into a draft invoice for the right tenant, ready to check and post.', 5400);

// ================= the reports
await menu('Rental', 'Rental Reports');
await say('Rental Reports gives the owner of the business the full picture. Occupancy shows which flats are let and how much rent is lost to empty flats.', 6800);
await click('button:has-text("Arrears")'); await wait(1800);
await say('Arrears shows who owes rent and for how long, in bands of thirty days.', 4600);
await click('button:has-text("Property performance")'); await wait(2000);
await say('And property performance shows, for any dates, what each property billed, collected, cost in repairs and is still owed.', 6000);
await quiet();
await card('<h1>Akery <span>Rental management</span></h1><p>Properties, landlords, leases, deposits, rent, repairs, water bills and statements</p><ul><li>Owner statements</li><li>Deposits</li><li>Meters and utilities</li><li>Maintenance</li><li>Reports</li></ul>', 6000);
await finish();
