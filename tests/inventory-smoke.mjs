// Purchase orders, goods received and stock, with the ledger kept in step: node tests/inventory-smoke.mjs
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

const email = `stock-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Stock ${run}`, companyName: 'Stock Co', baseCurrency: 'USD', fullName: 'Keeper', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
const head = me.companies[0].branches[0].id;
branch = head;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/branches', { companyId: company, code: 'BR2', name: 'Second', headOffice: false, active: true });
const second = (await call('GET', '/api/stock/options')).body.branches.find(b => b.name === 'Second')?.id;
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true });
await call('POST', '/api/suppliers', { name: 'Maker', paymentTermsDays: 30, active: true });
await call('POST', '/api/products', { name: 'Widget', productType: 'GOODS', salesPrice: 20, purchasePrice: 10, trackStock: true, reorderLevel: 5, active: true });
const options = (await call('GET', '/api/trade-options')).body;
const customer = options.customers[0].id, supplier = options.suppliers[0].id, widget = options.products[0].id;

const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const onHand = async () => (await call('GET', '/api/stock')).body.items.find(i => i.productId === widget);
const holds = async (quantity, value) => { const s = await onHand(); return s.quantity === quantity && s.value === value; };

// order, receive, bill
const order = { partyId: supplier, orderDate: '2026-03-01', currencyCode: 'USD', lines: [{ productId: widget, description: 'Widget', quantity: 10, unitPrice: 10 }] };
const made = await call('POST', '/api/purchasing/orders', order);
check('order saved', made.status === 200, made);
const po = made.body.id;
const view = async () => (await call('GET', `/api/purchasing/orders/${po}`)).body;
let v = await view();
check('order numbered', v.order.number === 'PO/HO/2026/00001' && v.order.total === 100, v.order);
const receive = (quantity, price) => call('POST', `/api/purchasing/orders/${po}/receive`, { date: '2026-03-05', lines: [{ lineId: v.lines[0].id, quantity }] });
check('cannot receive before the order is issued', (await receive(1)).status === 400);
check('order issued', (await call('POST', `/api/purchasing/orders/${po}/issue`)).status === 200);
check('cannot receive more than ordered', (await receive(11)).status === 400);
const first = await receive(6);
check('part receipt', first.status === 200 && (await view()).order.status === 'PARTIAL', first);
check('stock in at order price', await holds(6, 60), await onHand());
check('ledger: stock and goods not invoiced', (await bal('1300')) === 60 && (await bal('2150')) === -60, await tb());

const bill = await call('POST', `/api/purchasing/receipts/${first.body.id}/bill`, { date: '2026-03-06', reference: 'SUP-1' });
check('bill drafted from receipt', bill.status === 200, bill);
check('receipt with a bill cannot be cancelled', (await call('POST', `/api/purchasing/receipts/${first.body.id}/cancel`, { date: '2026-03-06' })).status === 400);
// the supplier charges 11 instead of 10
const draft = (await call('GET', `/api/trade/bills/${bill.body.id}`)).body;
await call('PUT', `/api/trade/bills/${bill.body.id}`, { partyId: supplier, documentDate: '2026-03-06', currencyCode: 'USD', taxInclusive: false,
  lines: draft.lines.map(l => ({ ...l, unitPrice: 11 })) });
check('bill posts', (await call('POST', `/api/trade/bills/${bill.body.id}/post`)).status === 200);
check('bill does not move stock again', await holds(6, 60), await onHand());
check('goods not invoiced cleared, difference expensed', (await bal('2150')) === 0 && (await bal('5200')) === 6 && (await bal('2100')) === -66, await tb());

// second receipt cancelled and received again
const rest = await receive(4);
check('order fully received', (await view()).order.status === 'RECEIVED');
check('receipt cancelled', (await call('POST', `/api/purchasing/receipts/${rest.body.id}/cancel`, { date: '2026-03-07' })).status === 200);
check('cancel puts everything back', (await view()).order.status === 'PARTIAL' && await holds(6, 60) && (await bal('2150')) === 0, await onHand());

