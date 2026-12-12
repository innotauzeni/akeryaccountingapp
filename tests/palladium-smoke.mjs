// Sending posted invoices and credit notes to another system's API (a stand-in for Palladium): its own headers, its field names, its codes.
// Start the backend with WEBHOOK_ALLOW_PRIVATE=true APP_WEBHOOKS_INTERVAL_MS=2000, then: node tests/palladium-smoke.mjs
import { createServer } from 'node:http';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const got = [];
const stub = createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { got.push({ url: req.url, headers: req.headers, body: b }); res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"Success":1}'); }); });
await new Promise(r => stub.listen(8092, r));
const call = async (method, path, body) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
};
const email = `pal-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Pal ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Admin', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const tax = (await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true })).body;
const taxId = (await call('GET', '/api/trade-options')).body.taxes[0].id;
await call('POST', '/api/customers', { name: `Buyer ${run}`, code: `PC-${run}`.toUpperCase(), paymentTermsDays: 30, creditLimit: 100000, active: true });
await call('POST', '/api/products', { code: `PP-${run}`.toUpperCase(), name: 'Flour 50 kg', productType: 'GOODS', salesPrice: 25, purchasePrice: 20, trackStock: false, active: true });
const opts = (await call('GET', '/api/trade-options')).body;
const customer = opts.customers.find(c => c.name === `Buyer ${run}`);
const product = opts.products.find(p => p.name.includes('Flour'));
const custCode = (await call('GET', `/api/customers?q=Buyer%20${run}`)).body.items[0].code;
const prodCode = (await call('GET', `/api/products?q=Flour`)).body.items.find(p => p.id === product.id).code;

// ---- the invoice carries the codes the other system knows
const mk = async (slug, body) => (await call('POST', `/api/trade/${slug}`, body)).body.id;
const inv = await mk('invoices', { partyId: customer.id, documentDate: '2026-12-12', currencyCode: 'USD', taxInclusive: false, reference: `PO-${run}`,
  lines: [{ productId: product.id, description: 'Flour 50 kg', quantity: 4, unitPrice: 25, taxCodeId: taxId }, { description: 'Delivery', quantity: 1, unitPrice: 10, taxCodeId: taxId }] });
const view = (await call('GET', `/api/trade/invoices/${inv}`)).body;
check('the invoice view names the customer, the product and the tax by their codes', view.partyCode === custCode && view.lines[0].productCode === prodCode && view.lines[0].taxCode === 'STD' && view.lines[0].taxRate === 15 && view.lines[1].productCode === null, [view.partyCode, view.lines]);

// ---- a webhook with the other system's own headers
const rwKey = (await call('POST', '/api/api-keys', { name: `ro-${run}`, readOnly: true, days: 30 })).body.key;
const lines = { lineNo: '{{$index}}', partNumber: '{{productCode}}', partDesc: '{{description}}', location: 'MAIN', qty: '{{quantity|number}}', type: 'Stock', isPriceTaxInclusive: false, unitPrice: '{{unitPrice|number}}', taxCode: '{{taxCode}}', lineTax: '{{tax|number}}', lineTotal: '{{net|number}}' };
const invTemplate = { UniquedocNo: '{{data.document.number}}', UniqueName: 'DEMO-DS', docDate: '{{data.document.date|date}}', reqDate: '{{data.document.dueDate|date}}', currencyCode: '{{data.document.currencyCode}}', custNumber: '{{data.partyCode}}',
  reference: '{{data.reference}}', subTotal: '{{data.netTotal|number}}', tax: '{{data.taxTotal|number}}', total: '{{data.document.total|number}}', exchangeRate: '{{data.exchangeRate|number}}', Lines: { $each: 'data.lines', as: lines } };
const crnTemplate = { UniquedocNo: '{{data.document.number}}', UniqueName: 'DEMO-DS', DocNo: '{{data.document.number}}', DocDate: '{{data.document.date}}', CustNumber: '{{data.partyCode}}', OriginalDocNumber: '{{data.originalNumber}}', Total: '{{data.document.total|number}}',
  Lines: { $each: 'data.lines', as: { LineNo: '{{$index}}', PartNumber: '{{productCode}}', Qty: '{{quantity|number}}' } } };
const base = { url: 'http://localhost:8092/api/sales-invoices/process', events: ['sales_invoice.post'], active: true, fetchPath: '/api/trade/invoices/{recordId}', fetchKey: rwKey, template: JSON.stringify(invTemplate) };
check('a header this system sets cannot be replaced', (await call('POST', '/api/webhooks', { ...base, name: 'bad1', headers: 'Content-Type: text/plain' })).status === 400);
check('nor the signature', (await call('POST', '/api/webhooks', { ...base, name: 'bad2', headers: 'X-Akery-Signature: abc' })).status === 400);
check('a header that is not written Name: value is refused', (await call('POST', '/api/webhooks', { ...base, name: 'bad3', headers: 'just some words' })).status === 400);
check('a header value with a control character is refused', (await call('POST', '/api/webhooks', { ...base, name: 'bad4', headers: 'X-A: b\u0001c' })).status === 400);
const made = await call('POST', '/api/webhooks', { ...base, name: `Palladium invoices ${run}`, headers: 'Authorization: Bearer secret-token-123\nX-Datasource: DEMO' });
check('the webhook is saved with its headers', made.status === 200, made.body);
const list = (await call('GET', '/api/webhooks')).body.webhooks;
const hook = list.find(w => w.name === `Palladium invoices ${run}`);
check('the screen is told the names of the headers, never their values', JSON.stringify(hook.headerNames) === '["Authorization","X-Datasource"]' && !JSON.stringify(list).includes('secret-token-123') && !('headers_cipher' in hook), hook);
const crnHook = await call('POST', '/api/webhooks', { ...base, name: `Palladium credit notes ${run}`, url: 'http://localhost:8092/api/ProcessCreditNote', events: ['sales_credit.post'], fetchPath: '/api/trade/credit-notes/{recordId}', template: JSON.stringify(crnTemplate), headers: 'Authorization: Bearer secret-token-123' });
check('a second webhook for credit notes', crnHook.status === 200);

// ---- an invoice is posted: the other system receives its own shape, with its own header
const post = await call('POST', `/api/trade/invoices/${inv}/post`);
check('the invoice posts', post.status === 200, post.body);
const wait = async (url, ms = 30000) => { const t0 = Date.now(); while (!got.some(g => g.url === url) && Date.now() - t0 < ms) await new Promise(r => setTimeout(r, 400)); };
await wait('/api/sales-invoices/process');
const hit = got.find(g => g.url === '/api/sales-invoices/process'); let body = null; try { body = JSON.parse(hit?.body ?? 'null'); } catch { /* checked below */ }
check('it arrives at the other system\'s address', hit?.url === '/api/sales-invoices/process', hit?.url);
check('with the key and the header it asked for', hit?.headers.authorization === 'Bearer secret-token-123' && hit?.headers['x-datasource'] === 'DEMO' && hit?.headers['content-type'] === 'application/json' && !!hit?.headers['x-akery-signature'], hit?.headers);
check('in its field names, with its codes', body && body.UniquedocNo === view.document.number && body.UniqueName === 'DEMO-DS' && body.custNumber === custCode && body.reference === `PO-${run}` && body.docDate === '2026-12-12' && body.reqDate === '2027-01-11' || body?.reqDate === view.document.dueDate, body);
check('with numbers as numbers', body && body.subTotal === 110 && body.tax === 16.5 && body.total === 126.5 && body.exchangeRate === 1, body);
check('and the lines numbered, with the product\'s code (a line with no product leaves it out)', body && body.Lines.length === 2 && body.Lines[0].lineNo === 1 && body.Lines[1].lineNo === 2 && body.Lines[0].partNumber === prodCode && !('partNumber' in body.Lines[1]) && body.Lines[0].qty === 4 && body.Lines[0].taxCode === 'STD' && body.Lines[0].lineTotal === 100 && body.Lines[1].lineTax === 1.5, body?.Lines);

// ---- a credit note says which invoice it reverses
const crn = await mk('credit-notes', { partyId: customer.id, documentDate: '2026-12-13', currencyCode: 'USD', taxInclusive: false, originalDocumentId: inv, lines: [{ productId: product.id, description: 'Flour returned', quantity: 1, unitPrice: 25, taxCodeId: taxId }] });
check('the credit note posts', (await call('POST', `/api/trade/credit-notes/${crn}/post`)).status === 200);
await wait('/api/ProcessCreditNote');
const c = got.find(g => g.url === '/api/ProcessCreditNote'); let cb = null; try { cb = JSON.parse(c?.body ?? 'null'); } catch { /* checked below */ }
check('the credit note names the invoice it reverses, and carries the key', cb && cb.OriginalDocNumber === view.document.number && cb.CustNumber === custCode && cb.Total === 28.75 && cb.Lines[0].PartNumber === prodCode && c.headers.authorization === 'Bearer secret-token-123', cb);

// ---- keeping, replacing and removing the headers
const put = (extra) => call('PUT', `/api/webhooks/${hook.id}`, { name: hook.name, url: base.url, events: base.events, active: true, fetchPath: base.fetchPath, template: base.template, ...extra });
check('saving without headers keeps the ones saved', (await put({})).status === 200 && (await call('GET', '/api/webhooks')).body.webhooks.find(w => w.id === hook.id).headerNames.length === 2);
check('new headers replace them', (await put({ headers: 'X-Api-Key: other' })).status === 200 && JSON.stringify((await call('GET', '/api/webhooks')).body.webhooks.find(w => w.id === hook.id).headerNames) === '["X-Api-Key"]');
check('and they can be removed', (await put({ clearHeaders: true })).status === 200 && (await call('GET', '/api/webhooks')).body.webhooks.find(w => w.id === hook.id).headerNames.length === 0);

stub.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
