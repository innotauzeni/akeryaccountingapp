// A demonstration car hire firm that also sells insurance: cars with rates, one out on hire, one booked, insurers, policies with premiums billed and a claim.
// Everything is invented.   node tools/demo/hire-seed.mjs --api http://localhost:8195 --email owner@hire-demo.example --password ...
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const EMAIL = arg('email', 'owner@hire-demo.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);
let token, company, branch;
const failures = [];
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  if (res.status >= 300) failures.push(`${method} ${path}: ${res.status} ${String(text).slice(0, 200)}`);
  return parsed;
}
await call('POST', '/api/public/signup', { organisationName: 'Matopos Car Hire', companyName: 'Matopos Car Hire', baseCurrency: 'USD', fullName: 'Sipho Ncube', email: EMAIL, password: PASSWORD, modules: ['CARHIRE', 'INSURANCE'] });
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD }))?.accessToken;
if (!token) { console.error('Could not sign in\n' + failures.join('\n')); process.exit(1); }
const me = await call('GET', '/api/me');
company = me.companyId; branch = me.companies[0].branches[0].id;
for (const name of ['Farai Moyo', 'Rudo Sibanda', 'Tatenda Dube']) await call('POST', '/api/customers', { name, paymentTermsDays: 7, active: true });
const cars = [['C1', 'AFG 1234', 'Toyota', 'Corolla', 'SEDAN', 40, 240], ['C2', 'AGH 5521', 'Toyota', 'Hilux', 'PICKUP', 85, 500], ['C3', 'AEK 9087', 'Honda', 'Fit', 'ECONOMY', 30, 180]];
for (const [code, regNumber, make, model] of cars) await call('POST', '/api/fleet/vehicles', { code, regNumber, make, model, vehicleType: 'CAR', fuelType: 'PETROL', odometer: 45000, status: 'ACTIVE', ownership: 'OWNED', active: true });
const vehicles = (await call('GET', '/api/car-hire/rates/options')).vehicles;
for (const [, reg, , , category, daily, weekly] of cars) await call('POST', '/api/car-hire/rates', { vehicleId: vehicles.find(v => v.name.startsWith(reg)).id, category, daily, weekly, freeKm: 150, extraKm: 0.25, fuelEighth: 7, deposit: 200 });
const options = await call('GET', '/api/car-hire/options');
const customer = n => options.customers.find(c => c.name === n).id, car = r => options.cars.find(c => c.name.startsWith(r)).id;
const account = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const at = days => new Date(Date.now() + days * 86400000 + 7200000).toISOString().slice(0, 16);
const book = (reg, who, from, to) => call('POST', '/api/car-hire', { vehicleId: car(reg), customerId: customer(who), driverName: who, licenceNo: 'DL-4471', licenceExpiry: '2030-01-01', pickupOn: at(from), returnDue: at(to), extras: [{ code: 'WAIVER', amount: 5, perDay: true }] });
const out = await book('AFG', 'Farai Moyo', -2, 1);
await call('POST', `/api/car-hire/${out.id}/deposit`, { amount: 200, accountId: account('1100') });
await call('POST', `/api/car-hire/${out.id}/check-out`, { odometer: 45000, fuel: 8 });
await book('AGH', 'Rudo Sibanda', 3, 8);

await call('PUT', '/api/car-hire/settings', { terms: null, excess: 300, minAge: 25 });

for (const [name, commissionPct] of [['Old Mutual', 15], ['Zimnat', 12.5]]) await call('POST', '/api/insurance/insurers', { name, commissionPct, contact: 'Broker desk' });
const ins = await call('GET', '/api/insurance/options');
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const policy = (who, insurer, classCode, insured, premium, start, end) => call('POST', '/api/insurance/policies', { clientId: ins.clients.find(c => c.name === who).id, insurerId: ins.insurers.find(i => i.name === insurer).id, classCode, insured, premium, frequency: 'MONTHLY', sumInsured: premium * 200, startOn: day(start), endOn: day(end) });
const first = await policy('Farai Moyo', 'Zimnat', 'MOTOR', 'Mazda BT50 AEX 2210', 60, -35, 330);
await policy('Rudo Sibanda', 'Old Mutual', 'HOUSEHOLD', 'House at 14 Fife Avenue', 45, -10, 355);
await policy('Tatenda Dube', 'Old Mutual', 'FUNERAL', 'Family funeral plan', 12, -340, 20);
await call('POST', '/api/insurance/premiums', {});
await call('POST', '/api/insurance/claims', { policyId: first.id, incidentOn: day(-6), reportedOn: day(-5), description: 'Windscreen cracked on the Bulawayo road', claimed: 180, status: 'SUBMITTED' });
if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration company "Matopos Car Hire" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
