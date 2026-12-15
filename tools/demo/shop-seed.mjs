// Builds a demo trading business: Sunrise General Dealers, a wholesaler of groceries and household goods that buys stock from suppliers, sells to shops, a school, a
// clinic and a caterer on credit, is paid by some of them, and pays rent, electricity and wages. Three months of trading, so every report has something clear to show.
// Everything is invented. The same data every time.
//
//   node tools/demo/shop-seed.mjs --api http://localhost:8195 --company "Sunrise General Dealers" --email owner@sunrise-demo.example
//
// Options: --password (random if left out, printed at the end)
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Sunrise General Dealers');
const EMAIL = arg('email', 'owner@sunrise-demo.example');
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

await must('signup', call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Tendai Moyo', email: EMAIL, password: PASSWORD }));
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD })).body?.accessToken;
if (!token) { console.error('Could not sign in'); process.exit(1); }
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await must('chart', call('POST', '/api/accounts/standard'));
await must('period', call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }));
await must('tax', call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard VAT', rate: 15, active: true }));

// ---- what is sold: code, name, cost, price, reorder level
const products = [['MAZ', 'Maize meal 10 kg', 6.5, 8.2, 250], ['OIL', 'Cooking oil 2 L', 4.1, 5.4, 100], ['SGR', 'Sugar 2 kg', 2.2, 2.9, 150], ['RIC', 'Rice 5 kg', 4.8, 6.4, 100],
  ['SOP', 'Laundry soap bar', 0.9, 1.35, 100], ['CND', 'Candles, box of 6', 1.2, 1.8, 60]];
for (const [code, name, cost, price, reorder] of products) {
  await must('product ' + code, call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: price, purchasePrice: cost, trackStock: true, reorderLevel: reorder, active: true }));
}
for (const [name, days] of [['Bulawayo Wholesalers', 14], ['National Foods Depot', 30], ['Mhlanga Properties', 7]]) await must('supplier ' + name, call('POST', '/api/suppliers', { name, paymentTermsDays: days, active: true }));
for (const [name, days, limit] of [["Dube's Tuckshop", 14, 5000], ['Hope Primary School', 30, 8000], ["Mayor's Catering", 14, 6000], ['Nyamandlovu Clinic', 30, 8000]])
  await must('customer ' + name, call('POST', '/api/customers', { name, paymentTermsDays: days, creditLimit: limit, active: true }));
const options = (await call('GET', '/api/trade-options')).body;
const pid = code => options.products.find(p => p.name.startsWith(code + ' ')).id;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const party = name => [...options.customers, ...options.suppliers].find(p => p.name.startsWith(name)).id;
const taxId = options.taxes[0].id;

const doc = (partyId, date, lines) => ({ partyId, documentDate: date, currencyCode: 'USD', taxInclusive: false, lines });
const issue = async (slug, body) => { const r = await must(slug, call('POST', `/api/trade/${slug}`, body)); if (r.body?.id) await must(slug + ' post', call('POST', `/api/trade/${slug}/${r.body.id}/post`)); return r.body?.id; };
const money = (partyId, date, amount, docId, receipt) => must('payment', call('POST', receipt ? '/api/payments/receipts' : '/api/payments/payments',
  { partyId, bankAccountId: acc('1110'), paymentDate: date, currencyCode: 'USD', amount, allocations: [{ documentId: docId, amount }] }));

// ---- the owner puts money in
const cap = await must('capital', call('POST', '/api/journals', { journalDate: '2026-09-30', currencyCode: 'USD', description: 'Owner capital paid in',
  lines: [{ accountId: acc('1110'), debit: 30000 }, { accountId: acc('3100'), credit: 30000 }] }));
if (cap.body?.id) await must('post capital', call('POST', `/api/journals/${cap.body.id}/post`));

