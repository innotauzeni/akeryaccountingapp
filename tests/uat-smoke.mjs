// Product import, user acceptance testing and profit by year: node tests/uat-smoke.mjs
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
for (let i = 0; i < 60; i++) {
  try { await fetch(BASE + '/api/public/login', { method: 'POST' }); break; } catch { await new Promise(r => setTimeout(r, 1000)); }
}
const email = `uat-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Uat ${run}`, companyName: 'Grocer', baseCurrency: 'USD', fullName: 'Owner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2025', startDate: '2025-01-01' });
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });

const row = (name, extra) => ({ name, salesPrice: 2, costPrice: 1.5, ...extra });
const load = rows => call('POST', '/api/products-import', { rows, taxCodeId: null, openingDate: '2026-12-01' });
const rows = [row('Sugar 2kg', { code: 'SUG', barcode: `1${run}`, category: 'Groceries', quantity: 10, hsCode: '17019900' }),
  row('Salt 1kg', { barcode: `2${run}`, category: 'Groceries', quantity: 4 }), row('Matches', {})];
let r = await load(rows);
check('products imported with opening stock', r.status === 200 && r.body.added === 3 && r.body.withStock === 2, r);
r = await load(rows.slice(0, 2));
check('loading again updates and adds no stock', r.body?.updated === 2 && r.body.added === 0 && r.body.withStock === 0, r);
const stock = (await call('GET', '/api/stock')).body;
const sugar = (Object.values(stock).find(Array.isArray) ?? []).find(x => x.name === 'Sugar 2kg' || x.product?.includes('Sugar 2kg'));
check('stock on hand is not doubled', Number(sugar?.quantity ?? sugar?.onHand) === 10, sugar ?? stock);
r = await load([row('Good one', { code: 'G1' }), row('', { code: 'G2' })]);
check('one bad row imports nothing', r.status === 400 && /Row 3/.test(r.body.message ?? r.body.detail ?? JSON.stringify(r.body)), r);
r = await load([row('Good one', { code: 'G1' })]);
check('the good row was not kept', r.body?.added === 1, r);

const list = (await call('GET', '/api/uat')).body;
check('UAT areas offered', list.modules.includes('Point of sale'), list);
r = await call('POST', '/api/uat', { name: 'Go-live', version: '1.0', preparedBy: 'Supplier', modules: ['Point of sale', 'Reports'] });
const id = r.body.id;
let one = (await call('GET', `/api/uat/${id}`)).body;
check('session has the chosen cases', one.cases.length === 10 && one.cases.every(c => c.result === 'UNTESTED'), one.cases?.length);
const mark = (c, result, comment) => call('PUT', `/api/uat/${id}/cases/${c.id}`, { result, comment });
check('a failure needs a comment', (await mark(one.cases[0], 'FAIL')).status === 400);
const sign = () => call('POST', `/api/uat/${id}/sign-off`, { clientSignatory: 'Client', supplierSignatory: 'Supplier' });
check('cannot sign with untested cases', (await sign()).status === 400);
await call('POST', `/api/uat/${id}/cases`, { module: 'Reports', title: 'Daily sales', expected: 'Agrees with the till' });
one = (await call('GET', `/api/uat/${id}`)).body;
for (const [i, c] of one.cases.entries()) await mark(c, i ? 'PASS' : 'FAIL', i ? null : 'Slip did not print');
const totals = (await call('GET', '/api/uat')).body.sessions[0];
check('totals counted', Number(totals.passed) === 10 && Number(totals.failed) === 1 && Number(totals.untested) === 0, totals);
check('signed off', (await sign()).status === 200);
check('signed session is frozen', (await mark(one.cases[0], 'PASS')).status === 400);

const accounts = (await call('GET', '/api/trade-options')).body.accounts;
const account = code => accounts.find(a => a.name.startsWith(code + ' ')).id;
const income = accounts.find(a => /^4\d+ /.test(a.name)).id;
for (const [date, amount] of [['2025-06-01', 100], ['2026-06-01', 250]]) {
  const j = await call('POST', '/api/journals', { journalDate: date, description: 'Sales', currencyCode: 'USD', lines: [{ accountId: account('1100'), debit: amount, credit: 0 }, { accountId: income, debit: 0, credit: amount }] });
  if (j.status >= 300) console.log('journal', j.status, JSON.stringify(j.body));
  else if (j.body?.id) await call('POST', `/api/journals/${j.body.id}/post`);
}
const years = (await call('GET', '/api/reports/years')).body;
const sum = y => years.figures.filter(f => f.year === y && f.accountType === 'INCOME').reduce((t, f) => t + f.amount, 0);
check('two years side by side', years.years?.length === 2 && sum(0) === 100 && sum(1) === 250, years);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
