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
check('driver added', (await call('POST', '/api/fleet/drivers', { name: 'Tendai Moyo', phone: '0772000000', licenceNumber: 'L123', licenceClass: 'CLASS2', licenceExpiry: day(10) })).status === 200);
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

// the company's own lists
const lst = (await call('GET', '/api/fleet/lists?size=200')).body.items;
check('lists seeded with the usual choices', lst.some(l => l.listKey === 'VEHICLE_TYPE' && l.code === 'TRUCK') && lst.some(l => l.listKey === 'SERVICE_KIND'), lst.length);
check('a new vehicle type can be added', (await call('POST', '/api/fleet/lists', { listKey: 'VEHICLE_TYPE', name: 'Crane truck' })).status === 200);
check('and used on a vehicle', (await call('POST', '/api/fleet/vehicles', { ...car, code: 'C01', regNumber: 'CRN 1', vehicleType: 'CRANE_TRUCK' })).status === 200);
const crane = (await call('GET', '/api/fleet/lists?listKey=VEHICLE_TYPE')).body.items.find(l => l.code === 'CRANE_TRUCK');
check('a duplicate choice is refused', (await call('POST', '/api/fleet/lists', { listKey: 'VEHICLE_TYPE', name: 'crane  truck' })).status === 400);
check('a choice can be switched off', (await call('PUT', '/api/fleet/lists/' + crane.id, { listKey: 'VEHICLE_TYPE', name: 'Crane truck', active: false })).status === 200
  && (await call('POST', '/api/fleet/vehicles', { ...car, code: 'C02', regNumber: 'CRN 2', vehicleType: 'CRANE_TRUCK' })).status === 400);
check('a list of another module cannot be touched here', (await call('POST', '/api/fleet/lists', { listKey: 'CARGO_TYPE', name: 'Gold' })).status === 400);
check('vehicle shows the name of its type', (await call('GET', '/api/fleet/vehicles')).body.items.find(v => v.code === 'T01').vehicleTypeName === 'Truck');

// maintenance plan
check('plan line needs how often', (await call('POST', '/api/fleet/schedules', { vehicleId, kind: 'TYRES' })).status === 400);
check('plan: tyres every 1000 km', (await call('POST', '/api/fleet/schedules', { vehicleId, kind: 'TYRES', everyKm: 1000, lastKm: 10000 })).status === 200);
check('plan: service every 5000 km', (await call('POST', '/api/fleet/schedules', { vehicleId, kind: 'SERVICE', everyKm: 5000, everyDays: 180, lastKm: 10000, lastOn: day(-100) })).status === 200);
check('one line for each kind of work', (await call('POST', '/api/fleet/schedules', { vehicleId, kind: 'SERVICE', everyKm: 5000 })).status === 400);
let plan = (await call('GET', '/api/fleet/schedules')).body.items;
check('plan worked out against the odometer', plan.find(p => p.kind === 'TYRES').state === 'OVERDUE' && plan.find(p => p.kind === 'SERVICE').state === 'OK' && plan.find(p => p.kind === 'SERVICE').kmLeft === 3800, plan);
await call('POST', '/api/fleet/services', { vehicleId, serviceDate: day(-1), kind: 'TYRES', description: 'New tyres', labourCost: 20, partsCost: 480, currencyCode: 'USD', odometer: 11250, workOrder: 'WO-1' });
plan = (await call('GET', '/api/fleet/schedules')).body.items;
check('a service restarts its plan line', plan.find(p => p.kind === 'TYRES').lastKm === 11250 && plan.find(p => p.kind === 'TYRES').state === 'OK', plan);
const costed = (await call('GET', '/api/fleet/services')).body.items.find(x => x.workOrder === 'WO-1');
check('labour and parts make the cost', costed.cost === 500 && costed.kindName === 'Tyres', costed);
check('plan copied to another vehicle', (await call('POST', '/api/fleet/schedules/copy', { fromVehicleId: vehicleId, toVehicleId: (await call('GET', '/api/fleet/vehicles')).body.items.find(v => v.code === 'C01').id })).body.copied === 2);

// tyres
const tyre = { vehicleId, position: 'FL', serial: 'T-100', brand: 'Michelin', size: '295/80R22.5', cost: 450, currencyCode: 'USD', fittedOn: day(-1) };
check('tyre fitted', (await call('POST', '/api/fleet/tyres', tyre)).status === 200);
check('one tyre for a wheel position', (await call('POST', '/api/fleet/tyres', { ...tyre, serial: 'T-101' })).status === 400);
const t = (await call('GET', '/api/fleet/tyres')).body.items[0];
check('tyre distance run', t.kmRun === 0 || t.kmRun >= 0, t);
check('tyre removed', (await call('PUT', '/api/fleet/tyres/' + t.id, { ...tyre, status: 'REMOVED', removedOn: day(0), removedKm: 11900, removalReason: 'Worn' })).status === 200
  && (await call('GET', '/api/fleet/tyres')).body.items[0].kmRun === 11900 - t.fittedKm);

// inspections
const items = (await opts()).inspectionItems;
check('inspection items come from the list', items.length >= 8, items);
check('a passed inspection', (await call('POST', '/api/fleet/inspections', { vehicleId, driverId, inspectedOn: day(-1), odometer: 11260, checks: items.map(i => ({ code: i.id, ok: true })) })).body?.result === 'PASS');
check('a failed item needs a note', (await call('POST', '/api/fleet/inspections', { vehicleId, inspectedOn: day(0), checks: [{ code: 'BRAKES', ok: false }] })).status === 400);
const bad = await call('POST', '/api/fleet/inspections', { vehicleId, driverId, inspectedOn: day(0), checks: [{ code: 'BRAKES', ok: false, note: 'Spongy pedal' }, { code: 'LIGHTS', ok: true }] });
check('a failed inspection', bad.body?.result === 'FAIL');
check('inspection detail', (await call('GET', '/api/fleet/inspections/' + bad.body.id)).body.some(i => !i.ok && i.note === 'Spongy pedal'));

check('plan: brakes soon due', (await call('POST', '/api/fleet/schedules', { vehicleId, kind: 'BRAKES', everyKm: 500, lastKm: 11000 })).status === 200);
// overview
const ov = (await call('GET', '/api/fleet/overview')).body;
console.log('alerts:', ov.alerts.map(a => a.text).join(' | '));
check('overview counts', ov.vehicles.total === 2 && ov.drivers === 1 && ov.openIncidents === 1, ov);
check('alerts: insurance, licence and service', ['PAPER', 'LICENCE', 'SERVICE', 'INSPECTION'].every(k => ov.alerts.some(a => a.kind === k)), ov.alerts);
const doc = (await call('GET', '/api/fleet/documents')).body.items[0];
await call('POST', '/api/fleet/documents', { vehicleId, kind: 'INSURANCE', reference: 'POL2', issuedOn: day(0), expiresOn: day(365) });
check('renewing a paper clears its alert', !(await call('GET', '/api/fleet/overview')).body.alerts.some(a => a.kind === 'PAPER'));
check('document can be deleted', (await call('DELETE', `/api/fleet/documents/${doc.id}`)).status === 200);

// summary and cost report
const sum = (await call('GET', `/api/fleet/vehicles/${vehicleId}/summary`)).body;
check('vehicle summary', sum.regNumber === 'ABC 1234' && sum.fuel.length === 1 && sum.ledger.cost === 220, sum);
const costs = (await call('GET', `/api/fleet/reports/costs?from=${day(-30)}&to=${day(0)}`)).body;
check('cost report', costs.length === 1 && costs[0].repairs === 720 && costs[0].incidents === 90, costs);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
