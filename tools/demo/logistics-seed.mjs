// Prepares a demonstration freight company for the logistics video: Zambezi Freight, with its chart of accounts, a financial year, VAT, three customers, a hired-in haulier,
// three drivers, three vehicles with their maintenance plans, papers and a little fuel history. It makes NO jobs, rate cards or trips: the video (tools/demo/record-logistics-video.mjs)
// creates those on screen. Everything is invented.
//
//   node tools/demo/logistics-seed.mjs --api http://localhost:8195 --company "Zambezi Freight" --email manager@zambezi-demo.example
//
// Options: --password (random if left out, printed at the end)
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Zambezi Freight');
const EMAIL = arg('email', 'manager@zambezi-demo.example');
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
  return { status: res.status, body: parsed };
}
const must = async (what, p) => { const r = await p; if (r.status >= 300) failures.push(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 220)}`); return r; };
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

await must('signup', call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Tariro Chigumba', email: EMAIL, password: PASSWORD }));
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD })).body?.accessToken;
if (!token) { console.error('Could not sign in'); process.exit(1); }
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await must('chart', call('POST', '/api/accounts/standard'));
await must('period', call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }));
await must('tax', call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard VAT', rate: 15, active: true }));
for (const [name, days] of [['Hardware World', 14], ['Farm Fresh Produce', 7], ['Dube Mining Supplies', 30]]) await must('customer ' + name, call('POST', '/api/customers', { name, paymentTermsDays: days, active: true }));
await must('supplier', call('POST', '/api/suppliers', { name: 'Kalahari Haulage', paymentTermsDays: 14, active: true }));

for (const [name, phone, lic, cls, expiry] of [['Tapiwa Moyo', '0772 100 200', 'ZW-L-4411', 'CLASS2', day(400)], ['Nyasha Sibanda', '0773 200 300', 'ZW-L-5522', 'CLASS2', day(18)], ['Farai Dube', '0774 300 400', 'ZW-L-6633', 'CLASS3', day(700)]])
  await must('driver ' + name, call('POST', '/api/fleet/drivers', { name, phone, licenceNumber: lic, licenceClass: cls, licenceExpiry: expiry }));
const drivers = (await call('GET', '/api/fleet/drivers')).body.items;
const driver = n => drivers.find(d => d.name === n).id;
const vehicles = [
  { code: 'T01', regNumber: 'AEH 4521', make: 'Isuzu', model: 'FTR 800', yearMade: 2019, vehicleType: 'TRUCK', fuelType: 'DIESEL', ownership: 'OWNED', tankLitres: 200, capacityKg: 8000, tyreCount: 6, odometer: 182000, driverId: driver('Tapiwa Moyo') },
  { code: 'T02', regNumber: 'AFD 7730', make: 'Hino', model: '500', yearMade: 2021, vehicleType: 'TRUCK', fuelType: 'DIESEL', ownership: 'OWNED', tankLitres: 300, capacityKg: 12000, tyreCount: 10, odometer: 96400, driverId: driver('Nyasha Sibanda') },
  { code: 'V01', regNumber: 'AGB 1180', make: 'Toyota', model: 'Hiace', yearMade: 2022, vehicleType: 'VAN', fuelType: 'DIESEL', ownership: 'OWNED', tankLitres: 70, capacityKg: 1000, tyreCount: 4, odometer: 41800, driverId: driver('Farai Dube') },
];
for (const v of vehicles) await must('vehicle ' + v.code, call('POST', '/api/fleet/vehicles', { ...v, status: 'ACTIVE' }));
const fleet = (await call('GET', '/api/fleet/vehicles')).body.items;
const vid = c => fleet.find(v => v.code === c).id;

// what each vehicle must have done: T01 is close to a service, so the overview has something to say
await must('plan T01 service', call('POST', '/api/fleet/schedules', { vehicleId: vid('T01'), kind: 'SERVICE', everyKm: 10000, everyDays: 180, lastKm: 174500, lastOn: day(-120) }));
await must('plan T01 brakes', call('POST', '/api/fleet/schedules', { vehicleId: vid('T01'), kind: 'BRAKES', everyKm: 40000, lastKm: 160000, lastOn: day(-300) }));
await must('plan T02 service', call('POST', '/api/fleet/schedules', { vehicleId: vid('T02'), kind: 'SERVICE', everyKm: 10000, everyDays: 180, lastKm: 90000, lastOn: day(-90) }));
await must('plan V01 service', call('POST', '/api/fleet/schedules', { vehicleId: vid('V01'), kind: 'SERVICE', everyKm: 5000, everyDays: 120, lastKm: 38000, lastOn: day(-60) }));
await must('T01 insurance', call('POST', '/api/fleet/documents', { vehicleId: vid('T01'), kind: 'INSURANCE', reference: 'POL-77120', issuedOn: day(-355), expiresOn: day(10) }));
await must('T02 insurance', call('POST', '/api/fleet/documents', { vehicleId: vid('T02'), kind: 'INSURANCE', reference: 'POL-81433', issuedOn: day(-100), expiresOn: day(265) }));
await must('T01 cross-border permit', call('POST', '/api/fleet/documents', { vehicleId: vid('T01'), kind: 'CROSS_BORDER', reference: 'CBP-2201', issuedOn: day(-60), expiresOn: day(300) }));
for (const [n, litres, amount, odo] of [[-40, 120, 168, 182400], [-28, 118, 165.2, 183000], [-16, 122, 170.8, 183600], [-5, 119, 166.6, 184200]])
  await must('fuel', call('POST', '/api/fleet/fuel', { vehicleId: vid('T01'), driverId: driver('Tapiwa Moyo'), fillDate: day(n), litres, amount, currencyCode: 'USD', odometer: odo, fullTank: true, station: 'Total Kwame Nkrumah' }));

if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration company "${COMPANY}" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
