// Several people doing the same thing at the same moment in a brand-new company. node tests/concurrency-smoke.mjs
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
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `race-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Race ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Racer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true });

// The first customer, supplier, invoice, cash entry and journal of a company all create their numbering at once
const first = await Promise.all([
  ...Array.from({ length: 10 }, (_, i) => call('POST', '/api/customers', { name: `Customer ${i}`, paymentTermsDays: 30, active: true })),
  ...Array.from({ length: 10 }, (_, i) => call('POST', '/api/suppliers', { name: `Supplier ${i}`, paymentTermsDays: 30, active: true })),
]);
check('twenty parties created at the same moment all succeed', first.every(r => r.status === 200), first.filter(r => r.status !== 200).map(r => r.body));
const options = (await call('GET', '/api/trade-options')).body;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const customer = options.customers[0].id;
const together = await Promise.all([
  ...Array.from({ length: 10 }, (_, i) => call('POST', '/api/trade/invoices', { partyId: customer, documentDate: '2026-03-01', currencyCode: 'USD', taxInclusive: false, lines: [{ description: 'Goods', quantity: 1, unitPrice: 10 + i }] })),
  ...Array.from({ length: 6 }, (_, i) => call('POST', '/api/cash/receive', { accountId: acc('1110'), documentDate: '2026-03-02', currencyCode: 'USD', description: `Sale ${i}`, lines: [{ accountId: acc('4100'), amount: 5 + i }] })),
  ...Array.from({ length: 6 }, (_, i) => call('POST', '/api/cash/spend', { accountId: acc('1110'), documentDate: '2026-03-02', currencyCode: 'USD', description: `Cost ${i}`, lines: [{ accountId: acc('6900'), amount: 3 + i }] })),
]);
check('invoices and cash entries created at the same moment all succeed', together.every(r => r.status === 200), together.filter(r => r.status !== 200).map(r => r.body));
const invoiceIds = together.slice(0, 10).map(r => r.body.id);
const posted = await Promise.all(invoiceIds.map(id => call('POST', `/api/trade/invoices/${id}/post`)));
check('and posting them together works', posted.every(r => r.status === 200), posted.filter(r => r.status !== 200).map(r => r.body));
const numbers = await Promise.all(invoiceIds.map(async id => (await call('GET', `/api/trade/invoices/${id}`)).body.document.number));
check('every invoice has its own number, with none skipped', new Set(numbers).size === 10 && numbers.sort().join() === Array.from({ length: 10 }, (_, i) => `INV/HO/2026/${String(i + 1).padStart(5, '0')}`).join(), numbers);
const codes = (await call('GET', '/api/customers?sort=code,asc&size=50')).body.items.map(c => c.code);
check('every customer has its own code', codes.length === 10 && new Set(codes).size === 10, codes);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
