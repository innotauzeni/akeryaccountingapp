// The bank account register and its use on money screens: node tests/bank-smoke.mjs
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

const email = `bank-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Bank ${run}`, companyName: 'Bank Co', baseCurrency: 'USD', fullName: 'Banker', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
const head = me.companies[0].branches[0].id;
branch = head;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/rates', { currencyCode: 'ZAR', rateDate: '2026-01-01', rate: 0.05 });
await call('POST', '/api/branches', { companyId: company, code: 'BR2', name: 'Second', headOffice: false, active: true });

const options = async () => (await call('GET', '/api/trade-options')).body;
let o = await options();
check('before the register: every asset account offered', o.moneyAccounts.length > 5, o.moneyAccounts);
const account = code => o.accounts.find(a => a.name.startsWith(code + ' ')).id;
const second = (await call('GET', '/api/transfers/money/options')).body.branches.find(b => b.name === 'Second').id;

const bank = { accountType: 'BANK', bankName: 'CBZ', bankBranch: 'Kwame', accountName: 'Bank Co', accountNumber: '0123', currencyCode: 'USD', showOnInvoices: true };
check('account created with its own ledger account', (await call('POST', '/api/bank-accounts', bank)).status === 200);
check('second account', (await call('POST', '/api/bank-accounts', { ...bank, accountNumber: '0456', currencyCode: 'ZAR', showOnInvoices: false })).status === 200);
const list = async () => (await call('GET', '/api/bank-accounts')).body.items;
let rows = await list();
check('separate ledger accounts', rows.length === 2 && rows[0].ledgerAccount.startsWith('1111 ') && rows[1].ledgerAccount.startsWith('1112 '), rows);
check('control account refused', (await call('POST', '/api/bank-accounts', { ...bank, accountId: account('1200') })).status === 400);
check('ledger account cannot be shared', (await call('POST', '/api/bank-accounts', { ...bank, accountId: rows[0].accountId })).status === 400);
check('existing cash account can be registered', (await call('POST', '/api/bank-accounts', { accountType: 'CASH', bankName: 'Petty cash', accountName: 'Till', currencyCode: 'USD', accountId: account('1400'), branchId: second })).status === 200);
check('currency cannot change', (await call('PUT', `/api/bank-accounts/${rows[0].id}`, { ...bank, currencyCode: 'ZAR' })).status === 400);

o = await options();
check('money screens offer only the register', o.moneyAccounts.length === 2 && o.moneyAccounts[0].name.startsWith('CBZ'), o.moneyAccounts);
check('a branch account is hidden from other branches', !o.moneyAccounts.some(a => a.name.startsWith('Petty')));
branch = second;
check('and shown in its own', (await options()).moneyAccounts.some(a => a.name.startsWith('Petty')));
branch = head;
check('invoice bank details', o.invoiceBanks.length === 1 && o.invoiceBanks[0].accountNumber === '0123', o.invoiceBanks);

const usd = rows.find(r => r.currencyCode === 'USD'), zar = rows.find(r => r.currencyCode === 'ZAR');
const receive = (accountId, currencyCode, amount) => call('POST', '/api/cash/receive', { accountId, documentDate: '2026-03-01', currencyCode, description: 'Sale', lines: [{ accountId: account('4100'), amount }] });
check('money received', (await receive(usd.accountId, 'USD', 300)).status === 200 && (await receive(zar.accountId, 'ZAR', 1000)).status === 200);
rows = await list();
check('balances in own and base currency', rows.find(r => r.id === usd.id).balance === 300 && rows.find(r => r.id === zar.id).balance === 1000 && rows.find(r => r.id === zar.id).baseBalance === 50, rows);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
