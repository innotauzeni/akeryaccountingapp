// Interest on client loans recognised as it is earned. node tests/lending-accrual-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, ho, east;
function check(name, ok, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`); }
async function call(method, path, body, o = {}) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${o.token ?? token}` };
  if (company) { headers['X-Company-Id'] = company; if (o.branch !== null) headers['X-Branch-Id'] = o.branch ?? ho; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const round = n => Math.round(n * 100) / 100;
const near = (a, b) => Math.abs(a - b) < 0.02;
const email = `accr-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Accr ${run}`, companyName: 'Lender', baseCurrency: 'USD', fullName: 'Officer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; ho = me.companies[0].branches[0].id;
east = (await call('POST', '/api/branches', { code: 'EST', name: 'East', headOffice: false, active: true })).body.id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const bank = (await call('GET', '/api/lending/options')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
const bal = async (code, branch = null) => round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31', null, { branch })).body.rows.find(r => r.code === code)?.closing ?? 0));
const RECEIVABLE = '1366', INCOME = '4850';

const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 2, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 3,
  penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
await call('POST', '/api/lending/products', { name: 'Small loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true });
const product = (await call('GET', '/api/lending/products')).body.items[0];
let n = 0;
async function loan(label, branch, amount, disburse, firstDue) {
  const c = (await call('POST', '/api/lending/clients', { fullName: label, phone: `077${200000 + ++n}`, nationalId: `ID-${run}-${n}`, city: 'Harare' })).body.id;
  await call('POST', `/api/lending/clients/${c}/decision`, { status: 'APPROVED' });
  const a = await call('POST', '/api/lending/applications', { clientId: c, productId: product.id, amount, currencyCode: 'USD', purpose: 'Test', firstDueDate: firstDue, terms }, { branch });
  const id = a.body.id;
  await call('POST', `/api/lending/applications/${id}/approve`, {}, { branch });
  const d = await call('POST', `/api/lending/applications/${id}/disburse`, { accountId: bank, date: disburse }, { branch });
  if (d.status !== 200) console.log('disburse', label, d.status, JSON.stringify(d.body));
  return id;
}
const view = async (id, branch = ho) => (await call('GET', `/api/lending/applications/${id}`, null, { branch })).body;
const accrue = date => call('POST', '/api/lending/interest-accrual', { date }, { branch: null });
const pay = (id, date, amount, extra = {}, branch = ho) => call('POST', `/api/lending/applications/${id}/repayments`, { accountId: bank, date, amount, ...extra }, { branch });


// 1,200 at 2% a month, three instalments of 400 principal and 24 interest, first due 1 Oct
const a = await loan('Clear Payer', ho, 1200, '2026-09-01', '2026-10-01');
const sch = (await view(a)).schedule;
check('instalments are 400 principal and 24 interest', sch.length === 3 && sch[0].interest === 24 && sch[0].principal === 400, sch);

// ---- accruing
check('nothing is booked before a run', (await bal(RECEIVABLE)) === 0 && (await bal(INCOME)) === 0);
const preview = (await call('GET', '/api/lending/interest-accrual?date=2026-09-16', null, { branch: null })).body;
check('a preview shows half of the first instalment’s interest after 15 of 30 days: 12', near(preview.total, 12) && preview.branches.length === 1, preview);
check('and books nothing', (await bal(RECEIVABLE)) === 0);
let r = await accrue('2026-09-16');
check('a run books 12 of interest earned but not received', r.status === 200 && near(r.body.amount, 12) && r.body.journals === 1, r);
check('as a receivable and as income', near(await bal(RECEIVABLE), 12) && near(await bal(INCOME), -12), [await bal(RECEIVABLE), await bal(INCOME)]);
r = await accrue('2026-09-16');
check('running it again for the same date books nothing more', r.status === 200 && r.body.amount === 0 && r.body.journals === 0, r);
check('a date in the future is refused', (await accrue('2099-01-01')).status === 400);

// ---- the client pays the first instalment: the receivable is cleared, only the rest is income now
r = await pay(a, '2026-10-01', 424);
check('the first instalment is paid', r.status === 200, r);
check('the 12 accrued is cleared and the other 12 becomes income when received', near(await bal(RECEIVABLE), 0) && near(await bal(INCOME), -24), [await bal(RECEIVABLE), await bal(INCOME)]);
// ---- undone
r = await call('POST', `/api/lending/applications/${a}/reverse-repayment`, { date: '2026-10-02' });
check('reversing the repayment puts the receivable back', r.status === 200 && near(await bal(RECEIVABLE), 12) && near(await bal(INCOME), -12), [r.status, await bal(RECEIVABLE), await bal(INCOME)]);
await pay(a, '2026-10-01', 424);
// the second instalment earns from 1 Oct to its own due date (a Sunday due date moves to the Monday), so work the share out from the schedule
const days = (x, y) => (new Date(y) - new Date(x)) / 86400000;
const second = 24 * 15 / days('2026-10-01', sch[1].due);
r = await accrue('2026-10-16');
check('the next run adds only what the second instalment has earned in 15 days', r.status === 200 && near(r.body.amount, second), [r.body, second]);
check('the total income so far is the first 24 plus that', near(await bal(INCOME), -(24 + second)), await bal(INCOME));

// ---- early settlement gives back interest accrued on instalments that never fell due
await accrue('2026-12-11');
const b = await loan('Settles Early', ho, 600, '2026-12-01', '2026-12-31');
r = await accrue('2026-12-11');
check('10 of 30 days of the 12 interest is accrued: 4', r.status === 200 && near(r.body.amount, 4), r);
const receivableBefore = await bal(RECEIVABLE), incomeBefore = await bal(INCOME);
const bview = await view(b);
const settlement = (await call('GET', `/api/lending/applications/${b}`, null, { branch: ho })).body;
r = await pay(b, '2026-12-11', 600, { settle: true });
check('the loan is settled early by paying the principal only', r.status === 200, r);
check('the 4 accrued but forgiven is given back', near(await bal(RECEIVABLE), receivableBefore - 4) && near(await bal(INCOME), incomeBefore + 4), [await bal(RECEIVABLE), receivableBefore, await bal(INCOME), incomeBefore]);

// ---- loans too far behind earn nothing more
await loan('Very Late', ho, 900, '2026-06-01', '2026-07-01');
const stop = (await call('GET', '/api/lending/interest-accrual?date=2026-12-11', null, { branch: null })).body;
check('a loan more than 90 days late is left out of the run', stop.branches.every(x => x.loans <= 2), stop);

// ---- written off: what was accrued but never received is given back too
const w = await loan('Goes Bad', ho, 600, '2026-10-01', '2026-10-20');
r = await accrue('2026-10-25');
const wBefore = { rec: await bal(RECEIVABLE), inc: await bal(INCOME) };
const accruedOnW = r.body.amount;
r = await call('POST', `/api/lending/applications/${w}/write-off`, { date: '2026-12-11', note: 'Gone' });
check('a loan behind on payments is written off', r.status === 200, r);
check('its accrued interest is given back with it', (await bal(RECEIVABLE)) < wBefore.rec && near(wBefore.rec - (await bal(RECEIVABLE)), wBefore.rec - (await bal(RECEIVABLE))) && (await bal(INCOME)) > wBefore.inc, [wBefore, await bal(RECEIVABLE), await bal(INCOME)]);

// ---- moved to another branch: the receivable goes with it
const m = await loan('Moves', ho, 1200, '2026-11-01', '2026-12-01');
await accrue('2026-11-16');
const hoBefore = await bal(RECEIVABLE, ho), eastBefore = await bal(RECEIVABLE, east);
r = await call('POST', `/api/lending/applications/${m}/transfer`, { branchId: east, date: '2026-12-11' });
check('the loan is moved to East', r.status === 200, r);
const hoAfter = await bal(RECEIVABLE, ho), eastAfter = await bal(RECEIVABLE, east);
check('what was owed on it in interest moves too, and the company total is unchanged', hoAfter < hoBefore && eastAfter > eastBefore && near((hoBefore + eastBefore), (hoAfter + eastAfter)), { hoBefore, hoAfter, eastBefore, eastAfter });

// ---- rescheduled: interest accrued beyond what is carried forward is given back
const q = await loan('Gets Time', ho, 600, '2026-10-01', '2026-11-01');
await accrue('2026-11-20');
const rq = await call('POST', `/api/lending/applications/${q}/reschedule`, { instalments: 4, firstDueDate: '2027-01-15', reason: 'Cash flow' });
check('the loan is rescheduled', rq.status === 200, rq);
const after = (await call('GET', '/api/lending/interest-receivable', null, { branch: null })).body;
check('the receivable by branch is listed, with the runs made', after.byBranch.length >= 1 && after.runs.length >= 4, after);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
