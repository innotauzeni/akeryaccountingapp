// Quotations, sales orders, delivery notes and receipts without an order: node tests/sales-smoke.mjs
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

const email = `sales-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Sales ${run}`, companyName: 'Sales Co', baseCurrency: 'USD', fullName: 'Seller', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true });
await call('POST', '/api/suppliers', { name: 'Maker', paymentTermsDays: 30, active: true });
await call('POST', '/api/products', { name: 'Widget', productType: 'GOODS', salesPrice: 20, purchasePrice: 10, trackStock: true, active: true });
const options = (await call('GET', '/api/trade-options')).body;
const customer = options.customers[0].id, supplier = options.suppliers[0].id, widget = options.products[0].id;

const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const held = async () => (await call('GET', '/api/stock')).body.items.find(i => i.productId === widget).quantity;
const line = (quantity, unitPrice) => ({ productId: widget, description: 'Widget', quantity, unitPrice });

// receipt with no purchase order
const direct = await call('POST', '/api/purchasing/receipts', { partyId: supplier, date: '2026-03-01', currencyCode: 'USD', lines: [line(10, 10)] });
check('receipt without an order', direct.status === 200 && await held() === 10 && (await bal('2150')) === -100, direct);
check('no order appears for it', (await call('GET', '/api/purchasing/orders')).body.total === 0);
const sheet = (await call('GET', `/api/purchasing/receipts/${direct.body.id}`)).body;
check('printable receipt', sheet.header.party === 'Maker' && sheet.lines.length === 1, sheet);
const bill = await call('POST', `/api/purchasing/receipts/${direct.body.id}/bill`, { date: '2026-03-02' });
await call('POST', `/api/trade/bills/${bill.body.id}/post`);
check('purchase invoice clears it', (await bal('2150')) === 0 && (await bal('2100')) === -100 && await held() === 10);

// quotation to order
const request = { partyId: customer, orderDate: '2026-03-03', currencyCode: 'USD', lines: [{ ...line(6, 20), discountPercent: 10 }] };
const quote = await call('POST', '/api/sales/quotations', request);
check('quotation saved', quote.status === 200, quote);
const quoted = async () => (await call('GET', `/api/sales/quotations/${quote.body.id}`)).body;
check('quotation number and discount', (await quoted()).order.number === 'QUO/HO/2026/00001' && (await quoted()).order.total === 108, await quoted());
const accept = () => call('POST', `/api/sales/quotations/${quote.body.id}/accept`, { date: '2026-03-04' });
check('cannot accept before it is sent', (await accept()).status === 400);
await call('POST', `/api/sales/quotations/${quote.body.id}/issue`);
const order = await accept();
check('accepted into a sales order', order.status === 200 && (await quoted()).order.status === 'ACCEPTED', order);
check('cannot accept twice', (await accept()).status === 400);
const viewed = async () => (await call('GET', `/api/sales/orders/${order.body.id}`)).body;
let v = await viewed();
const deliver = quantity => call('POST', `/api/sales/orders/${order.body.id}/deliver`, { date: '2026-03-05', lines: [{ lineId: v.lines[0].id, quantity }] });
check('cannot deliver before confirming', (await deliver(1)).status === 400);
await call('POST', `/api/sales/orders/${order.body.id}/issue`);
check('cannot deliver more than ordered', (await deliver(7)).status === 400);
const first = await deliver(4);
check('part delivery', first.status === 200 && (await viewed()).order.status === 'PARTIAL', first);
check('delivery takes stock and posts cost', await held() === 6 && (await bal('5100')) === 40 && (await bal('1300')) === 60, await tb());

const invoice = await call('POST', `/api/sales/deliveries/${first.body.id}/invoice`, { date: '2026-03-06' });
check('invoice drafted from delivery', invoice.status === 200, invoice);
check('one invoice per delivery', (await call('POST', `/api/sales/deliveries/${first.body.id}/invoice`, { date: '2026-03-06' })).status === 400);
check('invoiced delivery cannot be cancelled', (await call('POST', `/api/sales/deliveries/${first.body.id}/cancel`, { date: '2026-03-06' })).status === 400);
check('invoice posts', (await call('POST', `/api/trade/invoices/${invoice.body.id}/post`)).status === 200);
check('sale recorded, stock not taken twice', await held() === 6 && (await bal('1200')) === 72 && (await bal('4100')) === -72 && (await bal('5100')) === 40, await tb());

const second = await deliver(2);
check('order fully delivered', (await viewed()).order.status === 'DELIVERED');
check('delivery cancelled', (await call('POST', `/api/sales/deliveries/${second.body.id}/cancel`, { date: '2026-03-07' })).status === 200);
check('cancel puts stock and cost back', await held() === 6 && (await bal('5100')) === 40 && (await viewed()).order.status === 'PARTIAL');
check('printable delivery note', (await call('GET', `/api/sales/deliveries/${first.body.id}`)).body.lines[0].quantity === 4);

// a company's own number format
const sequence = (await call('GET', '/api/numbering?size=100')).body.items.find(s => s.documentType === 'SALES_INVOICE' && !s.branchId);
const format = startNumber => call('PUT', `/api/numbering/${sequence.id}`, { documentType: 'SALES_INVOICE', branchId: null, pattern: 'IN-{SEQ:9}', resetPeriod: 'NEVER', assignOn: 'SAVE', startNumber });
const numbered = async () => {
  const made = await call('POST', '/api/trade/invoices', { partyId: customer, documentDate: '2026-03-10', currencyCode: 'USD', taxInclusive: false, lines: [{ description: 'Service', quantity: 1, unitPrice: 5 }] });
  return (await call('GET', `/api/trade/invoices/${made.body.id}`)).body.document.number;
};
check('own format saved', (await format(100000001)).status === 200);
const own = [await numbered(), await numbered()];
check('numbers follow it', own.join() === 'IN-100000001,IN-100000002', own);
await format(200000000);
check('first number can be moved forward', await numbered() === 'IN-200000000');
await format(1);
check('numbers never go backwards', await numbered() === 'IN-200000001');

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
