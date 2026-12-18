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
if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration farm "Chigumba Farm" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
