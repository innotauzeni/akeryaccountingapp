// Batches: oldest-expiry-first, expiry, transfers, production traceability, recall to customers. node tests/batch-smoke.mjs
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
const email = `batch-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Batch ${run}`, companyName: 'Dairy', baseCurrency: 'USD', fullName: 'Dairyman', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
const head = me.companies[0].branches[0].id;
branch = head;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/branches', { companyId: company, code: 'BR2', name: 'Second', headOffice: false, active: true });
const second = (await call('GET', '/api/stock/options')).body.branches.find(b => b.name === 'Second').id;
await call('POST', '/api/customers', { name: 'Corner Shop', paymentTermsDays: 30, active: true });
const buyer = (await call('GET', '/api/trade-options')).body.customers[0].id;
const item = (code, name, price, cost, batches) => call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice: price, purchasePrice: cost, trackStock: true, trackBatches: batches, active: true });
await item('MLK', 'Milk', 2, 1, true);
await item('CHS', 'Cheese', 9, 0, true);
await item('EGG', 'Eggs', 4, 2, false);
const products = (await call('GET', '/api/trade-options')).body.products;
const id = code => products.find(p => p.name.startsWith(code + ' ')).id;
const adjust = (productId, quantity, date) => call('POST', '/api/stock/adjustments', { date, reason: 'Count', opening: quantity > 0, lines: [{ productId, quantity, unitCost: 1 }] });
const batches = async (query = '') => (await call('GET', `/api/batches?status=all${query}`)).body;
const byNumber = async number => (await batches()).items.find(b => b.batchNumber === number);
const stockOf = async name => Number((await call('GET', '/api/stock')).body.items.find(s => s.name === name)?.quantity);

check('tracking is saved on the product', (await call('GET', `/api/products/${id('MLK')}`)).body.trackBatches === true);
check('a product without it has none', (await call('GET', `/api/products/${id('EGG')}`)).body.trackBatches === false);

// two deliveries make two batches, named after their documents
await adjust(id('MLK'), 10, '2026-03-01');
await adjust(id('MLK'), 20, '2026-03-05');
let list = (await batches()).items.filter(b => b.product === 'Milk');
check('each delivery is a batch named after its document', list.length === 2 && list.map(b => b.quantity).sort((a, b) => a - b).join() === '10,20', list);
const [first, secondBatch] = list.sort((a, b) => a.received.localeCompare(b.received));
check('batch number and expiry can be set', (await call('PUT', `/api/batches/${first.id}`, { batchNumber: 'LOT-A', expiryDate: '2026-04-10', notes: 'Farm A' })).status === 200
  && (await call('PUT', `/api/batches/${secondBatch.id}`, { batchNumber: 'LOT-B', expiryDate: '2026-03-20', notes: '' })).status === 200);
check('two batches cannot share a number', (await call('PUT', `/api/batches/${first.id}`, { batchNumber: 'LOT-B', expiryDate: '2026-04-10' })).status === 400);
check('expired batches are listed', (await call('GET', '/api/batches?status=expired')).body.items.length === 2);

// production uses the batch that expires first, and the cheese is a new batch with its own expiry
await call('POST', '/api/manufacturing/boms', { name: 'Cheese', productId: id('CHS'), quantity: 5, shelfLifeDays: 10, parts: [{ productId: id('MLK'), quantity: 20 }] });
const bom = (await call('GET', '/api/manufacturing/boms')).body.boms[0];
check('shelf life is kept on the recipe', bom.shelfLifeDays === 10, bom);
await call('POST', '/api/manufacturing/orders', { bomId: bom.id, quantity: 5, date: '2026-03-10' });
const order = (await call('GET', '/api/manufacturing/orders')).body[0];
const made = await call('POST', `/api/manufacturing/orders/${order.id}/complete`, { date: '2026-03-10' });
check('production completed', made.status === 200, made.body);
check('the milk that expires first was used first', (await byNumber('LOT-B')).quantity === 0 && (await byNumber('LOT-A')).quantity === 10);
const cheese = await byNumber(order.number);
check('cheese is a batch named after the order, expiring 10 days on', cheese.quantity === 5 && cheese.expiry === '2026-03-20' && cheese.product === 'Cheese', cheese);
check('batches add up to the stock', await stockOf('Milk') === 10 && await stockOf('Cheese') === 5);

