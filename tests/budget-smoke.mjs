// Budgets and budget against actual: node tests/budget-smoke.mjs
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
const email = `budget-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Budget ${run}`, companyName: 'Budget Co', baseCurrency: 'USD', fullName: 'Planner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
check('menus and permissions are there', ['FIN.BUDGET.APPROVE', 'RPT.BUDGET.EXPORT'].every(p => me.permissions.includes(p)), me.permissions.length);
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2025', startDate: '2025-01-01' });
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const o = (await call('GET', '/api/budgets/options')).body;
const trade = (await call('GET', '/api/trade-options')).body;
const income = o.accounts.find(a => a.accountType === 'INCOME').id, expense = o.accounts.find(a => a.accountType === 'EXPENSE').id;
const bank = trade.moneyAccounts[0].id;
const money = (kind, accountId, amount, documentDate) => call('POST', `/api/cash/${kind}`, { accountId: bank, documentDate, currencyCode: 'USD', description: 'x', lines: [{ accountId, amount }] });
await money('receive', income, 800, '2025-02-10');
await money('receive', income, 1500, '2026-02-10');
await money('spend', expense, 400, '2026-03-05');

const months = fill => Array.from({ length: 12 }, (_, i) => fill(i));
const body = { name: 'FY2026', startDate: '2026-01-01', lines: [{ accountId: income, amounts: months(() => 1000) }, { accountId: expense, amounts: months(i => i === 2 ? 300 : 0) }] };
const made = await call('POST', '/api/budgets', body);
check('budget saved', made.status === 200, made.body);
check('same name refused', (await call('POST', '/api/budgets', body)).status === 400);
check('a bank account cannot be budgeted', (await call('POST', '/api/budgets', { ...body, name: 'bad', lines: [{ accountId: bank, amounts: months(() => 1) }] })).status === 400);
check('twelve months required', (await call('POST', '/api/budgets', { ...body, name: 'short', lines: [{ accountId: income, amounts: [1] }] })).status === 400);
const list = (await call('GET', '/api/budgets')).body;
check('totals on the list', list.length === 1 && list[0].income === 12000 && list[0].expense === 300, list);
let v = (await call('GET', `/api/budgets/${made.body.id}/variance`)).body;
const row = id => v.rows.find(r => r.accountId === id);
check('actuals land in their month', row(income).actual[1] === 1500 && row(expense).actual[2] === 400 && row(income).budget[1] === 1000, v.rows);
check('last year is not counted', row(income).actual.reduce((a, b) => a + b, 0) === 1500);
const copied = (await call('GET', '/api/budgets/actuals?startDate=2025-01-01')).body;
check('actuals can start a budget', copied.find(l => l.accountId === income)?.amounts[1] === 800, copied);
check('approve', (await call('POST', `/api/budgets/${made.body.id}/approve`)).status === 200);
check('approved budget is fixed', (await call('PUT', `/api/budgets/${made.body.id}`, body)).status === 400 && (await call('DELETE', `/api/budgets/${made.body.id}`)).status === 400);
check('reopen and change', (await call('POST', `/api/budgets/${made.body.id}/reopen`)).status === 200 && (await call('PUT', `/api/budgets/${made.body.id}`, { ...body, branchId: branch })).status === 200);
v = (await call('GET', `/api/budgets/${made.body.id}/variance`)).body;
check('a branch budget compares with that branch', row(income).actual[1] === 1500 && v.budget.branchId === branch, v.budget);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
