// Opening balances for suppliers. node tests/supplier-opening-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body, o = {}) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${o.token ?? token}` };
  if (company) { headers['X-Company-Id'] = company; if (o.branch !== null) headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const email = `sup-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Sup ${run}`, companyName: 'Sup Co', baseCurrency: 'USD', fullName: 'Owner', email, password }, { token: '' });
token = (await call('POST', '/api/public/login', { identifier: email, password }, { token: '' })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
for (const n of ['Agri Inputs', 'Packaging Co', 'Fuel Depot']) await call('POST', '/api/suppliers', { name: n, paymentTermsDays: 30, active: true });
const bal = async code => Math.round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const url = '/api/suppliers/opening-balances';
check('a supplier named wrongly stops the whole file', (await call('POST', url, { date: '2026-01-01', rows: [{ supplierName: 'Agri Inputs', balance: 500 }, { supplierName: 'Nobody', balance: 10 }] })).status === 400 && await bal('2100') === 0, await bal('2100'));
const r = await call('POST', url, { date: '2026-01-01', rows: [{ supplierName: 'Agri Inputs', balance: 500 }, { supplierName: 'Packaging Co', balance: 250.5 }, { supplierName: 'Fuel Depot', balance: -40 }] });
check('three opening balances are posted', r.status === 200 && r.body.posted === 3, r.body);
check('suppliers are owed 710.50 in all (500 + 250.50 - 40)', await bal('2100') === -710.5, await bal('2100'));
check('the other side is the opening balance account', await bal('3200') === 710.5, await bal('3200'));
const bills = (await call('GET', '/api/trade/bills?size=20')).body.items;
check('each is a posted bill, and the negative one a debit note', bills.length === 2 && bills.every(b => b.status === 'POSTED') && (await call('GET', '/api/trade/debit-notes?size=20')).body.items.length === 1, bills.length);
check('a supplier cannot be given an opening balance twice', (await call('POST', url, { date: '2026-01-01', rows: [{ supplierName: 'Agri Inputs', balance: 5 }] })).status === 400);
check('the supplier ageing shows what is owed', (await call('GET', '/api/reports/supplier-ageing')).status === 200);
const o = (await call('GET', '/api/trade-options')).body;
const agri = o.suppliers.find(s => s.name === 'Agri Inputs').id;
const bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;
const open = (await call('GET', `/api/payments/payments/open?partyId=${agri}&currency=USD`)).body;
check('it can be paid like any bill', open.length === 1 && open[0].outstanding === 500 && (await call('POST', '/api/payments/payments', { partyId: agri, bankAccountId: bank, paymentDate: '2026-02-01', currencyCode: 'USD', amount: 500, allocations: [{ documentId: open[0].documentId, amount: 500 }] })).status === 200, open);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
