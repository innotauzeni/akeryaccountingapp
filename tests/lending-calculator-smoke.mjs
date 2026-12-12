// The loan calculator and the reschedule preview: every formula shown, flat against reducing balance, and the preview agreeing with what a reschedule really does.
// node tests/lending-calculator-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, ho;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const call = async (method, path, body, who = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (who.token ?? token) headers.Authorization = `Bearer ${who.token ?? token}`;
  if (who.company ?? company) headers['X-Company-Id'] = who.company ?? company;
  if (who.branch ?? ho) headers['X-Branch-Id'] = who.branch ?? ho;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
};
const email = `calc-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Calc ${run}`, companyName: 'Lender', baseCurrency: 'USD', fullName: 'Officer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; ho = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });

const base = { amount: 1000, method: 'REDUCING', interestRate: 5, rateFrequency: 'PER_MONTH', repaymentFrequency: 'MONTHLY', instalments: 6, firstDueDate: '2027-01-04' };
const calc = body => call('POST', '/api/lending/calculator', { ...base, ...body });

// ---- reducing balance
const red = (await calc({})).body;
check('reducing: 1000 at 5% a month over 6 months is 197.02 a month', red.firstInstalment === 197.02 && red.schedule.length === 6, [red.firstInstalment, red.schedule?.length]);
check('the first instalment is 50.00 interest and 147.02 principal', red.schedule[0].interest === 50 && red.schedule[0].principal === 147.02 && red.schedule[0].balance === 852.98, red.schedule[0]);
check('interest falls as the balance falls, and the last instalment clears it', red.schedule[1].interest < red.schedule[0].interest && red.schedule[5].balance === 0, red.schedule);
check('total interest is about 182.12', Math.abs(red.totalInterest - 182.12) < 0.1 && Math.round(red.totalRepayable * 100) === Math.round((1000 + red.totalInterest) * 100), [red.totalInterest, red.totalRepayable]);
check('the true cost for a year equals the quoted rate: 5% a month is 60% nominal', Math.abs(red.effective.perRepayment - 5) < 0.01 && red.effective.nominalYear === 60 && Math.abs(red.effective.effectiveYear - 79.59) < 0.05, red.effective);
check('the first date is kept when it is a working day', red.schedule[0].due === '2027-01-04', red.schedule[0]);
const step = (r, start) => r.workings.find(s => s.title.startsWith(start));
check('the formulas are shown with the loan\'s numbers', step(red, '1.').working.includes('5% a month × 12 = 60% a year') && step(red, '2.').result === '12' && step(red, '3.').result.startsWith('5%'), red.workings.slice(0, 3));
check('the instalment formula is shown and its result is the real instalment', /\(1 \+ i\)\^n/.test(step(red, '4.').formula) && step(red, '4.').result === '197.02', step(red, '4.'));
check('the first row\'s working matches the schedule', step(red, '5.').working.includes('1000.00 × 0.05 = 50.00') && step(red, '6.').working.includes('197.02 − 50.00 = 147.02'), [step(red, '5.'), step(red, '6.')]);

// ---- flat
const flat = (await calc({ method: 'FLAT' })).body;
check('flat: interest is 1000 × 5% × 6 = 300, shared evenly', flat.totalInterest === 300 && flat.schedule.every(r => r.interest === 50), flat.schedule);
check('flat: principal is 166.66 each, the last takes the rounding: 166.70', flat.schedule[0].principal === 166.66 && flat.schedule[5].principal === 166.7 && flat.firstInstalment === 216.66, flat.schedule);
check('flat: the formulas shown are the flat ones', step(flat, '4.').formula.includes('loan × i × number of instalments') && step(flat, '4.').result === '300.00', step(flat, '4.'));
check('the same quoted rate costs far more flat than reducing: true cost over 100% a year', flat.effective.effectiveYear > 100 && flat.effective.effectiveYear > red.effective.effectiveYear + 20, [flat.effective, red.effective]);
const cmp = Object.fromEntries(red.comparison.map(c => [c.method, c]));
check('the comparison holds both methods, whichever is chosen', cmp.FLAT.totalInterest === 300 && Math.abs(cmp.REDUCING.totalInterest - 182.12) < 0.1 && flat.comparison.length === 2, red.comparison);

