// Loan management: onboarding, products, applications, disbursement, penalties and repayments.
// node tests/lending-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const form = body instanceof FormData;
  if (!form) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: form ? body : body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed, headers: res.headers };
}

const email = `lend-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Lend ${run}`, companyName: 'Lend Co', baseCurrency: 'USD', fullName: 'Officer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const bank = (await call('GET', '/api/lending/options')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const round = n => Math.round(n * 100) / 100;

// ---- onboarding
const person = { fullName: 'Tendai Moyo', phone: '0772000000', nationalId: '63-1234567A00', city: 'Harare' };
const client = await call('POST', '/api/lending/clients', person);
check('client onboarded as pending', client.status === 200, client);
const cid = client.body.id;
check('same national ID refused', (await call('POST', '/api/lending/clients', { ...person, fullName: 'Other' })).status === 400);
await call('POST', `/api/lending/clients/${cid}/guarantors`, { fullName: 'Rudo Moyo', relationship: 'Spouse', phone: '0773000000' });
await call('POST', `/api/lending/clients/${cid}/collateral`, { collateralType: 'Vehicle', description: 'Toyota Hilux', value: 8000, currencyCode: 'USD' });
const upload = (bytes, name) => { const f = new FormData(); f.append('documentType', 'National ID'); f.append('file', new Blob([bytes]), name); return call('POST', `/api/lending/clients/${cid}/documents`, f); };
check('a script renamed to .pdf is refused', (await upload('<script>alert(1)</script>', 'id.pdf')).status === 400);
check('real PDF accepted', (await upload('%PDF-1.4 test', 'id.pdf')).status === 200);
const file = (await call('GET', `/api/lending/clients/${cid}`)).body;
check('client file holds everything', file.guarantors.length === 1 && file.collateral.length === 1 && file.documents.length === 1, file);
const got = await call('GET', `/api/lending/clients/${cid}/documents/${file.documents[0].id}`);
check('document downloads as an attachment', got.status === 200 && got.headers.get('content-disposition').startsWith('attachment'), got.status);

// ---- product and application
const terms = { feeType: 'PERCENT', feeValue: 5, interestRate: 10, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 3,
  penaltyType: 'PERCENT', penaltyRate: 10, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 2 };
