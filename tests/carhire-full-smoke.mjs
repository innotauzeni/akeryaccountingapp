// Car rental from enquiry to fine: quotation, rates, extension, swap, signature, photos, blocked customers, fines and the report. Needs the backend.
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
const email = `hire-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Hire ${run}`, companyName: 'Hire', baseCurrency: 'USD', fullName: 'Owner', email, password, modules: ['CARHIRE'] });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/customers', { name: 'Farai', paymentTermsDays: 7, active: true });
await call('POST', '/api/customers', { name: 'Econet', paymentTermsDays: 30, active: true });
for (const [code, regNumber] of [['C1', 'AAA 1111'], ['C2', 'BBB 2222']]) await call('POST', '/api/fleet/vehicles', { code, regNumber, make: 'Toyota', model: 'Hilux', vehicleType: 'CAR', fuelType: 'DIESEL', odometer: 1000, status: 'ACTIVE', ownership: 'OWNED', active: true });
const cars = (await call('GET', '/api/car-hire/rates/options')).body.vehicles;
for (const c of cars) await call('POST', '/api/car-hire/rates', { vehicleId: c.id, category: 'PICKUP', daily: 80, weekly: 480, deposit: 100 });
const [one, two] = cars.map(c => c.id);
let o = (await call('GET', '/api/car-hire/options')).body;
const farai = o.customers.find(c => c.name === 'Farai').id, econet = o.customers.find(c => c.name === 'Econet').id;
const account = o.accounts.find(a => a.name.startsWith('1100 ')).id;
const at = days => new Date(Date.now() + days * 86400000 + 7200000).toISOString().slice(0, 16);
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

check('terms come ready to edit', (await call('GET', '/api/car-hire/settings')).body.terms.includes('excess'));
check('terms, excess and age saved', (await call('PUT', '/api/car-hire/settings', { terms: 'Drive carefully.', excess: 500, minAge: 25 })).status === 200);
check('a season rate', (await call('POST', '/api/car-hire/price-rules', { name: 'Festive season', category: 'PICKUP', startsOn: day(-5), endsOn: day(30), daily: 100 })).status === 200);
check('a company rate', (await call('POST', '/api/car-hire/price-rules', { name: 'Econet contract', customerId: econet, daily: 70 })).status === 200);
const free = async (from, to, customer = '') => (await call('GET', `/api/car-hire/availability?from=${at(from)}&to=${at(to)}${customer ? '&customerId=' + customer : ''}`)).body;
let f = await free(1, 3);
check('both cars free at the season price', f.length === 2 && f[0].daily === 100 && f[0].estimate === 200 && f[0].rateName === 'Festive season', f);
check('the company gets its own price', (await free(1, 3, econet))[0].daily === 70);

const base = { vehicleId: one, customerId: farai, driverName: 'Farai M', licenceNo: 'L1', licenceExpiry: '2030-01-01', pickupOn: at(-2), returnDue: at(1), idNumber: '63-123', pickupPlace: 'Airport' };
const quote = await call('POST', '/api/car-hire', { ...base, quote: true });
check('quotation made', quote.status === 200, quote);
check('a quotation holds no car', (await free(-2, 1)).length === 2);
check('no deposit on a quotation', (await call('POST', `/api/car-hire/${quote.body.id}/deposit`, { amount: 100, accountId: account })).status === 400);
check('confirmed into a booking', (await call('POST', `/api/car-hire/${quote.body.id}/confirm`, {})).status === 200 && (await free(-1, 0)).length === 1);
const id = quote.body.id;
await call('POST', `/api/car-hire/${id}/deposit`, { amount: 100, accountId: account });
check('handed over', (await call('POST', `/api/car-hire/${id}/check-out`, { odometer: 1000, fuel: 8 })).status === 200);

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
check('signature kept', (await call('POST', `/api/car-hire/${id}/sign`, { moment: 'OUT', name: 'Farai M', image: png })).status === 200);
check('only a picture is accepted as a signature', (await call('POST', `/api/car-hire/${id}/sign`, { moment: 'OUT', name: 'x', image: 'data:text/html;base64,PHNjcmlwdD4=' })).status === 400);
const form = new FormData();
form.set('file', new Blob([Buffer.from(png.split(',')[1], 'base64')]), 'scratch.png'); form.set('kind', 'PHOTO_OUT'); form.set('note', 'Scratch on the door');
check('photo saved', (await call('POST', `/api/car-hire/${id}/files`, form)).status === 200);
let d = (await call('GET', `/api/car-hire/${id}/detail`)).body;
check('the agreement has everything', d.terms === 'Drive carefully.' && d.booking.excess === 500 && d.signatures.length === 1 && d.files.length === 1 && d.booking.rateName === 'Festive season', d);
check('photo opens', (await call('GET', `/api/car-hire/files/${d.files[0].id}/download`)).status === 200);
check('and is not in the general file list', !(await call('GET', '/api/files')).body.items?.some(x => x.purpose === 'CARHIRE'));

