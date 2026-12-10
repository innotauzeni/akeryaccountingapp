// Customer deposits paid in advance. node tests/deposit-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body, tk = token) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` };
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const email = `dep-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Dep ${run}`, companyName: 'Dep Co', baseCurrency: 'USD', fullName: 'Owner', email, password }, '');
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/rates', { currencyCode: 'ZAR', rateDate: '2026-01-01', rate: 0.05 });
await call('POST', '/api/rates', { currencyCode: 'ZAR', rateDate: '2026-02-01', rate: 0.06 });
await call('POST', '/api/customers', { name: 'Advance Payer', paymentTermsDays: 30, active: true });
await call('POST', '/api/customers', { name: 'Someone Else', paymentTermsDays: 30, active: true });
const o = (await call('GET', '/api/trade-options')).body;
const alice = o.customers.find(c => c.name === 'Advance Payer').id, other = o.customers.find(c => c.name === 'Someone Else').id;
const bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;
const bal = async code => Math.round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const invoice = async (party, price, currency = 'USD', date = '2026-03-01') => { const i = (await call('POST', '/api/trade/invoices', { partyId: party, documentDate: date, currencyCode: currency, taxInclusive: false, lines: [{ description: 'Work', quantity: 1, unitPrice: price }] })).body.id; await call('POST', `/api/trade/invoices/${i}/post`); return i; };
const open = async (party, currency = 'USD') => (await call('GET', `/api/payments/receipts/open?partyId=${party}&currency=${currency}`)).body;

const inv = await invoice(alice, 500), inv2 = await invoice(alice, 300), theirs = await invoice(other, 100);
const dep = await call('POST', '/api/deposits', { partyId: alice, bankAccountId: bank, depositDate: '2026-03-02', currencyCode: 'USD', amount: 800, reference: 'Paid before invoice' });
check('a deposit of 800 is received', dep.status === 200 && /^RCT/.test(dep.body.number), dep.body);
check('the bank has it and it is held as a liability, not as sales', await bal('1110') === 800 && await bal('2270') === -800, [await bal('1110'), await bal('2270')]);
check('the customer still owes both invoices', (await open(alice)).length === 2 && await bal('1200') === 900, await bal('1200'));
const id = dep.body.id;
check('it cannot be used on someone elses invoice', (await call('POST', `/api/deposits/${id}/apply`, { date: '2026-03-03', allocations: [{ documentId: theirs, amount: 100 }] })).status === 400);
check('or for more than it holds', (await call('POST', `/api/deposits/${id}/apply`, { date: '2026-03-03', allocations: [{ documentId: inv, amount: 500 }, { documentId: inv2, amount: 400 }] })).status === 400);
check('or for more than the invoice is owed', (await call('POST', `/api/deposits/${id}/apply`, { date: '2026-03-03', allocations: [{ documentId: inv, amount: 600 }] })).status === 400);
check('500 is applied to the first invoice', (await call('POST', `/api/deposits/${id}/apply`, { date: '2026-03-03', allocations: [{ documentId: inv, amount: 500 }] })).status === 200);
check('that invoice is paid, the other is still open', (await open(alice)).length === 1 && (await open(alice))[0].documentId === inv2, await open(alice));
check('the debt fell by 500 and 300 of the deposit is left', await bal('1200') === 400 && await bal('2270') === -300 && await bal('1110') === 800, [await bal('1200'), await bal('2270')]);
const view = (await call('GET', `/api/deposits/${id}`)).body;
check('the deposit shows what was applied and what is left', view.applied === 500 && view.remaining === 300 && view.applications.length === 1, view);
check('the rest settles part of the second invoice', (await call('POST', `/api/deposits/${id}/apply`, { date: '2026-03-04', allocations: [{ documentId: inv2, amount: 300 }] })).status === 200 && (await open(alice)).length === 0, await open(alice));
check('and nothing is left', (await call('GET', '/api/deposits?openOnly=true')).body.length === 0 && await bal('2270') === 0 && await bal('1200') === 100, [await bal('2270'), await bal('1200')]);
check('a deposit that has been used cannot be cancelled', (await call('POST', `/api/deposits/${id}/cancel`, { date: '2026-03-05' })).status === 400);
const apps = (await call('GET', `/api/deposits/${id}`)).body.applications;
check('an application can be undone: the invoice is open again', (await call('POST', `/api/deposit-applications/${apps[0].id}/reverse`, { date: '2026-03-06' })).status === 200 && (await open(alice)).some(x => x.documentId === inv), await open(alice));
check('and the money is a deposit again', await bal('2270') === -500 && (await call('GET', `/api/deposits/${id}`)).body.remaining === 500, await bal('2270'));
await call('POST', `/api/deposit-applications/${apps[1].id}/reverse`, { date: '2026-03-06' });
check('with everything undone the deposit can be cancelled and the bank returns', (await call('POST', `/api/deposits/${id}/cancel`, { date: '2026-03-07' })).status === 200 && await bal('1110') === 0 && await bal('2270') === 0, [await bal('1110'), await bal('2270')]);

// ---- in another currency: 400 rand paid when a rand was worth 5 cents, applied to an invoice raised when it was worth 6
const zarDep = (await call('POST', '/api/deposits', { partyId: alice, bankAccountId: bank, depositDate: '2026-01-15', currencyCode: 'ZAR', amount: 400 })).body;
const zarInv = await invoice(alice, 400, 'ZAR', '2026-02-10');
check('400 rand deposit is worth 20 dollars in the books', await bal('2270') === -20, await bal('2270'));
check('applied to a 400 rand invoice that is worth 24 dollars', (await call('POST', `/api/deposits/${zarDep.id}/apply`, { date: '2026-02-11', allocations: [{ documentId: zarInv, amount: 400 }] })).status === 200);
check('the 4 dollar difference is an exchange loss, and the books balance', await bal('6800') === 4 && await bal('2270') === 0, [await bal('6800'), await bal('2270')]);
// ---- permissions
const nobody = (await call('POST', '/api/users', { email: `x-${run}@example.test`, fullName: 'Nobody', password, active: true })).body.id;
const noRole = (await call('POST', '/api/roles', { name: 'None', menus: [], permissions: ['AR.INVOICE.VIEW'] })).body.id;
await call('POST', '/api/access', { userId: nobody, branchId: null, roleId: noRole });
const nobodyToken = (await call('POST', '/api/public/login', { identifier: `x-${run}@example.test`, password })).body.accessToken;
check('someone without permission cannot read deposits', (await call('GET', '/api/deposits', null, nobodyToken)).status === 403);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
