// Loans borrowed and lent, their schedules and postings: node tests/loan-smoke.mjs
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

const email = `loan-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Loan ${run}`, companyName: 'Loan Co', baseCurrency: 'USD', fullName: 'Lender', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/rates', { currencyCode: 'ZAR', rateDate: '2026-01-01', rate: 0.05 });
const accounts = (await call('GET', '/api/loans/options')).body.accounts;
const bank = accounts.find(a => a.name.startsWith('1110 ')).id;
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const round = n => Math.round(n * 100) / 100;

const terms = { direction: 'BORROWED', counterparty: 'CBZ', currencyCode: 'USD', principal: 1200, annualRate: 12, method: 'FLAT', months: 12, startDate: '2026-01-15', firstDueDate: '2026-02-28' };
let preview = (await call('POST', '/api/loans/preview', terms)).body;
check('flat schedule', preview.length === 12 && preview.every(r => r.principal === 100 && r.interest === 12), preview);
check('month ends kept', preview[1].due === '2026-03-28', preview[1]);
preview = (await call('POST', '/api/loans/preview', { ...terms, method: 'REDUCING' })).body;
check('reducing schedule', preview[0].interest === 12 && preview[0].principal === 94.62 && preview[11].interest < 2
  && round(preview.reduce((n, r) => n + r.principal, 0)) === 1200, preview);
preview = (await call('POST', '/api/loans/preview', { ...terms, annualRate: 0, months: 7 })).body;
check('rounding goes to the last instalment', round(preview.reduce((n, r) => n + r.principal, 0)) === 1200 && preview[6].principal !== preview[0].principal, preview);

const made = await call('POST', '/api/loans', { ...terms, months: 3 });
check('loan saved', made.status === 200, made);
const url = `/api/loans/${made.body.id}`;
const view = async () => (await call('GET', url)).body;
const pay = (extra = {}, path = 'repay') => call('POST', `${url}/${path}`, { accountId: bank, date: '2026-03-01', ...extra });
check('cannot repay a draft', (await pay()).status === 400);
check('money received', (await call('POST', `${url}/start`, { accountId: bank })).status === 200 && (await bal('1110')) === 1200 && (await bal('2700')) === -1200, await tb());
check('repayment', (await pay()).status === 200 && (await view()).loan.outstanding === 800, await view());
check('ledger: principal and interest', (await bal('2700')) === -800 && (await bal('6750')) === 12 && (await bal('1110')) === 788, await tb());
check('repaid loan cannot be cancelled', (await call('POST', `${url}/cancel`, { date: '2026-03-02' })).status === 400);
check('pay off early with agreed interest', (await pay({ interest: 5 }, 'payoff')).status === 200 && (await view()).loan.status === 'SETTLED' && (await bal('2700')) === 0 && (await bal('6750')) === 17, await tb());
check('reverse the payoff', (await call('POST', `${url}/reverse-repayment`, { date: '2026-03-03' })).status === 200 && (await view()).loan.status === 'ACTIVE' && (await view()).loan.outstanding === 800 && (await bal('2700')) === -800 && (await bal('6750')) === 12, await tb());

// a foreign loan to someone else: the rate moves between lending and repayment
const lent = await call('POST', '/api/loans', { ...terms, direction: 'LENT', counterparty: 'Staff', currencyCode: 'ZAR', principal: 1000, annualRate: 0, months: 2 });
const there = `/api/loans/${lent.body.id}`;
check('money lent', (await call('POST', `${there}/start`, { accountId: bank })).status === 200 && (await bal('1350')) === 50, await tb());
check('repaid at a better rate', (await call('POST', `${there}/repay`, { accountId: bank, date: '2026-03-01', exchangeRate: 0.06 })).status === 200 && (await bal('1350')) === 25 && (await bal('4800')) === -5, await tb());
check('and the rest at a worse one', (await call('POST', `${there}/repay`, { accountId: bank, date: '2026-04-01', exchangeRate: 0.04 })).status === 200 && (await bal('1350')) === 0 && (await bal('6800')) === 5, await tb());

// an existing loan brought into the books
const old = await call('POST', '/api/loans', { ...terms, counterparty: 'Old lender', principal: 300, months: 3 });
await call('POST', `/api/loans/${old.body.id}/start`, { opening: true });
check('opening loan moves no money', (await bal('2700')) === -1100 && (await call('GET', `/api/loans/${old.body.id}`)).body.loan.status === 'ACTIVE', await tb());
check('and can be cancelled', (await call('POST', `/api/loans/${old.body.id}/cancel`, { date: '2026-03-05' })).status === 200 && (await bal('2700')) === -800);
check('lists by direction', (await call('GET', '/api/loans?direction=LENT')).body.total === 1);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
