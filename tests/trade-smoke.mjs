// Receivables and payables checks against the running backend: node tests/trade-smoke.mjs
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

const email = `trade-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Trade ${run}`, companyName: 'Trade Co', baseCurrency: 'USD', fullName: 'Trader', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/rates', { currencyCode: 'ZAR', rateDate: '2026-01-01', rate: 0.05 });

const tax = await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true });
check('tax code saved', tax.status === 200, tax);
const party = { name: 'Acme', paymentTermsDays: 30, active: true };
await call('POST', '/api/customers', { ...party, creditLimit: 100000 });
await call('POST', '/api/customers', { ...party, name: 'Small Co', creditLimit: 50 });
await call('POST', '/api/suppliers', { ...party, name: 'Parts Ltd' });
const options = (await call('GET', '/api/trade-options')).body;
const customer = options.customers.find(c => c.name === 'Acme').id;
const small = options.customers.find(c => c.name === 'Small Co').id;
const supplier = options.suppliers[0].id;
const taxId = options.taxes[0].id;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const codes = (await call('GET', '/api/customers?sort=code,asc')).body.items.map(c => c.code);
check('customer codes come from the numbering sequence', codes.join() === 'CUS00001,CUS00002', codes);

const doc = (partyId, price, extra = {}) => ({ partyId, documentDate: '2026-03-01', currencyCode: 'USD', taxInclusive: false,
  lines: [{ description: 'Goods', quantity: 1, unitPrice: price, taxCodeId: taxId }], ...extra });
const make = async (slug, body) => (await call('POST', `/api/trade/${slug}`, body)).body.id;
const get = async (slug, id) => (await call('GET', `/api/trade/${slug}/${id}`)).body;
const post = (slug, id) => call('POST', `/api/trade/${slug}/${id}/post`);
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;

const inv = await make('invoices', doc(customer, 1000));
let d = await get('invoices', inv);
check('exclusive tax added', d.netTotal === 1000 && d.taxTotal === 150 && d.document.total === 1150, d);
check('invoice number', d.document.number === 'INV/HO/2026/00001', d.document);
check('invoice posts', (await post('invoices', inv)).status === 200);
check('ledger: receivable, sales and VAT', (await bal('1200')) === 1150 && (await bal('4100')) === -1000 && (await bal('2300')) === -150, await tb());
d = await get('invoices', inv);
check('journal from an invoice cannot be reversed by hand', (await call('POST', `/api/journals/${d.journalId}/reverse`, { date: '2026-03-02' })).status === 400);

const incl = await get('invoices', await make('invoices', doc(customer, 115, { taxInclusive: true })));
check('inclusive tax extracted', incl.netTotal === 100 && incl.taxTotal === 15 && incl.document.total === 115, incl);
const over = await make('invoices', doc(small, 1000));
check('credit limit enforced', (await post('invoices', over)).status === 400);

const bank = acc('1110');
const receipt = (amount, allocations, extra = {}) => call('POST', '/api/payments/receipts', { partyId: customer, bankAccountId: bank,
  paymentDate: '2026-03-15', currencyCode: 'USD', amount, allocations, ...extra });
check('cannot allocate more than is open', (await receipt(2000, [{ documentId: inv, amount: 2000 }])).status === 400);
check('amount must equal allocations', (await receipt(500, [{ documentId: inv, amount: 400 }])).status === 400);
const part = await receipt(500, [{ documentId: inv, amount: 500 }]);
check('part receipt', part.status === 200 && (await get('invoices', inv)).document.outstanding === 650, part);
check('invoice with a receipt cannot be cancelled', (await call('POST', `/api/trade/invoices/${inv}/cancel`, { date: '2026-03-16' })).status === 400);

const credit = await make('credit-notes', doc(customer, 100));
await post('credit-notes', credit);
const settle = await receipt(535, [{ documentId: inv, amount: 650 }, { documentId: credit, amount: 115 }]);
check('receipt net of a credit note', settle.status === 200, settle);
check('receivable cleared to zero', (await bal('1200')) === 0 && (await bal('1110')) === 1035, [await bal('1200'), await bal('1110')]);

