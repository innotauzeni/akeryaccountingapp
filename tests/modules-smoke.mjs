// Products, cashbook, menu setup and FiscalHub checks. FiscalHub is a local stand-in, so start the backend with
// FISCAL_BASE_URL=http://localhost:8099 before running: node tests/modules-smoke.mjs
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;

const sent = [];
const gateway = createServer((req, res) => {
  let body = '';
  req.on('data', c => (body += c));
  req.on('end', () => {
    const reply = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.headers.authorization !== 'Bearer fdms_test_token') return reply(401, { title: 'bad token', errorCode: 'AUTH' });
    if (req.url === '/api/v1/devices') return reply(200, [{ id: 'device-1' }]);
    if (req.url.endsWith('/pdf?format=a4')) { res.writeHead(200, { 'Content-Type': 'application/pdf' }); return res.end('%PDF-1.4 test'); }
    if (req.url.endsWith('/fiscal')) return reply(200, { status: 'Submitted', receiptGlobalNo: 99, qrUrl: 'https://example.test/later' });
    const sale = JSON.parse(body);
    sent.push(sale);
    if (sale.lines.some(l => l.name === 'Refuse me')) return reply(422, { title: 'HS code needed on every line', errorCode: 'RCPT047' });
    if (sale.lines.some(l => l.name === 'Queue me')) return reply(202, { id: `queued-${sent.length}`, status: 'Queued', fiscalDayNo: 1 });
    reply(201, { id: `receipt-${sent.length}`, status: 'Submitted', receiptGlobalNo: sent.length, fiscalDayNo: 1, qrUrl: 'https://example.test/qr', total: sale.payments[0].amount });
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
  let data = text;
  try { data = text ? JSON.parse(text) : null; } catch { /* a file */ }
  return { status: res.status, body: data };
}

const email = `mod-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Mod ${run}`, companyName: 'Mod Co', baseCurrency: 'USD', fullName: 'Mod', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
const items = me.menu.flatMap(s => s.modules.flatMap(m => m.items));
check('menu has product and cashbook screens in folders', items.some(i => i.code === 'PRD.PRODUCT') && items.filter(i => i.group === 'Cashbook Management').length === 6, items);
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true });

const options = (await call('GET', '/api/product-options')).body;
check('units come from the template table', options.units.length === 8, options.units);
await call('POST', '/api/product-categories', { name: 'Footwear', active: true });
const category = (await call('GET', '/api/product-options')).body.categories[0].id;
const product = await call('POST', '/api/products', { name: 'Shoes', productType: 'GOODS', categoryId: category, hsCode: '64039900', salesPrice: 115, purchasePrice: 60, taxCodeId: options.taxes[0]?.id ?? (await call('GET', '/api/product-options')).body.taxes[0].id, active: true });
check('product saved', product.status === 200, product);
check('bad HS code refused', (await call('POST', '/api/products', { name: 'X', productType: 'GOODS', hsCode: '12345', salesPrice: 1, purchasePrice: 1, active: true })).status === 400);
const t = (await call('GET', '/api/trade-options')).body;
const shoes = t.products[0];
check('product code numbered and offered to invoices', shoes.name === 'PRD00001 Shoes', t.products);
const acc = code => t.accounts.find(a => a.name.startsWith(code + ' ')).id;
const bal = async code => Math.round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;

// Cashbook
const cash = (extra) => ({ accountId: acc('1110'), documentDate: '2026-03-01', currencyCode: 'USD', description: 'Test', ...extra });
const received = await call('POST', '/api/cash/receive', cash({ lines: [{ accountId: acc('3100'), amount: 1000 }] }));
check('receive money', received.status === 200 && (await bal('1110')) === 1000, received);
const spent = await call('POST', '/api/cash/spend', cash({ payee: 'Landlord', lines: [{ accountId: acc('6200'), amount: 230, taxCodeId: t.taxes[0].id }] }));
check('spend money splits tax', spent.status === 200 && (await bal('6200')) === 200 && (await bal('1450')) === 30 && (await bal('1110')) === 770, spent);
check('transfer between accounts', (await call('POST', '/api/cash/transfer', cash({ toAccountId: acc('1100'), amount: 100 }))).status === 200 && (await bal('1100')) === 100 && (await bal('1110')) === 670);
check('cashbook cannot post to the customers account', (await call('POST', '/api/cash/receive', cash({ lines: [{ accountId: acc('1200'), amount: 5 }] }))).status === 400);
await call('POST', `/api/cash/spend/${spent.body.id}/cancel`, { date: '2026-03-02' });
check('cancelling reverses', (await bal('6200')) === 0 && (await bal('1110')) === 900);

