// Logistics, deeper: lists, rate cards and quotes, extra charges, stops, trips, expenses, hired-in carriers, claims, the board: API=http://localhost:8195 node tests/logistics-plus-smoke.mjs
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

const email = `logp-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `LogP ${run}`, companyName: 'LogP Co', baseCurrency: 'USD', fullName: 'Planner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Hardware Client', paymentTermsDays: 14, active: true });
await call('POST', '/api/suppliers', { name: 'Hired Haulage', paymentTermsDays: 14, active: true });
const opt = async () => (await call('GET', '/api/logistics/options')).body;
const o = await opt();
const customer = o.customers[0].id, supplier = o.suppliers[0].id;
const bank = (await call('GET', '/api/fleet/options')).body.accounts.find(a => a.name.startsWith('1110 '))?.id;

// the lists behind the drop-downs
check('cargo types, charges and border posts come from lists', o.cargoTypes.some(c => c.id === 'PERISHABLE') && o.chargeTypes.some(c => c.id === 'WAITING') && o.borderPosts.some(c => c.id === 'BEITBRIDGE') && o.failureReasons.length >= 5, o);
check('a new cargo type is added by the company', (await call('POST', '/api/logistics/lists', { listKey: 'CARGO_TYPE', name: 'Mining equipment' })).status === 200 && (await opt()).cargoTypes.some(c => c.id === 'MINING_EQUIPMENT'));
check('a fleet list cannot be changed from logistics', (await call('POST', '/api/logistics/lists', { listKey: 'VEHICLE_TYPE', name: 'Boat' })).status === 400);
check('a new border post', (await call('POST', '/api/logistics/lists', { listKey: 'BORDER_POST', name: 'Mukumbura' })).status === 200);

// fleet
await call('POST', '/api/fleet/drivers', { name: 'Driver One', licenceExpiry: day(300) });
await call('POST', '/api/fleet/drivers', { name: 'Driver Two', licenceExpiry: day(300) });
const drivers = (await call('GET', '/api/fleet/drivers')).body.items;
const d1 = drivers.find(d => d.name === 'Driver One').id, d2 = drivers.find(d => d.name === 'Driver Two').id;
const truck = { code: 'P01', regNumber: 'PLN 111', vehicleType: 'TRUCK', fuelType: 'DIESEL', capacityKg: 1000, odometer: 1000, status: 'ACTIVE' };
await call('POST', '/api/fleet/vehicles', truck);
await call('POST', '/api/fleet/vehicles', { ...truck, code: 'P02', regNumber: 'PLN 222' });
const vehicles = (await call('GET', '/api/fleet/vehicles')).body.items;
const v1 = vehicles.find(v => v.code === 'P01').id, v2 = vehicles.find(v => v.code === 'P02').id;

// rate cards and quotes
const rate = (extra) => call('POST', '/api/logistics/rates', { name: 'Harare to Bulawayo', origin: 'Harare', destination: 'Bulawayo', basis: 'TRIP', rate: 300, minCharge: 250, currencyCode: 'USD', distanceKm: 440, ...extra });
check('rate cards added', (await rate({})).status === 200 && (await rate({ name: 'Per km', basis: 'KM', rate: 1.2, minCharge: null })).status === 200 && (await rate({ name: 'Per tonne', basis: 'TONNE', rate: 80, distanceKm: null, minCharge: null })).status === 200);
check('bad basis refused', (await rate({ name: 'x', basis: 'MILES' })).status === 400);
const rates = (await call('GET', '/api/logistics/rates')).body.items;
const tripRate = rates.find(r => r.name === 'Harare to Bulawayo').id, kmRate = rates.find(r => r.name === 'Per km').id, tonRate = rates.find(r => r.name === 'Per tonne').id;
check('quote per trip', (await call('POST', '/api/logistics/quote', { rateId: tripRate })).body.price === 300);
check('quote per km uses the card distance', (await call('POST', '/api/logistics/quote', { rateId: kmRate })).body.price === 528);
check('quote per tonne with the minimum', (await call('POST', '/api/logistics/quote', { rateId: tonRate, weightKg: 1000 })).body.price === 80 && (await call('POST', '/api/logistics/quote', { rateId: tonRate })).status === 400);
const small = await call('POST', '/api/logistics/rates', { name: 'Small', basis: 'KG', rate: 0.1, minCharge: 50, currencyCode: 'USD' });
const smallId = (await call('GET', '/api/logistics/rates')).body.items.find(r => r.name === 'Small').id;
check('minimum charge applies', (await call('POST', '/api/logistics/quote', { rateId: smallId, weightKg: 100 })).body.minimumApplied === true);

// a job with the full detail, a stop, charges and cross-border papers
const base = { partyId: customer, origin: 'Harare', destination: 'Bulawayo', cargo: 'Cement', cargoType: 'GENERAL', serviceLevel: 'EXPRESS', packageType: 'PALLET', weightKg: 400, volumeM3: 3.5, packages: 8, declaredValue: 2000,
  consigneeName: 'Site Foreman', consigneePhone: '0772111222', deliveryDue: day(3), rateId: tripRate, price: 300, currencyCode: 'USD' };
check('unknown cargo type refused', (await call('POST', '/api/logistics/jobs', { ...base, cargoType: 'GOLD' })).status === 400);
check('cross-border needs a real border post', (await call('POST', '/api/logistics/jobs', { ...base, crossBorder: true, borderPost: 'NOWHERE' })).status === 400);
const a = (await call('POST', '/api/logistics/jobs', { ...base, crossBorder: true, borderPost: 'BEITBRIDGE', customsReference: 'C-100', stops: [{ kind: 'PICKUP', place: 'Msasa depot' }, { kind: 'DELIVERY', place: 'Gweru drop' }] })).body;
const detailA = (await call('GET', `/api/logistics/jobs/${a.id}`)).body;
check('job keeps cargo, border and stops', detailA.job.cargoTypeName === 'General goods' && detailA.job.crossBorder && detailA.job.borderPostName === 'Beitbridge' && detailA.stops.length === 2, detailA);
check('extra charge from the list', (await call('POST', `/api/logistics/jobs/${a.id}/charges`, { chargeType: 'WAITING', description: '3 hours at the gate', amount: 45 })).status === 200 && (await call('POST', `/api/logistics/jobs/${a.id}/charges`, { chargeType: 'FUEL_SURCHARGE', amount: 25 })).status === 200);
check('unknown charge type refused', (await call('POST', `/api/logistics/jobs/${a.id}/charges`, { chargeType: 'BRIBE', amount: 5 })).status === 400);
check('job total includes charges', (await call('GET', `/api/logistics/jobs/${a.id}`)).body.job.extras === 70);

// a second job and a trip that carries both
const b = (await call('POST', '/api/logistics/jobs', { ...base, cargo: 'Paint', destination: 'Gweru', weightKg: 300, price: 150, rateId: null })).body;
const heavy = (await call('POST', '/api/logistics/jobs', { ...base, cargo: 'Steel', weightKg: 900, price: 100, rateId: null })).body;
const trip = (await call('POST', '/api/logistics/trips', { vehicleId: v1, driverId: d1, plannedStart: day(1), advanceAmount: 100, advanceCurrency: 'USD', jobIds: [a.id, b.id] })).body;
check('trip planned with two jobs', trip.number?.startsWith('TRP/') && (await call('GET', `/api/logistics/trips/${trip.id}`)).body.jobs.length === 2, trip);
check('a job on a trip cannot be dispatched alone', (await call('POST', `/api/logistics/jobs/${a.id}/dispatch`, { vehicleId: v2, driverId: d2 })).status === 400);
check('the same job cannot be on two trips', (await call('POST', '/api/logistics/trips', { vehicleId: v2, driverId: d2, jobIds: [a.id] })).status === 400);
check('a job too heavy for the trip load', (await call('POST', `/api/logistics/trips/${trip.id}/jobs`, { jobId: heavy.id })).status === 200 && (await call('POST', `/api/logistics/trips/${trip.id}/start`, {})).status === 400);
check('take the heavy job off', (await call('DELETE', `/api/logistics/trips/${trip.id}/jobs/${heavy.id}`)).status === 200);
check('trip started: both jobs on the road', (await call('POST', `/api/logistics/trips/${trip.id}/start`, {})).status === 200 && (await call('GET', `/api/logistics/jobs/${a.id}`)).body.job.status === 'DISPATCHED' && (await call('GET', `/api/logistics/jobs/${b.id}`)).body.job.tripNumber === trip.number);
check('a vehicle on a trip is not free', (await call('POST', `/api/logistics/jobs/${heavy.id}/dispatch`, { vehicleId: v1, driverId: d2 })).status === 400);
const board = (await call('GET', '/api/logistics/board')).body;
check('board shows the vehicle on the road and waiting jobs', board.vehicles.find(v => v.id === v1).state === 'ON_ROAD' && board.vehicles.find(v => v.id === v2).state === 'AVAILABLE' && board.waiting.some(j => j.id === heavy.id), board);

// stops, delivery and completion
check('stops must be done before delivery', (await call('POST', `/api/logistics/jobs/${a.id}/deliver`, { receivedBy: 'Foreman' })).status === 400);
const stops = (await call('GET', `/api/logistics/jobs/${a.id}`)).body.stops;
check('stops done and skipped', (await call('POST', `/api/logistics/jobs/${a.id}/stops/${stops[0].id}/done`, { note: 'Loaded' })).status === 200 && (await call('POST', `/api/logistics/jobs/${a.id}/stops/${stops[1].id}/skip`, { note: 'Customer cancelled the drop' })).status === 200);
check('delivered with the receiver id', (await call('POST', `/api/logistics/jobs/${a.id}/deliver`, { receivedBy: 'Foreman', receiverIdNumber: '63-123456 K 12', distanceKm: 440 })).status === 200);
check('trip cannot close while a job is on the road', (await call('POST', `/api/logistics/trips/${trip.id}/complete`, { endOdometer: 1500 })).status === 400);
check('failure needs a reason from the list', (await call('POST', `/api/logistics/jobs/${b.id}/fail`, { reason: 'ALIENS', note: 'x' })).status === 400);
check('job fails with a reason', (await call('POST', `/api/logistics/jobs/${b.id}/fail`, { reason: 'ABSENT', note: 'Gate locked' })).status === 200);

// expenses and the driver's settlement
check('expense on the trip, posted', bank && (await call('POST', '/api/logistics/expenses', { tripId: trip.id, expenseType: 'TOLL', amount: 12, currencyCode: 'USD', spentOn: day(0), paidFromAccountId: bank, note: 'Toll gates' })).status === 200);
check('driver allowance recorded only', (await call('POST', '/api/logistics/expenses', { tripId: trip.id, expenseType: 'ALLOWANCE', amount: 30, currencyCode: 'USD', spentOn: day(0) })).status === 200);
check('an expense needs something to belong to', (await call('POST', '/api/logistics/expenses', { expenseType: 'TOLL', amount: 5, currencyCode: 'USD', spentOn: day(0) })).status === 400);
const tb = (await call('GET', `/api/reports/trial-balance?from=2026-01-01&to=2026-12-31`)).body.rows;
check('posted expense in the books', tb.find(r => r.code === '6430')?.closing === 12, tb.find(r => r.code === '6430'));
const settle = (await call('GET', `/api/logistics/trips/${trip.id}`)).body;
check('settlement: advance less expenses', settle.settlement.advance === 100 && settle.settlement.spent === 42 && settle.settlement.balance === 58 && settle.income[0].amount === 520, settle.settlement);
check('trip completed', (await call('POST', `/api/logistics/trips/${trip.id}/complete`, { endOdometer: 1500 })).status === 200 && (await call('GET', '/api/fleet/vehicles')).body.items.find(v => v.id === v1).odometer === 1500);

// invoice with charge lines
const inv = await call('POST', `/api/logistics/jobs/${a.id}/invoice`);
const invoices = (await call('GET', '/api/trade/invoices')).body.items;
check('invoice has freight and both charges', inv.status === 200 && invoices.length === 1 && invoices[0].total === 370, invoices);

// subcontract
const c = (await call('POST', '/api/logistics/jobs', { ...base, cargo: 'Furniture', weightKg: 100, price: 400, rateId: null })).body;
check('hand the job to a carrier', (await call('POST', `/api/logistics/jobs/${c.id}/subcontract`, { supplierId: supplier, vehicle: 'ABC 999', driver: 'Their driver', cost: 280 })).status === 200);
check('a customer is not a carrier', (await call('POST', `/api/logistics/jobs/${b.id}/subcontract`, { supplierId: customer, cost: 10 })).status === 400);
check('hired-in job delivered', (await call('POST', `/api/logistics/jobs/${c.id}/deliver`, { receivedBy: 'Receiver' })).status === 200);
const perf = (await call('GET', `/api/logistics/reports/performance?from=${day(-30)}&to=${day(1)}`)).body;
check('carrier margin report', perf.carriers[0].name === 'Hired Haulage' && perf.carriers[0].income === 400 && perf.carriers[0].cost === 280, perf.carriers);
check('vehicle income counts charges', perf.vehicles.find(v => v.name.includes('P01')).income === 370, perf.vehicles);
check('customer ranking', perf.customers[0].name === 'Hardware Client' && perf.customers[0].jobs === 2, perf.customers);

// claims
check('claim on a job', (await call('POST', '/api/logistics/claims', { jobId: a.id, claimKind: 'DAMAGE', amount: 80, currencyCode: 'USD', note: 'Two bags burst' })).status === 200);
check('claim needs a currency with an amount', (await call('POST', '/api/logistics/claims', { jobId: a.id, claimKind: 'LOSS', amount: 80 })).status === 400);
const claim = (await call('GET', '/api/logistics/claims')).body.items[0];
check('claim settled', (await call('PUT', '/api/logistics/claims/' + claim.id, { jobId: a.id, claimKind: 'DAMAGE', amount: 80, currencyCode: 'USD', status: 'SETTLED', resolution: 'Credit note' })).status === 200);
check('overview counts open claims', (await call('GET', '/api/logistics/overview')).body.openClaims === 0);

// public tracking still hides the money
const seen = await fetch(BASE + `/api/public/track/${a.trackingToken}`);
const seenBody = await seen.text();
check('tracking shows no prices or charges', seen.status === 200 && !seenBody.includes('370') && !seenBody.includes('waiting') && seenBody.includes('Bulawayo'), seenBody.slice(0, 200));

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
