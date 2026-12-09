// Production log (continuous production) and user-defined fields. node tests/mining-smoke.mjs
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
const email = `mine-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Mine ${run}`, companyName: 'Gold Mine', baseCurrency: 'USD', fullName: 'Miner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/manufacturing/work-centres', { name: 'Plant', hoursPerDay: 20, weekends: true, costPerHour: 0 });
const item = (code, name, price, batches = false) => call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: price, purchasePrice: 0, trackStock: true, trackBatches: batches, active: true });
await item('ORE', 'Ore', 50);
await item('CON', 'Concentrate', 400);
await item('DSL', 'Diesel', 2, true);
await item('CRU', 'Crushed ore', 60);
const options = (await call('GET', '/api/trade-options')).body;
const id = code => options.products.find(p => p.name.startsWith(code + ' ')).id;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const centre = (await call('GET', '/api/manufacturing/schedule?from=2026-05-01')).body.centres[0].id;
const stockOf = async name => Number((await call('GET', '/api/stock')).body.items.find(s => s.name === name)?.quantity);
const balance = async code => Math.round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;

// ---- fields a company defines for itself
const define = body => call('POST', '/api/production-fields', body);
check('a number field that must be filled in', (await define({ appliesTo: 'LOG', label: 'Grade g/t', dataType: 'NUMBER', required: true, sortOrder: 1 })).status === 200);
check('a list field with choices', (await define({ appliesTo: 'LOG', label: 'Pit', dataType: 'LIST', options: 'North, South', required: false, sortOrder: 2 })).status === 200);
check('the same label twice is refused', (await define({ appliesTo: 'LOG', label: 'Pit', dataType: 'TEXT' })).status === 400);
check('a list needs choices', (await define({ appliesTo: 'LOG', label: 'Shift boss', dataType: 'LIST' })).status === 400);
check('a field for something else is refused', (await define({ appliesTo: 'USER', label: 'x', dataType: 'TEXT' })).status === 400);
const defs = (await call('GET', '/api/production-fields?appliesTo=LOG')).body;
const grade = defs.find(d => d.label === 'Grade g/t').id, pit = defs.find(d => d.label === 'Pit').id;
check('definitions come back in order, choices one a line', defs.length === 2 && defs[0].label === 'Grade g/t' && defs[1].options === 'North\nSouth', defs);

// ---- the log
const log = (extra = {}) => call('POST', '/api/manufacturing/logs', { date: '2026-05-04', shift: 'Day', workCentreId: centre, productId: id('ORE'), quantity: 500, hoursRun: 10, downtimeHours: 2,
  conversionRate: 12.5, inputs: [], fields: { [grade]: '3.2', [pit]: 'North' }, ...extra });
check('a required field must be given', (await log({ fields: { [pit]: 'North' } })).status === 400);
check('a number field refuses text', (await log({ fields: { [grade]: 'high' } })).status === 400);
check('a list field refuses a value not on it', (await log({ fields: { [grade]: '3', [pit]: 'East' } })).status === 400);
check('refused entries left nothing behind', await stockOf('Ore') === 0 && (await call('GET', '/api/manufacturing/logs?from=2026-05-01&to=2026-05-31')).body.logs.length === 0);
check('hours above 24 are refused', (await log({ hoursRun: 25 })).status === 400);

const inventory0 = await balance('1300'), absorbed0 = await balance('6900');
const first = await log();
check('ore logged: 500 t at 12.50', first.status === 200 && first.body.value === 6250, first.body);
check('ore is in stock at that cost, and the books follow', await stockOf('Ore') === 500 && await balance('1300') - inventory0 === 6250 && absorbed0 - await balance('6900') === 6250);

const second = await call('POST', '/api/manufacturing/logs', { date: '2026-05-05', shift: 'Night', workCentreId: centre, productId: id('CON'), quantity: 20, hoursRun: 8, downtimeHours: 4,
  conversionRate: 100, inputs: [{ productId: id('ORE'), quantity: 400 }], fields: { [grade]: '45' } });
check('plant: 400 t of ore in at 12.50 and 100 a tonne of processing: 7000 for 20 t', second.status === 200 && second.body.value === 7000, second.body);
check('the ore is used and the concentrate is in stock', await stockOf('Ore') === 100 && await stockOf('Concentrate') === 20);
check('inventory rose only by the processing: 2000', await balance('1300') - inventory0 === 8250 && absorbed0 - await balance('6900') === 8250, [await balance('1300') - inventory0]);
const tooMuch = await call('POST', '/api/manufacturing/logs', { date: '2026-05-06', productId: id('CON'), quantity: 5, inputs: [{ productId: id('ORE'), quantity: 1000 }], fields: { [grade]: '40' } });
check('more ore than there is is refused', tooMuch.status === 400, tooMuch.body);
check('a material cannot also be the output', (await call('POST', '/api/manufacturing/logs', { date: '2026-05-06', productId: id('ORE'), quantity: 5, inputs: [{ productId: id('ORE'), quantity: 1 }], fields: { [grade]: '1' } })).status === 400);

