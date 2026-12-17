// A demonstration building contractor: two jobs on site and one tender, priced bills of quantities, a programme, workers with a week of hours,
// materials and plant sent to site, a subcontractor, a variation, progress claimed and the site diary. Everything is invented.
//
//   node tools/demo/construction-seed.mjs --api http://localhost:8195 --email owner@build-demo.example --password ...
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const EMAIL = arg('email', 'owner@build-demo.example');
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
await call('POST', '/api/public/signup', { organisationName: 'Matobo Builders', companyName: 'Matobo Builders', baseCurrency: 'USD', fullName: 'Tapiwa Banda', email: EMAIL, password: PASSWORD, modules: ['CONSTRUCTION'] });
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD }))?.accessToken;
if (!token) { console.error('Could not sign in\n' + failures.join('\n')); process.exit(1); }
const me = await call('GET', '/api/me');
company = me.companyId; branch = me.companies[0].branches[0].id;
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
for (const name of ['Mazoe Estates', 'Khumalo Family Trust', 'Ruwa Town Council']) await call('POST', '/api/customers', { name, paymentTermsDays: 30, active: true });
for (const name of ['Spark Electricals', 'Bulawayo Hardware', 'Flow Plumbing']) await call('POST', '/api/suppliers', { name, paymentTermsDays: 30, active: true });
let o = await call('GET', '/api/construction/options');
const client = n => o.clients.find(c => c.name === n).id, supplier = n => o.suppliers.find(c => c.name === n).id;
const bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;

for (const [code, name, price] of [['CEM', 'Cement 50kg', 9], ['BRK', 'Common bricks (1000)', 85], ['ROOF', 'IBR roofing sheet 3m', 14], ['SAND', 'River sand (m3)', 22]]) await call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: price * 1.3, purchasePrice: price, trackStock: true, active: true });
o = await call('GET', '/api/construction/options');
const product = n => o.products.find(p => p.name.startsWith(n)).id;
const stock = await call('POST', '/api/trade/bills', { partyId: supplier('Bulawayo Hardware'), documentDate: day(-40), currencyCode: 'USD', taxInclusive: false, lines: [['Cement', 800, 9], ['Common bricks', 60, 85], ['IBR', 400, 14], ['River sand', 120, 22]].map(([n, q, p]) => ({ productId: product(n), description: n, quantity: q, unitPrice: p })) });
if (stock?.id) await call('POST', `/api/trade/bills/${stock.id}/post`);

const job = async (code, name, who, typeCode, site, status, start, end) => (await call('POST', '/api/construction', { code, name, clientId: client(who), typeCode, site, manager: 'Tapiwa Banda', status, retentionPct: 5, startDate: day(start), endDate: day(end) })).id;
const item = (id, section, description, unit, quantity, rate, costRate, category) => call('POST', `/api/construction/${id}/boq`, { section, description, unit, quantity, rate, costRate, category });
const houses = await job('J-101', 'Six staff houses', 'Mazoe Estates', 'HOUSE', 'Mazoe Citrus Estate', 'ACTIVE', -45, 75);
for (const x of [['Foundations', 'Excavate and pour strip footings', 'm3', 90, 160, 105, 'PLANT'], ['Superstructure', 'Brickwork to walls', 'm2', 1100, 24, 15, 'MATERIAL'], ['Superstructure', 'Builders and hands', 'house', 6, 2600, 1800, 'LABOUR'], ['Roof', 'Timber and IBR roof', 'house', 6, 2100, 1500, 'MATERIAL'], ['Services', 'Electrical installation', 'house', 6, 900, 650, 'SUBCONTRACT']]) await item(houses, ...x);
const clinic = await job('J-102', 'Ruwa clinic extension', 'Ruwa Town Council', 'COMMERCIAL', 'Ruwa', 'ACTIVE', -90, -5);
for (const x of [['Structure', 'Concrete frame and slab', 'm2', 220, 120, 82, 'MATERIAL'], ['Structure', 'Labour', 'sum', 1, 9800, 7200, 'LABOUR'], ['Services', 'Plumbing', 'sum', 1, 4200, 3100, 'SUBCONTRACT']]) await item(clinic, ...x);
const house = await job('T-018', 'Double storey residence (tender)', 'Khumalo Family Trust', 'HOUSE', 'Burnside, Bulawayo', 'PLANNED', 20, 260);
for (const x of [['Substructure', 'Foundations and slab', 'sum', 1, 14500, 10800, 'MATERIAL'], ['Superstructure', 'Walls, floor and roof', 'sum', 1, 38000, 29000, 'MATERIAL'], ['Finishes', 'Plaster, tiling and paint', 'sum', 1, 17500, 12600, 'LABOUR']]) await item(house, ...x);

