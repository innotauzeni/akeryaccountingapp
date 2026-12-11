// Stock costing: weighted average by default, first in first out when a company switches it on. node tests/costing-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
}
const round = n => Math.round(n * 100) / 100;
const email = `cost-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Cost ${run}`, companyName: 'Cost Co', baseCurrency: 'USD', fullName: 'Keeper', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true });
await call('POST', '/api/suppliers', { name: 'Maker', paymentTermsDays: 30, active: true });
for (const name of ['Average Item', 'Fifo Item', 'Switch Item']) await call('POST', '/api/products', { name, productType: 'GOODS', salesPrice: 50, purchasePrice: 10, trackStock: true, active: true });
const options = (await call('GET', '/api/trade-options')).body;
const buyer = options.customers[0].id, supplier = options.suppliers[0].id;
const pid = name => options.products.find(p => p.name.endsWith(name)).id;
const bal = async code => round((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0);
const onHand = async id => { const r = (await call('GET', '/api/stock')).body.items.find(i => i.productId === id); return { q: r.quantity, v: round(r.value) }; };
const receive = (product, qty, cost, date) => call('POST', '/api/purchasing/receipts', { partyId: supplier, date, currencyCode: 'USD', lines: [{ productId: product, description: 'x', quantity: qty, unitPrice: cost }] });
const sell = async (product, qty, date = '2026-03-20') => {
  const id = (await call('POST', '/api/trade/invoices', { partyId: buyer, documentDate: date, currencyCode: 'USD', taxInclusive: false, lines: [{ productId: product, description: 'x', quantity: qty, unitPrice: 50 }] })).body.id;
  const r = await call('POST', `/api/trade/invoices/${id}/post`); return { id, status: r.status, body: r.body };
};
const setMethod = m => call('PUT', '/api/settings/COMPANY', { 'inventory.costMethod': m });
const cogs = () => bal('5100');

// ---- weighted average is the default
const avg = pid('Average Item');
await receive(avg, 10, 10, '2026-03-01'); await receive(avg, 10, 20, '2026-03-05');
let before = await cogs();
let s = await sell(avg, 5);
check('by default, 5 units go out at the average cost of 15: 75', s.status === 200 && round(await cogs() - before) === 75, [s, await cogs()]);
check('the stock left is 15 units worth 225', JSON.stringify(await onHand(avg)) === JSON.stringify({ q: 15, v: 225 }), await onHand(avg));

// ---- switch it on
check('FIFO is chosen for the company', (await setMethod('FIFO')).status === 200);
const fifo = pid('Fifo Item');
await receive(fifo, 10, 10, '2026-03-01'); await receive(fifo, 10, 20, '2026-03-05');
before = await cogs();
s = await sell(fifo, 5);
check('5 units go out at the cost of the oldest stock: 5 at 10 = 50', s.status === 200 && round(await cogs() - before) === 50, [s.status, await cogs() - before]);
check('15 units left, worth 250', JSON.stringify(await onHand(fifo)) === JSON.stringify({ q: 15, v: 250 }), await onHand(fifo));
before = await cogs();
const second = await sell(fifo, 8);
check('8 more take the last 5 old units and 3 of the next: 5 at 10 and 3 at 20 = 110', round(await cogs() - before) === 110, await cogs() - before);
check('7 left, all at 20: 140', JSON.stringify(await onHand(fifo)) === JSON.stringify({ q: 7, v: 140 }), await onHand(fifo));
check('the ledger inventory agrees with the stock list', round(await bal('1300')) === round(225 + 140), await bal('1300'));

// ---- cancelled: the stock goes back to the layers it came from
r1: {
  const r = await call('POST', `/api/trade/invoices/${second.id}/cancel`, { date: '2026-03-21' });
  check('cancelling the 8-unit sale puts the stock back', r.status === 200 && JSON.stringify(await onHand(fifo)) === JSON.stringify({ q: 15, v: 250 }), [r.status, await onHand(fifo)]);
  before = await cogs();
  await sell(fifo, 5);
  check('and the next 5 are costed at the old price again, not 20: 50', round(await cogs() - before) === 50, await cogs() - before);
}

// ---- a company that has been on average and switches: what it holds becomes one layer at its average cost
await setMethod('AVERAGE');
const sw = pid('Switch Item');
await receive(sw, 10, 10, '2026-03-01'); await receive(sw, 10, 20, '2026-03-05');
before = await cogs();
await sell(sw, 4);
check('back on average, 4 units cost 15 each: 60', round(await cogs() - before) === 60, await cogs() - before);
await setMethod('FIFO');
await receive(sw, 10, 30, '2026-03-10');
before = await cogs();
await sell(sw, 20);
check('on FIFO, what was held (16 units, 240 at the average) goes first, then 4 of the new at 30: 360', round(await cogs() - before) === 240 + 120, await cogs() - before);
check('6 left at 30: 180', JSON.stringify(await onHand(sw)) === JSON.stringify({ q: 6, v: 180 }), await onHand(sw));
const refusal = await sell(sw, 7);
check('selling more than is held is still refused', refusal.status === 400, refusal);
await setMethod('AVERAGE');
before = await cogs();
await sell(sw, 2);
check('switching back works too: 2 units at 30 = 60', round(await cogs() - before) === 60, await cogs() - before);
check('the ledger inventory still agrees with the stock list', round(await bal('1300')) === round((await onHand(avg)).v + (await onHand(fifo)).v + (await onHand(sw)).v), [await bal('1300')]);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