const listed = (await call('GET', '/api/manufacturing/logs?from=2026-05-01&to=2026-05-31')).body;
const row = listed.logs.find(l => l.number === first.body.number);
check('the list shows the entries with their values', listed.logs.length === 2 && row.unitCost === 12.5 && listed.values[row.id][grade] === '3.2' && listed.values[row.id][pit] === 'North', listed);
check('inputs are listed with their cost', listed.inputs[listed.logs.find(l => l.product === 'Concentrate').id][0].cost === 5000, listed.inputs);

// ---- cost against the rate
await call('POST', '/api/cash/spend', { accountId: acc('1100'), documentDate: '2026-05-06', currencyCode: 'USD', description: 'Fuel and labour for May', lines: [{ accountId: acc('6400'), amount: 5500 }] });
const sum = (await call('GET', `/api/manufacturing/logs/summary?from=2026-05-01&to=2026-05-31&productId=${id('ORE')}&accounts=${acc('6400')}`)).body;
check('summary: tonnes, hours and utilisation', sum.quantity === 500 && sum.hoursRun === 10 && sum.downtime === 2 && sum.utilisation === 83.3 && sum.quantityPerHour === 50, sum);
check('summary: what was put into stock against what the period cost', sum.absorbed === 6250 && sum.absorbedPerUnit === 12.5 && sum.actualCost === 5500 && sum.actualPerUnit === 11 && sum.variance === -750, sum);

// ---- fields on orders and batches
await call('POST', '/api/manufacturing/boms', { name: 'Crushing', productId: id('CRU'), quantity: 10, parts: [{ productId: id('ORE'), quantity: 10 }] });
await define({ appliesTo: 'ORDER', label: 'Moisture %', dataType: 'NUMBER', required: true });
const bom = (await call('GET', '/api/manufacturing/boms')).body.boms[0];
await call('POST', '/api/manufacturing/orders', { bomId: bom.id, quantity: 10, date: '2026-05-07' });
const order = (await call('GET', '/api/manufacturing/orders')).body[0];
const moisture = (await call('GET', '/api/production-fields?appliesTo=ORDER')).body[0].id;
check('an order cannot be completed without its required field', (await call('POST', `/api/manufacturing/orders/${order.id}/complete`, { date: '2026-05-07' })).status === 400 && await stockOf('Crushed ore') === 0);
check('with the field it completes', (await call('POST', `/api/manufacturing/orders/${order.id}/complete`, { date: '2026-05-07', fields: { [moisture]: '4.5' } })).status === 200);
check('the value is kept with the order', (await call('GET', `/api/production-fields/values/ORDER/${order.id}`)).body[moisture] === '4.5');

await define({ appliesTo: 'BATCH', label: 'Supplier', dataType: 'TEXT' });
const supplierField = (await call('GET', '/api/production-fields?appliesTo=BATCH')).body[0].id;
await call('POST', '/api/stock/adjustments', { date: '2026-05-08', reason: 'Delivery', opening: true, lines: [{ productId: id('DSL'), quantity: 1000, unitCost: 2 }] });
const batch = (await call('GET', '/api/batches?status=all')).body.items.find(b => b.product === 'Diesel');
check('a batch can carry its own fields', (await call('PUT', `/api/batches/${batch.id}`, { batchNumber: batch.batchNumber, expiryDate: null, notes: '', fields: { [supplierField]: 'Zuva' } })).status === 200
  && (await call('GET', `/api/production-fields/values/BATCH/${batch.id}`)).body[supplierField] === 'Zuva');
check('editing a batch without fields leaves them alone', (await call('PUT', `/api/batches/${batch.id}`, { batchNumber: batch.batchNumber, expiryDate: null, notes: 'ok' })).status === 200
  && (await call('GET', `/api/production-fields/values/BATCH/${batch.id}`)).body[supplierField] === 'Zuva');
check('values of a record from another company are not readable', (await call('GET', '/api/production-fields/values/LOG/999999999')).status === 404);

// a field no longer used stops being asked for
await call('PUT', `/api/production-fields/${grade}`, { label: 'Grade g/t', options: '', required: true, active: false, sortOrder: 1 });
check('an inactive required field is no longer asked for', (await log({ date: '2026-05-09', quantity: 1, fields: {} })).status === 200);

// ---- undoing
const undoConcentrate = await call('POST', `/api/manufacturing/logs/${second.body.id}/cancel`, { date: '2026-05-10' });
check('cancelling the plant entry returns the ore and removes the concentrate', undoConcentrate.status === 200 && await stockOf('Concentrate') === 0 && await stockOf('Ore') === 491, [undoConcentrate.body, await stockOf('Ore')]);
check('it cannot be cancelled twice', (await call('POST', `/api/manufacturing/logs/${second.body.id}/cancel`, { date: '2026-05-10' })).status === 400);
check('the processing credit is taken back: only the ore entry and the 1 t entry remain', Math.round((absorbed0 - await balance('6900')) * 100) / 100 === 6262.5, absorbed0 - await balance('6900'));

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
