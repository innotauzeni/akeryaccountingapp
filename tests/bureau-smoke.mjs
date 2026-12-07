// Bureau de change: rates, tills, floats, deals, reversal and cash-up: node tests/bureau-smoke.mjs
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

const email = `fx-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `FX ${run}`, companyName: 'FX Co', baseCurrency: 'USD', fullName: 'Teller', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
const year = new Date().getFullYear();
await call('POST', '/api/periods', { name: `FY${year}`, startDate: `${year}-01-01` });
const options = async () => (await call('GET', '/api/bureau/options')).body;
let o = await options();
const account = code => o.accounts.find(a => a.name.startsWith(code + ' ')).id;
const cash = account('1100'), bank = account('1110'), rand = account('1400');
const tb = async () => (await call('GET', `/api/reports/trial-balance?from=${year}-01-01&to=${year}-12-31`)).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const till = async code => (await options()).tills.find(t => t.currencyCode === code);

check('USD till', (await call('POST', '/api/bureau/tills', { currencyCode: 'USD', accountId: cash })).status === 200);
check('ZAR till', (await call('POST', '/api/bureau/tills', { currencyCode: 'ZAR', accountId: rand })).status === 200);
check('an account cannot serve two tills', (await call('POST', '/api/bureau/tills', { currencyCode: 'ZWG', accountId: rand })).status === 400);
check('float in', (await call('POST', '/api/bureau/float', { kind: 'IN', currencyCode: 'USD', quantity: 1000, otherAccountId: bank })).status === 200 && (await till('USD')).quantity === 1000);

const deal = (direction, quantity, extra = {}) => call('POST', '/api/bureau/deals', { direction, currencyCode: 'ZAR', quantity, ...extra });
check('no deal without a rate', (await deal('BUY', 100)).status === 400);
// rand quoted per dollar: buy 20 rand for a dollar, sell 18
const rate = (buyRate, sellRate, inverted = true) => call('POST', '/api/bureau/rates', { currencyCode: 'ZAR', buyRate, sellRate, inverted });
check('a losing spread is refused', (await rate(18, 20)).status === 400);
check('rate set', (await rate(20, 18)).status === 200);

const bought = await deal('BUY', 2000);
check('buys rand for dollars', bought.status === 200 && bought.body.value === 100 && (await till('ZAR')).quantity === 2000 && (await till('USD')).quantity === 900, bought);
check('ledger: both tills, clearing empty', (await bal('1400')) === 100 && (await bal('1100')) === 900 && (await bal('1920')) === 0, await tb());
check('cannot sell more than held', (await deal('SELL', 5000)).status === 400);
const sold = await deal('SELL', 900, { commission: 2 });
check('sells at the selling rate', sold.status === 200 && sold.body.value === 50, sold);
check('profit is proceeds less average cost, plus commission', (await bal('4800')) === -5 && (await bal('4880')) === -2 && (await bal('1100')) === 952 && (await bal('1400')) === 55 && (await bal('1920')) === 0, await tb());
check('a sold purchase cannot be reversed', (await call('POST', `/api/bureau/deals/${bought.body.id}/reverse`)).status === 400);
check('the sale reverses', (await call('POST', `/api/bureau/deals/${sold.body.id}/reverse`)).status === 200 && (await till('ZAR')).quantity === 2000 && (await bal('4800')) === 0 && (await bal('1100')) === 900, await tb());

await call('PUT', '/api/bureau/settings', { idRequiredFrom: 80 });
check('large deal needs customer ID', (await deal('SELL', 1800)).status === 400);
check('with ID it goes through', (await deal('SELL', 1800, { customerName: 'T Moyo', customerIdNumber: '63-1A00' })).status === 200);
check('not enough dollars to buy', (await deal('BUY', 100000, { customerName: 'x', customerIdNumber: 'y' })).status === 400);

const count = await call('POST', '/api/bureau/cash-up', { currencyCode: 'ZAR', counted: 190 });
check('cash-up finds 10 rand short', count.status === 200 && count.body.expected === 200 && count.body.difference === -10 && (await till('ZAR')).quantity === 190 && (await bal('6760')) === 0.5, count);
const home = await call('POST', '/api/bureau/cash-up', { currencyCode: 'USD', counted: 1005 });
check('and dollars over', home.body.difference === 5 && (await till('USD')).quantity === 1005, home);
check('float out returns at average cost', (await call('POST', '/api/bureau/float', { kind: 'OUT', currencyCode: 'ZAR', quantity: 190, otherAccountId: account('1300') })).status === 200 && (await till('ZAR')).quantity === 0 && (await till('ZAR')).cost === 0);
const today = (await call('GET', '/api/bureau/deals')).body;
check('today\'s deals listed', today.length === 3 && today.filter(d => d.status === 'CANCELLED').length === 1, today);
check('position report', (await call('GET', '/api/bureau/position')).body[0].currencyCode === 'ZAR');

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
