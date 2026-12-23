// Credit bureaus: what a person owes other lenders, checked before lending. The lender's own books by national ID, a check recorded from a bureau portal,
// a check made over a bureau's web service (a small stand-in server here), and a product that refuses to go forward without a clean recent check.
// node tests/lending-bureau-smoke.mjs (API=http://localhost:8195, the server started with WEBHOOK_ALLOW_PRIVATE=true)
import { createServer } from 'node:http';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, ho;
function check(name, ok, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + String(JSON.stringify(detail)).slice(0, 500)}`); }
async function call(method, path, body) {
  const headers = { Authorization: `Bearer ${token}` };
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = ho; }
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* plain */ }
  return { status: res.status, body: parsed };
}
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

// a stand-in bureau: answers by national ID
let asked = null;
const bureau = createServer((req, res) => {
  let data = ''; req.on('data', d => data += d); req.on('end', () => {
    asked = { auth: req.headers['x-api-key'], body: data };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ result: { loans: [{ lender: 'Alpha MFI' }, { lender: 'Beta MFI' }], owing: '1,250.50', behind: 0, status: 'Current', ref: 'XDS-77' } }));
  });
}).listen(9291);

const email = `bureau-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Bureau ${run}`, companyName: 'Bureau Lender', baseCurrency: 'USD', fullName: 'Credit Officer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; ho = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY', startDate: `${new Date().getFullYear()}-01-01` });
const bank = (await call('GET', '/api/lending/options')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
check('the screens are there', ['LON.BUREAU.VIEW', 'LON.BUREAU.EDIT'].every(p => me.permissions.includes(p)));
const list = (await call('GET', '/api/lending/bureaus/options')).body;
check('FCB, XDS and Ndasenda are in the lender\'s list, which is its own to change', ['FCB', 'XDS', 'Ndasenda'].every(n => list.some(b => b.name === n)), list);

// ---- the lender's own books
const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 5, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 4, penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
await call('POST', '/api/lending/products', { name: 'Plain loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true });
await call('POST', '/api/lending/products', { name: 'Checked loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true, requireBureauCheck: true, maxOtherLoans: 0 });
const products = (await call('GET', '/api/lending/products')).body.items;
const plain = products.find(p => p.name === 'Plain loan'), checked = products.find(p => p.name === 'Checked loan');
check('a product can require a bureau check and say how many other loans are allowed', checked.requireBureauCheck === true && checked.maxOtherLoans === 0, checked);
const id1 = `63-${run}-A-11`;
const c1 = (await call('POST', '/api/lending/clients', { firstName: 'Ruva', lastName: 'Ndlovu', nationalId: id1, phone: '0772000111', address: '1 Main St', city: 'Harare' })).body.id;
await call('POST', `/api/lending/clients/${c1}/decision`, { status: 'APPROVED' });
const loan1 = (await call('POST', '/api/lending/applications', { clientId: c1, productId: plain.id, amount: 500, currencyCode: 'USD', purpose: 'Stock', firstDueDate: day(30), terms })).body.id;
await call('POST', `/api/lending/applications/${loan1}/approve`, {});
await call('POST', `/api/lending/applications/${loan1}/disburse`, { accountId: bank, date: day(0) });
const first = await call('GET', `/api/lending/id-check?nationalId=${encodeURIComponent(id1.toLowerCase())}`); let idc = first.body;
check('typing an ID already borrowing shows the running loan, whatever the case or spaces', idc.clients.length === 1 && idc.loans.length === 1 && idc.notes.some(n => n.level === 'BLOCK' && n.text.includes('running loan')) && idc.clear === false, idc);
idc = (await call('GET', `/api/lending/id-check?nationalId=${id1}&clientId=${c1}`)).body;
check('the client\'s own file does not count against itself', idc.loans.length === 0 && idc.clear === true, idc);
idc = (await call('GET', '/api/lending/id-check?nationalId=00-000000-Z-00')).body;
check('an unknown ID is clear and says no bureau check is recorded', idc.clear === true && idc.notes.length === 0 && idc.bureauAdvice.includes('No credit bureau check'), idc);
check('a short ID is refused', (await call('GET', '/api/lending/id-check?nationalId=12')).status === 400);

// ---- a second client on the checked product
const c2 = (await call('POST', '/api/lending/clients', { firstName: 'Tonde', lastName: 'Moyo', nationalId: `63-${run}-B-22`, phone: '0772000222', address: '2 Main St', city: 'Harare' })).body.id;
await call('POST', `/api/lending/clients/${c2}/decision`, { status: 'APPROVED' });
const loan2 = (await call('POST', '/api/lending/applications', { clientId: c2, productId: checked.id, amount: 400, currencyCode: 'USD', purpose: 'Stock', firstDueDate: day(30), terms })).body.id;
const noCheck = await call('POST', `/api/lending/applications/${loan2}/submit-to-credit`);
check('without a bureau check the loan cannot go to credit', noCheck.status === 400 && noCheck.body.detail.includes('No credit bureau check'), noCheck.body);
check('nor be approved', (await call('POST', `/api/lending/applications/${loan2}/approve`, {})).body.detail?.includes('Credit bureau check'));
const fcb = (await call('GET', '/api/lending/bureaus/options')).body.find(b => b.name === 'FCB').id;
check('an officer records what the FCB portal said: two loans elsewhere', (await call('POST', `/api/lending/clients/${c2}/bureau-checks`, { bureauId: fcb, activeLoans: 2, outstanding: 900, arrears: 0, worstStatus: 'Current', reference: 'FCB-1' })).status === 200);
const dirty = await call('POST', `/api/lending/applications/${loan2}/submit-to-credit`);
check('a client with other loans is refused for a product that allows none', dirty.status === 400 && dirty.body.detail.includes('2 active loan'), dirty.body);
check('and is shown the same in the checks list', (await call('GET', `/api/lending/clients/${c2}/bureau-checks`)).body[0].activeLoans === 2);
check('a check dated in the future is refused', (await call('POST', `/api/lending/clients/${c2}/bureau-checks`, { bureauId: fcb, activeLoans: 0, checkedOn: day(3) })).status === 400);
check('a later clean check clears it', (await call('POST', `/api/lending/clients/${c2}/bureau-checks`, { bureauId: fcb, activeLoans: 0, outstanding: 0, arrears: 0, worstStatus: 'Clear', reference: 'FCB-2' })).status === 200);
check('and the loan goes on to credit', (await call('POST', `/api/lending/applications/${loan2}/submit-to-credit`)).status === 200);

// ---- a bureau asked over its web service
const getBureau = await call('POST', '/api/lending/bureaus', { name: 'GET bureau', kind: 'HTTP', url: 'http://localhost:9291/lookup/{nationalId}', httpMethod: 'GET', mapJson: '{}' });
check('a GET bureau may carry the ID in its address', getBureau.status === 200, getBureau.body);
const bad = await call('POST', '/api/lending/bureaus', { name: 'Bad bureau', kind: 'HTTP', url: 'ftp://nowhere.example/x', httpMethod: 'POST' });
check('a web-service bureau needs an https address', bad.status === 400, bad.body);
const mapJson = JSON.stringify({ activeLoans: '/result/loans', outstanding: '/result/owing', arrears: '/result/behind', worstStatus: '/result/status', reference: '/result/ref' });
const made = await call('POST', '/api/lending/bureaus', { name: 'XDS live', kind: 'HTTP', url: 'http://localhost:9291/check', httpMethod: 'POST', authHeader: 'X-Api-Key', authValue: 'secret-key-1', bodyTemplate: '{"id": "{{nationalId}}", "name": "{{fullName}}"}', mapJson });
check('a bureau with an address, a key and a map of its answer can be added', made.status === 200, made.body);
const shown = (await call('GET', '/api/lending/bureaus')).body.items.find(b => b.name === 'XDS live');
check('the key is never shown again', shown.hasKey === true && !JSON.stringify(shown).includes('secret-key-1'), shown);
const c3 = (await call('POST', '/api/lending/clients', { firstName: 'Anesu', lastName: 'Phiri', nationalId: `63-${run}-C-33`, phone: '0772000333', address: '3 Main St', city: 'Harare' })).body.id;
const ran = await call('POST', `/api/lending/clients/${c3}/bureau-checks/run`, { bureauId: shown.id });
check('the bureau is asked by ID, with the key', ran.status === 200 && asked.auth === 'secret-key-1' && asked.body.includes(`63-${run}-C-33`) && asked.body.includes('Anesu Phiri'), [ran.body, asked]);
const got = ran.body.checks[0];
check('its answer is read with the lender\'s own map: 2 loans, 1,250.50 owing, current', got.source === 'HTTP' && got.activeLoans === 2 && got.outstanding === 1250.5 && got.worstStatus === 'Current' && got.reference === 'XDS-77', got);
check('a portal-only bureau cannot be run', (await call('POST', `/api/lending/clients/${c3}/bureau-checks/run`, { bureauId: fcb })).status === 400);
idc = (await call('GET', `/api/lending/id-check?nationalId=63-${run}-C-33`)).body;
check('the ID check then shows the bureau\'s last answer', idc.bureauChecks.length === 1 && idc.bureauAdvice.includes('XDS live'), idc);
const edit = await call('PUT', `/api/lending/bureaus/${shown.id}`, { name: 'XDS live', kind: 'HTTP', url: 'http://localhost:9291/check', httpMethod: 'POST', authHeader: 'X-Api-Key', bodyTemplate: '{"id": "{{nationalId}}"}', mapJson, active: true });
check('editing without typing the key again keeps it', edit.status === 200 && (await call('POST', `/api/lending/clients/${c3}/bureau-checks/run`, { bureauId: shown.id })).status === 200 && asked.auth === 'secret-key-1');

bureau.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
