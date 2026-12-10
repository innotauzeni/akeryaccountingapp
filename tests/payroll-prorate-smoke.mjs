// Pay for part of a month. node tests/payroll-prorate-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
}
const email = `pro-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Pro ${run}`, companyName: 'Pro Co', baseCurrency: 'USD', fullName: 'Payer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const tpl = (await call('GET', '/api/payroll/setup')).body.templates.find(t => t.currencyCode === 'USD');
await call('PUT', '/api/payroll/tables', { ...tpl, confirmed: true });
const emp = (fullName, basicSalary, startDate, endDate) => call('POST', '/api/payroll/employees', { fullName, currencyCode: 'USD', basicSalary, startDate, endDate, items: [] });
await emp('Whole Month', 3100, '2026-01-01'); await emp('Joiner', 3100, '2026-03-16'); await emp('Leaver', 3100, '2026-01-01', '2026-03-10'); await emp('Both', 3100, '2026-03-11', '2026-03-20');
const made = await call('POST', '/api/payroll/runs', { month: '2026-03', payDate: '2026-03-25', currencyCode: 'USD' });
check('pay run drafted', made.status === 200, made);
const slipsOf = (await call("GET", `/api/payroll/runs/${made.body.id}`)).body;
const basic = n => slipsOf.payslips.find(s => s.employee === n);
const line = n => (basic(n).lines ?? []).find(l => l.name.startsWith('Basic salary'));
check('a full month is paid in full', basic('Whole Month').gross === 3100, basic('Whole Month'));
check('a joiner on the 16th is paid 16 of 31 days: 1,600', basic('Joiner').gross === 1600, basic('Joiner').gross);
check('a leaver on the 10th is paid 10 of 31 days: 1,000', basic('Leaver').gross === 1000, basic('Leaver').gross);
check('someone who joined and left in the month is paid 10 days: 1,000', basic('Both').gross === 1000, basic('Both').gross);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