// Exchange difference: invoiced at 0.05, paid at 0.06
const zar = await make('invoices', doc(customer, 10000, { currencyCode: 'ZAR', lines: [{ description: 'Export', quantity: 1, unitPrice: 10000 }] }));
await post('invoices', zar);
check('foreign invoice in base currency', (await bal('1200')) === 500);
const fx = await receipt(10000, [{ documentId: zar, amount: 10000 }], { currencyCode: 'ZAR', exchangeRate: 0.06 });
check('exchange gain posted and receivable cleared', fx.status === 200 && (await bal('4800')) === -100 && (await bal('1200')) === 0, [fx, await bal('4800'), await bal('1200')]);

const cancelled = await call('POST', `/api/payments/receipts/${fx.body.id}/cancel`, { date: '2026-03-20' });
check('cancelling a receipt reopens the invoice', cancelled.status === 200 && (await get('invoices', zar)).document.outstanding === 10000 && (await bal('4800')) === 0 && (await bal('1200')) === 500, cancelled);
await call('POST', `/api/trade/invoices/${zar}/cancel`, { date: '2026-03-21' });
check('cancelling an invoice reverses it', (await bal('1200')) === 0 && (await get('invoices', zar)).document.status === 'CANCELLED');

// Purchases
const bill = await make('bills', doc(supplier, 400, { lines: [{ accountId: acc('6200'), description: 'Rent', quantity: 2, unitPrice: 200, taxCodeId: taxId }] }));
await post('bills', bill);
check('bill: expense, input VAT and payable', (await bal('6200')) === 400 && (await bal('1450')) === 60 && (await bal('2100')) === -460, await tb());
const ageing = (await call('GET', '/api/reports/supplier-ageing')).body;
check('supplier ageing shows the overdue bill', ageing.length === 1 && ageing[0].total === 460 && ageing[0].older === 460, ageing);
const paid = await call('POST', '/api/payments/payments', { partyId: supplier, bankAccountId: bank, paymentDate: '2026-04-01', currencyCode: 'USD', amount: 460, allocations: [{ documentId: bill, amount: 460 }] });
check('supplier paid', paid.status === 200 && (await bal('2100')) === 0, paid);

const rows = await tb();
check('trial balance balances after everything', rows.reduce((t, r) => t + Math.round(r.closing * 100), 0) === 0, rows);
const pl = (await call('GET', '/api/reports/profit-and-loss?from=2026-01-01&to=2026-12-31')).body;
const bs = (await call('GET', '/api/reports/balance-sheet?to=2026-12-31')).body;
check('statements available', pl.rows.length > 0 && bs.rows.length > 0, [pl, bs]);

// Approval matrix applies to invoices too
const role = (await call('GET', '/api/roles')).body[0].id;
await call('POST', '/api/approval-rules', { name: 'Invoices', documentType: 'SALES_INVOICE', priority: 100, scope: 'COMPANY', minAmount: 0, active: true, defaultRule: false, steps: [{ name: 'Review', approverType: 'ROLE', approverIds: [role], requiredCount: 1, allowSelf: true }] });
const guarded = await make('invoices', doc(customer, 10));
check('invoice needs approval under a rule', (await post('invoices', guarded)).status === 400);
await call('POST', `/api/trade/invoices/${guarded}/submit`);
const pending = (await call('GET', '/api/approvals')).body.items[0];
check('inbox links to the invoice', pending.route === '/trade/invoices', pending);
await call('POST', `/api/approvals/${pending.id}`, { approve: true });
check('approved invoice posts', (await post('invoices', guarded)).status === 200);
const found = (await call('GET', '/api/search?q=Acme')).body;
check('global search finds the customer', found.some(h => h.type === 'Customer'), found);

token = undefined; company = branch = undefined;
const other = `trade-other-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Other ${run}`, companyName: 'Other', baseCurrency: 'USD', fullName: 'O', email: other, password });
token = (await call('POST', '/api/public/login', { identifier: other, password })).body.accessToken;
check('another organisation cannot read our invoice', (await call('GET', `/api/trade/invoices/${inv}`)).status === 404);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
