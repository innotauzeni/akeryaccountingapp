// Rentals plus: owners and statements, maintenance, meters and readings, lease extras, extending, reports: API=http://localhost:8195 node tests/rental-plus-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8195';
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

const email = `rentp-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `RentP ${run}`, companyName: 'RentP Co', baseCurrency: 'USD', fullName: 'Landlord', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2025', startDate: '2025-01-01' });
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Tenant One', paymentTermsDays: 7, active: true });
const options = (await call('GET', '/api/rentals/options')).body;
const one = options.tenants[0].id;
const bank = options.accounts.find(a => a.name.startsWith('1110 ')).id;

// owner, property, units
const owner = await call('POST', '/api/rentals/owners', { name: 'Mrs Moyo', phone: '0771000000', feePercent: 10, active: true });
check('owner created', owner.status === 200, owner);
const owners = (await call('GET', '/api/rentals/owners')).body.items;
const ownerId = owners[0].id;
check('owner listed with fee', owners.length === 1 && owners[0].feePercent === 10, owners);
check('bad fee refused', (await call('POST', '/api/rentals/owners', { name: 'X', feePercent: 150 })).status === 400);
await call('POST', '/api/rentals/properties', { code: 'AVN', name: 'Avondale flats', address: '1 King George Rd' });
const property = (await call('GET', '/api/rentals/properties')).body.properties[0].id;
await call('POST', `/api/rentals/properties/${property}/units`, { code: 'F1', currencyCode: 'USD', askingRent: 400 });
await call('POST', `/api/rentals/properties/${property}/units`, { code: 'F2', currencyCode: 'USD', askingRent: 350 });
const units = (await call('GET', '/api/rentals/properties')).body.units;
check('property assigned to owner', (await call('PUT', `/api/rentals/properties/${property}/owner`, { ownerId })).status === 200
  && (await call('GET', '/api/rentals/properties')).body.properties[0].ownerId === ownerId);

// lease with extra charge
const lease = (await call('POST', '/api/rentals/leases', { unitId: units[0].id, customerId: one, startDate: '2026-01-01', endDate: '2026-12-31', rent: 400, frequency: 'MONTHLY', escalationPercent: 0, depositRequired: 0 })).body;
const url = `/api/rentals/leases/${lease.id}`;
check('extra charges saved', (await call('PUT', `${url}/extras`, { charges: [{ description: 'Service charge', amount: 50 }] })).status === 200);
check('extras shown on lease', (await call('GET', url)).body.extras?.length === 1);
const due = (await call('GET', '/api/rentals/billing?upTo=2026-02-28')).body;
check('billing includes extras', due.length === 2 && due[0].amount === 400 && due[0].extras === 50, due);
const billed = await call('POST', '/api/rentals/billing', { upTo: '2026-02-28', post: true, periods: due });
check('rent invoices posted', billed.status === 200 && billed.body.posted === 2, billed);
const invoices = (await call('GET', '/api/trade/invoices')).body.items;
check('invoice total is rent plus extras', invoices.every(i => i.total === 450), invoices.map(i => i.total));
await call('POST', '/api/payments/receipts', { partyId: one, bankAccountId: bank, paymentDate: '2026-02-05', currencyCode: 'USD', amount: 450, allocations: [{ documentId: invoices.at(-1).id, amount: 450 }] });

// statement for the lease
const st = (await call('GET', `${url}/statement`)).body;
check('tenant statement balance', st.lines.length === 3 && st.balance === 450, st);

// owner statement
const os = (await call('GET', `/api/rentals/statements?ownerId=${ownerId}&from=2026-01-01&to=2026-12-31`)).body;
const g = os.groups?.[0] ?? os.currencies?.[0] ?? os;
check('owner statement has collected rent', JSON.stringify(os).includes('450'), os);

// maintenance
const m = await call('POST', '/api/rentals/maintenance', { propertyId: property, unitId: units[0].id, title: 'Leaking tap', priority: 'URGENT', status: 'OPEN', chargeTo: 'OWNER', reportedOn: '2026-02-10' });
check('maintenance logged', m.status === 200, m);
const mid = (await call('GET', '/api/rentals/maintenance')).body.items[0]?.id;
check('maintenance done with cost', (await call('PUT', `/api/rentals/maintenance/${mid}`, { propertyId: property, unitId: units[0].id, title: 'Leaking tap', priority: 'URGENT', status: 'DONE', chargeTo: 'OWNER', cost: 30, currencyCode: 'USD', completedOn: '2026-02-12', reportedOn: '2026-02-10' })).status === 200);
const os2 = (await call('GET', `/api/rentals/statements?ownerId=${ownerId}&from=2026-01-01&to=2026-12-31`)).body;
check('repair charged to the owner', JSON.stringify(os2).includes('30'), os2);

// meters
const meter = await call('POST', '/api/rentals/meters', { unitId: units[0].id, kind: 'WATER', name: 'Water', measure: 'm3', rate: 2, currencyCode: 'USD', openingReading: 100 });
check('meter created', meter.status === 200, meter);
const meterId = (await call('GET', '/api/rentals/meters')).body.items[0].id;
check('reading below the last refused', (await call('POST', '/api/rentals/readings', { meterId, readOn: '2026-02-20', reading: 90 })).status === 400);
check('reading saved', (await call('POST', '/api/rentals/readings', { meterId, readOn: '2026-02-20', reading: 110 })).status === 200);
const reads = (await call('GET', '/api/rentals/readings')).body.items;
check('reading amount is quantity times rate', reads[0].quantity === 10 && reads[0].amount === 20, reads);
const bill = await call('POST', '/api/rentals/readings/bill');
check('utility invoice drafted', bill.status === 200, bill);
check('billed reading cannot be deleted', (await call('DELETE', `/api/rentals/readings/${reads[0].id}`)).status === 400);

// extend + expiring
check('extend must go later', (await call('POST', `${url}/extend`, { endDate: '2026-06-30' })).status === 400);
check('lease extended with new rent', (await call('POST', `${url}/extend`, { endDate: '2027-12-31', rent: 420 })).status === 200 && (await call('GET', url)).body.lease.rent === 420);
check('expiring list', (await call('GET', '/api/rentals/leases/expiring?days=730')).body.length === 1);

// reports
const occ = (await call('GET', '/api/rentals/reports/occupancy')).body;
check('occupancy report', occ.length === 1 && occ[0].units === 2 && occ[0].occupied === 1 && occ[0].vacant === 1, occ);
const arr = (await call('GET', '/api/rentals/reports/arrears')).body;
check('arrears report', Array.isArray(arr), arr);
const perf = (await call('GET', '/api/rentals/reports/performance?from=2026-01-01&to=2026-12-31')).body;
check('performance report', perf.length >= 1 && perf[0].repairs === 30, perf);

// payout
const po = await call('POST', '/api/rentals/statements/payouts', { ownerId, from: '2026-01-01', to: '2026-12-31', currencyCode: 'USD', paidOn: '2026-12-31', reference: 'TRF1' });
check('payout recorded', po.status === 200, po);
check('overlapping payout refused', (await call('POST', '/api/rentals/statements/payouts', { ownerId, from: '2026-06-01', to: '2026-12-31', currencyCode: 'USD', paidOn: '2026-12-31' })).status === 400);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
