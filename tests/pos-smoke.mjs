// Point of sale. Start the backend with FISCAL_BASE_URL=http://localhost:8099, then: node tests/pos-smoke.mjs
import { createServer } from 'node:http';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const sent = [];
const gateway = createServer((req, res) => {
  let body = '';
  req.on('data', d => body += d);
  req.on('end', () => {
    const sale = body ? JSON.parse(body) : {};
    sent.push(sale);
    res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: `r-${sent.length}`, status: 'Submitted', receiptGlobalNo: sent.length, fiscalDayNo: 1, qrUrl: 'https://example.test/qr' }));
  });
});
await new Promise(r => gateway.listen(8099, r));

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
const email = `pos-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Pos ${run}`, companyName: 'Shop', baseCurrency: 'USD', fullName: 'Cashier', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true });
const t = (await call('GET', '/api/trade-options')).body;
const account = code => t.accounts.find(a => a.name.startsWith(code + ' ')).id;
const vat = t.taxes.find(x => x.rate > 0);
await call('POST', '/api/products', { code: 'BRD', name: 'Bread', productType: 'SERVICE', salesPrice: 1.15, purchasePrice: 0, barcode: '600100', taxCodeId: vat?.id ?? null, trackStock: false, active: true });
await call('POST', '/api/payment-methods', { name: 'EcoCash', accountId: account('1110'), active: true });

const till = { name: 'Front', cashAccountId: account('1100'), pricesIncludeTax: true };
const created = await call('POST', '/api/pos/tills', till);
check('till created', created.status === 200, created);
const tills = async () => (await call('GET', '/api/pos/tills')).body.tills;
const id = (await tills())[0].id;
const options = (await call('GET', '/api/pos/products')).body;
const bread = options.products.find(p => p.code === 'BRD');
check('products and payment methods offered', bread?.price === 1.15 && options.methods.some(m => m.name === 'EcoCash'), options);
const sell = (ref, quantity, tenders, extra = {}) => call('POST', '/api/pos/sales', { tillId: id, clientRef: ref, items: [{ productId: bread.id, quantity, ...extra }], tenders });
check('cannot sell before opening', (await sell(`a-${run}`, 1, [{ method: 'Cash', amount: 2 }])).status === 400);
check('till opened with a float', (await call('POST', `/api/pos/tills/${id}/open`, { openingFloat: 20 })).status === 200);
check('cannot open twice', (await call('POST', `/api/pos/tills/${id}/open`, { openingFloat: 5 })).status === 400);

check('too little is refused', (await sell(`b-${run}`, 10, [{ method: 'Cash', amount: 5 }])).status === 400);
let r = await sell(`c-${run}`, 10, [{ method: 'Cash', amount: 20 }]);
check('cash sale gives change', r.status === 200 && r.body.total === 11.5 && r.body.changeGiven === 8.5, r.body);
const first = r.body;
r = await sell(`c-${run}`, 10, [{ method: 'Cash', amount: 20 }]);
check('sending it twice sells once', r.body.id === first.id, r.body);
check('no change from mobile money', (await sell(`d-${run}`, 2, [{ method: 'EcoCash', amount: 5 }])).status === 400);
r = await sell(`e-${run}`, 4, [{ method: 'EcoCash', amount: 3 }, { method: 'Cash', amount: 1.6 }]);
check('split payment', r.status === 200 && r.body.changeGiven === 0, r.body);
const split = r.body;
const view = (await call('GET', `/api/pos/sales/${split.id}`)).body;
check('slip has lines, VAT and payments', view.lines.length === 1 && view.payments.length === 2 && view.taxTotal === 0.6, view);
const invoice = (await call('GET', `/api/trade/invoices/${first.invoiceId}`)).body;
check('it is a paid invoice', invoice.document.status === 'POSTED' && invoice.document.outstanding === 0, invoice.document);

