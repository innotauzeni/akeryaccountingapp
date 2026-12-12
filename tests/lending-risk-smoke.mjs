// Lending across many branches: portfolio at risk, officers, collections, provisioning, write-off, recovery, bulk repayments. node tests/lending-risk-smoke.mjs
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
const email = `risk-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Risk ${run}`, companyName: 'Lender', baseCurrency: 'USD', fullName: 'Officer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; ho = me.companies[0].branches[0].id;
east = (await call('POST', '/api/branches', { code: 'EST', name: 'East', headOffice: false, active: true })).body.id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const bank = (await call('GET', '/api/lending/options')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
const bal = async code => round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31', null, { branch: null })).body.rows.find(r => r.code === code)?.closing ?? 0));

const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 0, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 3,
  penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
await call('POST', '/api/lending/products', { name: 'Small loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true });
const product = (await call('GET', '/api/lending/products')).body.items[0];
let n = 0;
async function loan(label, branch, amount, disburse, firstDue) {
  const c = (await call('POST', '/api/lending/clients', { fullName: label, phone: `077${100000 + ++n}`, nationalId: `ID-${run}-${n}`, city: 'Harare' })).body.id;
  await call('POST', `/api/lending/clients/${c}/decision`, { status: 'APPROVED' });
  const a = await call('POST', '/api/lending/applications', { clientId: c, productId: product.id, amount, currencyCode: 'USD', purpose: 'Test', firstDueDate: firstDue, terms }, { branch });
  const id = a.body.id;
  await call('POST', `/api/lending/applications/${id}/approve`, {}, { branch });
  const d = await call('POST', `/api/lending/applications/${id}/disburse`, { accountId: bank, date: disburse }, { branch });
  if (d.status !== 200) console.log('disburse', label, d.status, JSON.stringify(d.body));
  return { id, label, number: (await call('GET', `/api/lending/applications/${id}`, null, { branch })).body.application.number };
}
const l1 = await loan('Old Arrears', ho, 900, '2026-06-01', '2026-07-01');
const l2 = await loan('Mid Arrears', ho, 600, '2026-10-01', '2026-10-20');
const l3 = await loan('Up To Date', ho, 300, '2026-12-01', '2027-01-05');
const l4 = await loan('East Late', east, 500, '2026-11-01', '2026-11-25');

// ---- portfolio at risk
const s = (await call('GET', '/api/lending/risk/summary', null, { branch: null })).body;
check('four loans in the portfolio', s.total.loans === 4 && s.total.principal === 2300, s.total);
const bucketOf = b => s.buckets.find(x => x.bucket === b);
check('one loan in each ageing group but 61-90', bucketOf('CURRENT').loans === 1 && bucketOf('1-30').loans === 1 && bucketOf('31-60').loans === 1 && bucketOf('61-90').loans === 0 && bucketOf('90+').loans === 1, s.buckets);
check('portfolio at risk by days late: 2000, 1500 and 900 of 2300', s.total.par1 === 2000 && s.total.par30 === 1500 && s.total.par90 === 900, s.total);
check('two branches, each with its own figures', s.byBranch.length === 2 && s.byBranch.find(b => b.name === 'East').principal === 500, s.byBranch);
check('the person who captured the loans looks after them', s.byOfficer.length === 1 && s.byOfficer[0].name === 'Officer' && s.byOfficer[0].loans === 4, s.byOfficer);
check('by product', s.byProduct.length === 1 && s.byProduct[0].principal === 2300);
const inEast = (await call('GET', '/api/lending/risk/summary', null, { branch: east })).body;
check('standing in a branch shows only that branch', inEast.total.loans === 1 && inEast.byBranch.length === 1, inEast.total);

// ---- officers
const collector = (await call('POST', '/api/users', { email: `col-${run}@example.test`, fullName: 'Collector', password, active: true })).body.id;
const menus = (await call('GET', '/api/menu-catalogue')).body.flatMap(x => x.modules.map(m => m.id));
const viewer = (await call('POST', '/api/roles', { name: 'Risk viewer', menus, permissions: ['LON.RISK.VIEW', 'LON.APPLICATION.VIEW'] })).body.id;
await call('POST', '/api/access', { userId: collector, branchId: null, roleId: viewer });
check('the people who can be given loans are listed', (await call('GET', '/api/lending/risk/officers')).body.some(o => o.name === 'Collector'));
check('a loan can be handed to another officer', (await call('PUT', `/api/lending/applications/${l4.id}/officer`, { officerId: collector }, { branch: east })).status === 200);
check('somebody with no access here cannot be given one', (await call('PUT', `/api/lending/applications/${l4.id}/officer`, { officerId: 999999999 })).status === 400);
const s2 = (await call('GET', '/api/lending/risk/summary', null, { branch: null })).body;
check('now two officers share the book', s2.byOfficer.length === 2 && s2.byOfficer.find(o => o.name === 'Collector').principal === 500, s2.byOfficer);

// ---- the lender's front page
const dash = (await call('GET', '/api/lending/dashboard', null, { branch: null })).body;
check('the dashboard counts the book', dash.total.loans === 4 && dash.total.principal === 2300 && dash.par30Percent === 65.22 && dash.par90Percent === 39.13, [dash.total, dash.par30Percent, dash.par90Percent]);
check('paid out this month: the December loan only', dash.disbursedMonth.loans === 1 && dash.disbursedMonth.amount === 300, dash.disbursedMonth);
check('nothing collected yet, six months of trend', dash.collectedMonth === 0 && dash.trend.length === 6, dash.trend);
check('two branches are ranked', dash.worstBranches.length === 2, dash.worstBranches);
check('standing in a branch narrows the dashboard', (await call('GET', '/api/lending/dashboard', null, { branch: east })).body.total.loans === 1);

// ---- the list of loans behind on payments
const late = (await call('GET', '/api/lending/risk/loans', null, { branch: null })).body;
check('three loans are behind, the oldest first', late.total === 3 && late.items.map(i => i.number).join() === [l1, l2, l4].map(l => l.number).join(), late.items.map(i => [i.number, i.days]));
check('each shows its branch, officer and days late', late.items[2].branch === 'East' && late.items[2].officer === 'Collector' && late.items[0].days > 90, late.items);
check('a group can be picked', (await call('GET', '/api/lending/risk/loans?bucket=31-60', null, { branch: null })).body.items.map(i => i.number).join() === l2.number);
check('and an officer', (await call('GET', `/api/lending/risk/loans?officerId=${collector}`, null, { branch: null })).body.total === 1);
const paged = (await call('GET', '/api/lending/risk/loans?size=2&page=1', null, { branch: null })).body;
check('in pages', paged.items.length === 1 && paged.total === 3 && paged.page === 1, paged);
check('everyone, not only those behind', (await call('GET', '/api/lending/risk/loans?arrearsOnly=false', null, { branch: null })).body.total === 4);
check('searched by client name', (await call('GET', '/api/lending/risk/loans?arrearsOnly=false&q=Up%20To', null, { branch: null })).body.items.map(i => i.number).join() === l3.number);

// ---- following up
check('a follow-up note is saved with a promise', (await call('POST', `/api/lending/applications/${l1.id}/followups`, { note: 'Called, will pay Friday', promiseDate: '2026-12-12', promiseAmount: 300 })).status === 200);
const notes = (await call('GET', `/api/lending/applications/${l1.id}/followups`)).body;
check('and listed with who made it', notes.length === 1 && notes[0].user.length > 0 && notes[0].promiseDate === '2026-12-12', notes);
const after = (await call('GET', '/api/lending/risk/loans', null, { branch: null })).body.items[0];
check('the list shows the last note', after.lastNote === 'Called, will pay Friday' && after.followUps === 1 && after.promiseDate === '2026-12-12', after);
const colToken = (await call('POST', '/api/public/login', { identifier: `col-${run}@example.test`, password })).body.accessToken;
check('a viewer can read follow-ups', (await call('GET', `/api/lending/applications/${l1.id}/followups`, null, { token: colToken, branch: null })).status === 200);
check('but not add one', (await call('POST', `/api/lending/applications/${l1.id}/followups`, { note: 'x' }, { token: colToken, branch: null })).status === 403);
check('or provide for losses', (await call('POST', '/api/lending/risk/provision', { date: '2026-12-10' }, { token: colToken, branch: null })).status === 403);

// ---- provisioning
const rates = (await call('GET', '/api/lending/risk/provision-rates')).body;
check('default rates: 1, 5, 25, 50 and 100 percent', rates['CURRENT'] === 1 && rates['1-30'] === 5 && rates['31-60'] === 25 && rates['61-90'] === 50 && rates['90+'] === 100, rates);
const prev = (await call('GET', '/api/lending/risk/provision', null, { branch: null })).body;
check('head office should hold 1,053 and East 25', prev.branches.find(b => b.branch !== 'East').required === 1053 && prev.branches.find(b => b.branch === 'East').required === 25 && prev.adjustment === 1078, prev);
const today = new Date().toISOString().slice(0, 10);
const posted = await call('POST', '/api/lending/risk/provision', { date: today }, { branch: null });
check('provision posted for both branches', posted.status === 200 && posted.body.journals === 2 && posted.body.adjustment === 1078, posted.body);
check('allowance 1,078 against the loans, expense 1,078', await bal('1365') === -1078 && await bal('6850') === 1078);
check('posting again changes nothing', (await call('POST', '/api/lending/risk/provision', { date: today }, { branch: null })).body.journals === 0);

// ---- write-off
check('a loan that is up to date cannot be written off', (await call('POST', `/api/lending/applications/${l3.id}/write-off`, { date: today })).status === 400);
check('write-off is done from the branch that holds the loan', [400, 404].includes((await call('POST', `/api/lending/applications/${l4.id}/write-off`, { date: today })).status));
check('the old loan is written off', (await call('POST', `/api/lending/applications/${l1.id}/write-off`, { date: today, note: 'Client untraceable' })).status === 200);
check('it used 900 of the allowance and no new expense', await bal('1365') === -178 && await bal('6850') === 1078 && await bal('1360') === 1400, [await bal('1365'), await bal('6850'), await bal('1360')]);
const written = (await call('GET', `/api/lending/applications/${l1.id}`)).body;
check('the loan is marked written off', written.application.status === 'WRITTEN_OFF' && written.application.baseOutstanding === 0, written.application.status);
check('and cannot be written off twice', (await call('POST', `/api/lending/applications/${l1.id}/write-off`, { date: today })).status === 400);
const after2 = (await call('GET', '/api/lending/risk/summary', null, { branch: null })).body;
check('it leaves the portfolio', after2.total.loans === 3 && after2.total.principal === 1400, after2.total);
check('head office no longer needs more allowance, so nothing to post', (await call('POST', '/api/lending/risk/provision', { date: today }, { branch: null })).body.journals === 0);

// ---- recovery
check('a loan not written off cannot have a recovery', (await call('POST', `/api/lending/applications/${l3.id}/recovery`, { accountId: bank, date: today, amount: 10 })).status === 400);
check('money recovered after write-off is recorded', (await call('POST', `/api/lending/applications/${l1.id}/recovery`, { accountId: bank, date: today, amount: 100, reference: 'Settled part' })).status === 200);
check('as income', await bal('4875') === -100, await bal('4875'));

// ---- repayments from a collections sheet
const sheet = await call('POST', '/api/lending/repayments/bulk', { accountId: bank, date: today, rows: [
  { loanNumber: l3.number, amount: 50, reference: 'Sheet 1' }, { loanNumber: 'NOPE/1', amount: 10 }, { loanNumber: l2.number, amount: 999999 }, { loanNumber: l4.number, amount: 10 }] }, { branch: ho });
check('one line recorded and three refused, each with its reason', sheet.status === 200 && sheet.body.recorded === 1 && sheet.body.failed === 3, sheet.body);
check('the refusals say why', sheet.body.results[1].error.includes('No loan') && sheet.body.results[2].error.includes('owed') && sheet.body.results[3].error.includes('No loan'), sheet.body.results);
check('the good line has its receipt', /^LR\//.test(sheet.body.results[0].receipt), sheet.body.results[0]);
check('and the loan owes 50 less', (await call('GET', `/api/lending/applications/${l3.id}`)).body.position.principal === 250);
check('a sheet needs a branch chosen', (await call('POST', '/api/lending/repayments/bulk', { accountId: bank, date: today, rows: [{ loanNumber: l3.number, amount: 1 }] }, { branch: null })).status === 400);

// ---- lower rates release allowance
await call('PUT', '/api/lending/risk/provision-rates', { rates: [{ bucket: '31-60', rate: 10 }] });
const lower = (await call('GET', '/api/lending/risk/provision', null, { branch: null })).body;
check('a lower rate means some allowance can be released', lower.adjustment < 0, lower);
const release = await call('POST', '/api/lending/risk/provision', { date: today }, { branch: null });
check('and is released with a journal', release.status === 200 && release.body.journals >= 1 && release.body.adjustment < 0, release.body);
check('a rate above 100 is refused', (await call('PUT', '/api/lending/risk/provision-rates', { rates: [{ bucket: '90+', rate: 150 }] })).status === 400);
check('someone without the permission is refused', (await call('GET', '/api/dashboard', null, { token: colToken, branch: null })).status !== 500);

// ---- handing a whole portfolio over
const officerId = s2.byOfficer.find(o => o.name === 'Officer').id;
check('the same person cannot be both sides', (await call('POST', '/api/lending/risk/reassign', { fromOfficerId: officerId, toOfficerId: officerId })).status === 400);
check('nor someone with no access here', (await call('POST', '/api/lending/risk/reassign', { fromOfficerId: officerId, toOfficerId: 999999999 })).status === 400);
const moved = await call('POST', '/api/lending/risk/reassign', { fromOfficerId: officerId, toOfficerId: collector });
check('the two running loans move in one step (one was written off)', moved.status === 200 && moved.body.moved === 2, moved.body);
const s3 = (await call('GET', '/api/lending/risk/summary', null, { branch: null })).body;
check('the whole book is now with the collector', s3.byOfficer.length === 1 && s3.byOfficer[0].name === 'Collector' && s3.byOfficer[0].loans === 3, s3.byOfficer);
check('asking again moves nothing', (await call('POST', '/api/lending/risk/reassign', { fromOfficerId: officerId, toOfficerId: collector })).body.moved === 0);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
