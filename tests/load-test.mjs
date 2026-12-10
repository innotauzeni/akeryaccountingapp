// Many people at once. Run: node tests/load-test.mjs [users=200] [seconds=30]
// Each organisation has its own few users; each virtual user keeps doing a mix of reading screens and posting receipts.
const BASE = process.env.API ?? 'http://localhost:8095';
const users = Number(process.argv[2] ?? 200), seconds = Number(process.argv[3] ?? 30);
const orgs = 10, run = Date.now().toString(36), password = `Test-${run}-pw1`;
async function call(s, method, path, body) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${s.token}`, 'X-Company-Id': s.company, 'X-Branch-Id': s.branch };
  const t = performance.now();
  try {
    const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
    await res.text();
    return { ms: performance.now() - t, status: res.status };
  } catch { return { ms: performance.now() - t, status: 0 }; }
}
const setup = [];
for (let o = 0; o < orgs; o++) {
  const email = `load${o}-${run}@example.test`;
  await fetch(BASE + '/api/public/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ organisationName: `Load ${o} ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Owner', email, password }) });
  const token = (await (await fetch(BASE + '/api/public/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email, password }) })).json()).accessToken;
  const get = async p => (await fetch(BASE + p, { headers: { Authorization: `Bearer ${token}` } })).json();
  const me = await get('/api/me');
  const s = { token, company: me.companyId, branch: me.companies[0].branches[0].id };
  await call(s, 'POST', '/api/accounts/standard'); await call(s, 'POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
  const h = { headers: { Authorization: `Bearer ${token}`, 'X-Company-Id': s.company, 'X-Branch-Id': s.branch } };
  const options = await (await fetch(BASE + '/api/trade-options', h)).json();
  s.bank = options.accounts.find(a => a.name.startsWith('1110 ')).id; s.sales = options.accounts.find(a => a.name.startsWith('4100 ')).id;
  setup.push(s);
}
const stats = {}; const record = (k, r) => { (stats[k] ??= []).push(r); };
const end = Date.now() + seconds * 1000;
const actions = [
  ['trial balance', s => call(s, 'GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')],
  ['general ledger', s => call(s, 'GET', '/api/reports/general-ledger?from=2026-01-01&to=2026-12-31')],
  ['list invoices', s => call(s, 'GET', '/api/trade/invoices?size=25')],
  ['list journals', s => call(s, 'GET', '/api/journals?size=25')],
  ['dashboard', s => call(s, 'GET', '/api/dashboard')],
  ['post receipt', s => call(s, 'POST', '/api/cash/receive', { accountId: s.bank, documentDate: '2026-03-01', currencyCode: 'USD', description: 'Load', lines: [{ accountId: s.sales, amount: 10 }] })],
];
async function person(i) {
  const s = setup[i % orgs];
  while (Date.now() < end) {
    const [name, act] = actions[Math.floor(Math.random() * actions.length)];
    record(name, await act(s));
    await new Promise(r => setTimeout(r, 200 + Math.random() * 600));
  }
}
await Promise.all(Array.from({ length: users }, (_, i) => person(i)));
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
let total = 0, bad = 0;
console.log(`${users} people for ${seconds}s across ${orgs} organisations`);
for (const [k, v] of Object.entries(stats)) {
  const ms = v.map(x => x.ms).sort((a, b) => a - b); const fails = v.filter(x => x.status === 0 || x.status >= 500).length;
  total += v.length; bad += fails;
  console.log(`${k.padEnd(16)} n=${String(v.length).padStart(5)}  median ${pct(ms, .5).toFixed(0).padStart(5)} ms  p95 ${pct(ms, .95).toFixed(0).padStart(5)} ms  max ${ms.at(-1).toFixed(0).padStart(5)} ms  failed ${fails}`);
}
console.log(`${total} requests, ${(total / seconds).toFixed(0)} a second, ${bad} failed`);
