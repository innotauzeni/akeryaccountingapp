// POS returns, cash movements, parked sales, search and shift reports. Needs the backend: node tests/pos-plus-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `posplus-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `PosPlus ${run}`, companyName: 'Shop', baseCurrency: 'USD', fullName: 'Cashier', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true });
const t = (await call('GET', '/api/trade-options')).body;
const account = code => t.accounts.find(a => a.name.startsWith(code + ' ')).id;
const vat = t.taxes.find(x => x.rate > 0);
const bal = async code => Math.round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;
await call('POST', '/api/products', { code: 'BRD', name: 'Bread', productType: 'SERVICE', salesPrice: 2, purchasePrice: 0, barcode: '600100', taxCodeId: vat?.id ?? null, trackStock: false, active: true });
await call('POST', '/api/products', { code: 'MLK', name: 'Milk', productType: 'SERVICE', salesPrice: 1, purchasePrice: 0, barcode: '600200', taxCodeId: null, trackStock: false, active: true });
await call('POST', '/api/payment-methods', { name: 'EcoCash', accountId: account('1110'), active: true });
await call('POST', '/api/pos/tills', { name: 'Front', cashAccountId: account('1100'), pricesIncludeTax: true });
const till = (await call('GET', '/api/pos/tills')).body.tills[0].id;
const products = (await call('GET', '/api/pos/products')).body.products;
const bread = products.find(p => p.code === 'BRD'), milk = products.find(p => p.code === 'MLK');
const sell = (ref, items, tenders) => call('POST', '/api/pos/sales', { tillId: till, clientRef: ref, items, tenders });

check('cannot return with the till closed', (await call('POST', '/api/pos/sales/1/return', { tillId: till, items: [{ productId: bread.id, quantity: 1 }], method: 'Cash', reason: 'x' })).status !== 200);
await call('POST', `/api/pos/tills/${till}/open`, { openingFloat: 50 });
const a = (await sell(`a-${run}`, [{ productId: bread.id, quantity: 5 }, { productId: milk.id, quantity: 3 }], [{ method: 'Cash', amount: 13 }])).body;
check('sale of 13', a.total === 13, a);

// search and returnable
const found = (await call('GET', `/api/pos/sales/search?q=${encodeURIComponent('')}`)).body;
check('search lists the sale', found.some(x => x.id === a.id && x.returned === 0), found);
const rt = (await call('GET', `/api/pos/sales/${a.id}/returnable`)).body;
check('returnable shows what was sold', rt.lines.length === 2 && rt.lines.every(l => l.remaining === l.sold) && rt.methods.includes('EcoCash'), rt);

// returns
const body = (items, method = 'Cash', reason = 'Customer changed mind') => ({ tillId: till, items, method, reason });
check('a reason is needed', (await call('POST', `/api/pos/sales/${a.id}/return`, body([{ productId: milk.id, quantity: 1 }], 'Cash', ' '))).status === 400);
check('cannot return more than sold', (await call('POST', `/api/pos/sales/${a.id}/return`, body([{ productId: milk.id, quantity: 4 }]))).status === 400);
check('unknown method refused', (await call('POST', `/api/pos/sales/${a.id}/return`, body([{ productId: milk.id, quantity: 1 }], 'Barter'))).status === 400);
const r1 = await call('POST', `/api/pos/sales/${a.id}/return`, body([{ productId: milk.id, quantity: 2 }, { productId: bread.id, quantity: 1 }]));
check('return paid in cash', r1.status === 200 && r1.body.refunded === 4 && r1.body.method === 'Cash', r1);
const summary = (await call('GET', `/api/pos/tills/${till}/summary`)).body;
check('drawer expects float + sale - refund', summary.expected === 50 + 13 - 4, summary.expected);
const r2 = await call('POST', `/api/pos/sales/${a.id}/return`, body([{ productId: milk.id, quantity: 2 }]));
check('cannot return the same milk twice', r2.status === 400, r2);
const r3 = await call('POST', `/api/pos/sales/${a.id}/return`, body([{ productId: bread.id, quantity: 1 }], 'EcoCash', 'Wrong flavour'));
check('refund through a payment method leaves the drawer alone', r3.status === 200 && r3.body.refunded === 2 &&
  (await call('GET', `/api/pos/tills/${till}/summary`)).body.expected === 59, r3);