await call('POST', '/api/fiscal-devices', { branchId: branch, deviceId: 'device-1', token: 'fdms_x', autoFiscalise: false, active: true });
check('no device: sales work without fiscalising', first.fiscal === 'OFF' && split.fiscal === 'OFF' && sent.length === 0, [first, split]);
const device = (await call('GET', '/api/fiscal-devices')).body.items[0];
const setDevice = change => call('PUT', `/api/fiscal-devices/${device.id}`, { branchId: branch, deviceId: 'device-1', autoFiscalise: false, active: true, useOnPos: true, ...change });
await setDevice({ useOnPos: false });
check('device not used at the till: nothing is sent', (await sell(`h-${run}`, 1, [{ method: 'Cash', amount: 1.15 }])).body.fiscal === 'OFF' && sent.length === 0);
check('and cannot be sent from the till', (await call('POST', `/api/pos/sales/${split.id}/fiscalise`)).status === 400);
await setDevice({});
const auto = (await sell(`i-${run}`, 1, [{ method: 'Cash', amount: 1.15 }])).body;
check('switched on: the sale is fiscalised as it is made', auto.fiscal === 'DONE' && sent.length === 1, auto);
await call('PUT', `/api/companies/${company}`, { ...(await call('GET', `/api/companies/${company}`)).body.company, vatNumber: '220000000' });
const refused = await sell(`hs-${run}`, 1, [{ method: 'Cash', amount: 1.15 }]);
check('a product without an HS code is stopped before payment', refused.status === 400 && refused.body.detail.includes('HS code') && sent.length === 1, refused);
await call('PUT', `/api/products/${bread.id}`, { code: 'BRD', name: 'Bread', productType: 'SERVICE', salesPrice: 1.15, purchasePrice: 0, barcode: '600100', hsCode: '19059010', taxCodeId: (await call('GET', '/api/trade-options')).body.taxes[0].id, trackStock: false, active: true });
check('sale fiscalised', (await call('POST', `/api/pos/sales/${split.id}/fiscalise`)).status === 200);
check('ZIMRA is told how it was paid', JSON.stringify(sent.at(-1).payments.map(p => p.moneyType).sort()) === '["Cash","MobileWallet"]', sent.at(-1).payments);
check('a fiscalised sale cannot be voided', (await call('POST', `/api/pos/sales/${split.id}/void?reason=test`)).status === 400);

let summary = (await call('GET', `/api/pos/tills/${id}/summary`)).body;
check('drawer should hold float plus cash', summary.expected === 35.4, summary);
await setDevice({ useOnPos: false });
r = await sell(`f-${run}`, 1, [{ method: 'Cash', amount: 1.15 }]);
check('void an unfiscalised sale', (await call('POST', `/api/pos/sales/${r.body.id}/void?reason=wrong+item`)).status === 200);
summary = (await call('GET', `/api/pos/tills/${id}/summary`)).body;
check('and the drawer figure goes back', summary.expected === 35.4, summary.expected);

r = await call('POST', `/api/pos/tills/${id}/close`, { counted: 35.3, note: 'ten cents short' });
check('cash-up finds the shortage', r.status === 200 && r.body.difference === -0.1, r.body);
const trial = (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const balance = code => trial.find(x => x.code === code)?.closing ?? 0;
check('cash in the books matches the drawer takings', balance('1100') === 15.3, trial);
// A second currency: its own price, drawer and difference.
await call('POST', '/api/rates', { currencyCode: 'ZWG', rateDate: '2026-01-01', rate: 0.04 });
const front = (await tills())[0];
check('till takes ZWG too', (await call('PUT', `/api/pos/tills/${id}`, { ...till, active: true, otherCash: [{ currencyCode: 'ZWG', accountId: account('1400') }] })).status === 200, front);
const priced = (await call('GET', `/api/pos/products?tillId=${id}`)).body;
check('ZWG offered with its rate', priced.currencies.some(c => c.code === 'ZWG' && c.rate === 0.04), priced.currencies);
await call('POST', `/api/pos/tills/${id}/open`, { openingFloat: 10, otherFloats: { ZWG: 100 } });
const zwg = (ref, tenders, extra = {}) => call('POST', '/api/pos/sales', { tillId: id, clientRef: ref, currencyCode: 'ZWG', items: [{ productId: bread.id, quantity: 2, ...extra }], tenders });
r = await zwg(`z-${run}`, [{ method: 'Cash', amount: 60 }]);
check('sold in ZWG at the converted price', r.status === 200 && r.body.total === 57.5 && r.body.changeGiven === 2.5, r.body);
check('a currency the till does not take is refused', (await call('POST', '/api/pos/sales', { tillId: id, clientRef: `y-${run}`, currencyCode: 'ZAR', items: [{ productId: bread.id, quantity: 1 }], tenders: [{ method: 'Cash', amount: 99 }] })).status === 400);
summary = (await call('GET', `/api/pos/tills/${id}/summary`)).body;
const drawer = code => summary.cash.find(c => c.currency === code);
check('each drawer is counted apart', drawer('USD').expected === 10 && drawer('ZWG').expected === 157.5, summary.cash);
check('every drawer must be counted', (await call('POST', `/api/pos/tills/${id}/close`, { counted: 10 })).status === 400);
r = await call('POST', `/api/pos/tills/${id}/close`, { counted: 10, otherCounted: { ZWG: 150 } });
check('ZWG shortage found', r.status === 200 && r.body.currencies.find(c => c.currency === 'ZWG').difference === -7.5, r.body);
const after = (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
check('the books hold the ZWG takings at the rate', after.find(x => x.code === '1400')?.closing === 2, after.filter(x => x.code === '1400'));

check('closed till will not sell', (await sell(`g-${run}`, 1, [{ method: 'Cash', amount: 2 }])).status === 400);

gateway.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
