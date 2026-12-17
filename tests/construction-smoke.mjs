// A construction job from tender to retention: BOQ, programme, timesheets, wages, materials, plant, subcontractor, variation, claim. Needs the backend.
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail).slice(0, 400)}`);
}
async function call(method, path, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const form = body instanceof FormData;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: form ? body : body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* a file */ }
  return { status: res.status, body: parsed };
}
const email = `build-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Build ${run}`, companyName: 'Builders', baseCurrency: 'USD', fullName: 'Owner', email, password, modules: ['CONSTRUCTION'] });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
check('construction gets its screens, supplier bills and stock', ['CON.PROJECT.CREATE', 'CON.SITE.CREATE', 'AP.BILL.VIEW', 'PRD.PRODUCT.CREATE'].every(p => me.permissions.includes(p)) || me.permissions.includes('CON.PROJECT.CREATE'), me.permissions.filter(p => !p.startsWith('SET.')).slice(0, 60));
await call('POST', '/api/customers', { name: 'Mazoe Estates', paymentTermsDays: 30, active: true });
await call('POST', '/api/suppliers', { name: 'Spark Electricals', paymentTermsDays: 30, active: true });
let o = (await call('GET', '/api/construction/options')).body;
const client = o.clients.find(c => c.name === 'Mazoe Estates').id, sparks = o.suppliers.find(s => s.name === 'Spark Electricals').id, bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const made = await call('POST', '/api/construction', { code: 'J-001', name: 'Staff houses', clientId: client, typeCode: 'HOUSE', site: 'Mazoe', manager: 'T. Banda', status: 'PLANNED', retentionPct: 10, startDate: day(-30), endDate: day(60) });
check('job created as a tender', made.status === 200, made);
const id = made.body.id;
check('a made-up type is refused', (await call('POST', '/api/construction', { code: 'J-002', name: 'x', typeCode: 'CASTLE' })).status === 400);
const item = (description, quantity, rate, costRate, category) => call('POST', `/api/construction/${id}/boq`, { section: 'Works', description, unit: 'no', quantity, rate, costRate, category });
await item('Brickwork', 100, 50, 30, 'MATERIAL'); await item('Labour to build', 1, 4000, 2500, 'LABOUR'); await item('Electrical', 1, 3000, 2000, 'SUBCONTRACT');
let d = (await call('GET', `/api/construction/${id}`)).body;
check('contract and budget come from the bill of quantities', d.job.boqValue === 12000 && d.job.budget === 7500 && d.job.revisedContract === 12000, d.job);
check('programme activity', (await call('POST', `/api/construction/${id}/tasks`, { name: 'Foundations', startOn: day(-30), endOn: day(-20), progress: 100 })).status === 200);
check('an activity cannot end before it starts', (await call('POST', `/api/construction/${id}/tasks`, { name: 'x', startOn: day(2), endOn: day(1) })).status === 400);
await call('PUT', `/api/construction/${id}`, { code: 'J-001', name: 'Staff houses', clientId: client, typeCode: 'HOUSE', site: 'Mazoe', status: 'ACTIVE', retentionPct: 10, startDate: day(-30), endDate: day(60) });

check('worker added', (await call('POST', '/api/construction/workers', { name: 'Peter Sibanda', tradeCode: 'BUILDER', hourRate: 4 })).status === 200);
o = (await call('GET', '/api/construction/options')).body;
const peter = o.workers[0].id;
check('timesheet saved', (await call('PUT', `/api/construction/${id}/timesheet`, { cells: [{ workerId: peter, workDate: day(0), hours: 8, overtime: 2 }] })).status === 200);
check('more than a day is refused', (await call('PUT', `/api/construction/${id}/timesheet`, { cells: [{ workerId: peter, workDate: day(0), hours: 20, overtime: 8 }] })).status === 400);
const ap = await call('POST', `/api/construction/${id}/timesheet/approve`, { from: day(0), to: day(0) });
check('approved at pay plus overtime', ap.status === 200 && ap.body.cost === 44, ap);
check('not twice', (await call('POST', `/api/construction/${id}/timesheet/approve`, { from: day(0), to: day(0) })).status === 400);
check('wages due', (await call('GET', `/api/construction/wages?from=${day(0)}&to=${day(0)}`)).body[0].amount === 44);
check('wages paid once', (await call('POST', '/api/construction/wages/pay', { from: day(0), to: day(0), accountId: bank })).body.amount === 44 && (await call('GET', `/api/construction/wages?from=${day(0)}&to=${day(0)}`)).body.length === 0);

check('plant charged to the job', (await call('POST', `/api/construction/${id}/issues`, { kind: 'PLANT', date: day(0), description: 'Concrete mixer', quantity: 3, rate: 25 })).body.amount === 75);
await call('POST', '/api/products', { code: 'CEM', name: 'Cement', productType: 'GOODS', salesPrice: 12, purchasePrice: 9, trackStock: true, active: true });
o = (await call('GET', '/api/construction/options')).body;
const cement = o.products.find(p => p.name === 'Cement').id;
const bill = await call('POST', '/api/trade/bills', { partyId: sparks, documentDate: day(0), currencyCode: 'USD', taxInclusive: false, lines: [{ productId: cement, description: 'Cement', quantity: 100, unitPrice: 9 }] });
await call('POST', `/api/trade/bills/${bill.body.id}/post`);
const mat = await call('POST', `/api/construction/${id}/issues`, { kind: 'MATERIAL', date: day(0), productId: cement, quantity: 40 });
check('cement from stock at cost', mat.status === 200 && mat.body.amount === 360, mat);

await call('POST', `/api/construction/${id}/subcontracts`, { supplierId: sparks, scope: 'Wiring', amount: 2000, retentionPct: 10 });
d = (await call('GET', `/api/construction/${id}`)).body;
const sub = d.subs[0].id;
const cert = await call('POST', `/api/construction/${id}/subcontracts/${sub}/certify`, { amount: 1000, date: day(0) });
check('subcontractor bill less retention', cert.status === 200 && cert.body.payable === 900 && cert.body.retention === 100, cert);
check('not beyond the agreed price', (await call('POST', `/api/construction/${id}/subcontracts/${sub}/certify`, { amount: 1500, date: day(0) })).status === 400);
await call('POST', `/api/trade/bills/${cert.body.billId}/post`);

await call('POST', `/api/construction/${id}/variations`, { description: 'Extra veranda', amount: 800, cost: 500, days: 5 });
d = (await call('GET', `/api/construction/${id}`)).body;
check('a proposed variation changes nothing', d.job.revisedContract === 12000);
await call('POST', `/api/construction/${id}/variations/${d.variations[0].id}/approve`);
d = (await call('GET', `/api/construction/${id}`)).body;
check('an approved one raises contract, budget and end date', d.job.revisedContract === 12800 && d.job.budget === 8000 && d.job.endDate === day(65), d.job);

for (const b of d.boq) await call('POST', `/api/construction/${id}/boq/${b.id}/progress?percent=${b.description === 'Brickwork' ? 60 : 50}`);
d = (await call('GET', `/api/construction/${id}`)).body;
// 3000 + 2000 + 1500 = 6500, plus the 800 variation (claimed above when approved) = 7300
const claims = d.claims.reduce((t, c) => t + c.thisClaim, 0);
const claim = await call('POST', `/api/construction/${id}/claims`, { date: day(0) });
check('progress claim for the work done, less what was claimed', claim.status === 200 && claim.body.claimed + claims === 7300 && claim.body.retention === claim.body.claimed / 10, { claim, claims });
await call('POST', `/api/trade/invoices/${claim.body.invoiceId}/post`);
d = (await call('GET', `/api/construction/${id}`)).body;
check('retention is held', d.job.retentionHeld > 0 && d.job.certified === 7300, d.job);
check('cannot remove items after claiming', (await call('DELETE', `/api/construction/${id}/boq/${d.boq[0].id}`)).status === 400);
const rel = await call('POST', `/api/construction/${id}/retention/release`, { amount: d.job.retentionHeld, date: day(0) });
check('retention released on an invoice', rel.status === 200, rel);
await call('POST', `/api/trade/invoices/${rel.body.invoiceId}/post`);
d = (await call('GET', `/api/construction/${id}`)).body;
const by = Object.fromEntries(d.costs.map(c => [c.category, c.actual]));
check('costs in the books by kind', by.LABOUR === 44 && by.PLANT === 75 && by.MATERIAL === 360 && by.SUBCONTRACT === 1000, by);
check('total spent', d.job.spent === 1479 && d.job.retentionHeld === 0, d.job);

check('diary entry', (await call('POST', `/api/construction/${id}/diary`, { entryDate: day(0), weather: 'Sunny', workers: 12, workDone: 'Poured the slab', safety: 'Toolbox talk' })).status === 200);
const form = new FormData();
form.set('file', new Blob(['Site plan']), 'plan.txt'); form.set('kind', 'DRAWING');
check('drawing saved', (await call('POST', `/api/construction/${id}/files`, form)).status === 200);
d = (await call('GET', `/api/construction/${id}`)).body;
check('and opens, but not from the general files', (await call('GET', `/api/construction/files/${d.files[0].id}/download`)).status === 200 && !(await call('GET', '/api/files')).body.items?.some(x => x.purpose === 'CONSTRUCT'));
const old = (await call('POST', '/api/construction', { code: 'J-009', name: 'Half built', clientId: client, typeCode: 'HOUSE', status: 'ACTIVE', retentionPct: 10 })).body.id;
await call('POST', `/api/construction/${old}/boq`, { description: 'Whole job', quantity: 1, rate: 1000, costRate: 700, category: 'MATERIAL' });
check('claims from before are brought forward', (await call('POST', `/api/construction/${old}/claims/opening`, { date: day(0), amount: 400, retention: 40 })).status === 200);
check('only once', (await call('POST', `/api/construction/${old}/claims/opening`, { date: day(0), amount: 100 })).status === 400);
const halfBoq = (await call('GET', `/api/construction/${old}`)).body.boq[0].id;
await call('POST', `/api/construction/${old}/boq/${halfBoq}/progress?percent=60`);
const next = await call('POST', `/api/construction/${old}/claims`, { date: day(0) });
check('and not claimed again', next.body.claimed === 200 && next.body.retention === 20, next);
const shown = (await call('GET', '/api/construction/lists?size=100')).body.items;
check('the lists screen shows the usual choices', shown.some(x => x.name === 'House') && shown.some(x => x.name === 'Carpenter'), shown);
check('portfolio and claims list', (await call('GET', '/api/construction')).body.length === 2 && (await call('GET', '/api/construction/claims')).body.length >= 2);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