// ---- fees, insurance, zero interest, other frequencies
const fee = (await calc({ feeType: 'PERCENT', feeValue: 2, insurancePercent: 1 })).body;
check('a 2% fee and 1% insurance are taken from the payout', fee.fee === 20 && fee.insurance === 10 && fee.netPayout === 970 && fee.costOfCredit === fee.totalInterest + 30, fee);
check('so the true cost is more than the quoted rate', fee.effective.perRepayment > 5.5 && step(fee, '8.')?.title.includes('paid out') || fee.workings.some(s => s.title.includes('Processing fee')), fee.effective);
const zero = (await calc({ interestRate: 0 })).body;
check('with no interest it is the loan split evenly', zero.totalInterest === 0 && zero.schedule[0].payment === 166.66 && zero.workings.some(s => s.title.includes('No interest')), zero.schedule[0]);
const weekly = (await calc({ repaymentFrequency: 'WEEKLY', rateFrequency: 'PER_ANNUM', interestRate: 52, instalments: 10 })).body;
check('weekly: 52% a year is 1% a week', step(weekly, '3.').result.startsWith('1%') && weekly.schedule[1].due === '2027-01-11', [step(weekly, '3.'), weekly.schedule[1].due]);
const rulesBody = (await calc({ penaltyType: 'PERCENT', penaltyRate: 2, penaltyFrequency: 'WEEKLY', graceDays: 3 })).body; const rulesText = rulesBody.rules[0].formula;
check('the rules mention the penalty', (await calc({ penaltyType: 'PERCENT', penaltyRate: 2, penaltyFrequency: 'WEEKLY', graceDays: 3 })).body.rules[0].working.includes('2%') && rulesText.includes('each week late'));

// ---- refused
check('an unknown method is refused', (await calc({ method: 'BALLOON' })).status === 400);
check('a fee as big as the loan is refused', (await calc({ feeType: 'FIXED', feeValue: 1000 })).status === 400);
check('a negative amount is refused', (await calc({ amount: -5 })).status === 400);
const menus = (await call('GET', '/api/menu-catalogue')).body.flatMap(x => x.modules.map(m => m.id));
const noCalc = (await call('POST', '/api/roles', { name: 'Only applications', menus, permissions: ['LON.APPLICATION.VIEW'] })).body.id;
const u = (await call('POST', '/api/users', { email: `nc-${run}@example.test`, fullName: 'No Calc', password, active: true })).body.id;
await call('POST', '/api/access', { userId: u, branchId: null, roleId: noCalc });
const nt = (await call('POST', '/api/public/login', { identifier: `nc-${run}@example.test`, password })).body.accessToken;
check('somebody without the calculator permission cannot use it', (await call('POST', '/api/lending/calculator', base, { token: nt })).status === 403);

// ---- the reschedule preview against a real reschedule
const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 5, rateFrequency: 'PER_MONTH', method: 'REDUCING', repaymentFrequency: 'MONTHLY', instalments: 3, penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
await call('POST', '/api/lending/products', { name: 'Reducing', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true });
const product = (await call('GET', '/api/lending/products')).body.items[0];
const bank = (await call('GET', '/api/lending/options')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
const client = (await call('POST', '/api/lending/clients', { fullName: 'Tendai', phone: '0771110000', nationalId: `ID-${run}`, city: 'Harare' })).body.id;
await call('POST', `/api/lending/clients/${client}/decision`, { status: 'APPROVED' });
const app = (await call('POST', '/api/lending/applications', { clientId: client, productId: product.id, amount: 900, currencyCode: 'USD', purpose: 'Test', firstDueDate: '2027-03-05', terms })).body.id;
await call('POST', `/api/lending/applications/${app}/approve`, {});
const today = new Date().toISOString().slice(0, 10);
check('the loan is paid out', (await call('POST', `/api/lending/applications/${app}/disburse`, { accountId: bank, date: today })).status === 200);
const body = { instalments: 6, firstDueDate: '2027-04-05', interestRate: null, repaymentFrequency: null, waivePenalties: false };
const look = await call('POST', `/api/lending/applications/${app}/reschedule/preview`, body);
const L = look.body;
check('the preview shows the principal owed and the new schedule', look.status === 200 && L.principal === 900 && L.schedule.length === 6 && L.method === 'REDUCING', L);
check('with the workings for the loan\'s own method and a comparison of both', L.workings.some(s => s.formula.includes('(1 + i)^n')) && L.comparison.length === 2, L.workings?.length);
check('900 over 6 months at 5% is 177.32 a month', L.schedule[0].payment === 177.32 && L.firstInstalmentWithCarried === 177.32, [L.schedule[0], L.firstInstalmentWithCarried]);
const before = (await call('GET', `/api/lending/applications/${app}`)).body;
check('the preview changed nothing', before.schedule.length === 3 && before.reschedules === 0, [before.schedule.length, before.reschedules]);
check('a preview needs a first date and instalments', (await call('POST', `/api/lending/applications/${app}/reschedule/preview`, { instalments: 0 })).status === 400);
const real = await call('POST', `/api/lending/applications/${app}/reschedule`, { ...body, reason: 'Client asked for longer' });
const after = (await call('GET', `/api/lending/applications/${app}`)).body;
const fresh = after.schedule.filter(r => r.no > 3);
check('the real reschedule gives exactly the schedule that was shown', real.status === 200 && fresh.length === 6 && fresh.every((r, i) => r.principal === L.schedule[i].principal && r.interest === L.schedule[i].interest && r.due === L.schedule[i].due),
  [real.body, fresh.map(r => [r.principal, r.interest])]);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
