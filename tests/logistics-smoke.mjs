// Logistics: transport jobs, dispatch rules, tracking link, delivery, invoice and performance: API=http://localhost:8195 node tests/logistics-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8195';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body, anonymous = false) {
  const headers = { 'Content-Type': 'application/json' };
  if (token && !anonymous) headers.Authorization = `Bearer ${token}`;
  if (company && !anonymous) headers['X-Company-Id'] = company;
  if (branch && !anonymous) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

const email = `logi-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Logi ${run}`, companyName: 'Logi Co', baseCurrency: 'USD', fullName: 'Dispatcher', email, password }, true);
token = (await call('POST', '/api/public/login', { identifier: email, password }, true)).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Freight Client', paymentTermsDays: 14, active: true });
const options = async () => (await call('GET', '/api/logistics/options')).body;
const customer = (await options()).customers[0].id;

// the fleet it runs on
await call('POST', '/api/fleet/drivers', { name: 'Good Driver', licenceNumber: 'L1', licenceExpiry: day(300) });
await call('POST', '/api/fleet/drivers', { name: 'Expired Licence', licenceNumber: 'L2', licenceExpiry: day(-5) });
await call('POST', '/api/fleet/drivers', { name: 'Second Driver', licenceNumber: 'L3', licenceExpiry: day(300) });
const drivers = (await call('GET', '/api/fleet/drivers')).body.items;
const good = drivers.find(d => d.name === 'Good Driver').id, expired = drivers.find(d => d.name === 'Expired Licence').id, second = drivers.find(d => d.name === 'Second Driver').id;
const truck = { code: 'L01', regNumber: 'LOG 111', vehicleType: 'TRUCK', fuelType: 'DIESEL', capacityKg: 1000, odometer: 5000, status: 'ACTIVE' };
await call('POST', '/api/fleet/vehicles', truck);
await call('POST', '/api/fleet/vehicles', { ...truck, code: 'L02', regNumber: 'LOG 222', status: 'OUT_OF_SERVICE' });
const vehicles = (await call('GET', '/api/fleet/vehicles')).body.items;
const t1 = vehicles.find(v => v.code === 'L01').id, t2 = vehicles.find(v => v.code === 'L02').id;
check('only vehicles on the road are offered', (await options()).vehicles.length === 1);

// booking
const job = { partyId: customer, customerReference: 'PO-77', origin: 'Harare', destination: 'Bulawayo', cargo: '20 bags of cement', weightKg: 800, packages: 20, deliveryDue: day(2), price: 450, currencyCode: 'USD' };
const booked = await call('POST', '/api/logistics/jobs', job);
check('job booked with number and tracking code', booked.status === 200 && booked.body.number.startsWith('JOB/') && booked.body.trackingToken.length === 14, booked);
const id = booked.body.id, code = booked.body.trackingToken;
check('bad customer refused', (await call('POST', '/api/logistics/jobs', { ...job, partyId: 999999 })).status === 400);
check('delivery cannot be due before pickup', (await call('POST', '/api/logistics/jobs', { ...job, pickupDate: day(3) })).status === 400);

// dispatch rules
check('needs a vehicle and driver', (await call('POST', `/api/logistics/jobs/${id}/dispatch`, {})).status === 400);
check('vehicle off the road refused', (await call('POST', `/api/logistics/jobs/${id}/dispatch`, { vehicleId: t2, driverId: good })).status === 400);
check('driver with an expired licence refused', (await call('POST', `/api/logistics/jobs/${id}/dispatch`, { vehicleId: t1, driverId: expired })).status === 400);
const heavy = (await call('POST', '/api/logistics/jobs', { ...job, weightKg: 5000, cargo: 'Steel' })).body.id;
check('over the load capacity refused', (await call('POST', `/api/logistics/jobs/${heavy}/dispatch`, { vehicleId: t1, driverId: good })).status === 400);
check('dispatched', (await call('POST', `/api/logistics/jobs/${id}/dispatch`, { vehicleId: t1, driverId: good, location: 'Harare depot' })).status === 200);
const other = (await call('POST', '/api/logistics/jobs', { ...job, weightKg: 100, cargo: 'Paint' })).body.id;
check('a vehicle already out cannot take another job', (await call('POST', `/api/logistics/jobs/${other}/dispatch`, { vehicleId: t1, driverId: second })).status === 400);
check('a driver already out cannot take another job', (await call('POST', `/api/logistics/jobs/${other}/dispatch`, { vehicleId: t2, driverId: good })).status === 400);
check('a job on the road cannot be dispatched twice', (await call('POST', `/api/logistics/jobs/${id}/dispatch`, { vehicleId: t1, driverId: good })).status === 400);