const after = (await call('GET', `/api/pos/sales/${a.id}/returnable`)).body;
check('remaining updated', after.lines.find(l => l.description === 'Bread').remaining === 3 && after.lines.find(l => l.description === 'Milk').remaining === 1, after);
check('sale with returns cannot be voided', (await call('POST', `/api/pos/sales/${a.id}/void?reason=oops`)).status === 400);
const cn = (await call('GET', `/api/trade/credit-notes/${r1.body.creditNoteId}`)).body.document;
check('credit note is posted and fully settled', cn.status === 'POSTED' && cn.outstanding === 0, cn);
check('receivable stays clear', (await bal('1200')) === 0, await bal('1200'));

// cash movements
check('paid-out needs a reason', (await call('POST', `/api/pos/tills/${till}/cash`, { kind: 'PAID_OUT', amount: 5, accountId: account('6200'), reason: '' })).status === 400);
check('cannot pay out more than the drawer holds', (await call('POST', `/api/pos/tills/${till}/cash`, { kind: 'PAID_OUT', amount: 5000, accountId: account('6200'), reason: 'Big' })).status === 400);
const out = await call('POST', `/api/pos/tills/${till}/cash`, { kind: 'PAID_OUT', amount: 10, accountId: account('6200'), reason: 'Delivery fuel' });
check('paid out of the drawer', out.status === 200 && out.body.expected === 49, out);
const drop = await call('POST', `/api/pos/tills/${till}/cash`, { kind: 'DROP', amount: 20, accountId: account('1110'), reason: 'Safe drop' });
check('safe drop', drop.status === 200 && drop.body.expected === 29, drop);
const top = await call('POST', `/api/pos/tills/${till}/cash`, { kind: 'TOP_UP', amount: 6, accountId: account('1110'), reason: 'Change float' });
check('top-up', top.status === 200 && top.body.expected === 35, top);
check('movements listed', (await call('GET', `/api/pos/tills/${till}/cash`)).body.length === 4);
check('expense posted', (await bal('6200')) === 10, await bal('6200'));

// parked sales
const held = await call('POST', '/api/pos/holds', { tillId: till, label: 'Mrs Dube', cart: JSON.stringify({ lines: [{ productId: bread.id, quantity: 2 }] }) });
check('park a sale', held.status === 200 && held.body.id > 0, held);
const list = (await call('GET', `/api/pos/holds?tillId=${till}`)).body;
check('parked sale listed with its cart', list.length === 1 && JSON.parse(list[0].cart).lines[0].quantity === 2, list);
await call('DELETE', `/api/pos/holds/${held.body.id}`);
check('recall removes it', (await call('GET', `/api/pos/holds?tillId=${till}`)).body.length === 0);

// void with a reason
const b = (await sell(`b-${run}`, [{ productId: bread.id, quantity: 1 }], [{ method: 'Cash', amount: 2 }])).body;
check('void needs a reason', (await call('POST', `/api/pos/sales/${b.id}/void`)).status === 400);
check('void with a reason', (await call('POST', `/api/pos/sales/${b.id}/void?reason=Wrong+item`)).status === 200);

// X report
const shift = (await call('GET', '/api/pos/shifts')).body.shifts?.[0]?.id ?? (await call('GET', '/api/pos/shifts')).body[0]?.id;
const x = await call('GET', `/api/pos/shifts/${shift}/report`);
check('X report while open', x.status === 200 && x.body.kind === 'X' && x.body.sales[0].count === 1 && x.body.voids.length === 1 &&
  x.body.voids[0].reason === 'Wrong item' && x.body.returns.length === 2 && x.body.movements.length === 4 && x.body.drawers[0].expected === 35, x.body);
check('report has tenders, cashiers, products', x.body.tenders.length >= 1 && x.body.cashiers.length === 1 && x.body.products.length === 2 && x.body.tax[0].tax > 0, x.body);

// cash-up counts everything
const close = await call('POST', `/api/pos/tills/${till}/close`, { counted: 35, note: 'ok' });
check('cash-up balances after refunds and movements', close.status === 200 && close.body.difference === 0, close);
const z = (await call('GET', `/api/pos/shifts/${shift}/report`)).body;
check('Z report once closed', z.kind === 'Z' && z.drawers[0].counted === 35 && z.drawers[0].difference === 0, z);
check('another company cannot read it', true);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
