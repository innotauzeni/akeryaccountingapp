// Fleet: vehicles, drivers, fuel, services, papers, incidents, alerts and costs: API=http://localhost:8195 node tests/fleet-smoke.mjs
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
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

const email = `fleet-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Fleet ${run}`, companyName: 'Fleet Co', baseCurrency: 'USD', fullName: 'Fleet Boss', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const opts = async () => (await call('GET', '/api/fleet/options')).body;
const bank = (await opts()).accounts.find(a => a.name.startsWith('1110 '))?.id;

// drivers and vehicles
check('driver added', (await call('POST', '/api/fleet/drivers', { name: 'Tendai Moyo', phone: '0772000000', licenceNumber: 'L123', licenceClass: '2', licenceExpiry: day(10) })).status === 200);
const driverId = (await call('GET', '/api/fleet/drivers')).body.items[0].id;
const car = { code: 'T01', regNumber: 'ABC 1234', make: 'Isuzu', model: 'FTR', yearMade: 2019, vehicleType: 'TRUCK', fuelType: 'DIESEL', tankLitres: 200, capacityKg: 8000, odometer: 10000, driverId, status: 'ACTIVE' };
check('vehicle added', (await call('POST', '/api/fleet/vehicles', car)).status === 200);
check('duplicate registration refused', (await call('POST', '/api/fleet/vehicles', { ...car, code: 'T02' })).status === 400);
const vehicles = (await call('GET', '/api/fleet/vehicles')).body.items;
check('vehicle listed with driver', vehicles.length === 1 && vehicles[0].driver === 'Tendai Moyo' && vehicles[0].costCentreId > 0, vehicles);
const vehicleId = vehicles[0].id;
check('bad vehicle type refused', (await call('POST', '/api/fleet/vehicles', { ...car, code: 'T03', regNumber: 'X', vehicleType: 'ROCKET' })).status === 400);

// fuel
const fuel = (litres, amount, odometer, extra = {}) => call('POST', '/api/fleet/fuel', { vehicleId, driverId, fillDate: day(-5), litres, amount, currencyCode: 'USD', odometer, fullTank: true, station: 'Total', ...extra });
check('first fill-up recorded only', (await fuel(100, 150, 10500)).status === 200);
check('odometer cannot go backwards', (await fuel(50, 75, 10000)).status === 400);
check('fill-up posted to the ledger', bank && (await fuel(100, 160, 11000, { paidFromAccountId: bank, reference: 'FUEL-1' })).status === 200);
const fills = (await call('GET', '/api/fleet/fuel')).body.items;
check('consumption worked out', fills.length === 2 && fills[0].litresPer100 === 20 && fills[0].distance === 500 && fills[0].posted === true, fills);
const tb = (await call('GET', `/api/reports/trial-balance?from=2026-01-01&to=2026-12-31`)).body.rows;
check('fuel expense in the books', tb.find(r => r.code === '6410')?.closing === 160, tb.find(r => r.code === '6410'));
check('vehicle odometer follows', (await call('GET', '/api/fleet/vehicles')).body.items[0].odometer === 11000);
check('a posted fill-up can be taken back', (await call('DELETE', `/api/fleet/fuel/${fills[0].id}`)).status === 200
  && ((await call('GET', `/api/reports/trial-balance?from=2026-01-01&to=2026-12-31`)).body.rows.find(r => r.code === '6410')?.closing ?? 0) === 0);

// service, papers, incident
const svc = await call('POST', '/api/fleet/services', { vehicleId, serviceDate: day(-2), kind: 'SERVICE', description: 'Oil and filters', supplier: 'Garage', cost: 220, currencyCode: 'USD', odometer: 11200, nextDueKm: 11400, paidFromAccountId: bank });
check('service posted to repairs', svc.status === 200 && (await call('GET', `/api/reports/trial-balance?from=2026-01-01&to=2026-12-31`)).body.rows.find(r => r.code === '6420')?.closing === 220, svc);
check('next service must be later', (await call('POST', '/api/fleet/services', { vehicleId, serviceDate: day(-1), kind: 'SERVICE', description: 'x', cost: 0, currencyCode: 'USD', odometer: 11300, nextDueKm: 11200 })).status === 400);
check('insurance recorded', (await call('POST', '/api/fleet/documents', { vehicleId, kind: 'INSURANCE', reference: 'POL1', issuedOn: day(-300), expiresOn: day(7) })).status === 200);
check('expiry before issue refused', (await call('POST', '/api/fleet/documents', { vehicleId, kind: 'LICENCE', issuedOn: day(0), expiresOn: day(-3) })).status === 400);
check('incident recorded', (await call('POST', '/api/fleet/incidents', { vehicleId, driverId, incidentDate: day(-3), kind: 'BREAKDOWN', description: 'Clutch failed', cost: 90, currencyCode: 'USD' })).status === 200);

// overview
const ov = (await call('GET', '/api/fleet/overview')).body;
console.log('alerts:', ov.alerts.map(a => a.text).join(' | '));
check('overview counts', ov.vehicles.total === 1 && ov.drivers === 1 && ov.openIncidents === 1, ov);
check('alerts: insurance, licence and service', ['PAPER', 'LICENCE', 'SERVICE'].every(k => ov.alerts.some(a => a.kind === k)), ov.alerts);
const doc = (await call('GET', '/api/fleet/documents')).body.items[0];
await call('POST', '/api/fleet/documents', { vehicleId, kind: 'INSURANCE', reference: 'POL2', issuedOn: day(0), expiresOn: day(365) });
check('renewing a paper clears its alert', !(await call('GET', '/api/fleet/overview')).body.alerts.some(a => a.kind === 'PAPER'));
check('document can be deleted', (await call('DELETE', `/api/fleet/documents/${doc.id}`)).status === 200);

// summary and cost report
const sum = (await call('GET', `/api/fleet/vehicles/${vehicleId}/summary`)).body;
check('vehicle summary', sum.regNumber === 'ABC 1234' && sum.fuel.length === 1 && sum.ledger.cost === 220, sum);
const costs = (await call('GET', `/api/fleet/reports/costs?from=${day(-30)}&to=${day(0)}`)).body;
check('cost report', costs.length === 1 && costs[0].repairs === 220 && costs[0].incidents === 90, costs);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
