// Group (consolidated) trial balance across companies. Run: node tests/group-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token;
function check(name, ok, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`); }
async function call(method, path, body, scope, tk = token) {
  const headers = { 'Content-Type': 'application/json' };
  if (tk) headers.Authorization = `Bearer ${tk}`;
  if (scope) { headers['X-Company-Id'] = scope.company; if (scope.branch) headers['X-Branch-Id'] = scope.branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: /^[\[{]/.test(text) ? JSON.parse(text) : text };
}
const email = `grp-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Grp ${run}`, companyName: 'Alpha', baseCurrency: 'USD', fullName: 'Owner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
let me = (await call('GET', '/api/me')).body;
const alpha = me.companies.find(c => c.name === 'Alpha');
const a = { company: alpha.id, branch: alpha.branches[0].id };
const bId = (await call('POST', '/api/companies', { code: 'C02', name: 'Beta', baseCurrency: 'ZAR', active: true }, a)).body.id;
me = (await call('GET', '/api/me')).body;
const hq = (await call('POST', '/api/branches', { code: 'HO', name: 'Head Office', headOffice: true, active: true }, { company: bId })).body.id;
const b = { company: bId, branch: hq };
for (const s of [a, b]) {
  await call('POST', '/api/accounts/standard', null, s);
  await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }, s);
}
await call('POST', '/api/rates', { currencyCode: 'USD', rateDate: '2026-01-01', rate: 20 }, b);   // one dollar is twenty rand
async function sale(s, amount, cur) {
  const options = (await call('GET', '/api/trade-options', null, s)).body;
  const acc = code => options.accounts.find(x => x.name.startsWith(code + ' ')).id;
  const r = await call('POST', '/api/cash/receive', { accountId: acc('1110'), documentDate: '2026-02-01', currencyCode: cur, description: 'Sale', lines: [{ accountId: acc('4100'), amount }] }, s);
  return r.status;
}
check('Alpha takes 100 dollars', await sale(a, 100, 'USD') === 200);
check('Beta takes 2,000 rand', await sale(b, 2000, 'ZAR') === 200);
const q = (cur = 'USD', to = '2026-12-31') => `/api/reports/group?from=2026-01-01&to=${to}&currency=${cur}`;
const g = (await call('GET', q(), null, a)).body;
check('both companies are in the group', g.companies?.length === 2 && g.companies.find(c => c.name === 'Beta').rate === 20, g.companies);
const sales = g.rows.find(r => r.code === '4100');
check('sales add up in dollars: 100 + 2,000/20', sales && Math.abs(sales.total + 200) < 0.001, sales);
check('each company is shown on its own', Math.abs(sales.byCompany[a.company] + 100) < 0.001 && Math.abs(sales.byCompany[b.company] + 100) < 0.001, sales.byCompany);
const bank = g.rows.find(r => r.code === '1110');
check('bank adds up to 200 dollars', Math.abs(bank.total - 200) < 0.001, bank);
check('the group trial balance balances', Math.abs(g.translationDifference) < 0.01, g.translationDifference);
check('profit is 200', Math.abs(g.profit - 200) < 0.001, g.profit);
const r = await call('GET', q('EUR'), null, a);
check('a currency a company has no rate for is refused, naming the company', r.status === 400 && /Alpha|Beta/.test(JSON.stringify(r.body)), r.body);
check('a period that ends before it starts is refused', (await call('GET', '/api/reports/group?from=2026-12-31&to=2026-01-01&currency=USD', null, a)).status === 400);
const none = await call('GET', '/api/reports/group?from=2026-01-01&to=2026-12-31&currency=USD', null, a, token + 'x');
check('not signed in is refused', none.status === 401 || none.status === 403, none.status);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
