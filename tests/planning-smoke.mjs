// Material planning and standard costs. Run: node tests/planning-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`); }
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `plan-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Plan ${run}`, companyName: 'Bakery', baseCurrency: 'USD', fullName: 'Baker', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
for (const [code, name, cost] of [['FLR', 'Flour', 2], ['YST', 'Yeast', 4], ['BRD', 'Bread', 0]]) {
  await call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: 3, purchasePrice: cost, trackStock: true, active: true });
}
const products = (await call('GET', '/api/trade-options')).body.products;
const id = code => products.find(p => p.name.startsWith(code + ' ')).id;
await call('POST', '/api/stock/adjustments', { date: '2026-01-02', reason: 'Opening', opening: true, lines: [{ productId: id('FLR'), quantity: 50, unitCost: 2 }, { productId: id('YST'), quantity: 20, unitCost: 4 }] });
const bom = { name: 'Loaves', productId: id('BRD'), quantity: 10, standardCost: 3, parts: [{ productId: id('FLR'), quantity: 5, scrapPercent: 10 }, { productId: id('YST'), quantity: 1 }] };
check('recipe with a standard cost saved', (await call('POST', '/api/manufacturing/boms', bom)).status === 200);
const bomId = (await call('GET', '/api/manufacturing/boms')).body.boms[0].id;
check('the standard cost is listed', (await call('GET', '/api/manufacturing/boms')).body.boms[0].standardCost === 3);
check('a negative standard cost is refused', (await call('POST', '/api/manufacturing/boms', { ...bom, name: 'x', standardCost: -1 })).status === 400);
await call('POST', '/api/manufacturing/orders', { bomId, quantity: 20, date: '2026-03-01' });
await call('POST', '/api/manufacturing/orders', { bomId, quantity: 100, date: '2026-03-10' });
await call('POST', '/api/manufacturing/orders', { bomId, quantity: 10, date: '2026-09-01' });
const plan = (await call('GET', '/api/manufacturing/requirements?from=2026-03-01&to=2026-03-31')).body;
const flour = plan.materials.find(m => m.product === 'Flour'), yeast = plan.materials.find(m => m.product === 'Yeast');
check('two orders fall in March', plan.orders === 2, plan.orders);
check('flour needed: (20 + 100) / 10 x 5 x 1.10 = 66', flour.needed === 66, flour);
check('flour in stock 50, none on order, so buy 16', flour.onHand === 50 && flour.onOrder === 0 && flour.toBuy === 16, flour);
check('yeast needed 12, 20 in stock, nothing to buy', yeast.needed === 12 && yeast.toBuy === 0, yeast);
const wide = (await call('GET', '/api/manufacturing/requirements?from=2026-03-01&to=2026-12-31')).body;
check('a longer period takes in the September order too', wide.orders === 3 && wide.materials.find(m => m.product === 'Flour').needed === 71.5, wide.materials);
check('a period over a year is refused', (await call('GET', '/api/manufacturing/requirements?from=2026-01-01&to=2028-01-01')).status === 400);
const list = (await call('GET', '/api/manufacturing/orders')).body;
const first = list.find(o => o.quantity === 20);
await call('POST', `/api/manufacturing/orders/${first.id}/complete`, { date: '2026-03-02', otherCost: 1, quantityMade: 18 });
const after = (await call('GET', '/api/manufacturing/requirements?from=2026-03-01&to=2026-03-31')).body;
check('a finished order no longer needs materials', after.orders === 1 && after.materials.find(m => m.product === 'Flour').needed === 55, after);
const v = (await call('GET', '/api/manufacturing/variances?from=2026-03-01&to=2026-03-31')).body;
check('one finished order with a standard', v.orders.length === 1 && v.orders[0].standardUnit === 3 && v.orders[0].made === 18, v);
check('standard total 54, actual 11 flour at 2 + 2 yeast at 4 + 1 other = 31', v.orders[0].standardTotal === 54 && v.orders[0].actualTotal === 31, v.orders[0]);
check('variance is actual less standard: 31 - 54 = -23', v.variance === -23 && v.orders[0].variance === -23, v);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
