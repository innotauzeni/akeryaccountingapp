// Car rental, insurance brokerage and the fuller backups. Needs the backend: node tests/carhire-insurance-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail).slice(0, 400)}`);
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
const email = `car-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Car ${run}`, companyName: 'Hire', baseCurrency: 'USD', fullName: 'Owner', email, password, modules: ['CARHIRE', 'INSURANCE'] });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
check('only what was chosen, plus what it needs', ['CAR.BOOKING.CREATE', 'INS.POLICY.CREATE', 'FLT.VEHICLE.CREATE', 'AR.INVOICE.VIEW', 'AR.RECEIPT.CREATE'].every(p => me.permissions.includes(p))
  && !me.permissions.some(p => p.startsWith('FIN.') || p.startsWith('LON.') || p.startsWith('TRN.')), me.permissions.filter(p => !p.startsWith('SET.')).slice(0, 50));

// ---- car rental
let o = (await call('GET', '/api/car-hire/options')).body;
const account = code => o.accounts.find(a => a.name.startsWith(code + ' ')).id;
const customer = (await call('POST', '/api/customers', { name: 'Farai Ncube', paymentTermsDays: 7, active: true })).body;
o = (await call('GET', '/api/car-hire/options')).body;
const farai = o.customers.find(c => c.name === 'Farai Ncube').id;
const fleet = (await call('GET', '/api/fleet/vehicles/options')).body ?? {};
const vehicle = await call('POST', '/api/fleet/vehicles', { code: 'V1', regNumber: 'AFG 1234', make: 'Toyota', model: 'Corolla', vehicleType: 'CAR', fuelType: 'PETROL', odometer: 1000, status: 'ACTIVE', ownership: 'OWNED', active: true });
check('the car is added under Fleet', vehicle.status === 200, vehicle);
const car = (await call('GET', '/api/car-hire/rates/options')).body.vehicles[0].id;
check('a rate is set', (await call('POST', '/api/car-hire/rates', { vehicleId: car, category: 'SEDAN', daily: 40, weekly: 240, freeKm: 100, extraKm: 0.2, fuelEighth: 6, deposit: 200 })).status === 200);
check('a made-up category is refused', (await call('POST', '/api/car-hire/rates', { vehicleId: car, category: 'SPACESHIP', daily: 40 })).status === 400);
const at = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 16);
const booking = { vehicleId: car, customerId: farai, driverName: 'Farai Ncube', licenceNo: 'L123', licenceExpiry: '2030-01-01', pickupOn: at(-3), returnDue: at(0), extras: [{ code: 'GPS', amount: 2, perDay: true }] };
const b = await call('POST', '/api/car-hire', booking);
check('booked', b.status === 200 && b.body.number === 'CH-00001', b);
check('the same days cannot be booked twice', (await call('POST', '/api/car-hire', { ...booking, pickupOn: at(-1), returnDue: at(2) })).status === 400);
check('an expired licence is refused', (await call('POST', '/api/car-hire', { ...booking, pickupOn: at(10), returnDue: at(11), licenceExpiry: '2020-01-01' })).status === 400);
const id = b.body.id;
check('no hand-over without the deposit', (await call('POST', `/api/car-hire/${id}/check-out`, { odometer: 1000, fuel: 8 })).status === 400);
check('deposit taken', (await call('POST', `/api/car-hire/${id}/deposit`, { amount: 200, accountId: account('1100') })).status === 200);
check('handed over', (await call('POST', `/api/car-hire/${id}/check-out`, { odometer: 1000, fuel: 8 })).status === 200);
check('odometer cannot go backwards', (await call('POST', `/api/car-hire/${id}/check-in`, { odometer: 900, fuel: 8, returnedOn: at(0) })).status === 400);
const back = await call('POST', `/api/car-hire/${id}/check-in`, { odometer: 1500, fuel: 6, returnedOn: at(0), damageCharge: 25, damageNotes: 'Scratched door' });
// 3 days x 40 = 120; 500 km - 300 free = 200 x 0.2 = 40; 2 eighths x 6 = 12; GPS 3 x 2 = 6; damage 25
check('the charges are worked out', back.status === 200 && back.body.days === 3 && back.body.total === 203, back);
check('the deposit waits for the invoice to be posted', (await call('POST', `/api/car-hire/${id}/apply-deposit`, {})).status === 400);
check('invoice posted', (await call('POST', `/api/trade/invoices/${back.body.invoiceId}/post`)).status < 300);
const used = await call('POST', `/api/car-hire/${id}/apply-deposit`, {});
check('deposit pays it', used.status === 200 && used.body.applied === 200, used);
const row = (await call('GET', '/api/car-hire')).body[0];
check('three is still owing and nothing is held', row.invoiceOwing === 3 && row.depositHeld === 0 && row.status === 'RETURNED', row);

// ---- insurance
const insurer = await call('POST', '/api/insurance/insurers', { name: 'Zimnat', commissionPct: 15 });
check('insurer added', insurer.status === 200, insurer);
let io = (await call('GET', '/api/insurance/options')).body;
const start = new Date(Date.now() - 40 * 86400000).toISOString().slice(0, 10), end = new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10);
const policy = await call('POST', '/api/insurance/policies', { clientId: farai, insurerId: io.insurers[0].id, classCode: 'MOTOR', insured: 'Toyota Corolla AFG 1234', premium: 100, frequency: 'MONTHLY', startOn: start, endOn: end });
check('policy written', policy.status === 200 && policy.body.number === 'POL-00001', policy);
const raised = await call('POST', '/api/insurance/premiums', {});
check('both months due are billed', raised.status === 200 && raised.body.invoices === 2, raised);
check('and not again', (await call('POST', '/api/insurance/premiums', {})).body.invoices === 0);
let list = (await call('GET', '/api/insurance/policies')).body;
check('the client owes two premiums, renewal is due', list[0].owing === 200 && list[0].renewalDue, list);
check('nothing goes to the insurer before the client pays', (await call('GET', '/api/insurance/owed')).body.due.length === 0);
const invoices = (await call('GET', '/api/trade/invoices')).body.items.filter(i => i.partyId === farai && i.total === 100);
for (const inv of invoices) await call('POST', '/api/payments/receipts', { partyId: farai, bankAccountId: account('1110'), paymentDate: new Date().toISOString().slice(0, 10), currencyCode: 'USD', amount: 100, allocations: [{ documentId: inv.id, amount: 100 }] });
let owed = (await call('GET', '/api/insurance/owed')).body;
check('85 percent of what was paid is due to the insurer', owed.due[0]?.amount === 170 && owed.due[0].premiums === 2, owed);
const paid = await call('POST', '/api/insurance/remittances', { insurerId: io.insurers[0].id, accountId: account('1110'), date: new Date().toISOString().slice(0, 10), reference: 'RTGS 1' });
check('paid over once', paid.status === 200 && paid.body.amount === 170 && (await call('GET', '/api/insurance/owed')).body.due.length === 0, paid);
check('claim recorded', (await call('POST', '/api/insurance/claims', { policyId: policy.body.id, incidentOn: new Date().toISOString().slice(0, 10), reportedOn: new Date().toISOString().slice(0, 10), description: 'Windscreen', claimed: 80 })).status === 200);
check('renewed for a year', (await call('POST', `/api/insurance/policies/${policy.body.id}/renew`, { premium: 110 })).status === 200);
list = (await call('GET', '/api/insurance/policies')).body;
check('the new term runs on from the old', list[0].endOn > end && list[0].premium === 110 && !list[0].renewalDue, list);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