// selling takes cheese from the batch
const sell = async quantity => {
  const created = await call('POST', '/api/trade/invoices', { partyId: buyer, documentDate: '2026-03-12', currencyCode: 'USD', taxInclusive: false, lines: [{ productId: id('CHS'), description: 'Cheese', quantity, unitPrice: 9 }] });
  return { id: created.body.id, ...(await call('POST', `/api/trade/invoices/${created.body.id}/post`)) };
};
const sale = await sell(2);
check('a sale takes goods out of the batch', sale.status === 200 && (await byNumber(order.number)).quantity === 3, await byNumber(order.number));

// recall: from the milk batch to the customer, and back from the cheese to the milk
const forward = (await call('GET', `/api/batches/${(await byNumber('LOT-B')).id}/trace`)).body;
check('milk batch: made into cheese, then sold to the customer', forward.wentTo.some(x => x.kind === 'MADE_INTO') && forward.wentTo.some(x => x.kind === 'PRODUCT' && x.product === 'Cheese')
  && forward.wentTo.some(x => x.kind === 'SOLD' && x.party === 'Corner Shop' && x.quantity === 2) && forward.customers.join() === 'Corner Shop', forward);
const backward = (await call('GET', `/api/batches/${cheese.id}/trace`)).body;
check('cheese batch: made from milk batch LOT-B, 20 of it', backward.madeFrom.length === 1 && backward.madeFrom[0].batchNumber === 'LOT-B' && backward.madeFrom[0].quantity === 20, backward.madeFrom);
check('and which customer got it', backward.customers.join() === 'Corner Shop');

check('cancelling the sale puts the goods back in the batch', (await call('POST', `/api/trade/invoices/${sale.id}/cancel`, { date: '2026-03-13' })).status === 200 && (await byNumber(order.number)).quantity === 5);
const notSold = (await call('GET', `/api/batches/${cheese.id}/trace`)).body;
check('a cancelled sale leaves no customer', notSold.customers.length === 0, notSold.customers);

// a transfer keeps the batch and its expiry
const sent = await call('POST', '/api/transfers/stock', { date: '2026-03-14', toBranchId: second, reason: 'Restock', lines: [{ productId: id('MLK'), quantity: 4 }] });
check('transfer sent', sent.status === 200, sent.body);
check('the batch lost 4', (await byNumber('LOT-A')).quantity === 6);
branch = second;
const received = await call('POST', `/api/transfers/stock/${sent.body.id}/receive`, { date: '2026-03-15' });
check('transfer received', received.status === 200, received.body);
const there = (await batches()).items.find(b => b.batchNumber === 'LOT-A');
check('the second branch holds the same batch with its expiry', there && there.quantity === 4 && there.expiry === '2026-04-10' && there.branch === 'Second', there);
branch = head;
const sentTrace = (await call('GET', `/api/batches/${(await byNumber('LOT-A')).id}/trace`)).body;
check('trace shows the transfer to the other branch', sentTrace.wentTo.some(x => x.kind === 'TRANSFERRED' && x.party === 'Second'), sentTrace.wentTo);

// goods held before tracking began belong to no batch
await adjust(id('EGG'), 10, '2026-03-16');
const egg = (await call('GET', `/api/products/${id('EGG')}`)).body;
await call('PUT', `/api/products/${id('EGG')}`, { ...egg, trackBatches: true });
check('existing stock shows as not in a batch, and nothing else does', (await batches()).unbatched.length === 1 && (await batches()).unbatched[0].product === 'Eggs' && (await batches()).unbatched[0].unbatchedQuantity === 10, (await batches()).unbatched);
await adjust(id('EGG'), 5, '2026-03-17');
check('new stock goes into a batch', (await batches()).items.some(b => b.product === 'Eggs' && b.quantity === 5));
await adjust(id('EGG'), -8, '2026-03-18');
check('batches go first, then the unbatched goods', (await batches()).items.find(b => b.product === 'Eggs').quantity === 0
  && (await batches()).unbatched.find(x => x.product === 'Eggs').unbatchedQuantity === 7 && await stockOf('Eggs') === 7, await batches());

// undoing production returns the milk to its batch and removes the cheese
const undone = await call('POST', `/api/manufacturing/orders/${order.id}/cancel`, { date: '2026-03-20' });
check('undoing production puts the milk back', undone.status === 200 && (await byNumber('LOT-B')).quantity === 20 && (await byNumber(order.number)).quantity === 0, undone.body);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
