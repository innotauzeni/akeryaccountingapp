// Prepares a demonstration property company for the rental video: Msasa Property Management, with its chart of accounts, a financial year, VAT and three people who
// will become tenants. It makes NO properties, owners or leases: the video (tools/demo/record-rental-video.mjs) creates those on screen. Everything is invented.
//
//   node tools/demo/rental-seed.mjs --api http://localhost:8195 --company "Msasa Property Management" --email owner@msasa-demo.example
//
// Options: --password (random if left out, printed at the end)
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Msasa Property Management');
const EMAIL = arg('email', 'owner@msasa-demo.example');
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

await must('signup', call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Rudo Chikwanha', email: EMAIL, password: PASSWORD }));
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD })).body?.accessToken;
if (!token) { console.error('Could not sign in'); process.exit(1); }
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await must('chart', call('POST', '/api/accounts/standard'));
await must('period', call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }));
await must('tax', call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard VAT', rate: 15, active: true }));
for (const name of ['Tendai Ncube', 'Greenfield Clinic', 'Sibusiso Dube']) await must('customer ' + name, call('POST', '/api/customers', { name, paymentTermsDays: 7, active: true }));

if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration company "${COMPANY}" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
