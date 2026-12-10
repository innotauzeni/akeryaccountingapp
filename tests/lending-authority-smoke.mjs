// Branch limits, referral to head office, rescheduling, penalty waivers, moving loans between branches and groups. node tests/lending-authority-smoke.mjs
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
const email = `auth-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Auth ${run}`, companyName: 'Lender', baseCurrency: 'USD', fullName: 'Manager', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; ho = me.companies[0].branches[0].id;
east = (await call('POST', '/api/branches', { code: 'EST', name: 'East', headOffice: false, active: true })).body.id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const bank = (await call('GET', '/api/lending/options')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
const bal = async (code, branch = null) => round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31', null, { branch })).body.rows.find(r => r.code === code)?.closing ?? 0));
const today = new Date().toISOString().slice(0, 10);
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 10, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 3,
  penaltyType: 'PERCENT', penaltyRate: 10, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
await call('POST', '/api/lending/products', { name: 'Small loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true });
const product = (await call('GET', '/api/lending/products')).body.items[0];
let n = 0;
const client = async label => {
  const c = (await call('POST', '/api/lending/clients', { fullName: label, phone: `077${200000 + ++n}`, nationalId: `AID-${run}-${n}`, city: 'Harare' })).body.id;
  await call('POST', `/api/lending/clients/${c}/decision`, { status: 'APPROVED' });
  return c;
};
const apply = (clientId, branch, amount, firstDue, t = terms) => call('POST', '/api/lending/applications', { clientId, productId: product.id, amount, currencyCode: 'USD', purpose: 'Test', firstDueDate: firstDue, terms: t }, { branch });
const status = async (id, branch = null) => (await call('GET', `/api/lending/applications/${id}`, null, { branch })).body.application.status;
const view = async (id, branch = null) => (await call('GET', `/api/lending/applications/${id}`, null, { branch })).body;

// ---- limits
check('no limits to begin with', (await call('GET', '/api/lending/limits', null, { branch: null })).body.branches.length === 2);
check('company default: 2,000 a loan, 3 running loans and 2,500 in all for one client', (await call('PUT', '/api/lending/limits', { branchId: 0, maxLoan: 2000, maxClientLoans: 3, maxClientExposure: 2500 })).status === 200);
check('East may lend only 500 to one client, and 1,200 in all', (await call('PUT', '/api/lending/limits', { branchId: east, maxLoan: 500, maxPortfolio: 1200 })).status === 200);
const lim = (await call('GET', '/api/lending/limits', null, { branch: null })).body;
check('limits are listed for each branch with what is lent now', lim.defaults.maxLoan === 2000 && lim.branches.find(b => b.name === 'East').maxLoan === 500 && lim.branches.find(b => b.name === 'East').outstanding === 0, lim);
check('a branch that does not exist is refused', (await call('PUT', '/api/lending/limits', { branchId: 999999999, maxLoan: 1 })).status === 400);

// ---- a loan beyond the branch's limit goes to head office
const tendai = await client('Tendai');
const big = (await apply(tendai, east, 800, '2027-01-10')).body.id;
const refused = await call('POST', `/api/lending/applications/${big}/approve`, {}, { branch: east });
check('East cannot approve 800 itself, and is told to refer it', refused.status === 400 && /above the 500.*Refer it to head office/.test(JSON.stringify(refused.body)), refused.body);
check('so it is referred', (await call('POST', `/api/lending/applications/${big}/refer`, { note: 'Good client' }, { branch: east })).status === 200 && await status(big, east) === 'REFERRED');
check('a loan within the limits cannot be referred', (await call('POST', `/api/lending/applications/${(await apply(tendai, east, 300, '2027-01-10')).body.id}/refer`, {}, { branch: east })).status === 400);
check('East cannot decide a referred loan', (await call('POST', `/api/lending/applications/${big}/approve`, {}, { branch: east })).status === 400);
check('head office sees what is waiting', (await call('GET', '/api/lending/limits', null, { branch: null })).body.waiting === 1);
check('head office approves it from the all-branches view', (await call('POST', `/api/lending/applications/${big}/head-office/approve`, { note: 'Approved by MD' }, { branch: null })).status === 200 && await status(big, east) === 'APPROVED');
check('and East may now pay it out, though it is above its limit', (await call('POST', `/api/lending/applications/${big}/disburse`, { accountId: bank, date: '2026-12-01' }, { branch: east })).status === 200);

// ---- one client, many loans
const second = (await apply(tendai, east, 400, '2027-01-10')).body.id;
const exposure = await call('POST', `/api/lending/applications/${second}/approve`, {}, { branch: east });
check('East is full: 800 lent and 400 more would pass its 1,200', exposure.status === 200, exposure.body);
const third = (await apply(tendai, east, 450, '2027-01-10')).body.id;
const full = await call('POST', `/api/lending/applications/${third}/approve`, {}, { branch: east });
check('a third loan takes East past its book limit', full.status === 400 && /1200/.test(JSON.stringify(full.body)), full.body);
const rudo = await client('Rudo');
const ho1 = (await apply(rudo, ho, 1500, '2027-01-10')).body.id;
await call('POST', `/api/lending/applications/${ho1}/approve`, {}, { branch: ho });
await call('POST', `/api/lending/applications/${ho1}/disburse`, { accountId: bank, date: '2026-12-01' }, { branch: ho });
const ho2 = (await apply(rudo, ho, 1200, '2027-01-10')).body.id;
const over = await call('POST', `/api/lending/applications/${ho2}/approve`, {}, { branch: ho });
check('a client who owes 1,500 may not borrow 1,200 more: 2,500 in all is the most', over.status === 400 && /2700.*2500/.test(JSON.stringify(over.body)), over.body);
const ho3 = (await apply(rudo, ho, 300, '2027-01-10')).body.id;
await call('POST', `/api/lending/applications/${ho3}/approve`, {}, { branch: ho });
await call('PUT', '/api/lending/limits', { branchId: 0, maxLoan: 250, maxClientLoans: 3, maxClientExposure: 2500 });
const late = await call('POST', `/api/lending/applications/${ho3}/disburse`, { accountId: bank, date: '2026-12-01' }, { branch: ho });
check('lowering the limit stops the payout of an approved loan', late.status === 400 && /Refer it to head office to lend it/.test(JSON.stringify(late.body)), late.body);
check('it can still be referred from approved', (await call('POST', `/api/lending/applications/${ho3}/refer`, {}, { branch: ho })).status === 200);
check('and head office may reject it', (await call('POST', `/api/lending/applications/${ho3}/head-office/reject`, { note: 'No' }, { branch: null })).status === 200 && await status(ho3, ho) === 'REJECTED');
await call('PUT', '/api/lending/limits', { branchId: 0, maxLoan: 5000, maxClientLoans: 2, maxClientExposure: 20000 });
const ho4 = (await apply(rudo, ho, 200, '2027-01-10')).body.id;
await call('POST', `/api/lending/applications/${ho4}/approve`, {}, { branch: ho });
await call('POST', `/api/lending/applications/${ho4}/disburse`, { accountId: bank, date: '2026-12-01' }, { branch: ho });
const ho5 = (await apply(rudo, ho, 100, '2027-01-10')).body.id;
check('and most running loans a client may have', (await call('POST', `/api/lending/applications/${ho5}/approve`, {}, { branch: ho })).status === 400);
await call('PUT', '/api/lending/limits', { branchId: 0, maxLoan: null, maxClientLoans: null, maxClientExposure: null });

// ---- rescheduling a loan that is behind
const farai = await client('Farai');
const old = (await apply(farai, ho, 900, '2026-07-01')).body.id;
await call('POST', `/api/lending/applications/${old}/approve`, {}, { branch: ho });
await call('POST', `/api/lending/applications/${old}/disburse`, { accountId: bank, date: '2026-06-01' }, { branch: ho });
const before = await view(old);
check('the loan is behind, with penalties on it', before.position.arrears > 0 && before.position.daysInArrears > 100 && before.position.penalty > 0, before.position);
const sched = { instalments: 6, firstDueDate: inDays(30), interestRate: 5, waivePenalties: true, reason: 'Client lost his job; income back in January' };
check('a loan not behind or disbursed cannot be rescheduled', (await call('POST', `/api/lending/applications/${ho1}/reschedule`, { ...sched, firstDueDate: '2020-01-01' })).status === 400);
const portfolioBefore = await bal('1360');
const done = await call('POST', `/api/lending/applications/${old}/reschedule`, sched);
check('rescheduled: 900 over six instalments, 270 interest carried, penalties waived', done.status === 200 && done.body.instalments === 6 && done.body.principal === 900 && done.body.carriedInterest === 270 && done.body.carriedPenalty === 0 && done.body.waivedPenalty > 0, done.body);
const after = await view(old);
check('it is no longer behind', after.position.arrears === 0 && after.position.daysInArrears === 0, after.position);
check('the schedule has the old instalments, closed, and six new ones', after.schedule.length === 9 && after.schedule.slice(3).every(r => r.principal === 150), after.schedule.map(r => [r.no, r.principal, r.interest]));
check('the first new instalment carries the interest that was due: 45 + 270', after.schedule[3].interest === 315, after.schedule[3]);
check('what is owed in principal has not changed', after.position.principal === 900 && round(after.application.baseOutstanding) === 900);
check('nothing was posted to the ledger: the loans owed are unchanged', await bal('1360') === portfolioBefore, [portfolioBefore, await bal('1360')]);
const again = await call('POST', `/api/lending/applications/${old}/reschedule`, { ...sched, instalments: 4, waivePenalties: false });
check('it can be rescheduled a second time', again.status === 200, again.body);
const thirdTime = await call('POST', `/api/lending/applications/${old}/reschedule`, sched);
check('but a third time is more than the most allowed (2)', thirdTime.status === 400 && /most allowed/.test(JSON.stringify(thirdTime.body)), thirdTime.body);
const u1 = await call('POST', `/api/lending/applications/${old}/undo-reschedule`);
check('the latest reschedule is undone', u1.status === 200, u1.body);
check('and the one before it', (await call('POST', `/api/lending/applications/${old}/undo-reschedule`)).status === 200);
const restored = await view(old);
check('the schedule is as it was, and the loan behind again', restored.schedule.length === 3 && restored.position.arrears > 0 && restored.application.status === 'DISBURSED', restored.schedule.length);
check('nothing left to undo', (await call('POST', `/api/lending/applications/${old}/undo-reschedule`)).status === 400);
// a repayment after a reschedule
await call('POST', `/api/lending/applications/${old}/reschedule`, { ...sched, waivePenalties: false });
const paid = await call('POST', `/api/lending/applications/${old}/repayments`, { accountId: bank, date: today, amount: 100, reference: 'After' });
check('a repayment after the reschedule is taken against the new schedule', paid.status === 200, paid.body);
check('and then it cannot be undone', (await call('POST', `/api/lending/applications/${old}/undo-reschedule`)).status === 400);
// reversing a repayment that predates the reschedule
const gina = await client('Gina');
const mid = (await apply(gina, ho, 600, '2026-12-20')).body.id;
await call('POST', `/api/lending/applications/${mid}/approve`, {}, { branch: ho });
await call('POST', `/api/lending/applications/${mid}/disburse`, { accountId: bank, date: '2026-12-01' }, { branch: ho });
await call('POST', `/api/lending/applications/${mid}/repayments`, { accountId: bank, date: today, amount: 50 });
await call('POST', `/api/lending/applications/${mid}/reschedule`, { instalments: 4, firstDueDate: inDays(20), reason: 'Slow business' });
const rev = await call('POST', `/api/lending/applications/${mid}/reverse-repayment`, { date: today });
check('a repayment from before the reschedule cannot be reversed', rev.status === 400 && /rescheduled/.test(JSON.stringify(rev.body)), rev.body);

// ---- waiving penalties
const hope = await client('Hope');
const pen = (await apply(hope, ho, 600, '2026-09-01')).body.id;
await call('POST', `/api/lending/applications/${pen}/approve`, {}, { branch: ho });
await call('POST', `/api/lending/applications/${pen}/disburse`, { accountId: bank, date: '2026-08-01' }, { branch: ho });
const owing = (await view(pen)).position.penalty;
check('penalties have built up', owing > 0, owing);
const waived = await call('POST', `/api/lending/applications/${pen}/waive-penalties`, { note: 'Goodwill' });
check('they are waived', waived.status === 200 && waived.body.waived === owing, waived.body);
check('and the loan no longer owes any', (await view(pen)).position.penalty === 0);
check('a second waiver has nothing to waive', (await call('POST', `/api/lending/applications/${pen}/waive-penalties`, { note: 'Again' })).status === 400);

// ---- moving a loan to another branch
const before1360ho = await bal('1360', ho), before1360east = await bal('1360', east);
const moved = await call('POST', `/api/lending/applications/${pen}/transfer`, { branchId: east, date: today, note: 'Client has moved to Mutare' }, { branch: null });
check('the loan is moved to East', moved.status === 200, moved.body);
check('East now holds the loan, head office does not', (await view(pen, east)).application.branchId === east && (await call('GET', `/api/lending/applications/${pen}`, null, { branch: ho })).status === 404);
check('the 600 owed moved in the books: head office down, East up', await bal('1360', ho) === before1360ho - 600 && await bal('1360', east) === before1360east + 600, [await bal('1360', ho), await bal('1360', east)]);
check('and the clearing account nets to nothing across the company', await bal('1900') === 0, await bal('1900'));
check('a loan cannot be moved to where it already is', (await call('POST', `/api/lending/applications/${pen}/transfer`, { branchId: east, date: today }, { branch: null })).status === 400);
check('a repayment is now taken in East', (await call('POST', `/api/lending/applications/${pen}/repayments`, { accountId: bank, date: today, amount: 10 }, { branch: east })).status === 200);
check('and not any longer in head office', (await call('POST', `/api/lending/applications/${pen}/repayments`, { accountId: bank, date: today, amount: 10 }, { branch: ho })).status === 404);
const rep = await call('POST', `/api/lending/applications/${pen}/reverse-repayment`, { date: today }, { branch: east });
check('a repayment after the move can be reversed', rep.status === 200, rep.body);

// ---- groups
const grp = await call('POST', '/api/lending/groups', { name: 'Mbare Women', meetingDay: 'TUESDAY', notes: 'Weekly at the market' });
check('a group is created in the branch', grp.status === 200, grp.body);
const g = grp.body.id;
check('another group of the same name is refused', (await call('POST', '/api/lending/groups', { name: 'Mbare Women' })).status === 400);
check('clients join it', (await call('POST', `/api/lending/groups/${g}/members`, { clientId: farai, role: 'CHAIR' })).status === 200 && (await call('POST', `/api/lending/groups/${g}/members`, { clientId: gina })).status === 200);
const pending = (await call('POST', '/api/lending/clients', { fullName: 'New Person', phone: '0771999999', nationalId: `AID-${run}-new` })).body.id;
check('a client not yet approved cannot join', (await call('POST', `/api/lending/groups/${g}/members`, { clientId: pending })).status === 400);
check('nor can the same client join twice', (await call('POST', `/api/lending/groups/${g}/members`, { clientId: farai })).status === 400);
check("a loan goes into the borrower's group", (await call('PUT', `/api/lending/applications/${old}/group`, { groupId: g })).status === 200 && (await call('PUT', `/api/lending/applications/${mid}/group`, { groupId: g })).status === 200);
check("but not into a group the borrower is not in", (await call('PUT', `/api/lending/applications/${ho1}/group`, { groupId: g })).status === 400);
const detail = (await call('GET', `/api/lending/groups/${g}`)).body;
check('the group shows its members, who owes what, and its loans', detail.members.length === 2 && detail.loans.length === 2 && detail.members.find(m => m.name === 'Farai').owed > 0 && detail.members.find(m => m.name === 'Farai').role === 'CHAIR', detail);
const list = (await call('GET', '/api/lending/groups')).body;
check('and in the list with its book', list.length === 1 && list[0].members === 2 && list[0].loans === 2 && list[0].principal > 0, list);
await call('POST', '/api/lending/risk/refresh', {});
const risk = (await call('GET', '/api/lending/risk/summary', null, { branch: null })).body;
check('the risk report has a line for the group', risk.byGroup.some(x => x.name === 'Mbare Women' && x.loans === 2), risk.byGroup);
check('a member with a running loan cannot be removed', (await call('DELETE', `/api/lending/groups/${g}/members/${farai}`)).status === 400);
check('a group with loans cannot be deleted', (await call('DELETE', `/api/lending/groups/${g}`)).status === 400);
const empty = (await call('POST', '/api/lending/groups', { name: 'Empty' })).body.id;
check('an empty one can', (await call('DELETE', `/api/lending/groups/${empty}`)).status === 200);

// ---- who may
const menus = (await call('GET', '/api/menu-catalogue')).body.flatMap(x => x.modules.map(m => m.id));
const role = (await call('POST', '/api/roles', { name: 'Loan clerk', menus, permissions: ['LON.APPLICATION.VIEW', 'LON.APPLICATION.CREATE', 'LON.LIMIT.VIEW', 'LON.GROUP.VIEW'] })).body.id;
const user = (await call('POST', '/api/users', { email: `clerk-${run}@example.test`, fullName: 'Clerk', password, active: true })).body.id;
await call('POST', '/api/access', { userId: user, branchId: null, roleId: role });
const ct = (await call('POST', '/api/public/login', { identifier: `clerk-${run}@example.test`, password })).body.accessToken;
check('a clerk can see the limits', (await call('GET', '/api/lending/limits', null, { token: ct, branch: null })).status === 200);
check('but not change them', (await call('PUT', '/api/lending/limits', { branchId: 0, maxLoan: 1 }, { token: ct })).status === 403);
check('nor decide for head office', (await call('POST', `/api/lending/applications/${big}/head-office/approve`, {}, { token: ct, branch: null })).status === 403);
check('nor reschedule', (await call('POST', `/api/lending/applications/${old}/reschedule`, sched, { token: ct })).status === 403);
check('nor move a loan', (await call('POST', `/api/lending/applications/${old}/transfer`, { branchId: east, date: today }, { token: ct, branch: null })).status === 403);
check('nor start a group', (await call('POST', '/api/lending/groups', { name: 'Sneaky' }, { token: ct })).status === 403);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
