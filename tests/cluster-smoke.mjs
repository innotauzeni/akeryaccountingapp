// Two application servers on one database. Start both with the same JWT_SECRET and APP_SECRET_KEY, then:
//   SINCE=<milliseconds since 1970 when the two servers were started> API_A=http://localhost:8095 API_B=http://localhost:8091 node tests/cluster-smoke.mjs
// Start both with APP_WEBHOOKS_INTERVAL_MS=2000 WEBHOOK_ALLOW_PRIVATE=true APP_BACKUP_CRON="*/10 * * * * *" and the same APP_BACKUP_DIR.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const A = process.env.API_A ?? 'http://localhost:8095', B = process.env.API_B ?? 'http://localhost:8091';
const since = Number(process.env.SINCE ?? Date.now() - 120000); // the servers began their ten-second backup ticks here
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, company, branch;
const started = Date.now();
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(base, method, path, body, token, scope = true) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (scope && company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await wait(500); } return false; };

// something to receive webhooks
const received = [];
const receiver = createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { received.push({ id: req.headers['x-akery-delivery'], body: b }); res.writeHead(200).end(); }); });
await new Promise(r => receiver.listen(8093, r));

check('both servers are up', (await fetch(A + '/actuator/health')).ok && (await fetch(B + '/actuator/health')).ok);
const email = `cluster-${run}@example.test`;
await call(A, 'POST', '/api/public/signup', { organisationName: `Cluster ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Admin', email, password }, null, false);
const token = (await call(A, 'POST', '/api/public/login', { identifier: email, password }, null, false)).body.accessToken;
const me = (await call(A, 'GET', '/api/me', null, token, false)).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
check('a sign-in made on one server is accepted by the other', (await call(B, 'GET', '/api/me', null, token, false)).body.email === email);
const refresh = (await call(A, 'POST', '/api/public/login', { identifier: email, password }, null, false)).body.refreshToken;
check('and a session refreshed on the other server', (await call(B, 'POST', '/api/public/refresh', { refreshToken: refresh }, null, false)).status === 200);

// ---- a change to a role reaches both servers
const menus = (await call(A, 'GET', '/api/menu-catalogue', null, token)).body.flatMap(s => s.modules.map(m => m.id));
const role = (await call(A, 'POST', '/api/roles', { name: 'Reader', menus, permissions: ['AR.CUSTOMER.VIEW'] }, token)).body.id;
const clerkEmail = `clerk-${run}@example.test`;
const clerk = (await call(A, 'POST', '/api/users', { email: clerkEmail, fullName: 'Clerk', password, active: true }, token)).body.id;
await call(A, 'POST', '/api/access', { userId: clerk, branchId: branch, roleId: role }, token);
const clerkToken = (await call(A, 'POST', '/api/public/login', { identifier: clerkEmail, password }, null, false)).body.accessToken;
check('the clerk can view customers on both servers', (await call(A, 'GET', '/api/customers', null, clerkToken)).status === 200 && (await call(B, 'GET', '/api/customers', null, clerkToken)).status === 200);
const changed = Date.now();
await call(A, 'PUT', `/api/roles/${role}`, { name: 'Reader', menus, permissions: ['SEC.USER.VIEW'] }, token);
check('the server where it was changed refuses at once', (await call(A, 'GET', '/api/customers', null, clerkToken)).status === 403);
const reached = await until(async () => (await call(B, 'GET', '/api/customers', null, clerkToken)).status === 403, 20000);
console.log(`      the other server caught up after ${((Date.now() - changed) / 1000).toFixed(1)} s`);
check('the other server refuses within seconds, not minutes', reached && Date.now() - changed < 15000, Date.now() - changed);

// ---- numbering and documents from both servers at once
await call(A, 'POST', '/api/accounts/standard', null, token);
await call(A, 'POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }, token);
await call(A, 'POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true }, token);
const buyer = (await call(A, 'GET', '/api/trade-options', null, token)).body.customers[0].id;
const hook = await call(A, 'POST', '/api/webhooks', { name: 'Shop', url: 'http://localhost:8093/hook', events: ['sales_invoice.post'], active: true }, token);
check('a webhook is set up', hook.status === 200, hook.body);
const made = await Promise.all(Array.from({ length: 12 }, (_, i) => call(i % 2 ? B : A, 'POST', '/api/trade/invoices', { partyId: buyer, documentDate: '2026-03-01', currencyCode: 'USD', taxInclusive: false, lines: [{ description: 'Work', quantity: 1, unitPrice: 10 + i }] }, token)));
check('twelve invoices made at once on two servers', made.every(r => r.status === 200), made.filter(r => r.status !== 200).map(r => r.body));
const posted = await Promise.all(made.map((r, i) => call(i % 2 ? A : B, 'POST', `/api/trade/invoices/${r.body.id}/post`, null, token)));
check('and posted from the other server each time', posted.every(r => r.status === 200), posted.filter(r => r.status !== 200).map(r => r.body));
const numbers = (await Promise.all(made.map(async r => (await call(A, 'GET', `/api/trade/invoices/${r.body.id}`, null, token)).body.document.number))).sort();
check('every invoice has its own number and none is skipped', new Set(numbers).size === 12 && numbers.join() === Array.from({ length: 12 }, (_, i) => `INV/HO/2026/${String(i + 1).padStart(5, '0')}`).join(), numbers);

// ---- webhooks go out exactly once
check('the twelve webhooks arrive', await until(() => received.length >= 12, 40000), received.length);
await wait(15000); // long enough for a second server to send them again, if it were going to
check('and none arrives twice', received.length === 12 && new Set(received.map(r => r.id)).size === 12, [received.length, new Set(received.map(r => r.id)).size]);

// ---- the nightly backup runs on one server, not both
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`${key}:\\s*["']?([^"'\\r\\n]+)`))[1];
const owner = (await call(A, 'POST', '/api/public/login', { identifier: value('username'), password: value('password') }, null, false)).body.accessToken;
await wait(Math.max(0, 60000 - (Date.now() - since)));
const scheduled = (await call(A, 'GET', '/api/backups', null, owner, false)).body.items.filter(b => b.kind === 'SCHEDULED' && Date.parse(b.createdAt) >= since);
console.log(`      scheduled backups since the servers started: ${scheduled.length}`);
check('both servers fired every ten seconds for the last minutes, and exactly one backup was made', scheduled.length === 1 && scheduled[0].status === 'DONE', scheduled);

receiver.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
