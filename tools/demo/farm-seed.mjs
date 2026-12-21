// A demonstration farm: three fields, maize and soya for the season with their costs and a spraying waiting period, a crop harvested last season,
// rainfall, and cattle, goats and a flock of layers with vaccinations coming due. Everything is invented.
//
//   node tools/demo/farm-seed.mjs --api http://localhost:8195 --email owner@farm-demo.example --password ...
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const EMAIL = arg('email', 'owner@farm-demo.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);
let token, company, branch;
const failures = [];
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  if (res.status >= 300) failures.push(`${method} ${path}: ${res.status} ${String(text).slice(0, 200)}`);
  return parsed;
}
await call('POST', '/api/public/signup', { organisationName: 'Chigumba Farm', companyName: 'Chigumba Farm', baseCurrency: 'USD', fullName: 'Rudo Chigumba', email: EMAIL, password: PASSWORD, modules: ['FARMING'] });
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD }))?.accessToken;
if (!token) { console.error('Could not sign in\n' + failures.join('\n')); process.exit(1); }
const me = await call('GET', '/api/me');
company = me.companyId; branch = me.companies[0].branches[0].id;
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

for (const name of ['Grain Marketing Co', 'Mutare Butchery']) await call('POST', '/api/customers', { name, paymentTermsDays: 30, active: true });
await call('POST', '/api/suppliers', { name: 'AgriSupplies', paymentTermsDays: 30, active: true });
const stock = [['Compound D 50kg', 40], ['AN top dressing 50kg', 38], ['Maize seed SC727 10kg', 45], ['Soya seed 25kg', 60], ['Dimethoate 1 litre', 25], ['Maize grain (kg)', 0], ['Newcastle vaccine dose', 0.05], ['Cattle dip 20 litre', 80]];
for (const [i, [name, price]] of stock.entries()) await call('POST', '/api/products', { code: 'FARM' + (i + 1), name, productType: 'GOODS', salesPrice: price * 1.3, purchasePrice: price, trackStock: true, active: true });
let o = await call('GET', '/api/farm/options');
const product = n => o.products.find(p => p.name === n).id;
const supplier = (await call('GET', '/api/suppliers?size=50')).items.find(s => s.name === 'AgriSupplies').id;
const bill = await call('POST', '/api/trade/bills', { partyId: supplier, documentDate: day(-60), currencyCode: 'USD', taxInclusive: false,
  lines: [['Compound D 50kg', 120, 40], ['AN top dressing 50kg', 100, 38], ['Maize seed SC727 10kg', 40, 45], ['Soya seed 25kg', 20, 60], ['Dimethoate 1 litre', 20, 25], ['Newcastle vaccine dose', 2000, 0.05], ['Cattle dip 20 litre', 10, 80]]
    .map(([n, q, p]) => ({ productId: product(n), description: n, quantity: q, unitPrice: p })) });
if (bill?.id) await call('POST', `/api/trade/bills/${bill.id}/post`);
const bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;

for (const [name, areaHa, location, tenureCode, soil] of [['Top field', 12, 'Mazowe', 'LEASE99', 'Red clay loam'], ['River field', 8, 'Mazowe, by the river', 'LEASE99', 'Sandy loam'], ['Paddock', 15, 'Mazowe', 'OWN', 'Grazing']])
  await call('POST', '/api/farm/fields', { name, areaHa, location, tenureCode, soil });
o = await call('GET', '/api/farm/options');
const field = n => o.fields.find(f => f.name.startsWith(n)).id;

const crop = (code, cropCode, variety, areaHa, f, planted, harvest, yieldHa, price, unit, status, bi, bl, bo, season = '2026/27') =>
  call('POST', '/api/farm', { code, cropCode, variety, season, fieldId: field(f), areaHa, plantedOn: day(planted), expectedHarvest: day(harvest), expectedYield: yieldHa, expectedPrice: price, unit, status, budgetInputs: bi, budgetLabour: bl, budgetOther: bo });
