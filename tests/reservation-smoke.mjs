// Stock kept back for confirmed customer orders. node tests/reservation-smoke.mjs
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
const email = `res-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Res ${run}`, companyName: 'Res Co', baseCurrency: 'USD', fullName: 'Keeper', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true });
await call('POST', '/api/customers', { name: 'Walk-in', paymentTermsDays: 30, active: true });
await call('POST', '/api/suppliers', { name: 'Maker', paymentTermsDays: 30, active: true });
await call('POST', '/api/products', { name: 'Widget', productType: 'GOODS', salesPrice: 20, purchasePrice: 10, trackStock: true, active: true });
const options = (await call('GET', '/api/trade-options')).body;
const buyer = options.customers.find(c => c.name === 'Buyer').id, walkin = options.customers.find(c => c.name === 'Walk-in').id;
const supplier = options.suppliers[0].id, widget = options.products[0].id;
const line = (quantity, unitPrice = 20) => ({ productId: widget, description: 'Widget', quantity, unitPrice });
const stockRow = async () => (await call('GET', '/api/stock')).body.items.find(i => i.productId === widget);

await call('POST', '/api/purchasing/receipts', { partyId: supplier, date: '2026-03-01', currencyCode: 'USD', lines: [line(10, 10)] });
const newOrder = async (customer, qty) => (await call('POST', '/api/sales/orders', { partyId: customer, orderDate: '2026-03-03', currencyCode: 'USD', lines: [line(qty)] })).body.id;
const confirm = id => call('POST', `/api/sales/orders/${id}/issue`);

// switched off (the default): nothing is held back
const a0 = await newOrder(buyer, 6), b0 = await newOrder(buyer, 6);
check('off by default: both orders can be confirmed for more than is in stock', (await confirm(a0)).status === 200 && (await confirm(b0)).status === 200);
const off = await stockRow();
check('the stock list still shows what orders hold', off.reserved === 12 && off.available === -2, off);
await call('POST', `/api/sales/orders/${a0}/cancel`); await call('POST', `/api/sales/orders/${b0}/cancel`);
check('a cancelled order holds nothing', (await stockRow()).reserved === 0);

await call('PUT', '/api/settings/COMPANY', { 'inventory.reserveForOrders': 'true' });
const a = await newOrder(buyer, 6), b = await newOrder(buyer, 6), c4 = await newOrder(buyer, 4);
check('first order for 6 of 10 is confirmed', (await confirm(a)).status === 200);
let r = await confirm(b);
check('a second order for 6 is refused: only 4 are free', r.status === 400 && /Only 4/.test(r.body.detail ?? ''), r);
check('an order for the 4 left is confirmed', (await confirm(c4)).status === 200);
let row = await stockRow();
check('on hand 10, kept back 10, available 0', row.quantity === 10 && row.reserved === 10 && row.available === 0, row);
const who = (await call('GET', `/api/stock/${widget}/reservations`)).body;
check('the screen can list which orders hold the stock', who.length === 2 && who.every(x => x.customer === 'Buyer') && who.reduce((s, x) => s + x.held, 0) === 10, who);

// someone else cannot take it
const doc = (customer, qty) => ({ partyId: customer, documentDate: '2026-03-05', currencyCode: 'USD', taxInclusive: false, lines: [line(qty)] });
const inv = async qty => { const id = (await call('POST', '/api/trade/invoices', doc(walkin, qty))).body.id; return call('POST', `/api/trade/invoices/${id}/post`); };
r = await inv(1);
check('a direct sale into goods promised to orders is refused', r.status === 400 && /kept back/.test(r.body.detail ?? ''), r);
check('and nothing moved', (await stockRow()).quantity === 10);

// the order's own delivery draws on its own reservation
const view = (await call('GET', `/api/sales/orders/${a}`)).body;
r = await call('POST', `/api/sales/orders/${a}/deliver`, { date: '2026-03-06', lines: [{ lineId: view.lines[0].id, quantity: 4 }] });
check('an order can deliver what it holds', r.status === 200, r);
row = await stockRow();
check('delivered goods leave on hand and release their hold: 6 on hand, 6 kept, 0 free', row.quantity === 6 && row.reserved === 6 && row.available === 0, row);
const view4 = (await call('GET', `/api/sales/orders/${c4}`)).body;
r = await call('POST', `/api/sales/orders/${c4}/deliver`, { date: '2026-03-06', lines: [{ lineId: view4.lines[0].id, quantity: 4 }] });
check('a different order delivers its own 4 while the first still holds 2', r.status === 200, r);
r = await inv(1);
check('goods held for the first order (2 left to deliver) still cannot be sold elsewhere', r.status === 400, r);

// adjustments are never blocked
r = await call('POST', '/api/stock/adjustments', { date: '2026-03-07', reason: 'Damaged', lines: [{ productId: widget, quantity: -1 }] });
check('a write-off for damage is allowed', r.status === 200, r);
// the write-off took one of the two still promised, so the order can only deliver what is left
r = await call('POST', `/api/sales/orders/${a}/deliver`, { date: '2026-03-08', lines: [{ lineId: view.lines[0].id, quantity: 2 }] });
check('after the write-off the order cannot deliver more than is there', r.status === 400 && /Only 1/.test(r.body.detail ?? ''), r);
r = await call('POST', `/api/sales/orders/${a}/deliver`, { date: '2026-03-08', lines: [{ lineId: view.lines[0].id, quantity: 1 }] });
check('it delivers the one left', r.status === 200, r);
row = await stockRow();
check('stock now 0, and the order still holds its undelivered 1', row.quantity === 0 && row.reserved === 1, row);
await call('PUT', '/api/settings/COMPANY', { 'inventory.reserveForOrders': 'false' });
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
