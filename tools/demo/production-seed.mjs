// Builds a demo food producer: a bakery and a butchery with recipes, work centres, production orders, sales, costs and standard costs.
// The same data every time. Output is a company you can sign in to and look through.
//
//   node tools/demo/production-seed.mjs --api http://localhost:8195 --company "Demo Foods Pvt Ltd" --email admin@demo-foods.example
//
// Options: --password (random if left out, printed at the end)
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Demo Foods Pvt Ltd');
const EMAIL = arg('email', 'admin@demo-foods.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);

let token, company, branch, failures = [];
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const must = async (what, p) => { const r = await p; if (r.status >= 300) failures.push(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 220)}`); return r; };

// ---- the company
await must('signup', call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Tendai Moyo', email: EMAIL, password: PASSWORD }));
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD })).body?.accessToken;
if (!token) { console.error('Could not sign in'); process.exit(1); }
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await must('chart', call('POST', '/api/accounts/standard'));
await must('period', call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }));
await must('tax', call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard VAT', rate: 15, active: true }));

// ---- products
const products = [
  ['FLR', 'Flour', 0.9, 0], ['YST', 'Yeast', 4, 0], ['SLT', 'Salt', 0.4, 0], ['SGR', 'Sugar', 1.1, 0], ['BAG', 'Bread bag', 0.05, 0],
  ['CAR', 'Beef carcass', 4.2, 0],
  ['LOF', 'Bread loaf', 0, 1.2], ['STK', 'Steak', 0, 9.5], ['MNC', 'Mince', 0, 6], ['BON', 'Bones', 0, 0.8],
];
for (const [code, name, cost, price] of products) {
  await must('product ' + code, call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: price, purchasePrice: cost, trackStock: true, active: true }));
}
await must('supplier 1', call('POST', '/api/suppliers', { name: 'Eastern Mills (Pvt) Ltd', paymentTermsDays: 30, active: true }));
await must('supplier 2', call('POST', '/api/suppliers', { name: 'Mashonaland Livestock', paymentTermsDays: 14, active: true }));
await must('supplier 3', call('POST', '/api/suppliers', { name: 'Eastgate Property Services', paymentTermsDays: 7, active: true }));
await must('customer 1', call('POST', '/api/customers', { name: 'Corner Fresh Supermarket', paymentTermsDays: 30, creditLimit: 50000, active: true }));
await must('customer 2', call('POST', '/api/customers', { name: 'Lakeview Restaurants', paymentTermsDays: 14, creditLimit: 20000, active: true }));
const options = (await call('GET', '/api/trade-options')).body;
const pid = code => options.products.find(p => p.name.startsWith(code + ' ')).id;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const party = name => [...options.customers, ...options.suppliers].find(p => p.name.startsWith(name)).id;
const taxId = options.taxes[0].id;

// ---- the owner puts money in; materials are bought
const jr = await must('capital', call('POST', '/api/journals', { journalDate: '2026-09-30', currencyCode: 'USD', description: 'Owner capital paid in',
  lines: [{ accountId: acc('1110'), debit: 60000 }, { accountId: acc('3100'), credit: 60000 }] }));
if (jr.body?.id) await must('post capital', call('POST', `/api/journals/${jr.body.id}/post`));
const doc = (partyId, date, lines) => ({ partyId, documentDate: date, currencyCode: 'USD', taxInclusive: false, lines });
const issue = async (slug, body) => { const r = await must(slug, call('POST', `/api/trade/${slug}`, body)); if (r.body?.id) await must(slug + ' post', call('POST', `/api/trade/${slug}/${r.body.id}/post`)); return r.body?.id; };
const pay = (partyId, date, amount, docId, receipt) => must('payment', call('POST', receipt ? '/api/payments/receipts' : '/api/payments/payments',
  { partyId, bankAccountId: acc('1110'), paymentDate: date, currencyCode: 'USD', amount, allocations: [{ documentId: docId, amount }] }));
const buy = async (supplier, date, rows) => {
  const id = await issue('bills', doc(party(supplier), date, rows.map(([code, qty, price]) => ({ productId: pid(code), description: code, quantity: qty, unitPrice: price, taxCodeId: taxId }))));
  const total = rows.reduce((a, [, q, p]) => a + q * p, 0) * 1.15;
  if (id) await pay(party(supplier), date, Math.round(total * 100) / 100, id, false);
};
await buy('Eastern Mills', '2026-10-01', [['FLR', 4000, 0.9], ['YST', 120, 4], ['SLT', 150, 0.4], ['SGR', 250, 1.1], ['BAG', 8000, 0.05]]);
await buy('Mashonaland Livestock', '2026-10-02', [['CAR', 3000, 4.2]]);

// ---- places, recipes
await must('oven', call('POST', '/api/manufacturing/work-centres', { name: 'Bakery oven line', hoursPerDay: 10, weekends: false, costPerHour: 6 }));
await must('table', call('POST', '/api/manufacturing/work-centres', { name: 'Butchery cutting table', hoursPerDay: 8, weekends: false, costPerHour: 4 }));
const centres = (await call('GET', '/api/manufacturing/schedule?from=2026-10-01')).body.centres;
const oven = centres.find(c => c.name.startsWith('Bakery')).id, table = centres.find(c => c.name.startsWith('Butchery')).id;
await must('bread recipe', call('POST', '/api/manufacturing/boms', { name: 'Standard loaf, 100 at a time', productId: pid('LOF'), quantity: 100, workCentreId: oven, hours: 3, standardCost: 0.85,
  parts: [{ productId: pid('FLR'), quantity: 60, scrapPercent: 5 }, { productId: pid('YST'), quantity: 1.2 }, { productId: pid('SLT'), quantity: 1 }, { productId: pid('SGR'), quantity: 2 }, { productId: pid('BAG'), quantity: 100 }] }));
await must('meat recipe', call('POST', '/api/manufacturing/boms', { name: 'Break a carcass, 100 kg', productId: pid('STK'), quantity: 40, allocation: 'VALUE', workCentreId: table, hours: 2,
  parts: [{ productId: pid('CAR'), quantity: 100 }],
  outputs: [{ productId: pid('MNC'), quantity: 35, role: 'CO', unitValue: 0 }, { productId: pid('BON'), quantity: 10, role: 'BY', unitValue: 0.5 }] }));
const boms = (await call('GET', '/api/manufacturing/boms')).body.boms;
const bread = boms.find(b => b.name.startsWith('Standard')).id, meat = boms.find(b => b.name.startsWith('Break')).id;

// ---- production over October to December
const order = async (bomId, quantity, date) => { await must('order', call('POST', '/api/manufacturing/orders', { bomId, quantity, date })); return (await call('GET', '/api/manufacturing/orders')).body[0]; };
const finish = async (o, date, body = {}) => must('complete ' + o.number, call('POST', `/api/manufacturing/orders/${o.id}/complete`, { date, ...body }));
const breadRuns = [['2026-10-05', 200, 196, 3], ['2026-10-12', 300, 291, 4], ['2026-10-19', 300, 296, 3], ['2026-10-26', 300, 288, 5], ['2026-11-02', 400, 392, 4],
  ['2026-11-09', 400, 396, 4], ['2026-11-16', 400, 380, 6], ['2026-11-23', 400, 399, 4], ['2026-11-30', 500, 493, 5], ['2026-12-07', 500, 497, 5]];
for (const [date, planned, made, other] of breadRuns) { const o = await order(bread, planned, date); await finish(o, date, { quantityMade: made, otherCost: other }); }
const meatRuns = [['2026-10-06', 40, 40, 38, 5], ['2026-10-13', 80, 78, 71, 8], ['2026-10-20', 80, 80, 70, 8], ['2026-10-27', 80, 76, 72, 8], ['2026-11-03', 120, 118, 104, 12],
  ['2026-11-10', 120, 120, 105, 12], ['2026-11-17', 120, 115, 104, 12], ['2026-11-24', 120, 121, 106, 12], ['2026-12-01', 160, 158, 140, 15], ['2026-12-08', 160, 162, 139, 15]];
for (const [date, planned, steak, mince, other] of meatRuns) {
  const o = await order(meat, planned, date);
  await finish(o, date, { quantityMade: steak, otherCost: other, outputs: [{ productId: pid('MNC'), quantity: mince }] });
}

// ---- sales and the cost of what was sold
const sell = async (customer, date, rows) => {
  const id = await issue('invoices', doc(party(customer), date, rows.map(([code, qty, price]) => ({ productId: pid(code), description: code, quantity: qty, unitPrice: price, taxCodeId: taxId }))));
  const total = Math.round(rows.reduce((a, [, q, p]) => a + q * p, 0) * 115) / 100;
  return { id, total };
};
for (const [date, c1, loaves, steak, mince] of [['2026-10-15', 'Corner', 600, 60, 80], ['2026-10-29', 'Lakeview', 0, 90, 90], ['2026-11-05', 'Corner', 800, 100, 110], ['2026-11-19', 'Corner', 900, 120, 140],
  ['2026-11-26', 'Lakeview', 0, 140, 130], ['2026-12-03', 'Corner', 900, 160, 180], ['2026-12-10', 'Lakeview', 150, 180, 150]]) {
  const rows = [['STK', steak, 9.5], ['MNC', mince, 6]];
  if (loaves) rows.unshift(['LOF', loaves, 1.2]);
  const s = await sell(c1, date, rows);
  if (s.id && date < '2026-12-01') await pay(party(c1), date.replace(/-\d\d$/, d => '-' + String(Math.min(28, Number(d.slice(1)) + 10)).padStart(2, '0')), s.total, s.id, true);
}
// a few running costs
for (const [date, code, desc, price] of [['2026-10-31', '6200', 'Factory rent, October', 600], ['2026-11-30', '6200', 'Factory rent, November', 600], ['2026-10-31', '6300', 'Electricity, October', 340], ['2026-11-30', '6300', 'Electricity, November', 370]]) {
  const id = await issue('bills', doc(party('Eastgate'), date, [{ accountId: acc(code), description: desc, quantity: 1, unitPrice: price, taxCodeId: taxId }]));
  if (id) await pay(party('Eastgate'), date, Math.round(price * 115) / 100, id, false);
}
// wages are paid from the bank; the labour absorbed into stock is credited back, so the two can be compared
for (const date of ['2026-10-31', '2026-11-30']) {
  const w = await must('wages', call('POST', '/api/journals', { journalDate: date, currencyCode: 'USD', description: 'Wages, bakery and butchery staff',
    lines: [{ accountId: acc('6100'), debit: 900 }, { accountId: acc('1110'), credit: 900 }] }));
  if (w.body?.id) await must('post wages', call('POST', `/api/journals/${w.body.id}/post`));
}
// one order started but not finished, and one planned, to show work in progress and the schedule
const wip = await order(bread, 500, '2026-12-11');
await must('start', call('POST', `/api/manufacturing/orders/${wip.id}/start`, { date: '2026-12-11' }));
await order(meat, 160, '2026-12-14');
await order(bread, 600, '2026-12-15');

console.log(JSON.stringify({ email: EMAIL, password: PASSWORD, company: COMPANY, failures }, null, 1));
