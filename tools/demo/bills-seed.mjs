// A demonstration bill-payment shop: connected to the stand-in provider (tools/demo/bills-stub-provider.mjs), with fees and commission on the services,
// float put in, and a day's sales. Everything is invented.
//
//   node tools/demo/bills-seed.mjs --api http://localhost:8195 --email owner@bills-demo.example --password ... --provider http://localhost:9199/vend
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const EMAIL = arg('email', 'owner@bills-demo.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);
const PROVIDER = arg('provider', 'http://localhost:9199/vend');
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
await call('POST', '/api/public/signup', { organisationName: 'Mutare Bill Point', companyName: 'Mutare Bill Point', baseCurrency: 'USD', fullName: 'Nyasha Chari', email: EMAIL, password: PASSWORD, modules: ['BILLS'] });
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD }))?.accessToken;
if (!token) { console.error('Could not sign in\n' + failures.join('\n')); process.exit(1); }
const me = await call('GET', '/api/me');
company = me.companyId; branch = me.companies[0].branches[0].id;
const day = new Date().toISOString().slice(0, 10);

await call('PUT', '/api/bills/settings', { enabled: true, baseUrl: PROVIDER, username: arg('provider-user', 'till01'), password: arg('provider-password', 'demo-password'), demoMode: true, demoVendorNumber: 'VE000DEMO', liveVendorNumber: '', sourceMobile: '263770000000', smsToken: true });
const services = (await call('GET', '/api/bills/services?size=50')).items;
const set = async (code, commissionPct, feeFixed, extra = {}) => { const s = services.find(x => x.code === code); await call('PUT', `/api/bills/services/${s.id}`, { ...s, commissionPct, feeFixed, ...extra }); };
await set('ZESA', 3, 0.3, { maxAmount: 200 });
await set('ECONET', 4, 0, {}); await set('NETONE', 4, 0, {}); await set('TELECEL', 4, 0, {});
await set('DSTV', 1.5, 1, {}); await set('NYARADZO', 0, 0.5, {});
const o = await call('GET', '/api/bills/options');
const bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;
await call('POST', '/api/bills/float', { date: day, amount: 600, paidFromAccountId: bank, reference: 'EFT 20481' });
const sell = (service, account, amount, extra = {}) => call('POST', '/api/bills/sell', { service, account, amount, paidToAccountId: bank, ...extra });
await sell('ZESA', '04100112233', 20, { customerName: 'Mr J Dube', customerPhone: '0772 111 222' });
await sell('ZESA', '04100998877', 10);
await sell('ECONET', '0772333444', 5);
await sell('NETONE', '0712555666', 2);
await sell('DSTV', '7012345678', 30, { customerName: 'T Moyo' });
await sell('NYARADZO', '88120045', 15, { customerName: 'Mrs S Ncube' });
await sell('ZESA', '99999', 50);
if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration bill shop "Mutare Bill Point" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
