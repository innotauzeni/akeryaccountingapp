// Rentals: properties, leases, deposits and billing through sales invoices: node tests/rental-smoke.mjs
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

const email = `rent-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Rent ${run}`, companyName: 'Rent Co', baseCurrency: 'USD', fullName: 'Landlord', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2025', startDate: '2025-01-01' });
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Tenant One', paymentTermsDays: 7, active: true });
await call('POST', '/api/customers', { name: 'Tenant Two', paymentTermsDays: 7, active: true });
const o = async () => (await call('GET', '/api/rentals/options')).body;
const options = await o();
const [one, two] = options.tenants.map(t => t.id);
const bank = options.accounts.find(a => a.name.startsWith('1110 ')).id;
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;

check('property', (await call('POST', '/api/rentals/properties', { code: 'AVN', name: 'Avondale flats', address: '1 King George Rd' })).status === 200);
const property = (await call('GET', '/api/rentals/properties')).body.properties[0].id;
await call('POST', `/api/rentals/properties/${property}/units`, { code: 'F1', currencyCode: 'USD', askingRent: 400 });
await call('POST', `/api/rentals/properties/${property}/units`, { code: 'F2', currencyCode: 'USD', askingRent: 350 });
const units = (await call('GET', '/api/rentals/properties')).body.units;
check('units added and vacant', units.length === 2 && units.every(u => !u.occupant), units);

const terms = { unitId: units[0].id, customerId: one, startDate: '2026-01-31', rent: 400, frequency: 'MONTHLY', escalationPercent: 10, depositRequired: 400 };
const lease = await call('POST', '/api/rentals/leases', terms);
check('lease created', lease.status === 200, lease);
check('a let unit cannot be let again', (await call('POST', '/api/rentals/leases', { ...terms, customerId: two })).status === 400);
const url = `/api/rentals/leases/${lease.body.id}`;
const view = async () => (await call('GET', url)).body;

const money = (kind, amount, extra = {}) => call('POST', `${url}/deposit`, { kind, date: '2026-02-01', amount, accountId: bank, ...extra });
check('deposit received', (await money('RECEIVE', 400)).status === 200 && (await bal('2250')) === -400 && (await view()).lease.depositHeld === 400);
check('cannot refund more than held', (await money('REFUND', 500)).status === 400);

let due = (await call('GET', '/api/rentals/billing?upTo=2026-03-31')).body;
check('three months due, no date drift', due.length === 3 && due.map(d => d.periodStart).join() === '2026-01-31,2026-02-28,2026-03-31', due);
const run1 = await call('POST', '/api/rentals/billing', { upTo: '2026-03-31', post: true, periods: due.slice(0, 2) });
check('two invoices raised and posted', run1.status === 200 && run1.body.created === 2 && run1.body.posted === 2, run1);
check('ledger: receivable and rental income', (await bal('1200')) === 800 && (await bal('4890')) === -800, await tb());
check('cannot bill a period twice', (await call('POST', '/api/rentals/billing', { upTo: '2026-03-31', post: true, periods: due.slice(0, 2) })).status === 400);
check('arrears on the lease', (await view()).lease.arrears === 800 && (await view()).charges.length === 2, await view());
const invoices = (await call('GET', '/api/trade/invoices')).body.items;
await call('POST', '/api/payments/receipts', { partyId: one, bankAccountId: bank, paymentDate: '2026-03-01', currencyCode: 'USD', amount: 400, allocations: [{ documentId: invoices.at(-1).id, amount: 400 }] });
check('a receipt reduces the arrears', (await view()).lease.arrears === 400, (await view()).lease);

const later = (await call('GET', '/api/rentals/billing?upTo=2027-01-31')).body;
check('rent rises 10% on the anniversary', later.at(-1).periodStart === '2027-01-31' && later.at(-1).amount === 440 && later.at(-2).amount === 400, later.slice(-2));
const cancelled = invoices.find(i => i.date === '2026-02-28').id;
await call('POST', `/api/trade/invoices/${cancelled}/cancel`, { date: '2026-03-02' });
check('a cancelled invoice can be billed again', (await call('GET', '/api/rentals/billing?upTo=2026-03-31')).body.length === 2);

check('part of the deposit kept for damage', (await money('DEDUCT', 100, { note: 'Broken window' })).status === 200 && (await bal('2250')) === -300);
check('the rest refunded', (await money('REFUND', 300)).status === 200 && (await bal('2250')) === 0);
check('lease ended', (await call('POST', `${url}/end`, { date: '2026-03-15' })).status === 200);
check('nothing billed after it ends', (await call('GET', '/api/rentals/billing?upTo=2026-12-31')).body.every(d => d.periodStart <= '2026-03-15'));
check('unit can be let again', (await call('POST', '/api/rentals/leases', { ...terms, customerId: two, startDate: '2026-04-01' })).status === 200);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
