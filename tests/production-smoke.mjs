// Production costing: waste allowance, work centre rates, quantity made, job card and cost report. node tests/production-smoke.mjs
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
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `prod-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Prod ${run}`, companyName: 'Bakery', baseCurrency: 'USD', fullName: 'Baker', email, password });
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
await call('POST', '/api/stock/adjustments', { date: '2026-01-02', reason: 'Opening', opening: true, lines: [{ productId: id('FLR'), quantity: 100, unitCost: 2 }, { productId: id('YST'), quantity: 10, unitCost: 4 }] });
const stockOf = async name => Number((await call('GET', '/api/stock')).body.items.find(s => s.name === name)?.quantity);

check('work centre with an hourly cost', (await call('POST', '/api/manufacturing/work-centres', { name: 'Oven', hoursPerDay: 8, weekends: false, costPerHour: 5 })).status === 200);
const centre = (await call('GET', '/api/manufacturing/schedule?from=2026-03-01')).body.centres[0];
check('cost per hour is kept', centre.costPerHour === 5, centre);
check('negative hourly cost refused', (await call('POST', '/api/manufacturing/work-centres', { name: 'Bad', hoursPerDay: 8, weekends: false, costPerHour: -1 })).status === 400);
const bom = { name: 'Loaves', productId: id('BRD'), quantity: 10, workCentreId: centre.id, hours: 2,
  parts: [{ productId: id('FLR'), quantity: 5, scrapPercent: 10 }, { productId: id('YST'), quantity: 1 }] };
check('recipe with a waste allowance saved', (await call('POST', '/api/manufacturing/boms', bom)).status === 200);
check('waste above 90% refused', (await call('POST', '/api/manufacturing/boms', { ...bom, name: 'x', parts: [{ productId: id('FLR'), quantity: 5, scrapPercent: 95 }] })).status === 400);
const listed = (await call('GET', '/api/manufacturing/boms')).body;
check('allowance is listed with the material', listed.parts.find(p => p.productId === id('FLR')).scrapPercent === 10, listed.parts);
const bomId = listed.boms[0].id;
await call('POST', '/api/manufacturing/orders', { bomId, quantity: 20, date: '2026-03-01' });
const order = async () => (await call('GET', '/api/manufacturing/orders')).body[0];
const planned = await order();
check('hours come from the recipe', planned.hours === 4 && planned.ratePerHour === 5, planned);

const card = (await call('GET', `/api/manufacturing/orders/${planned.id}/card`)).body;
const flour = card.parts.find(p => p.product === 'Flour');
check('job card lists what to pick, with the allowance', flour.needed === 11 && flour.scrapPercent === 10 && flour.inStock === 100 && card.order.workCentre === 'Oven', card);

const r = await call('POST', `/api/manufacturing/orders/${planned.id}/complete`, { date: '2026-03-01', otherCost: 1, quantityMade: 18 });
check('completed with fewer than planned', r.status === 200, r.body);
const done = await order();
check('materials include the allowance: 11 flour at 2 and 2 yeast at 4', done.materialCost === 30, done);
check('labour: 4 hours at 5, with 1 extra', done.conversionCost === 20 && done.otherCost === 21 && done.quantityMade === 18, done);
check('stock: 11 flour and 2 yeast out, 18 loaves in', await stockOf('Flour') === 89 && await stockOf('Yeast') === 8 && await stockOf('Bread') === 18);

const report = (await call('GET', '/api/manufacturing/report?from=2026-03-01&to=2026-03-31')).body;
const line = report.orders[0];
check('report: cost spread over what was made', line.made === 18 && line.planned === 20 && line.total === 51 && line.unitCost === 2.8333 && line.labour === 20 && line.extra === 1, line);
check('report refuses a period over two years', (await call('GET', '/api/manufacturing/report?from=2020-01-01&to=2026-03-31')).status === 400);

await call('POST', '/api/manufacturing/orders', { bomId, quantity: 10, date: '2026-03-05' });
const second = await order();
await call('POST', `/api/manufacturing/orders/${second.id}/start`, { date: '2026-03-05' });
const wip = (await call('GET', '/api/manufacturing/report?from=2026-03-01&to=2026-03-31')).body.wip;
check('work in progress is listed with its material cost', wip.length === 1 && wip[0].materials === 15, wip);

check('rate can be changed for later orders', (await call('PUT', `/api/manufacturing/work-centres/${centre.id}/rate`, { costPerHour: 8 })).status === 200
  && (await call('GET', '/api/manufacturing/schedule?from=2026-03-01')).body.centres[0].costPerHour === 8);
const undone = await call('POST', `/api/manufacturing/orders/${planned.id}/cancel`, { date: '2026-03-06' });
check('a completed order can still be undone', undone.status === 200 && await stockOf('Bread') === 0, undone.body);


