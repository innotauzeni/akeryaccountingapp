// Payroll against ZIMRA's published 2025 USD monthly table: node tests/payroll-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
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

const email = `pay-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Pay ${run}`, companyName: 'Pay Co', baseCurrency: 'USD', fullName: 'Payer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const setup = async () => (await call('GET', '/api/payroll/setup')).body;
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;

const template = (await setup()).templates.find(t => t.currencyCode === 'USD');
const emp = (fullName, basicSalary, extra = {}) => call('POST', '/api/payroll/employees', { fullName, currencyCode: 'USD', basicSalary, startDate: '2026-01-01', items: [], ...extra });
await call('POST', '/api/payroll/items', { name: 'Transport', kind: 'EARNING', taxable: true, pensionable: false });
await call('POST', '/api/payroll/items', { name: 'Medical aid', kind: 'DEDUCTION', taxable: false, pensionable: false });
const items = (await setup()).items;
const transport = items.find(i => i.name === 'Transport').id, medical = items.find(i => i.name === 'Medical aid').id;
check('employee added', (await emp('Tendai Moyo', 1800)).status === 200);
await emp('Rudo Dube', 80);

const create = () => call('POST', '/api/payroll/runs', { month: '2026-03', payDate: '2026-03-25', currencyCode: 'USD' });
check('no run without a table', (await create()).status === 400);
await call('PUT', '/api/payroll/tables', { ...template, confirmed: false });
check('no run on an unconfirmed table', (await create()).status === 400);
check('bad bands refused', (await call('PUT', '/api/payroll/tables', { ...template, bands: '100:20:20,0:0:0', confirmed: true })).status === 400);
await call('PUT', '/api/payroll/tables', { ...template, confirmed: true });
const made = await create();
check('pay run drafted', made.status === 200, made);
const url = `/api/payroll/runs/${made.body.id}`;
const view = async () => (await call('GET', url)).body;
let slips = (await view()).payslips;
const t = () => slips.find(s => s.employee === 'Tendai Moyo');
// NSSA 4.5% of 700 = 31.50; taxable 1768.50; tax 1768.50 x 30% - 85 = 445.55; levy 3% = 13.37
check('NSSA capped at the ceiling', t().nssaEmployee === 31.5 && t().nssaEmployer === 31.5 && t().taxable === 1768.5, t());
check('PAYE and AIDS levy as ZIMRA calculates', t().paye === 445.55 && t().aidsLevy === 13.37, t());
check('net pay', t().net === 1309.58, t());
const low = slips.find(s => s.employee === 'Rudo Dube');
check('below the threshold pays no tax', low.paye === 0 && low.aidsLevy === 0 && low.net === 76.4, low);
check('one run a month', (await create()).status === 400);

const add = (itemId, amount) => call('POST', `${url}/payslips/${t().id}/items`, { itemId, amount });
await add(transport, 100);
await add(medical, 50);
slips = (await view()).payslips;
// taxable 1868.50 x 30% - 85 = 475.55; levy 14.27; net 1900 - 31.50 - 475.55 - 14.27 - 50
check('one-off items recalculate', t().gross === 1900 && t().paye === 475.55 && t().net === 1328.68, t());
await add(transport, 0);
await add(medical, 0);
check('posted to the ledger', (await call('POST', `${url}/post`)).status === 200 && (await bal('6100')) === 1880 && (await bal('2410')) === -1385.98, await tb());
check('tax, NSSA and levy owed', (await bal('2420')) === -458.92 && (await bal('2430')) === -70.2 && (await bal('2440')) === -18.8 && (await bal('6110')) === 53.9, await tb());
check('a posted run cannot be changed', (await add(transport, 5)).status === 400);
const bank = (await call('GET', '/api/payroll/runs')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
check('salaries paid', (await call('POST', `${url}/pay`, { accountId: bank, date: '2026-03-26' })).status === 200 && (await bal('2410')) === 0 && (await bal('1110')) === -1385.98, await tb());
check('cancel reverses both', (await call('POST', `${url}/cancel`, { date: '2026-03-27' })).status === 200 && (await bal('6100')) === 0 && (await bal('1110')) === 0);
check('the month can be run again', (await create()).status === 200);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
