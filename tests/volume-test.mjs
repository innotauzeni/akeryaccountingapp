// Volume test, run on demand (it takes minutes): how screens and reports behave with a lot of data.
//   node tests/volume-test.mjs [invoices] [cashEntries] [journals]      defaults: 4000 3000 1500
const BASE = process.env.API ?? 'http://localhost:8095';
const [invoices = 4000, cash = 3000, journals = 1500] = process.argv.slice(2).map(Number);
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let token, company, branch;
const why = new Map();
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  const parsed = text ? JSON.parse(text) : null;
  if (res.status >= 400) {
    const key = `${method} ${path.replace(/d+/g, "#").split("?")[0]} -> ${res.status} ${parsed?.detail ?? parsed?.title ?? ""}`.slice(0, 150);
    why.set(key, (why.get(key) ?? 0) + 1);
  }
  return { status: res.status, body: parsed };
}
const pool = async (count, size, work) => {
  let next = 0, failed = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < count) { const i = next++; try { if (!(await work(i))) failed++; } catch { failed++; } }
  }));
  return failed;
};
const date = i => `2026-${String(1 + (i % 11)).padStart(2, '0')}-${String(1 + (i * 7) % 28).padStart(2, '0')}`;

const email = `vol-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Volume ${run}`, companyName: 'Big Co', baseCurrency: 'USD', fullName: 'Load', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true });
const options = (await call('GET', '/api/trade-options')).body;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const tax = options.taxes[0].id;

const started = Date.now();
const failedCustomers = await pool(300, 6, i => call('POST', '/api/customers', { name: `Customer ${i}`, paymentTermsDays: 30, active: true }).then(r => r.status === 200));
await pool(100, 6, i => call('POST', '/api/suppliers', { name: `Supplier ${i}`, paymentTermsDays: 30, active: true }).then(r => r.status === 200));
const parties = (await call('GET', '/api/trade-options')).body;
console.log(`300 customers and 100 suppliers: ${((Date.now() - started) / 1000).toFixed(0)} s (${failedCustomers} failed)`);

let t = Date.now();
const badInvoices = await pool(invoices, 8, async i => {
  const c = parties.customers[i % parties.customers.length].id;
  const made = await call('POST', '/api/trade/invoices', { partyId: c, documentDate: date(i), currencyCode: 'USD', taxInclusive: false,
    lines: [{ description: 'Goods', quantity: 1 + i % 5, unitPrice: 10 + i % 90, taxCodeId: tax }, { description: 'Service', quantity: 1, unitPrice: 5 + i % 20 }] });
  return made.status === 200 && (await call('POST', `/api/trade/invoices/${made.body.id}/post`)).status === 200;
});
console.log(`${invoices} invoices created and posted: ${((Date.now() - t) / 1000).toFixed(0)} s, ${((Date.now() - t) / invoices).toFixed(0)} ms each, ${badInvoices} failed`);

t = Date.now();
const badCash = await pool(cash, 8, i => call('POST', i % 2 ? '/api/cash/spend' : '/api/cash/receive', { accountId: acc('1110'), documentDate: date(i + 3), currencyCode: 'USD', description: `Entry ${i}`,
  lines: [{ accountId: acc(i % 2 ? '6900' : '4100'), amount: 20 + i % 300 }] }).then(r => r.status === 200));
console.log(`${cash} cash entries: ${((Date.now() - t) / 1000).toFixed(0)} s, ${((Date.now() - t) / cash).toFixed(0)} ms each, ${badCash} failed`);

t = Date.now();
const badJournals = await pool(journals, 8, async i => {
  const made = await call('POST', '/api/journals', { journalDate: date(i + 5), currencyCode: 'USD', description: `Journal ${i}`,
    lines: [{ accountId: acc('6900'), debit: 50 + i % 200 }, { accountId: acc('1110'), credit: 50 + i % 200 }] });
  return made.status === 200 && (await call('POST', `/api/journals/${made.body.id}/post`)).status === 200;
});
console.log(`${journals} journals: ${((Date.now() - t) / 1000).toFixed(0)} s, ${((Date.now() - t) / journals).toFixed(0)} ms each, ${badJournals} failed\n`);

// How long screens and reports take now
if (why.size) {
  console.log('Why requests failed:');
  [...why].sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log(`  ${String(n).padStart(4)} x ${k}`));
  why.clear();
  console.log();
}
const time = async (name, path) => {
  const best = [];
  for (let k = 0; k < 3; k++) { const s = Date.now(); const r = await call('GET', path); best.push(Date.now() - s); if (r.status !== 200) { console.log(`${name.padEnd(38)} HTTP ${r.status}`); return; } }
  const ms = Math.min(...best);
  console.log(`${name.padEnd(38)} ${String(ms).padStart(6)} ms ${ms > 2000 ? ' <-- SLOW' : ms > 800 ? ' <-- watch' : ''}`);
};
const year = 'from=2026-01-01&to=2026-12-31';
await time('Trial balance, the year', `/api/reports/trial-balance?${year}`);
await time('Profit and loss, the year', `/api/reports/profit-and-loss?${year}`);
await time('Balance sheet', `/api/reports/balance-sheet?to=2026-12-31`);
await time('VAT return, the year', `/api/reports/vat?${year}`);
await time('Profit by year', '/api/reports/years');
await time('Customer ageing', '/api/reports/customer-ageing');
await time('Supplier ageing', '/api/reports/supplier-ageing');
await time('General ledger, the bank account', `/api/reports/ledger?accountId=${acc('1110')}&${year}`);
await time('General ledger, all accounts', `/api/reports/general-ledger?${year}`);
await time('Invoices list, first page', '/api/trade/invoices?page=0&size=25');
await time('Invoices list, search', '/api/trade/invoices?page=0&size=25&q=Customer%2017');
await time('Invoices list, last page', `/api/trade/invoices?page=${Math.floor(invoices / 25) - 1}&size=25`);
await time('Journals list, first page', '/api/journals?page=0&size=25');
await time('Customers list', '/api/customers?page=0&size=25');
await time('Customers list, search', '/api/customers?page=0&size=25&q=Customer%20199');
await time('Cash receipts list', '/api/cash/receive?page=0&size=25');
await time('Dashboard', `/api/dashboard?${year}`);
await time('Audit trail, first page', '/api/audit?page=0&size=25');
console.log(`\nwhole run: ${((Date.now() - started) / 60000).toFixed(1)} minutes`);