check('product created', (await call('POST', '/api/lending/products', { name: 'Salary loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true })).status === 200);
const product = (await call('GET', '/api/lending/products')).body.items[0];
const request = { clientId: cid, productId: product.id, amount: 900, currencyCode: 'USD', purpose: 'School fees', firstDueDate: '2026-03-07', terms };
check('client must be approved first', (await call('POST', '/api/lending/applications', request)).status === 400);
await call('POST', `/api/lending/clients/${cid}/decision`, { status: 'APPROVED' });
const preview = (await call('POST', '/api/lending/applications/preview', request)).body;
check('fee resolved and flat interest', preview.fee === 45 && preview.schedule.every(r => r.principal === 300 && r.interest === 90), preview);
check('a Saturday due date moves to Monday', preview.schedule[0].due === '2026-03-09', preview.schedule);
await call('POST', '/api/lending/holidays', { date: '2026-03-09', name: 'Holiday' });
check('and past a holiday', (await call('POST', '/api/lending/applications/preview', request)).body.schedule[0].due === '2026-03-10');
check('above the product limit refused', (await call('POST', '/api/lending/applications', { ...request, amount: 6000 })).status === 400);
const app = await call('POST', '/api/lending/applications', request);
check('application saved', app.status === 200, app);
const url = `/api/lending/applications/${app.body.id}`;
const view = async () => (await call('GET', url)).body;
check('cannot disburse before approval', (await call('POST', `${url}/disburse`, { accountId: bank, date: '2026-02-09' })).status === 400);
check('approved', (await call('POST', `${url}/approve`, {})).status === 200);
check('disbursed', (await call('POST', `${url}/disburse`, { accountId: bank, date: '2026-02-09' })).status === 200);
check('ledger: portfolio, net cash and fee', (await bal('1360')) === 900 && (await bal('1110')) === -855 && (await bal('4860')) === -45, await tb());

// ---- repayments: the first instalment (due 10 Mar) is paid late
const pay = (date, amount, extra = {}) => call('POST', `${url}/repayments`, { accountId: bank, date, amount, ...extra });
const first = await pay('2026-03-20', 200);
check('part payment', first.status === 200 && first.body.receipt.startsWith('LR/'), first);
let v = await view();
check('penalty 30, then interest 90, then principal 80', v.repayments[0].penalty === 30 && v.repayments[0].interest === 90 && v.repayments[0].principal === 80, v.repayments);
check('ledger: income and portfolio', (await bal('4870')) === -30 && (await bal('4850')) === -90 && (await bal('1360')) === 820, await tb());
check('arrears shown', v.position.arrears > 0 && v.position.daysInArrears > 0, v.position);
check('cannot pay more than is owed', (await pay('2026-03-21', 99999)).status === 400);
check('cannot back-date before the last payment', (await pay('2026-03-19', 10)).status === 400);
check('penalty is charged once only', (await pay('2026-03-21', 220)).status === 200 && (await view()).repayments[0].penalty === 0, await view());
v = await view();
check('first instalment cleared', round(v.schedule[0].principalPaid) === 300 && v.schedule[0].penaltyPaid === 30, v.schedule[0]);
check('reverse the latest repayment', (await call('POST', `${url}/reverse-repayment`, { date: '2026-03-22' })).status === 200);
v = await view();
check('schedule restored exactly', v.schedule[0].principalPaid === 80 && (await bal('1360')) === 820, v.schedule[0]);

// settle early: principal 820, interest already due, penalties; future interest forgiven
await pay('2026-03-21', 220);
const due = (await view()).schedule;
const owed = round(due.reduce((n, r) => n + (r.principal - r.principalPaid) + (r.due <= '2026-03-25' ? r.interest - r.interestPaid : 0) + (r.penaltyCharged - r.penaltyPaid), 0));
const settled = await pay('2026-03-25', owed, { settle: true });
check('settled early', settled.status === 200 && (await view()).application.status === 'CLOSED' && (await bal('1360')) === 0, settled);
check('future interest was not charged', (await bal('4850')) === -90, await tb());

// ---- portfolio and approval matrix
const other = (await call('POST', '/api/lending/applications', { ...request, amount: 600, firstDueDate: '2026-04-01' })).body.id;
await call('POST', `/api/lending/applications/${other}/approve`, {});
await call('POST', `/api/lending/applications/${other}/disburse`, { accountId: bank, date: '2026-03-01' });
const portfolio = (await call('GET', '/api/lending/portfolio')).body;
check('portfolio shows arrears with penalties', portfolio.length === 1 && portfolio[0].principal === 600 && portfolio[0].arrears > 0 && portfolio[0].penalty > 0, portfolio);
check('disbursement can be cancelled before any repayment', (await call('POST', `/api/lending/applications/${other}/cancel-disbursement`, { date: '2026-03-02' })).status === 200 && (await bal('1360')) === 0);

await call('POST', '/api/approval-rules', { name: 'Loans', documentType: 'LOAN_APPLICATION', priority: 100, scope: 'COMPANY', minAmount: 1000, active: true, defaultRule: false,
  steps: [{ name: 'Manager', approverType: 'USER', requiredCount: 1, allowSelf: true, approverIds: [(await call('GET', '/api/users')).body.items[0].id] }] });
const big = (await call('POST', '/api/lending/applications', { ...request, amount: 2000 })).body.id;
check('large loan cannot be approved directly', (await call('POST', `/api/lending/applications/${big}/approve`, {})).status === 400);
check('it is submitted instead', (await call('POST', `/api/lending/applications/${big}/submit`)).status === 200);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
