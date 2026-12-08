// Changing a tax rate that is already on documents: node tests/tax-smoke.mjs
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
const email = `tax-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Tax ${run}`, companyName: 'Tax Co', baseCurrency: 'USD', fullName: 'Taxer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const std = { code: 'STD', name: 'Standard VAT', rate: 15, active: true };
await call('POST', '/api/tax-codes', std);
const codes = async () => (await call('GET', '/api/tax-codes')).body.items;
const old = (await codes())[0];
const t = (await call('GET', '/api/trade-options')).body;
const account = c => t.accounts.find(a => a.name.startsWith(c + ' ')).id;
check('cash cannot hold tax on sales', (await call('PUT', `/api/tax-codes/${old.id}`, { ...std, outputAccountId: account('1100') })).status === 400);
check('nor tax on purchases', (await call('PUT', `/api/tax-codes/${old.id}`, { ...std, inputAccountId: account('1100') })).status === 400);
check('the VAT account can', (await call('PUT', `/api/tax-codes/${old.id}`, { ...std, outputAccountId: account('2300') })).status === 200);
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true });
await call('POST', '/api/products', { name: 'Widget', productType: 'SERVICE', salesPrice: 100, purchasePrice: 0, taxCodeId: old.id, active: true });
const customer = (await call('GET', '/api/trade-options')).body.customers[0].id;
const invoice = async taxCodeId => (await call('POST', '/api/trade/invoices', { partyId: customer, documentDate: '2026-03-01', currencyCode: 'USD', taxInclusive: false, lines: [{ description: 'x', quantity: 1, unitPrice: 100, taxCodeId }] })).body.id;
const before = await invoice(old.id);
await call('POST', `/api/trade/invoices/${before}/post`);

check('the rate of a used code can be changed', (await call('PUT', `/api/tax-codes/${old.id}`, { ...std, rate: 15.5 })).status === 200);
const now = await codes();
const fresh = now.find(c => c.code === 'STD'), kept = now.find(c => c.code === 'STD-15');
check('old rate kept and switched off, new one takes the name', fresh?.rate === 15.5 && fresh.active && kept?.rate === 15 && !kept.active, now);
const product = (await call('GET', '/api/trade-options')).body.products[0];
check('products move to the new rate', product.taxCodeId === fresh.id, product);
const was = (await call('GET', `/api/trade/invoices/${before}`)).body;
check('the past invoice is unchanged', was.taxTotal === 15 && was.lines[0].taxCodeId === old.id, was);
const after = await invoice(fresh.id);
check('new invoices charge the new rate', (await call('GET', `/api/trade/invoices/${after}`)).body.taxTotal === 15.5);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