// a direct bill changes the average cost
const doc = (partyId, quantity, unitPrice) => ({ partyId, documentDate: '2026-03-10', currencyCode: 'USD', taxInclusive: false,
  lines: [{ productId: widget, description: 'Widget', quantity, unitPrice }] });
const post = async (slug, body) => {
  const id = (await call('POST', `/api/trade/${slug}`, body)).body.id;
  return { id, ...(await call('POST', `/api/trade/${slug}/${id}/post`)) };
};
await post('bills', doc(supplier, 4, 15));
check('direct bill adds stock at average', await holds(10, 120) && (await bal('1300')) === 120, await onHand());

// selling
check('cannot sell more than held', (await post('invoices', doc(customer, 11, 20))).status === 400);
check('refused sale changed nothing', await holds(10, 120) && (await bal('1200')) === 0, await tb());
const sale = await post('invoices', doc(customer, 5, 20));
check('sale takes stock at average cost', sale.status === 200 && await holds(5, 60) && (await bal('5100')) === 60 && (await bal('1300')) === 60, await tb());
check('low stock listed', (await call('GET', '/api/stock?f_low=true')).body.total === 1);
await post('credit-notes', doc(customer, 1, 20));
check('credit note returns stock', await holds(6, 72) && (await bal('5100')) === 48, await onHand());
check('sale cancels', (await call('POST', `/api/trade/invoices/${sale.id}/cancel`, { date: '2026-03-11' })).status === 200);
check('cancel restores stock and cost', await holds(11, 132) && (await bal('5100')) === -12 && (await bal('1300')) === 132, await tb());

// adjustments and transfers
const adjust = await call('POST', '/api/stock/adjustments', { date: '2026-03-12', reason: 'Damaged', lines: [{ productId: widget, quantity: -1 }] });
check('adjustment', adjust.status === 200 && await holds(10, 120), adjust);
const transfer = await call('POST', '/api/stock/transfers', { date: '2026-03-13', reason: 'Restock', toBranchId: second, lines: [{ productId: widget, quantity: 4 }] });
check('transfer', transfer.status === 200 && await holds(6, 72), transfer);
branch = second;
check('other branch received it', await holds(4, 48), await onHand());
branch = head;
branch = null;
check('transfer clears across all branches', (await bal('1910')) === 0 && (await bal('1300')) === 120);
branch = head;
const history = (await call('GET', `/api/stock/${widget}/movements`)).body;
check('movement history', history[0].balance === 6, history[0]);
const id = (await call('GET', '/api/stock/transfers')).body.items[0].id;
check('transfer cancels', (await call('POST', `/api/stock/transfers/${id}/cancel`, { date: '2026-03-14' })).status === 200 && await holds(10, 120), await onHand());
branch = null;
check('stock ledger agrees with the general ledger', (await bal('1300')) === 120);
branch = head;

// approval of orders
const ruled = await call('POST', '/api/approval-rules', { name: 'Big orders', documentType: 'PURCHASE_ORDER', priority: 100, scope: 'COMPANY', minAmount: 50, active: true, defaultRule: false,
  steps: [{ name: 'Manager', approverType: 'USER', requiredCount: 1, allowSelf: true, approverIds: [(await call('GET', '/api/users')).body.items[0].id] }] });
const big = (await call('POST', '/api/purchasing/orders', order)).body.id;
const needs = (await call('GET', `/api/purchasing/orders/${big}`)).body.needsApproval;
if (needs) {
  check('order needing approval cannot be issued', (await call('POST', `/api/purchasing/orders/${big}/issue`)).status === 400);
  check('order submitted', (await call('POST', `/api/purchasing/orders/${big}/submit`)).status === 200);
} else {
  check('approval rule applies to orders', false, ruled);
}

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