const maize = (await crop('M-2627-A', 'MAIZE', 'SC727', 10, 'Top', -55, 95, 6000, 0.3, 'kg', 'PLANNED', 6000, 1200, 800)).id;
const soya = (await crop('S-2627-A', 'SOYA', 'Safari', 8, 'River', -45, 110, 2800, 0.5, 'kg', 'PLANNED', 3200, 700, 500)).id;
const act = (id, d, kindCode, category, extra = {}) => call('POST', `/api/farm/${id}/activities`, { date: day(d), kindCode, category, ...extra });
await act(maize, -60, 'LAND_PREP', 'OTHER', { amount: 450, accountId: bank, description: 'Tractor hire, ploughing and discing' });
await act(maize, -55, 'PLANTING', 'INPUT', { productId: product('Maize seed SC727 10kg'), quantity: 25 });
await act(maize, -55, 'BASAL', 'INPUT', { productId: product('Compound D 50kg'), quantity: 40, description: '4 bags per hectare' });
await act(maize, -30, 'WEEDING', 'LABOUR', { amount: 380, accountId: bank, description: 'Eight casuals, three days' });
await act(maize, -22, 'TOP_DRESSING', 'INPUT', { productId: product('AN top dressing 50kg'), quantity: 30 });
await act(maize, -2, 'SPRAYING', 'INPUT', { productId: product('Dimethoate 1 litre'), quantity: 6, waitDays: 14, description: 'Stalk borer' });
await act(soya, -45, 'PLANTING', 'INPUT', { productId: product('Soya seed 25kg'), quantity: 10 });
await act(soya, -45, 'BASAL', 'INPUT', { productId: product('Compound D 50kg'), quantity: 24 });
await act(soya, -20, 'WEEDING', 'LABOUR', { amount: 520, accountId: bank });
// planned work: one late, so the list has something to show
const plan = (id, d, kindCode, note) => call('POST', `/api/farm/${id}/tasks`, { dueOn: day(d), kindCode, note });
await plan(maize, -1, 'SPRAYING', 'Scout the lower leaves and spray if armyworm is found');
await plan(maize, 4, 'TOP_DRESSING', 'AN, 3 bags a hectare');
await plan(maize, 95, 'HARVESTING', 'Start when moisture is below 14%');
await plan(soya, 9, 'WEEDING', 'Second weeding before flowering');
// casual labour: last week approved and paid, this week still to approve
for (const [name, dayRate, pieceUnit, pieceRate] of [['Tendai Moyo', 10, null, 0], ['Chipo Ncube', 10, null, 0], ['Farai Dube', 8, 'kg', 0.04]]) await call('POST', '/api/farm/labour/workers', { name, phone: '0772 000 ' + name.length, dayRate, pieceUnit, pieceRate });
// the demonstration accepts the suggested tax table; a real farm checks it first
const taxTemplate = (await call('GET', '/api/payroll/setup'))?.templates?.find(x => x.currencyCode === 'USD');
if (taxTemplate) await call('PUT', '/api/payroll/tables', { ...taxTemplate, source: undefined, confirmed: true });
const lopt = await call('GET', '/api/farm/labour/options');
const crew = [lopt.workers.find(w => w.name === 'Tendai Moyo'), lopt.workers.find(w => w.name === 'Chipo Ncube'), lopt.workers.find(w => w.name === 'Farai Dube')];
const monday = new Date(Date.now() - ((new Date().getDay() + 6) % 7) * 86400000);
const at = n => new Date(monday.getTime() + n * 86400000).toLocaleDateString('en-CA');
for (const w of crew.slice(0, 2)) for (const n of [-7, -6, -5, -4]) await call('POST', '/api/farm/labour', { cropId: maize, workerId: w.id, workDate: at(n), kindCode: 'WEEDING', days: 1 });
await call('POST', '/api/farm/labour', { cropId: soya, workerId: crew[2].id, workDate: at(-3), kindCode: 'WEEDING', pieces: 400 });
await call('POST', '/api/farm/labour/approve', { from: at(-7), to: at(-1) });
await call('POST', '/api/farm/labour/pay', { from: at(-7), to: at(-1), accountId: bank });
for (const w of crew.slice(0, 2)) for (const n of [0, 1]) await call('POST', '/api/farm/labour', { cropId: soya, workerId: w.id, workDate: at(n), kindCode: 'WEEDING', days: 1 });
const last = (await crop('M-2526-B', 'MAIZE', 'PAN53', 6, 'Top', -330, -200, 5500, 0.28, 'kg', 'PLANNED', 3000, 700, 500, '2025/26')).id;
await act(last, -330, 'PLANTING', 'INPUT', { productId: product('Maize seed SC727 10kg'), quantity: 15 });
await act(last, -300, 'WEEDING', 'LABOUR', { amount: 300, accountId: bank });
await call('POST', `/api/farm/${last}/harvests`, { date: day(-200), quantity: 31500, gradeCode: 'A', unitValue: 0.28, productId: product('Maize grain (kg)'), notes: 'Delivered to the silo' });

