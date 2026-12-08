// Investments, plus the full general ledger and company details: node tests/investment-smoke.mjs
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

const email = `inv-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Inv ${run}`, companyName: 'Inv Co', baseCurrency: 'USD', fullName: 'Investor', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
let me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const list = async () => (await call('GET', '/api/investments')).body;
const bank = (await list()).accounts.find(a => a.name.startsWith('1110 ')).id;
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;

const made = await call('POST', '/api/investments', { type: 'FIXED_DEPOSIT', institution: 'CBZ', currencyCode: 'USD', amount: 1000, annualRate: 10, startDate: '2026-01-01', maturityDate: '2027-01-01', accountId: bank });
check('investment placed', made.status === 200 && (await bal('1550')) === 1000 && (await bal('1110')) === -1000, made);
check('expected interest to maturity', (await list()).investments[0].expectedInterest === 100, await list());
const id = made.body.id;
const one = async () => (await list()).investments.find(x => x.investment.id === id).investment;
const move = (kind, amount, extra = {}) => call('POST', `/api/investments/${id}/movements`, { kind, date: '2026-02-01', amount, accountId: bank, ...extra });
check('income paid out', (await move('INCOME', 25)).status === 200 && (await bal('4895')) === -25 && (await one()).carrying === 1000);
check('income reinvested', (await move('REINVEST', 25)).status === 200 && (await one()).carrying === 1025 && (await bal('1550')) === 1025);
check('revalued down', (await move('REVALUE', 1000)).status === 200 && (await bal('6770')) === 25 && (await one()).carrying === 1000);
check('cannot withdraw more than invested', (await move('WITHDRAW', 100, { carried: 2000 })).status === 400);
check('part sold at a gain', (await move('WITHDRAW', 600, { carried: 500 })).status === 200 && (await one()).carrying === 500 && (await bal('4895')) === -150, await tb());
check('the rest withdrawn closes it', (await move('WITHDRAW', 500)).status === 200 && (await one()).status === 'CLOSED' && (await bal('1550')) === 0);
check('last movement reversed', (await call('POST', `/api/investments/${id}/reverse-last`)).status === 200 && (await one()).carrying === 500 && (await one()).status === 'ACTIVE' && (await bal('1550')) === 500);

const book = (await call('GET', '/api/reports/general-ledger?from=2026-01-01&to=2026-12-31')).body;
const asset = book.accounts.find(a => a.code === '1550');
check('general ledger lists every account', book.accounts.length >= 4 && !book.truncated, book.accounts.map(a => a.code));
check('ledger running balance ends at the closing balance', asset.entries.at(-1).balance === asset.closing && asset.closing === 500, asset);
check('ledger and trial balance agree', Math.abs(book.accounts.reduce((n, a) => n + a.debit - a.credit, 0)) < 0.001);

await call('PUT', `/api/companies/${company}`, { code: 'C01', name: 'Inv Co', baseCurrency: 'USD', address: '1 First Street', phone: '0242', email: 'a@example.com', website: 'example.com', taxNumber: 'T1', vatNumber: 'V1', active: true });
me = (await call('GET', '/api/me')).body;
const c = me.companies.find(x => x.id === company);
check('company details reach the printed heading', c.address === '1 First Street' && c.phone === '0242' && c.vatNumber === 'V1' && c.website === 'example.com', c);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