for (const [name, a, b, p, who] of [['Site setup and setting out', -45, -40, 100, 'Foreman'], ['Foundations', -40, -22, 100, 'Team A'], ['Walls', -21, 10, 65, 'Team A'], ['Roofing', 5, 30, 0, 'Team B'], ['Electrical and plumbing', 20, 50, 0, 'Spark Electricals'], ['Finishes and handover', 45, 75, 0, 'All']]) await call('POST', `/api/construction/${houses}/tasks`, { name, startOn: day(a), endOn: day(b), progress: p, responsible: who });
const plan = (await call('GET', `/api/construction/${houses}`)).tasks;
const named = n => plan.find(t => t.name === n);
for (const [name, ...after] of [['Foundations', 'Site setup and setting out'], ['Walls', 'Foundations'], ['Roofing', 'Walls'], ['Electrical and plumbing', 'Walls'], ['Finishes and handover', 'Roofing', 'Electrical and plumbing']]) {
  const t = named(name);
  await call('PUT', `/api/construction/${houses}/tasks/${t.id}`, { name: t.name, startOn: t.startOn, endOn: t.endOn, progress: t.progress, responsible: t.responsible, after: after.map(a => named(a).id) });
}

for (const [name, tradeCode, hourRate] of [['Peter Sibanda', 'FOREMAN', 5], ['John Ncube', 'BUILDER', 4], ['Sam Dube', 'CARPENTER', 3.8], ['Mary Moyo', 'GENERAL', 2.2], ['Blessing Zhou', 'GENERAL', 2.2]]) await call('POST', '/api/construction/workers', { name, tradeCode, hourRate });
o = await call('GET', '/api/construction/options');
// the demonstration accepts the suggested tax table; a real company checks it first
const template = (await call('GET', '/api/payroll/setup'))?.templates?.find(t => t.currencyCode === 'USD');
if (template) await call('PUT', '/api/payroll/tables', { ...template, source: undefined, confirmed: true });
const monday = new Date(Date.now() - ((new Date().getDay() + 6) % 7) * 86400000);
const lastMonday = n => new Date(monday.getTime() - 7 * 86400000 + n * 86400000).toISOString().slice(0, 10);
await call('PUT', `/api/construction/${houses}/timesheet`, { cells: o.workers.flatMap(w => [0, 1, 2, 3, 4].map(i => ({ workerId: w.id, workDate: lastMonday(i), hours: 8, overtime: i === 4 ? 2 : 0 }))) });
await call('POST', `/api/construction/${houses}/timesheet/approve`, { from: lastMonday(0), to: lastMonday(6) });

for (const [n, q] of [['Cement', 260], ['Common bricks', 28], ['River sand', 45]]) await call('POST', `/api/construction/${houses}/issues`, { kind: 'MATERIAL', date: day(-12), productId: product(n), quantity: q });
await call('POST', `/api/construction/${houses}/issues`, { kind: 'PLANT', date: day(-30), description: 'Excavator', quantity: 6, rate: 180 });
for (const [n, q] of [['Cement', 420], ['River sand', 60]]) await call('POST', `/api/construction/${clinic}/issues`, { kind: 'MATERIAL', date: day(-30), productId: product(n), quantity: q });
await call('POST', `/api/construction/${clinic}/issues`, { kind: 'PLANT', date: day(-50), description: 'Tower hoist and mixer', quantity: 1, rate: 27000 });

await call('POST', `/api/construction/${houses}/subcontracts`, { supplierId: supplier('Spark Electricals'), scope: 'Wiring and fittings to six houses', amount: 3900, retentionPct: 5 });
await call('POST', `/api/construction/${houses}/variations`, { description: 'Add a verandah to each house', amount: 3600, cost: 2400, days: 10 });
for (const [id, done] of [[houses, [100, 65, 45, 0, 0]], [clinic, [100, 90, 80]]]) {
  const d = await call('GET', `/api/construction/${id}`);
  for (let i = 0; i < d.boq.length; i++) await call('POST', `/api/construction/${id}/boq/${d.boq[i].id}/progress?percent=${done[i] ?? 0}`);
  const claim = await call('POST', `/api/construction/${id}/claims`, { date: day(-3) });
  if (claim?.invoiceId) await call('POST', `/api/trade/invoices/${claim.invoiceId}/post`);
}
await call('POST', `/api/construction/${houses}/diary`, { entryDate: day(-1), weather: 'Sunny, 27C', workers: 11, workDone: 'Walls to window level on houses 4 and 5', delays: 'Brick delivery two hours late', safety: 'Toolbox talk on scaffolding' });
if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration company "Matobo Builders" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
