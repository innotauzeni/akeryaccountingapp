// Warehouses, CRM, projects and manufacturing: node tests/operations-smoke.mjs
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
const email = `ops-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Ops ${run}`, companyName: 'Ops Co', baseCurrency: 'USD', fullName: 'Op', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
check('all four are on the menu', ['PRD.WAREHOUSE.EDIT', 'CRM.LEAD.CREATE', 'PRJ.PROJECT.CREATE', 'MFG.ORDER.POST'].every(p => me.permissions.includes(p)), me.permissions.length);
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
for (const [code, name, cost] of [['FLR', 'Flour', 2], ['YST', 'Yeast', 4], ['BRD', 'Bread', 0]]) {
  await call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: 3, purchasePrice: cost, trackStock: true, active: true });
}
const products = (await call('GET', '/api/trade-options')).body.products;
const id = code => products.find(p => p.name.startsWith(code + ' ')).id;
await call('POST', '/api/stock/adjustments', { date: '2026-01-02', reason: 'Opening', opening: true, lines: [{ productId: id('FLR'), quantity: 100, unitCost: 2 }, { productId: id('YST'), quantity: 10, unitCost: 4 }] });
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const balance = async code => (await tb()).find(r => r.code === code)?.closing ?? 0;

// Warehouses
check('warehouse added', (await call('POST', '/api/warehouses', { code: 'BACK', name: 'Back room' })).status === 200);
let w = (await call('GET', '/api/warehouses')).body;
const back = w.warehouses[0].id;
check('everything starts in the main store', w.stock.find(s => s.code === 'FLR').main === 100, w.stock);
check('goods moved to a warehouse', (await call('POST', '/api/warehouses/move', { productId: id('FLR'), toId: back, quantity: 40, bin: 'A1' })).status === 200);
w = (await call('GET', '/api/warehouses')).body;
check('main store and warehouse add up to the branch', w.stock.find(s => s.code === 'FLR').main === 60 && w.places[0].quantity === 40 && w.places[0].bin === 'A1', w);
check('cannot move more than is there', (await call('POST', '/api/warehouses/move', { productId: id('FLR'), fromId: back, quantity: 41 })).status === 400);
check('a warehouse with goods cannot be switched off', (await call('PUT', `/api/warehouses/${back}`, { code: 'BACK', name: 'Back room', active: false })).status === 400);

// Manufacturing
const bom = { name: 'Loaves', productId: id('BRD'), quantity: 10, parts: [{ productId: id('FLR'), quantity: 5 }, { productId: id('YST'), quantity: 1 }] };
check('bill of materials saved', (await call('POST', '/api/manufacturing/boms', bom)).status === 200);
check('a product cannot be its own material', (await call('POST', '/api/manufacturing/boms', { ...bom, name: 'x', parts: [{ productId: id('BRD'), quantity: 1 }] })).status === 400);
const bomId = (await call('GET', '/api/manufacturing/boms')).body.boms[0].id;
await call('POST', '/api/manufacturing/orders', { bomId, quantity: 40, date: '2026-03-01' });
const order = async () => (await call('GET', '/api/manufacturing/orders')).body[0];
const absorbed = await balance('6900');
let r = await call('POST', `/api/manufacturing/orders/${(await order()).id}/complete`, { date: '2026-03-01', otherCost: 6 });
check('production completed', r.status === 200, r.body);
const done = await order();
check('materials costed from stock', done.status === 'COMPLETED' && done.materialCost === 56, done);
w = (await call('GET', '/api/warehouses')).body;
check('materials went out and goods came in', w.stock.find(s => s.code === 'FLR').total === 80 && w.stock.find(s => s.code === 'BRD').total === 40, w.stock);
check('labour is added to the value of the goods', (await balance('6900')) === absorbed - 6, [absorbed, await balance('6900')]);
await call('POST', '/api/manufacturing/orders', { bomId, quantity: 1000, date: '2026-03-02' });
check('not enough material is refused', (await call('POST', `/api/manufacturing/orders/${(await order()).id}/complete`, { date: '2026-03-02' })).status === 400);
check('a completed order can be undone', (await call('POST', `/api/manufacturing/orders/${done.id}/cancel`, { date: '2026-03-03' })).status === 200 && (await balance('6900')) === absorbed);

// CRM
await call('POST', '/api/crm/leads', { name: 'New Hotel', phone: '0771', source: 'Referral' });
const lead = (await call('GET', '/api/crm/leads')).body[0];
await call('POST', '/api/crm/opportunities', { title: 'Bread supply', leadId: lead.id, stage: 'PROSPECT', amount: 5000, probability: 30 });
await call('POST', '/api/crm/activities', { kind: 'CALL', subject: 'Ring the chef', dueDate: '2026-03-10', leadId: lead.id });
let crm = (await call('GET', '/api/crm/opportunities')).body;
check('opportunity in the pipeline', crm.opportunities[0].who === 'New Hotel', crm.opportunities);
check('an opportunity needs someone', (await call('POST', '/api/crm/opportunities', { title: 'x', stage: 'PROSPECT', amount: 1, probability: 1 })).status === 400);
const activity = (await call('GET', '/api/crm/activities')).body[0];
check('follow-up done', (await call('POST', `/api/crm/activities/${activity.id}/done`, { outcome: 'Wants a sample' })).status === 200);
check('lead becomes a customer', (await call('POST', `/api/crm/leads/${lead.id}/convert`)).status === 200);
check('only once', (await call('POST', `/api/crm/leads/${lead.id}/convert`)).status === 400);
const o = crm.opportunities[0];
await call('PUT', `/api/crm/opportunities/${o.id}`, { title: o.title, leadId: lead.id, partyId: (await call('GET', '/api/crm/leads')).body[0].partyId, stage: 'WON', amount: 5000, probability: 30 });
crm = (await call('GET', '/api/crm/opportunities')).body;
check('won counts as certain', crm.opportunities[0].stage === 'WON' && crm.opportunities[0].probability === 100, crm.opportunities[0]);

// Projects
const customer = (await call('GET', '/api/trade-options')).body.customers[0].id;
check('project created', (await call('POST', '/api/projects', { code: 'J001', name: 'Kitchen fit-out', partyId: customer, contractValue: 2000, costBudget: 900 })).status === 200);
check('code used once', (await call('POST', '/api/projects', { code: 'J001', name: 'Again' })).status === 400);
let project = (await call('GET', '/api/projects')).body.projects[0];
const accounts = (await call('GET', '/api/trade-options')).body;
const account = code => accounts.accounts.find(a => a.name.startsWith(code + ' ')).id;
await call('POST', '/api/cash/receive', { accountId: account('1110'), documentDate: '2026-03-05', currencyCode: 'USD', description: 'Deposit', lines: [{ accountId: account('4100'), amount: 800, costCentreId: project.costCentreId }] });
await call('POST', '/api/cash/spend', { accountId: account('1110'), documentDate: '2026-03-06', currencyCode: 'USD', description: 'Timber', lines: [{ accountId: account('6900'), amount: 300, costCentreId: project.costCentreId }] });
await call('POST', `/api/projects/${project.id}/tasks`, { title: 'Measure up' });
await call('POST', `/api/projects/${project.id}/time`, { workDate: '2026-03-06', person: 'Tendai', hours: 5, hourlyCost: 4 });
const view = (await call('GET', `/api/projects/${project.id}`)).body;
check('income and cost come from the books', view.project.income === 800 && view.project.cost === 300 && view.entries.length === 2, view.project);
check('time and tasks recorded', view.project.timeCost === 20 && view.project.openTasks === 1, view.project);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