// tracking
check('update on the way', (await call('POST', `/api/logistics/jobs/${id}/updates`, { location: 'Kadoma', note: 'Passed Kadoma, on schedule' })).status === 200);
await call('POST', `/api/logistics/jobs/${id}/updates`, { note: 'Driver says the load is fine', publicNote: false });
const seen = await call('GET', `/api/public/track/${code}`, null, true);
check('customer can follow the job without signing in', seen.status === 200 && seen.body.status === 'DISPATCHED' && seen.body.destination === 'Bulawayo' && seen.body.events.length === 3, seen);
check('tracking page hides price, customer and private notes', !JSON.stringify(seen.body).includes('450') && !JSON.stringify(seen.body).includes('Freight Client') && !JSON.stringify(seen.body).includes('load is fine'), seen.body);
check('an unknown code is not found', (await call('GET', '/api/public/track/AAAAAAAAAAAAAA', null, true)).status === 404);

// delivery and invoice
check('invoice only after delivery', (await call('POST', `/api/logistics/jobs/${id}/invoice`)).status === 400);
check('delivery needs who received it', (await call('POST', `/api/logistics/jobs/${id}/deliver`, { note: 'ok' })).status === 400);
check('odometer cannot go backwards', (await call('POST', `/api/logistics/jobs/${id}/deliver`, { receivedBy: 'Mr Ncube', endOdometer: 4000 })).status === 400);
check('delivered', (await call('POST', `/api/logistics/jobs/${id}/deliver`, { receivedBy: 'Mr Ncube', note: 'Signed for', distanceKm: 440, endOdometer: 5440 })).status === 200);
check('vehicle odometer updated', (await call('GET', '/api/fleet/vehicles')).body.items.find(v => v.id === t1).odometer === 5440);
const done = (await call('GET', `/api/logistics/jobs/${id}`)).body;
check('timeline kept', done.job.status === 'DELIVERED' && done.job.receivedBy === 'Mr Ncube' && done.events.length >= 4, done);
const inv = await call('POST', `/api/logistics/jobs/${id}/invoice`);
check('freight invoice drafted', inv.status === 200 && inv.body.invoiceId > 0, inv);
check('cannot invoice twice', (await call('POST', `/api/logistics/jobs/${id}/invoice`)).status === 400);
const invoices = (await call('GET', '/api/trade/invoices')).body.items;
check('invoice is for the job price', invoices.length === 1 && invoices[0].total === 450, invoices);
check('a delivered job cannot be cancelled', (await call('POST', `/api/logistics/jobs/${id}/cancel`, { note: 'x' })).status === 400);

// failed, rescheduled, cancelled
await call('POST', `/api/logistics/jobs/${other}/dispatch`, { vehicleId: t1, driverId: second });
check('failed delivery', (await call('POST', `/api/logistics/jobs/${other}/fail`, { note: 'Nobody at the gate' })).status === 200);
check('rescheduled to booked', (await call('POST', `/api/logistics/jobs/${other}/reschedule`, { deliveryDue: day(5) })).status === 200 && (await call('GET', `/api/logistics/jobs/${other}`)).body.job.status === 'BOOKED');
check('booked job cancelled', (await call('POST', `/api/logistics/jobs/${other}/cancel`, { note: 'Customer changed mind' })).status === 200);
check('cancelled job is locked', (await call('PUT', `/api/logistics/jobs/${other}`, job)).status === 400);

// overview and performance
const ov = (await call('GET', '/api/logistics/overview')).body;
check('overview counts', ov.counts.delivered30 === 1 && ov.counts.toInvoice === 0 && ov.revenue30[0].amount === 450 && ov.active.length >= 1, ov);
const perf = (await call('GET', `/api/logistics/reports/performance?from=${day(-30)}&to=${day(1)}`)).body;
check('performance for vehicle and driver', perf.vehicles[0].jobs === 1 && perf.vehicles[0].income === 450 && perf.vehicles[0].km === 440 && perf.drivers[0].name === 'Good Driver', perf);
const list = (await call('GET', '/api/logistics/jobs?status=DELIVERED')).body;
check('jobs can be filtered by status', list.items.length === 1 && !!list.items[0].invoice, list);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
