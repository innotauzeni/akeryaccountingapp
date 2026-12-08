// Webhooks, system keys, payment methods, notifications and compulsory cost centres.
// Start the backend with WEBHOOK_ALLOW_PRIVATE=true, then: node tests/integration-smoke.mjs
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const got = [];
let answer = 200;
const stub = createServer((req, res) => {
  let body = '';
  req.on('data', d => body += d);
  req.on('end', () => { got.push({ headers: req.headers, body }); res.writeHead(answer).end(); });
});
await new Promise(r => stub.listen(8094, r));

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body, auth) {
  const headers = { 'Content-Type': 'application/json' };
  const use = auth === undefined ? token : auth;
  if (use) headers.Authorization = `Bearer ${use}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}
const until = async test => { for (let i = 0; i < 60 && !test(); i++) await new Promise(r => setTimeout(r, 500)); return test(); };

const email = `int-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Int ${run}`, companyName: 'Int Co', baseCurrency: 'USD', fullName: 'Integrator', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 0, active: true });
const options = (await call('GET', '/api/trade-options')).body;
const customer = options.customers[0].id;
const account = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const invoice = async (extra = {}) => {
  const made = await call('POST', '/api/trade/invoices', { partyId: customer, documentDate: '2026-03-01', currencyCode: 'USD', taxInclusive: false, lines: [{ description: 'Work', quantity: 1, unitPrice: 50, ...extra }] });
  return made;
};

// ---- webhooks
const hook = { name: 'Shop', url: 'http://localhost:8094/hook', events: ['sales_invoice.post'], active: true };
check('unknown event refused', (await call('POST', '/api/webhooks', { ...hook, events: ['x.y'] })).status === 400);
const made = await call('POST', '/api/webhooks', hook);
check('webhook created with a secret', made.status === 200 && made.body.secret.startsWith('whsec_'), made);
check('secret not shown again', !(await call('GET', '/api/webhooks')).text.includes(made.body.secret));
const first = await invoice();
await call('POST', `/api/trade/invoices/${first.body.id}/post`);
check('posting an invoice sends it', await until(() => got.length === 1), got.length);
const message = got[0];
const payload = JSON.parse(message.body);
check('payload names the event and record', payload.event === 'sales_invoice.post' && payload.recordId === String(first.body.id) && payload.companyId === company, payload);
check('signature verifies', message.headers['x-akery-signature'] === 'sha256=' + createHmac('sha256', made.body.secret).update(message.body).digest('hex'), message.headers);
answer = 500;
const id = (await call('GET', '/api/webhooks')).body.webhooks[0].id;
await call('POST', `/api/webhooks/${id}/test`);
check('a refused message is kept for retry', await until(() => got.length === 2));
await new Promise(r => setTimeout(r, 1000));
const delivery = (await call('GET', '/api/webhooks')).body.deliveries[0];
check('retry is scheduled', delivery.status === 'PENDING' && delivery.attempts === 1 && delivery.responseCode === 500, delivery);
await call('DELETE', `/api/webhooks/${id}`);

// ---- system keys
const reader = (await call('POST', '/api/api-keys', { name: 'Reports', readOnly: true, days: 30 })).body.key;
const writer = (await call('POST', '/api/api-keys', { name: 'Shop', readOnly: false, days: null })).body.key;
check('keys issued', reader?.startsWith('ak_') && writer?.startsWith('ak_'), reader);
check('key never listed in full', !(await call('GET', '/api/api-keys')).text.includes(reader));
check('read-only key reads', (await call('GET', '/api/trade/invoices', null, reader)).status === 200);
check('read-only key cannot write', (await call('POST', '/api/customers', { name: 'No', paymentTermsDays: 0, active: true }, reader)).status === 403);
check('write key writes', (await call('POST', '/api/customers', { name: 'Yes', paymentTermsDays: 0, active: true }, writer)).status === 200);
for (const path of ['/api/users', '/api/roles', '/api/api-keys', '/api/webhooks', '/api/settings']) {
  const r = await call('GET', path, null, writer);
  check(`a key cannot open ${path}`, r.status === 403 || r.status === 404, r.status);
}
check('a key cannot change a password', (await call('POST', '/api/auth/password', { currentPassword: password, newPassword: password + 'x' }, writer)).status === 403);
const saved = company;
company = saved + 999999;
check('a key is tied to its company', (await call('GET', '/api/me', null, reader)).body?.companyId === saved);
company = saved;
const keyId = (await call('GET', '/api/api-keys')).body.find(k => k.name === 'Reports').id;
await call('DELETE', `/api/api-keys/${keyId}`);
check('a revoked key stops', (await call('GET', '/api/trade/invoices', null, reader)).status === 401);

// ---- payment methods
check('payment method', (await call('POST', '/api/payment-methods', { name: 'EcoCash', accountId: account('1100'), active: true })).status === 200);
const method = (await call('GET', '/api/payment-methods')).body.items[0];
const receipt = await call('POST', '/api/payments/receipts', { partyId: customer, bankAccountId: account('1100'), paymentDate: '2026-03-02', currencyCode: 'USD', amount: 10, allocations: [{ documentId: first.body.id, amount: 10 }], paymentMethodId: method.id });
check('receipt remembers its method', receipt.status === 200 && (await call('GET', `/api/payments/receipts/${receipt.body.id}`)).body.fields.some(f => f[0] === 'Method' && f[1] === 'EcoCash'), receipt);

// ---- notifications
const notices = (await call('GET', '/api/notifications')).body;
check('overdue invoices reported', notices.some(n => n.title === 'Overdue customer invoices' && n.count === 1), notices);

// ---- compulsory cost centres
await call('POST', '/api/cost-centres', { code: 'OPS', name: 'Operations', active: true });
const centre = (await call('GET', '/api/trade-options')).body.costCentres[0].id;
check('optional by default', (await invoice()).status === 200);
const set = await call('PUT', `/api/settings/COMPANY`, { 'accounting.requireCostCentre': 'true' });
if (set.status !== 200) console.log('settings save:', set.status, set.text.slice(0, 200));
check('now required on income lines', (await invoice()).status === 400);
check('accepted with one', (await invoice({ costCentreId: centre })).status === 200);

stub.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