// Fiscalisation
await call('POST', '/api/customers', { name: 'Acme', tin: '1234567890', paymentTermsDays: 30, active: true });
const customer = (await call('GET', '/api/trade-options')).body.customers[0].id;
const invoice = async (lines, extra = {}, slug = 'invoices') => {
  const id = (await call('POST', `/api/trade/${slug}`, { partyId: customer, documentDate: '2026-03-05', currencyCode: 'USD', taxInclusive: true, lines, ...extra })).body.id;
  await call('POST', `/api/trade/${slug}/${id}/post`);
  return id;
};
const line = { productId: shoes.id, description: 'Shoes', quantity: 1, unitPrice: 115, taxCodeId: t.taxes[0].id };
const first = await invoice([line]);
check('no device: clear message', (await call('POST', `/api/fiscal/invoices/${first}`)).status === 400);
const device = await call('POST', '/api/fiscal-devices', { branchId: branch, deviceId: 'device-1', token: 'fdms_test_token', autoFiscalise: false, active: true });
check('device saved', device.status === 200, device);
const listed = (await call('GET', '/api/fiscal-devices')).body.items[0];
check('token is never returned', listed.token === null && !JSON.stringify(listed).includes('fdms_'), listed);
const tested = await call('POST', `/api/fiscal-devices/${listed.id}/test`);
check('connection test', tested.status === 200, tested);
const fiscal = await call('POST', `/api/fiscal/invoices/${first}`);
check('invoice fiscalised', fiscal.status === 200 && fiscal.body.receiptGlobalNo === 1, fiscal);
const s = sent[0];
check('payload follows the FiscalHub guide', s.receiptType === 'FiscalInvoice' && s.externalRef.startsWith('TA-') && s.linesTaxInclusive === true && s.autoOpenDay === true
  && s.lines[0].hsCode === '64039900' && s.lines[0].taxPercent === 15 && s.buyer.tin === '1234567890' && s.payments[0].amount === 115, s);
await call('POST', `/api/fiscal/invoices/${first}`);
check('never fiscalised twice', sent.length === 1, sent.length);
check('the device id comes with the result', (await call('GET', `/api/fiscal/invoices/${first}`)).body.deviceId === 'device-1');
check('fiscalised invoice cannot be cancelled', (await call('POST', `/api/trade/invoices/${first}/cancel`, { date: '2026-03-06' })).status === 400);
check('fiscal PDF passed through', (await call('GET', `/api/fiscal/invoices/${first}/pdf`)).status === 200);
const credit = await invoice([line], { originalDocumentId: first, notes: 'Returned' }, 'credit-notes');
const cn = await call('POST', `/api/fiscal/credit-notes/${credit}`);
check('credit note points at the original', cn.status === 200 && sent[1].originalReceiptId === 'receipt-1' && sent[1].receiptType === 'CreditNote', [cn, sent[1]]);
const bad = await invoice([{ description: 'Refuse me', quantity: 1, unitPrice: 5 }]);
const refused = await call('POST', `/api/fiscal/invoices/${bad}`);
check('refusal shown and recorded', refused.status === 400 && (await call('GET', `/api/fiscal/invoices/${bad}`)).body.receipt.errorCode === 'RCPT047', refused);
const dash = (await call('GET', '/api/dashboard?from=2026-03-01&to=2026-03-31')).body;
const more = await invoice([line], { originalDocumentId: first, notes: 'Under charged' }, 'customer-debit-notes');
const dn = await call('POST', `/api/fiscal/customer-debit-notes/${more}`);
check('a customer debit note goes to ZIMRA against its invoice', dn.status === 200 && sent.at(-1).receiptType === 'DebitNote' && sent.at(-1).originalReceiptId === 'receipt-1', [dn, sent.at(-1)]);
const charged = (await call('GET', '/api/dashboard?from=2026-03-01&to=2026-03-31')).body;
const card = (d, key) => d.cards.find(c => c.key === key).value;
check('and adds to sales and to what is owed', card(charged, 'sales') > card(dash, 'sales') && card(charged, 'receivable') > card(dash, 'receivable'), [dash.cards, charged.cards]);
const waiting = await invoice([{ description: 'Queue me', quantity: 1, unitPrice: 5 }]);
const queued = await call('POST', `/api/fiscal/invoices/${waiting}`);
check('a queued sale gets its QR code by asking again', queued.status === 200 && queued.body.qrUrl === 'https://example.test/later' && queued.body.receiptGlobalNo === 99, queued);
check('dashboard figures', dash.cards.find(c => c.key === 'sales').value === 5 && dash.trend.length === 6, dash);

// Menu setup by the system owner
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
const subscriber = token;
company = branch = token = undefined;
token = (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken;
const parents = (await call('GET', '/api/platform/menu-options')).body.parents;
const parent = parents.find(p => p.name === 'Main menu: Product Management').id;
const added = await call('POST', '/api/platform/menus', { level: 'Submenu', parentKey: parent, name: `Help ${run}`, route: 'https://example.test/help', groupName: 'Guides', sortOrder: 99, active: true });
check('owner adds a menu', added.status === 200, added);
check('unsafe link refused', (await call('POST', '/api/platform/menus', { level: 'Submenu', parentKey: parent, name: 'x', route: 'javascript:alert(1)', sortOrder: 1, active: true })).status === 400);
const ownerToken = token;
token = subscriber;
const after = (await call('GET', '/api/me')).body.menu.flatMap(s => s.modules.flatMap(m => m.items));
check('super admin sees the new menu', after.some(i => i.name === `Help ${run}` && i.group === 'Guides'), after.map(i => i.name));
token = ownerToken;
const mine = (await call('GET', `/api/platform/menus?q=Help ${run}`)).body.items[0];
await call('PUT', `/api/platform/menus/${mine.id}`, { name: mine.name, sortOrder: 99, active: false, route: mine.route });

gateway.close();
execSync(`"${process.env.MYSQL ?? 'C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe'}" -uroot telaccount`, { input: `
  delete rp from role_permission rp join permission p on p.id = rp.permission_id join sub_module s on s.id = p.sub_module_id where s.route = 'https://example.test/help';
  delete p from permission p join sub_module s on s.id = p.sub_module_id where s.route = 'https://example.test/help';
  delete from sub_module where route = 'https://example.test/help';` });
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
