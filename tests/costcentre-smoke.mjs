// Cost centres on invoices, bills, cash and journals, and their report: node tests/costcentre-smoke.mjs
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

const email = `cc-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `CC ${run}`, companyName: 'CC Co', baseCurrency: 'USD', fullName: 'Costa', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true });
await call('POST', '/api/products', { name: 'Widget', productType: 'GOODS', salesPrice: 20, purchasePrice: 10, trackStock: true, active: true });

check('centre created', (await call('POST', '/api/cost-centres', { code: 'MINE', name: 'Mining', active: true })).status === 200);
await call('POST', '/api/cost-centres', { code: 'TRAN', name: 'Transport', active: true });
check('code cannot repeat', (await call('POST', '/api/cost-centres', { code: 'MINE', name: 'Again', active: true })).status === 400);
const options = (await call('GET', '/api/trade-options')).body;
const [mine, transport] = options.costCentres.map(c => c.id);
const customer = options.customers[0].id, widget = options.products[0].id;
const account = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
await call('POST', '/api/stock/adjustments', { date: '2026-03-01', reason: 'Opening', opening: true, lines: [{ productId: widget, quantity: 10, unitCost: 10 }] });

// an invoice split over two centres
const line = (quantity, costCentreId) => ({ productId: widget, description: 'Widget', quantity, unitPrice: 20, costCentreId });
const invoice = await call('POST', '/api/trade/invoices', { partyId: customer, documentDate: '2026-03-02', currencyCode: 'USD', taxInclusive: false, lines: [line(3, mine), line(2, transport)] });
check('invoice with centres', invoice.status === 200 && (await call('POST', `/api/trade/invoices/${invoice.body.id}/post`)).status === 200, invoice);
check('centre kept on the line', (await call('GET', `/api/trade/invoices/${invoice.body.id}`)).body.lines[0].costCentreId === mine);
const spend = await call('POST', '/api/cash/spend', { accountId: account('1110'), documentDate: '2026-03-03', currencyCode: 'USD', description: 'Fuel', lines: [{ accountId: account('6900'), amount: 15, costCentreId: transport }] });
check('spend money with a centre', spend.status === 200, spend);
const journal = await call('POST', '/api/journals', { journalDate: '2026-03-04', currencyCode: 'USD', description: 'Accrual', lines: [
  { accountId: account('6900'), debit: 7, costCentreId: mine }, { accountId: account('2200'), credit: 7 }] });
check('journal with a centre', journal.status === 200 && (await call('POST', `/api/journals/${journal.body.id}/post`)).status === 200, journal);

const report = async () => (await call('GET', '/api/reports/cost-centres?from=2026-01-01&to=2026-12-31')).body;
const result = (rows, id) => rows.filter(r => r.centreId === id).reduce((n, r) => n + (r.accountType === 'INCOME' ? r.amount : -r.amount), 0);
let rows = await report();
check('mining: 60 sales, 30 cost of sales, 7 expense', result(rows, mine) === 23, rows);
check('transport: 40 sales, 20 cost of sales, 15 fuel', result(rows, transport) === 5, rows);
const pl = (await call('GET', '/api/reports/profit-and-loss?from=2026-01-01&to=2026-12-31')).body;
check('invoice cancels', (await call('POST', `/api/trade/invoices/${invoice.body.id}/cancel`, { date: '2026-03-05' })).status === 200);
rows = await report();
check('cancelling reverses it in each centre', result(rows, mine) === -7 && result(rows, transport) === -15, rows);

await call('PUT', `/api/cost-centres/${mine}`, { code: 'MINE', name: 'Mining', active: false });
const closed = await call('POST', '/api/trade/invoices', { partyId: customer, documentDate: '2026-03-06', currencyCode: 'USD', taxInclusive: false, lines: [line(1, mine)] });
check('inactive centre refused', closed.status === 400, closed);
check('unknown centre refused', (await call('POST', '/api/trade/invoices', { partyId: customer, documentDate: '2026-03-06', currencyCode: 'USD', taxInclusive: false, lines: [line(1, 999999)] })).status === 400);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