// ---- stock is bought and paid for
const cost = Object.fromEntries(products.map(p => [p[0], p[2]]));
const buy = async (supplier, date, rows) => {
  const id = await issue('bills', doc(party(supplier), date, rows.map(([code, qty]) => ({ productId: pid(code), description: products.find(p => p[0] === code)[1], quantity: qty, unitPrice: cost[code], taxCodeId: taxId }))));
  const total = rows.reduce((a, [code, q]) => a + q * cost[code], 0) * 1.15;
  if (id) await money(party(supplier), date, Math.round(total * 100) / 100, id, false);
};
await buy('Bulawayo Wholesalers', '2026-10-01', [['MAZ', 600], ['OIL', 400], ['SGR', 500], ['RIC', 300]]);
await buy('National Foods Depot', '2026-10-02', [['SOP', 500], ['CND', 250]]);
await buy('Bulawayo Wholesalers', '2026-11-03', [['MAZ', 500], ['OIL', 300], ['SGR', 400], ['RIC', 250]]);
await buy('National Foods Depot', '2026-11-04', [['SOP', 300], ['CND', 150]]);
await buy('Bulawayo Wholesalers', '2026-12-01', [['MAZ', 400], ['OIL', 250], ['SGR', 300], ['RIC', 200]]);
await buy('National Foods Depot', '2026-12-02', [['SOP', 300], ['CND', 100]]);

// ---- sales on credit; some customers have paid, some have not
const price = Object.fromEntries(products.map(p => [p[0], p[3]]));
const sell = async (customer, date, qty, paidOn) => {
  const rows = Object.entries(qty);
  const id = await issue('invoices', doc(party(customer), date, rows.map(([code, q]) => ({ productId: pid(code), description: products.find(p => p[0] === code)[1], quantity: q, unitPrice: price[code], taxCodeId: taxId }))));
  const total = Math.round(rows.reduce((a, [code, q]) => a + q * price[code], 0) * 115) / 100;
  if (id && paidOn) await money(party(customer), paidOn, total, id, true);
};
await sell("Dube's", '2026-10-12', { MAZ: 100, OIL: 60, SGR: 80, SOP: 100 }, '2026-10-26');
await sell('Hope Primary', '2026-10-15', { MAZ: 150, RIC: 80, OIL: 80, SGR: 60 }, '2026-11-12');
await sell("Mayor's", '2026-10-28', { RIC: 60, OIL: 70, SGR: 60, CND: 50 }, '2026-11-20');
await sell("Dube's", '2026-11-06', { MAZ: 140, OIL: 80, SGR: 100, SOP: 120, CND: 40 }, '2026-11-24');
await sell('Nyamandlovu', '2026-11-10', { MAZ: 120, RIC: 70, OIL: 60, SOP: 80 });
await sell('Hope Primary', '2026-11-20', { MAZ: 200, RIC: 100, OIL: 100, SGR: 90 });
await sell("Mayor's", '2026-11-27', { RIC: 80, OIL: 90, SGR: 80, CND: 60 });
await sell("Dube's", '2026-12-02', { MAZ: 180, OIL: 100, SGR: 120, SOP: 150, CND: 50 });
await sell('Nyamandlovu', '2026-12-05', { MAZ: 150, RIC: 90, OIL: 70, SOP: 100 });
await sell('Hope Primary', '2026-12-09', { MAZ: 250, RIC: 120, OIL: 110, SGR: 100 });

// ---- running costs: rent and electricity are bought from the landlord's account, wages are paid from the bank
for (const [date, code, desc, price] of [['2026-10-31', '6200', 'Shop and store rent, October', 500], ['2026-11-30', '6200', 'Shop and store rent, November', 500],
  ['2026-10-31', '6300', 'Electricity, October', 220], ['2026-11-30', '6300', 'Electricity, November', 240]]) {
  const id = await issue('bills', doc(party('Mhlanga'), date, [{ accountId: acc(code), description: desc, quantity: 1, unitPrice: price, taxCodeId: taxId }]));
  if (id) await money(party('Mhlanga'), date, Math.round(price * 115) / 100, id, false);
}
for (const date of ['2026-10-31', '2026-11-30']) {
  const w = await must('wages', call('POST', '/api/journals', { journalDate: date, currencyCode: 'USD', description: 'Wages, two shop assistants and a driver',
    lines: [{ accountId: acc('6100'), debit: 700 }, { accountId: acc('1110'), credit: 700 }] }));
  if (w.body?.id) await must('post wages', call('POST', `/api/journals/${w.body.id}/post`));
}

console.log(JSON.stringify({ email: EMAIL, password: PASSWORD, company: COMPANY, failures }, null, 1));
