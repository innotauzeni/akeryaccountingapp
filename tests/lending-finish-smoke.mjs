// Restructured loans keep a higher grade, partial write-off, top-up, credit insurance and group guarantee. node tests/lending-finish-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, ho;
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
const email = `fin-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Fin ${run}`, companyName: 'Lender', baseCurrency: 'USD', fullName: 'Manager', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; ho = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const bank = (await call('GET', '/api/lending/options')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
const bal = async code => round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31', null, { branch: null })).body.rows.find(r => r.code === code)?.closing ?? 0));
const today = new Date().toISOString().slice(0, 10);
const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 0, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 3,
  penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
await call('POST', '/api/lending/products', { name: 'Plain', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true });
await call('POST', '/api/lending/products', { name: 'Insured', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true, insurancePercent: 2 });
const products = (await call('GET', '/api/lending/products')).body.items;
const plain = products.find(p => p.name === 'Plain').id, insured = products.find(p => p.name === 'Insured').id;
check('the insured product keeps its percentage', products.find(p => p.name === 'Insured').insurancePercent === 2, products);
let n = 0;
const client = async label => {
  const c = (await call('POST', '/api/lending/clients', { fullName: label, phone: `077${300000 + ++n}`, nationalId: `FID-${run}-${n}`, city: 'Harare' })).body.id;
  await call('POST', `/api/lending/clients/${c}/decision`, { status: 'APPROVED' });
  return c;
};
const apply = (c, amount, firstDue, product = plain) => call('POST', '/api/lending/applications', { clientId: c, productId: product, amount, currencyCode: 'USD', purpose: 'Test', firstDueDate: firstDue, terms }).then(r => r.body.id);
async function lend(label, amount, disburse, firstDue, product = plain, c) {
  const cid = c ?? await client(label);
  const id = await apply(cid, amount, firstDue, product);
  await call('POST', `/api/lending/applications/${id}/approve`, {});
  const d = await call('POST', `/api/lending/applications/${id}/disburse`, { accountId: bank, date: disburse });
  if (d.status !== 200) console.log('disburse', label, d.status, JSON.stringify(d.body));
  return { id, cid, number: (await call('GET', `/api/lending/applications/${id}`)).body.application.number };
}
const view = async id => (await call('GET', `/api/lending/applications/${id}`)).body;

// ---- a restructured loan keeps a higher grade
const old = await lend('Old Arrears', 900, '2026-06-01', '2026-07-01');
await call('POST', '/api/lending/risk/refresh', {});
check('before: more than 90 days late, so the top group', (await call('GET', '/api/lending/risk/loans')).body.items.find(i => i.number === old.number).bucket === '90+');
check('rescheduled', (await call('POST', `/api/lending/applications/${old.id}/reschedule`, { instalments: 6, firstDueDate: inDays(30), reason: 'Lost income', waivePenalties: true })).status === 200);
check('the loan itself is no longer behind', (await view(old.id)).position.arrears === 0);
await call('POST', '/api/lending/risk/refresh', {});
const kept = (await call('GET', '/api/lending/risk/loans')).body.items.find(i => i.number === old.number);
check('but the report grades it 31 to 60 days for the next 90 days, marked as restructured', kept && kept.bucket === '31-60' && kept.days === 31 && kept.restructured === true, kept);
const prov = (await call('GET', '/api/lending/risk/provision', null, { branch: null })).body;
check('and 25% is set aside against it: 225', prov.branches[0].required === 225, prov.branches);
check('the policy can be switched off', (await call('PUT', '/api/lending/limits', { branchId: 0, restructureFloorDays: 0 })).status === 200);
await call('POST', '/api/lending/risk/refresh', {});
check('then it is graded as it really is', !(await call('GET', '/api/lending/risk/loans')).body.items.some(i => i.number === old.number));
await call('PUT', '/api/lending/limits', { branchId: 0, restructureFloorDays: 31, restructureProbationDays: 0 });
await call('POST', '/api/lending/risk/refresh', {});
check('and a probation of nil days has the same effect', !(await call('GET', '/api/lending/risk/loans')).body.items.some(i => i.number === old.number));
await call('PUT', '/api/lending/limits', { branchId: 0 });

// ---- part of a loan written off
const part = await lend('Part Arrears', 900, '2026-06-01', '2026-07-01');
const portfolio = await bal('1360');
check('only a loan that is behind can be written off in part', (await call('POST', `/api/lending/applications/${old.id}/write-off`, { date: today, amount: 100 })).status === 400);
check('more than is owed is refused', (await call('POST', `/api/lending/applications/${part.id}/write-off`, { date: today, amount: 1000 })).status === 400);
check('300 of the 900 is written off', (await call('POST', `/api/lending/applications/${part.id}/write-off`, { date: today, amount: 300, note: 'Client can pay only part' })).status === 200);
const rest = await view(part.id);
check('the loan carries on with 600 owed, still running', rest.application.status === 'DISBURSED' && rest.position.principal === 600 && rest.application.baseOutstanding === 600, [rest.application.status, rest.position]);
check('the books lost 300 of loans owed', await bal('1360') === portfolio - 300, [portfolio, await bal('1360')]);
check('and 300 went to loan loss expense, there being no allowance', await bal('6850') === 300, await bal('6850'));
check('the rest of it can be written off whole', (await call('POST', `/api/lending/applications/${part.id}/write-off`, { date: today })).status === 200 && (await view(part.id)).application.status === 'WRITTEN_OFF');
check('with the full 900 gone', await bal('1360') === portfolio - 900 && await bal('6850') === 900, [await bal('1360'), await bal('6850')]);

// ---- topping up
const tom = await client('Tom');
const a = await lend('x', 500, '2026-12-01', '2027-01-15', plain, tom);
const b = await apply(tom, 800, '2027-01-20');
await call('POST', `/api/lending/applications/${b}/approve`, {});
const options = (await call('GET', `/api/lending/applications/${b}/refinanceable`)).body;
check('the new loan could settle the running one, which is owed 500', options.length === 1 && options[0].number === a.number && options[0].settlement === 500, options);
const cash = await bal('1110'), owed = await bal('1360');
const top = await call('POST', `/api/lending/applications/${b}/top-up`, { oldId: a.id, accountId: bank, date: today });
check('topped up: 800 lent, 500 settled, 300 paid to the client', top.status === 200 && top.body.settled === 500 && top.body.paidToClient === 300, top.body);
check('the earlier loan is closed and the new one running', (await view(a.id)).application.status === 'CLOSED' && (await view(b)).application.status === 'DISBURSED');
check('money out 300 in all, loans owed up 300', await bal('1110') === cash - 300 && await bal('1360') === owed + 300, [cash, await bal('1110'), owed, await bal('1360')]);
const sue = await client('Sue');
const c1 = await lend('y', 500, '2026-12-01', '2027-01-15', plain, sue);
const d1 = await apply(sue, 400, '2027-01-20');
await call('POST', `/api/lending/applications/${d1}/approve`, {});
const small = await call('POST', `/api/lending/applications/${d1}/top-up`, { oldId: c1.id, accountId: bank, date: today });
check('a new loan too small to settle the old one is refused', small.status === 400 && /does not cover/.test(JSON.stringify(small.body)), small.body);
check('and nothing was done', (await view(c1.id)).application.status === 'DISBURSED' && (await view(d1)).application.status === 'APPROVED');
const other = await apply(await client('Other'), 600, '2027-01-20');
await call('POST', `/api/lending/applications/${other}/approve`, {});
check("one client's loan cannot settle another's", (await call('POST', `/api/lending/applications/${other}/top-up`, { oldId: c1.id, accountId: bank, date: today })).status === 400);

// ---- credit insurance
const ivy = await client('Ivy');
const cashBefore = await bal('1110');
const ins = await lend('z', 1000, today, inDays(40), insured, ivy);
check('2% premium kept from the money paid out: 980 left the bank', await bal('1110') === cashBefore - 980, [cashBefore, await bal('1110')]);
check('and held for the insurer', await bal('2260') === -20, await bal('2260'));
const sum = (await call('GET', '/api/lending/insurance')).body;
check('the insurance screen shows 20 collected and held', sum.collected === 20 && sum.held === 20, sum);
check('premiums are sent to the insurer', (await call('POST', '/api/lending/insurance/remit', { accountId: bank, date: today, amount: 15, reference: 'Dec' })).status === 200 && (await call('GET', '/api/lending/insurance')).body.held === 5);
check('more than is held is refused', (await call('POST', '/api/lending/insurance/remit', { accountId: bank, date: today, amount: 100 })).status === 400);
check('an uninsured loan cannot be claimed on', (await call('POST', `/api/lending/applications/${c1.id}/insurance-claim`, { date: today })).status === 400);
const before = { owed: await bal('1360'), claims: await bal('1370') };
check('the insured loan is claimed on', (await call('POST', `/api/lending/applications/${ins.id}/insurance-claim`, { date: today, note: 'Borrower deceased' })).status === 200);
check('the 1,000 moves from loans owed to claims on the insurer', await bal('1360') === before.owed - 1000 && await bal('1370') === before.claims + 1000, [await bal('1360'), await bal('1370')]);
check('and the loan is marked claimed', (await view(ins.id)).application.status === 'CLAIMED');
const claims = (await call('GET', '/api/lending/insurance')).body.claims;
check('the claim is listed', claims.length === 1 && claims[0].amount === 1000 && claims[0].status === 'CLAIMED', claims);
const expense = await bal('6850'), cash2 = await bal('1110');
check('the insurer pays 800 of the 1,000', (await call('POST', `/api/lending/insurance/claims/${claims[0].id}/paid`, { accountId: bank, date: today, amount: 800 })).status === 200);
check('800 arrives, the 200 not paid is a loss', await bal('1110') === cash2 + 800 && await bal('6850') === expense + 200 && await bal('1370') === before.claims, [await bal('1110'), await bal('6850'), await bal('1370')]);
check('the loan is closed', (await view(ins.id)).application.status === 'CLOSED');
check('a claim is settled once', (await call('POST', `/api/lending/insurance/claims/${claims[0].id}/paid`, { accountId: bank, date: today })).status === 400);

// ---- group guarantee
const farai = await client('Farai'), gina = await client('Gina'), hal = await client('Hal');
const late = await lend('f', 900, '2026-06-01', '2026-07-01', plain, farai);
const group = (await call('POST', '/api/lending/groups', { name: 'Market Women' })).body.id;
await call('POST', `/api/lending/groups/${group}/members`, { clientId: farai });
await call('POST', `/api/lending/groups/${group}/members`, { clientId: gina });
await call('PUT', `/api/lending/applications/${late.id}/group`, { groupId: group });
await call('POST', '/api/lending/risk/refresh', {});
const g1 = await apply(gina, 300, inDays(40));
check('with no group rule a member of a group with a late loan can borrow', (await call('POST', `/api/lending/applications/${g1}/approve`, {})).status === 200);
const g2 = await apply(gina, 200, inDays(40));
check('the group rule: no borrowing while a member is more than 30 days late', (await call('PUT', '/api/lending/limits', { branchId: 0, groupBlockDays: 30 })).status === 200);
const blocked = await call('POST', `/api/lending/applications/${g2}/approve`, {});
check('Gina is refused, and told which group', blocked.status === 400 && /Market Women.*30 days/.test(JSON.stringify(blocked.body)), blocked.body);
check('a client outside the group is not affected', (await call('POST', `/api/lending/applications/${await apply(hal, 200, inDays(40))}/approve`, {})).status === 200);
await call('PUT', '/api/lending/limits', { branchId: 0 });
check('with the rule off, Gina can borrow', (await call('POST', `/api/lending/applications/${g2}/approve`, {})).status === 200);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
