// Prepares a demonstration shop for the point-of-sale video: Mbare Corner Store, with a chart of accounts, VAT, stock on the shelves (bought from a supplier),
// scannable barcodes, EcoCash as a payment method and a till. It does NOT open the till or sell anything: the video (tools/demo/record-pos-video.mjs) does that on screen.
// Everything is invented.
//
//   node tools/demo/pos-seed.mjs --api http://localhost:8195 --company "Mbare Corner Store" --email owner@mbare-demo.example
//
// Options: --password (random if left out, printed at the end)
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Mbare Corner Store');
const EMAIL = arg('email', 'owner@mbare-demo.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);

let token, company, branch;
const failures = [];
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const must = async (what, p) => { const r = await p; if (r.status >= 300) failures.push(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 220)}`); return r; };

await must('signup', call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Chipo Mutasa', email: EMAIL, password: PASSWORD }));
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD })).body?.accessToken;
if (!token) { console.error('Could not sign in'); process.exit(1); }
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await must('chart', call('POST', '/api/accounts/standard'));
await must('period', call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }));
await must('tax', call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard VAT', rate: 15, active: true }));
await must('supplier', call('POST', '/api/suppliers', { name: 'Bulawayo Wholesalers', paymentTermsDays: 30, active: true }));

// code, name, cost, price, barcode
const products = [['BRD', 'Bread loaf', 0.7, 1.2, '6001001'], ['MLK', 'Fresh milk 1 L', 0.9, 1.5, '6001002'], ['MAZ', 'Maize meal 10 kg', 6.5, 8.5, '6001003'],
  ['OIL', 'Cooking oil 2 L', 4.1, 5.5, '6001004'], ['SGR', 'Sugar 2 kg', 2.2, 3.0, '6001005'], ['SOD', 'Soft drink 500 ml', 0.5, 1.0, '6001006']];
for (const [code, name, cost, price, barcode] of products) {
  await must('product ' + code, call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: price, purchasePrice: cost, barcode, trackStock: true, reorderLevel: 10, active: true }));
}
const options = (await call('GET', '/api/trade-options')).body;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const pid = code => options.products.find(p => p.name.startsWith(code + ' ')).id;
const taxId = options.taxes[0].id;

// the owner puts money in, and stock is bought
const cap = await must('capital', call('POST', '/api/journals', { journalDate: '2026-11-30', currencyCode: 'USD', description: 'Owner capital paid in',
  lines: [{ accountId: acc('1110'), debit: 5000 }, { accountId: acc('3100'), credit: 5000 }] }));
if (cap.body?.id) await must('post capital', call('POST', `/api/journals/${cap.body.id}/post`));
const bill = await must('bill', call('POST', '/api/trade/bills', { partyId: options.suppliers[0].id, documentDate: '2026-12-01', currencyCode: 'USD', taxInclusive: false,
  lines: products.map(([code, name, cost]) => ({ productId: pid(code), description: name, quantity: 100, unitPrice: cost, taxCodeId: taxId })) }));
if (bill.body?.id) await must('post bill', call('POST', `/api/trade/bills/${bill.body.id}/post`));

await must('account customer', call('POST', '/api/customers', { name: 'Kopje School', paymentTermsDays: 30, creditLimit: 200, active: true }));
await must('ecocash', call('POST', '/api/payment-methods', { name: 'EcoCash', accountId: acc('1110'), active: true }));
await must('expense account', call('POST', '/api/accounts', { code: '6490', name: 'Shop running costs', accountType: 'EXPENSE', postable: true, active: true }));

if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration company "${COMPANY}" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