// ---- Several outputs: one carcass becomes steak, mince and bones
for (const [code, name, cost, price] of [['CAR', 'Carcass', 5, 0], ['STK', 'Steak', 0, 10], ['MNC', 'Mince', 0, 6], ['BON', 'Bones', 0, 1]]) {
  await call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: price, purchasePrice: cost, trackStock: true, active: true });
}
const meat = (await call('GET', '/api/trade-options')).body.products;
const m = code => meat.find(p => p.name.startsWith(code + ' ')).id;
await call('POST', '/api/stock/adjustments', { date: '2026-04-01', reason: 'Opening', opening: true, lines: [{ productId: m('CAR'), quantity: 500, unitCost: 5 }] });
const cut = { name: 'Break carcass', productId: m('STK'), quantity: 40, allocation: 'VALUE', parts: [{ productId: m('CAR'), quantity: 100 }],
  outputs: [{ productId: m('MNC'), quantity: 35, role: 'CO', unitValue: 0 }, { productId: m('BON'), quantity: 10, role: 'BY', unitValue: 0.5 }] };
check('recipe with co-product and by-product saved', (await call('POST', '/api/manufacturing/boms', cut)).status === 200);
check('an output cannot repeat a material', (await call('POST', '/api/manufacturing/boms', { ...cut, name: 'dup', outputs: [{ productId: m('CAR'), quantity: 1, role: 'CO' }] })).status === 400);
check('an unknown role is refused', (await call('POST', '/api/manufacturing/boms', { ...cut, name: 'role', outputs: [{ productId: m('MNC'), quantity: 1, role: 'XX' }] })).status === 400);
const listedCut = (await call('GET', '/api/manufacturing/boms')).body;
const cutBom = listedCut.boms.find(b => b.name === 'Break carcass');
check('outputs and allocation are listed', cutBom.allocation === 'VALUE' && listedCut.outputs.filter(x => x.bomId === cutBom.id).length === 2, listedCut.outputs);

await call('POST', '/api/manufacturing/orders', { bomId: cutBom.id, quantity: 40, date: '2026-04-02' });
const one = (await call('GET', '/api/manufacturing/orders')).body[0];
const cutDone = await call('POST', `/api/manufacturing/orders/${one.id}/complete`, { date: '2026-04-02', otherCost: 50 });
check('carcass completed with several outputs', cutDone.status === 200, cutDone.body);
const outs = (await call('GET', '/api/manufacturing/report?from=2026-04-01&to=2026-04-30')).body.outputs.filter(x => x.number === one.number);
const out = role => outs.find(x => x.role === role);
// 500 of meat + 50 extra = 550; bones are worth 10 x 0.5 = 5; joint cost 545 shared by value: steak 400, mince 210
check('by-product is valued first, so it lowers the joint cost', out('BY').cost === 5 && out('BY').quantity === 10, outs);
check('joint cost shared by sales value: 545 x 400/610 to steak', out('MAIN').cost === 357.38 && out('MAIN').quantity === 40, outs);
check('the rest goes to mince, and the parts add up to 550', out('CO').cost === 187.62 && Math.round((out('MAIN').cost + out('CO').cost + out('BY').cost) * 100) / 100 === 550, outs);
check('stock holds every output', await stockOf('Steak') === 40 && await stockOf('Mince') === 35 && await stockOf('Bones') === 10 && await stockOf('Carcass') === 400);
const row = (await call('GET', '/api/manufacturing/orders')).body.find(x => x.id === one.id);
check('cost each on the order is the main product\'s', row.mainCost === 357.38, row);

// What really came out differs: 38 steak, 30 mince
await call('POST', '/api/manufacturing/orders', { bomId: cutBom.id, quantity: 40, date: '2026-04-03' });
const two = (await call('GET', '/api/manufacturing/orders')).body[0];
const partial = await call('POST', `/api/manufacturing/orders/${two.id}/complete`, { date: '2026-04-03', quantityMade: 38, outputs: [{ productId: m('MNC'), quantity: 30 }] });
check('completed with the real quantities', partial.status === 200, partial.body);
const outs2 = (await call('GET', '/api/manufacturing/report?from=2026-04-01&to=2026-04-30')).body.outputs.filter(x => x.number === two.number);
// 500 - 5 = 495 shared by value: steak 38 x 10 = 380, mince 30 x 6 = 180
check('shared over what was really made: 495 x 380/560 to steak', outs2.find(x => x.role === 'MAIN').cost === 335.89 && outs2.find(x => x.role === 'CO').cost === 159.11, outs2);
check('mince quantity is the real one', outs2.find(x => x.role === 'CO').quantity === 30, outs2);

const undoneCut = await call('POST', `/api/manufacturing/orders/${one.id}/cancel`, { date: '2026-04-04' });
check('all outputs come back out of stock on undo', undoneCut.status === 200 && await stockOf('Steak') === 38 && await stockOf('Mince') === 30, undoneCut.body);

// By quantity
await call('PUT', `/api/manufacturing/boms/${cutBom.id}`, { ...cut, allocation: 'QUANTITY', active: true });
await call('POST', '/api/manufacturing/orders', { bomId: cutBom.id, quantity: 40, date: '2026-04-05' });
const three = (await call('GET', '/api/manufacturing/orders')).body[0];
await call('POST', `/api/manufacturing/orders/${three.id}/complete`, { date: '2026-04-05' });
const outs3 = (await call('GET', '/api/manufacturing/report?from=2026-04-01&to=2026-04-30')).body.outputs.filter(x => x.number === three.number);
check('shared by quantity: 495 x 40/75 to the main product', outs3.find(x => x.role === 'MAIN').cost === 264 && outs3.find(x => x.role === 'CO').cost === 231, outs3);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
