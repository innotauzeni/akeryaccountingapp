// Paying a loan out and taking repayments through a payment method (cash, EcoCash, transfer...): the method brings its usual account, and the method,
// reference and who was paid are kept and shown. node tests/loan-method-smoke.mjs   (API=http://localhost:8195)
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)?.slice(0, 300)}`); };
const call = async (method, path, body, who) => {
  const headers = {};
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.company) headers['X-Company-Id'] = who.company;
  if (who?.branch) headers['X-Branch-Id'] = who.branch;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; }
  return { status: res.status, body: b };
};
async function org(label) {
  const email = `lm-${label}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `LM ${label} ${run}`, companyName: `LM Co ${label}`, baseCurrency: 'USD', fullName: `Officer ${label}`, email, password });
  const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token })).body;
  const who = { token, company: me.companyId, branch: me.companies[0].branches[0].id };
  await call('POST', '/api/accounts/standard', null, who);
  await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }, who);
  return who;
}
const A = await org('a'), B = await org('b');
const accounts = (await call('GET', '/api/lending/options', null, A)).body.accounts;
const bank = accounts.find(a => a.name.startsWith('1110 ')).id, cash = accounts.find(a => a.name.startsWith('1100 ')).id;
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31', null, A)).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;

const method = async (name, accountId, who = A) => (await call('POST', '/api/payment-methods', { name, accountId, active: true }, who)).status;
check('methods are set up', await method('Cash', cash) === 200 && await method('EcoCash', bank) === 200 && await method('On account', null) === 200);
const methods = (await call('GET', '/api/lending/options', null, A)).body.paymentMethods;
check('the loan screens are given the active methods and their usual accounts', methods.length === 3 && methods.find(m => m.name === 'Cash').accountId === cash, methods);
const id = name => methods.find(m => m.name === name).id;
await method('Theirs', null, B);
const theirs = (await call('GET', '/api/lending/options', null, B)).body.paymentMethods[0].id;

// a loan to pay out
const terms = { feeType: 'PERCENT', feeValue: 5, interestRate: 10, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 3, penaltyType: 'PERCENT', penaltyRate: 10, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 2 };
await call('POST', '/api/lending/products', { name: 'Method loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true }, A);
const product = (await call('GET', '/api/lending/products', null, A)).body.items[0];
const client = async (name, nid) => { const c = (await call('POST', '/api/lending/clients', { fullName: name, phone: '0772000000', nationalId: nid, city: 'Harare' }, A)).body.id; await call('POST', `/api/lending/clients/${c}/decision`, { status: 'APPROVED' }, A); return c; };
const loan = async (clientId, amount) => {
  const r = await call('POST', '/api/lending/applications', { clientId, productId: product.id, amount, currencyCode: 'USD', purpose: 'Stock', firstDueDate: '2026-12-30', terms }, A);
  await call('POST', `/api/lending/applications/${r.body.id}/approve`, {}, A);
  return `/api/lending/applications/${r.body.id}`;
};
const c1 = await client('Tendai Moyo', `63-${run}1A00`), c2 = await client('Rudo Chari', `63-${run}2B00`);
const first = await loan(c1, 900), second = await loan(c2, 500);
const view = async url => (await call('GET', url, null, A)).body;
const today = new Date().toISOString().slice(0, 10);

check('a method with no account, and no account chosen, is refused with a clear reason', (await call('POST', `${first}/disburse`, { paymentMethodId: id('On account'), date: today }, A)).body?.detail?.includes('no usual account'));
check('neither a method nor an account is refused', (await call('POST', `${first}/disburse`, { date: today }, A)).status === 400);
check('another company\'s method is refused', (await call('POST', `${first}/disburse`, { paymentMethodId: theirs, date: today }, A)).status === 400);
check('paying out with a method alone uses its usual account', (await call('POST', `${first}/disburse`, { paymentMethodId: id('Cash'), reference: 'CASH-001', paidTo: 'Tendai Moyo, in person', date: today }, A)).status === 200);
const v1 = await view(first);
check('the method, reference and payee are kept and shown on the loan', v1.payout.paymentMethod === 'Cash' && v1.payout.reference === 'CASH-001' && v1.payout.paidTo.startsWith('Tendai'), v1.payout);
check('the money went out of the cash account (900 less the 45 fee)', await bal('1100') === -855, await bal('1100'));

check('a repayment by EcoCash goes through its account, with a reference', (await call('POST', `${first}/repayments`, { paymentMethodId: id('EcoCash'), date: today, amount: 390, reference: 'EC-77821' }, A)).status === 200);
const r1 = (await view(first)).repayments;
check('the repayment shows its method and reference', r1.length === 1 && r1[0].paymentMethod === 'EcoCash' && r1[0].reference === 'EC-77821', r1);
check('the money came into the bank account', await bal('1110') === 390, await bal('1110'));
check('a method with a different account can still be overridden by choosing one', (await call('POST', `${first}/repayments`, { paymentMethodId: id('EcoCash'), accountId: cash, date: today, amount: 10 }, A)).status === 200 && await bal('1100') === -845);
check('the old way, an account alone, still works and has no method', (await call('POST', `${first}/repayments`, { accountId: bank, date: today, amount: 20 }, A)).status === 200 && (await view(first)).repayments.filter(r => r.paymentMethod === null).length === 1);
check('a repayment with neither is refused', (await call('POST', `${first}/repayments`, { date: today, amount: 5 }, A)).status === 400);

check('a second loan is paid out by EcoCash with the old account field left out', (await call('POST', `${second}/disburse`, { paymentMethodId: id('EcoCash'), paidTo: '0772 555 014', reference: 'EC-1', date: today }, A)).status === 200 && (await view(second)).payout.paymentMethod === 'EcoCash');
check('cancelling the payout clears how it was paid', (await call('POST', `${second}/cancel-disbursement`, { date: today }, A)).status === 200 && (await view(second)).payout.paymentMethod === null);
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