for (const [d, mm] of [[-40, 18], [-33, 42.5], [-28, 12], [-20, 31], [-15, 8], [-9, 27.5], [-4, 15]]) await call('POST', '/api/farm/rain', { rainDate: day(d), mm });

const herd = async (tag, speciesCode, extra) => (await call('POST', '/api/farm/livestock', { tag, speciesCode, ...extra })).id;
const layers = await herd('Layers house 1', 'LAYERS', { quantity: 800, breed: 'Lohmann Brown', sex: 'FEMALE', bornOn: day(-200), source: 'Hatchery' });
const goats = await herd('Goats camp A', 'GOATS', { quantity: 34, breed: 'Boer', sex: 'MIXED', fieldId: field('Paddock') });
const cow = await herd('ZW-0142', 'CATTLE', { quantity: 1, breed: 'Brahman', sex: 'FEMALE', bornOn: day(-1500), fieldId: field('Paddock') });
const bull = await herd('ZW-0007', 'CATTLE', { quantity: 1, breed: 'Brahman', sex: 'MALE', bornOn: day(-1900), fieldId: field('Paddock') });
const ev = (id, d, kindCode, extra = {}) => call('POST', `/api/farm/livestock/${id}/events`, { date: day(d), kindCode, ...extra });
await ev(layers, -30, 'VACCINATION', { productId: product('Newcastle vaccine dose'), productQuantity: 800, nextDue: day(6), notes: 'Newcastle booster' });
await ev(layers, -10, 'DEATH', { quantity: 6, notes: 'Heat' });
await ev(goats, -20, 'BIRTH', { quantity: 5 });
await ev(goats, -45, 'DIPPING', { productId: product('Cattle dip 20 litre'), productQuantity: 1, nextDue: day(-3), notes: 'Fortnightly dip' });
await ev(cow, -90, 'WEIGHT', { weightKg: 395 });
await ev(cow, -2, 'WEIGHT', { weightKg: 418 });
await ev(cow, -60, 'SERVICE', { notes: 'Served by ZW-0007' });
await ev(cow, -5, 'PREGNANCY', { nextDue: day(21), notes: 'Confirmed in calf' });
await ev(bull, -40, 'WEIGHT', { weightKg: 640 });
const calfDam = await herd('ZW-0150', 'CATTLE', { quantity: 1, breed: 'Brahman', sex: 'FEMALE', bornOn: day(-1700), fieldId: field('Paddock') });
await ev(calfDam, -12, 'BIRTH', { offspringTag: 'ZW-0188', offspringSex: 'MALE', notes: 'Easy birth' });
for (let n = 7; n >= 1; n--) await ev(layers, -n, 'EGGS', { quantity: 560 + n * 4 });
await ev(layers, -60, 'WEIGHT', { weightKg: 1.4 });
await ev(layers, -2, 'WEIGHT', { weightKg: 1.95 });
// last season's maize was sold from stock against that crop
const buyer = (await call('GET', '/api/customers?size=50')).items.find(c => c.name === 'Grain Marketing Co').id;
const grain = await call('POST', `/api/farm/${last}/sell`, { date: day(-190), customerId: buyer, productId: product('Maize grain (kg)'), quantity: 24000, price: 0.32 });
if (grain?.invoiceId) await call('POST', `/api/trade/invoices/${grain.invoiceId}/post`);
if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration farm "Chigumba Farm" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