check('hire extended', (await call('POST', `/api/car-hire/${id}/extend`, { returnDue: at(3) })).status === 200);
await call('POST', '/api/car-hire', { ...base, vehicleId: two, customerId: econet, pickupOn: at(5), returnDue: at(7) });
check('cannot swap into a car that is needed', (await call('POST', `/api/car-hire/${id}/swap`, { vehicleId: one, oldOdometer: 1100, newOdometer: 1000, reason: 'x' })).status === 400);
check('car swapped after a breakdown', (await call('POST', `/api/car-hire/${id}/swap`, { vehicleId: two, oldOdometer: 1100, newOdometer: 2000, reason: 'Gearbox' })).status === 200);
const cal = (await call('GET', `/api/car-hire/calendar?from=${day(-3)}&days=14`)).body;
check('the calendar shows the hire on the new car', cal.cars.length === 2 && cal.bookings.some(b => b.id === id && b.vehicleId === two), cal);
const back = await call('POST', `/api/car-hire/${id}/check-in`, { odometer: 2050, fuel: 8, returnedOn: at(0) });
check('returned and invoiced at the agreed rate', back.status === 200 && back.body.days === 2 && back.body.total === 200, back);
await call('POST', `/api/trade/invoices/${back.body.invoiceId}/post`);

const fine = await call('POST', '/api/car-hire/fines', { vehicleId: two, kind: 'SPEEDING', happenedOn: at(-0.02), amount: 30, adminFee: 5, reference: 'T99' });
check('a fine finds who had the car', fine.status === 200 && fine.body.hirer.includes('Farai'), fine);
const fines = (await call('GET', '/api/car-hire/fines')).body.items;
const charged = await call('POST', `/api/car-hire/fines/${fines[0].id}/recharge`, {});
check('the hirer is invoiced with the fee', charged.status === 200 && charged.body.total === 35, charged);
check('not twice', (await call('POST', `/api/car-hire/fines/${fines[0].id}/recharge`, {})).status === 400);

check('customer blocked', (await call('POST', `/api/car-hire/customers/${farai}/block`, { reason: 'Unpaid damage' })).status === 200);
check('a blocked customer cannot hire', (await call('POST', '/api/car-hire', { ...base, pickupOn: at(20), returnDue: at(21) })).status === 400);
await call('DELETE', `/api/car-hire/customers/${farai}/block`);

const fuelled = await call('POST', '/api/fleet/fuel', { vehicleId: two, fillDate: day(0), litres: 20, amount: 30, currencyCode: 'USD', odometer: 2060, fullTank: true });
check('fuel recorded', fuelled.status < 300, fuelled);
const rep = (await call('GET', `/api/car-hire/report?from=${day(-10)}&to=${day(0)}`)).body;
const b2 = rep.find(r => r.regNumber === 'BBB 2222');
check('earnings by car', b2.income === 200 && b2.daysHired >= 2 && b2.utilisation > 0 && b2.fuel === 30 && b2.profit === 170, rep);
const bell = (await call('GET', '/api/notifications')).body;
check('notifications answer', Array.isArray(bell), bell);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
