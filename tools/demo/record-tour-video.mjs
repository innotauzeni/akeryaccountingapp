// A tour of the whole system as one captioned video: the front page, then one demonstration business after another.
//
// Needs the backend, the screens (ng serve) and the demonstration companies made by the seeds (shop, school, logistics, microfinance, pos, dms, hire),
// all with the same password and with e-mails that follow --email, where {x} is the seed's name. Run from a folder with playwright-core.
//
//   node tools/demo/record-tour-video.mjs --app http://localhost:4200 --email tour3-{x}@akery-demo.example --password ... --out ...\Akery-Tour-Video
import { arg, startKit } from './video-kit.mjs';

const pattern = arg('email'), password = arg('password');
if (!pattern || !password) { console.error('Give --email (with {x}) and --password'); process.exit(1); }
const address = x => x === 'dms' ? arg('dms', 'manager@tour3-dms.example') : pattern.replace('{x}', x);
const { page, wait, say, card, click, scroll, signIn, signOut, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-tour-video') });

const open = async (path, text, ms) => {
  await page.goto(APP + path); await wait(2400);
  if (text) await say(text, ms);
};
const enter = async (who, title, about) => {
  await card(`<h1>${title}</h1><p>${about}</p>`, 3600);
  await signIn({ email: address(who), password });
  await chooseBranch(1).catch(() => {});
};
const leave = async () => { await signOut().catch(async () => { await page.evaluate(() => localStorage.clear()); }); await wait(500); };

await page.goto(APP + '/'); await wait(1200);
await card('<h1>Akery <span>Accounting</span></h1><p>One system for trading, shops, schools, transport, lending, documents, car hire and insurance</p>', 5200);
await say('This is the front page. A new business signs up here and chooses only the parts it needs.', 5000);
await scroll(900); await wait(900); await scroll(900); await wait(900);

await enter('shop', 'A <span>trading business</span>', 'Sales, purchases, stock, banking and the reports');
await open('/dashboard', 'The dashboard shows how the business is doing today.', 4200);
await open('/trade/invoices', 'Invoices to customers. Each one posts to the books by itself.', 4200);
await open('/trade/bills', 'Supplier invoices, and what is still to be paid.', 3800);
await open('/inventory/stock', 'Stock on hand, updated by every purchase and sale.', 3800);
await open('/reports/profit-and-loss', 'Profit and loss, any day you ask for it.', 4200);
await open('/reports/balance-sheet', 'And the balance sheet: what you have, what you owe, and what is yours.', 4800);
await open('/reports/customer-ageing', 'Who owes you, and for how long.', 3600);
await leave();

await enter('pos', 'A <span>supermarket</span>', 'Till, offers, loyalty, vouchers and change');
await open('/pos/tills', 'Each counter is a till with its own cash account.', 4000);
await open('/m/pos-promotions', 'Offers and coupons the till applies by itself.', 3800);
await open('/pos/retail', 'Loyalty points and weighing-scale barcodes are switched on here.', 4200);
await open('/pos');
if (await page.locator('button:has-text("Counter 1")').count()) { await click('button:has-text("Counter 1")'); await wait(1500); }
for (const code of ['6001001', '6001001', '6001001', '6001003']) { await page.fill('input[aria-label="Find a product"]', code); await page.press('input[aria-label="Find a product"]', 'Enter'); await wait(700); }
await say('The selling screen: scan, and the offers apply by themselves. Take cash, EcoCash or swipe, and give change as airtime or mobile money when there are no coins.', 7000);
await leave();

await enter('school', 'A <span>school</span>', 'Term billing, arrears, exams, trips and hostels');
await open('/m/school-students', 'Students, their classes and families.', 3600);
await open('/m/school-fees', 'Fees are set once for each class and term. One click then bills the whole term, one invoice per family.', 5000);
await open('/school/reports', 'Fees billed, collected and owing, and which families are behind.', 4600);
await leave();

await enter('logistics', 'A <span>transport company</span>', 'Fleet and logistics, tied into the accounts');
await open('/fleet', 'The fleet: what is due for service or licence, and what each vehicle costs.', 4600);
await open('/m/fleet-vehicles', 'Every vehicle, with its drivers, fuel and repairs.', 3600);
await open('/logistics', 'Transport jobs from booking to delivery and freight invoice.', 4400);
await open('/logistics/jobs', 'Each job shows its customer, vehicle and price, and the customer can track it.', 4200);
await leave();

await enter('microfinance', 'A <span>microfinance</span>', 'Borrowers, loans, repayments and arrears');
await open('/lending/applications', 'Loan applications move from assessment to approval and disbursement.', 4600);
await open('/lending/portfolio', 'The portfolio shows what is lent out and who has fallen behind.', 4600);
await leave();

await enter('hire', 'Car <span>rental</span> and <span>insurance</span>', 'This business chose only what it needs, so its menu is short');
await open('/car-hire', 'Bookings, deposits, hand-overs and returns. The invoice works out days, extra kilometres, fuel and damage.', 6000);
await open('/m/car-rates', 'Each car has its daily and weekly price and deposit.', 3600);
await open('/insurance', 'Insurance policies: premiums are billed when due, commission is income and the rest is owed to the insurer.', 6000);
await open('/m/insurance-claims', 'Claims are followed through to payment.', 3600);
await leave();

await enter('dms', 'Company <span>documents</span>', 'Folders, approvals, signatures and a full history');
await open('/documents', 'Every contract and policy in one place, searchable by the words inside it, sent for approval and signature.', 6000);
await open('/documents/audit', 'And a record of who opened, changed or signed each one.', 4200);

await card('<h1>Akery <span>Accounting</span></h1><p>Also payroll, fixed assets, rentals, CRM, manufacturing, projects, bureau de change and ZIMRA fiscalisation. Ask for a demonstration.</p>', 7000);
await finish();
