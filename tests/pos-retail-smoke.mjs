// Retail at the till: promotions and coupons, card references, gift vouchers, loyalty, selling on account, voids and returns. Needs the backend.
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail).slice(0, 400)}`);
}
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `retail-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Retail ${run}`, companyName: 'Market', baseCurrency: 'USD', fullName: 'Owner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const t = (await call('GET', '/api/trade-options')).body;
const account = code => t.accounts.find(a => a.name.startsWith(code + ' ')).id;
const bal = async code => Math.round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;
for (const [code, name, price] of [['COK', 'Cola', 2], ['SOAP', 'Soap', 1], ['RICE', 'Rice 2kg', 10], ['BRD', 'Bread', 1]]) {
  await call('POST', '/api/products', { code, name, productType: 'SERVICE', salesPrice: price, purchasePrice: 0, barcode: code, trackStock: false, active: true });
}
await call('POST', '/api/payment-methods', { name: 'Swipe', accountId: account('1110'), active: true, posKind: 'CARD', needsReference: true });
await call('POST', '/api/pos/tills', { name: 'Lane 1', cashAccountId: account('1100'), pricesIncludeTax: true });
const till = (await call('GET', '/api/pos/tills')).body.tills[0].id;
await call('POST', `/api/pos/tills/${till}/open`, { openingFloat: 100 });
const products = (await call('GET', '/api/pos/products')).body.products;
const p = code => products.find(x => x.code === code).id;
let n = 0;
const sell = (items, tenders, extra = {}) => call('POST', '/api/pos/sales', { tillId: till, clientRef: `${run}-${++n}`, items, tenders, ...extra });
const item = (code, quantity) => ({ productId: p(code), quantity });
const cash = amount => ({ method: 'Cash', amount });

// promotions
const promo = body => call('POST', '/api/pos/promotions', body);
check('ten percent off cola', (await promo({ name: 'Cola week', kind: 'PERCENT', value: 10, productId: p('COK') })).status === 200);
check('3 soaps for 2.50', (await promo({ name: 'Soap deal', kind: 'MULTIBUY', value: 2.5, buyQty: 3, productId: p('SOAP') })).status === 200);
check('buy 2 bread get 1 free', (await promo({ name: 'Bread 2+1', kind: 'BUY_GET', buyQty: 2, getQty: 1, productId: p('BRD') })).status === 200);
check('coupon on rice', (await promo({ name: 'Rice coupon', kind: 'AMOUNT', value: 1, productId: p('RICE'), couponCode: 'save1' })).status === 200);
check('a silly percentage is refused', (await promo({ name: 'x', kind: 'PERCENT', value: 120 })).status === 400);
const q = (await call('POST', '/api/pos/quote', { items: [{ productId: p('COK'), quantity: 2, unitPrice: 2 }, { productId: p('SOAP'), quantity: 3, unitPrice: 1 }, { productId: p('BRD'), quantity: 3, unitPrice: 1 }, { productId: p('RICE'), quantity: 1, unitPrice: 10 }] })).body;
const saved = Object.fromEntries(q.map(o => [o.name, o.saved]));
check('the offers are worked out', saved['Cola week'] === 0.4 && saved['Soap deal'] === 0.5 && saved['Bread 2+1'] === 1 && !saved['Rice coupon'], saved);
check('a wrong coupon is refused', (await call('POST', '/api/pos/quote', { items: [{ productId: p('RICE'), quantity: 1, unitPrice: 10 }], couponCode: 'NOPE' })).status === 400);
let r = await sell([item('COK', 2), item('SOAP', 3), item('BRD', 3), item('RICE', 1)], [cash(30)], { couponCode: 'SAVE1' });
check('sale with all offers and the coupon', r.status === 200 && r.body.total === 17.1, r.body);
const slip = (await call('GET', `/api/pos/sales/${r.body.id}`)).body;
check('slip shows the savings', slip.saved.length === 4, slip.saved);

// card with reference
check('swipe needs its slip number', (await sell([item('RICE', 1)], [{ method: 'Swipe', amount: 10 }])).status === 400);
r = await sell([item('RICE', 1)], [{ method: 'Swipe', amount: 10, reference: 'RRN 004512' }]);
check('swipe with reference', r.status === 200 && (await call('GET', `/api/pos/sales/${r.body.id}`)).body.payments[0].reference === 'RRN 004512', r.body);

// gift voucher
const v = await call('POST', '/api/pos/vouchers', { tillId: till, amount: 25, method: 'Cash' });
check('voucher sold', v.status === 200 && /^GV-/.test(v.body.code), v);
check('voucher money is owed, not income', (await bal('2290')) === -25, await bal('2290'));
const before = (await call('GET', `/api/pos/tills/${till}/summary`)).body.expected;
check('cash for the voucher is in the drawer', before === 100 + 17.1 + 25, before);
r = await sell([item('RICE', 1)], [{ method: 'Gift voucher', amount: 10, reference: v.body.code.toLowerCase() }]);
check('voucher pays', r.status === 200 && (await call('GET', `/api/pos/vouchers/${v.body.code}`)).body.balance === 15, r.body);
const voucherSale = r.body.id;
check('not more than is on it', (await sell([item('RICE', 2)], [{ method: 'Gift voucher', amount: 20, reference: v.body.code }])).status === 400);
check('liability went down', (await bal('2290')) === -15, await bal('2290'));
check('void gives the voucher money back', (await call('POST', `/api/pos/sales/${voucherSale}/void?reason=test`)).status === 200
  && (await call('GET', `/api/pos/vouchers/${v.body.code}`)).body.balance === 25 && (await bal('2290')) === -25, await bal('2290'));

// loyalty
check('settings saved', (await call('PUT', '/api/pos/retail', { loyaltyEnabled: true, earnRate: 1, pointValue: 0.05, minRedeem: 10, scalePrefix: '21' })).status === 200);
const joined = await call('POST', '/api/pos/loyalty', { name: 'Mai Chipo', phone: '0770000000', cardNo: 'C100' });
check('card given to a new customer', joined.status === 200, joined);
const chipo = joined.body.customerId;
check('card scan finds them', (await call('GET', '/api/pos/loyalty/card/C100')).body.customerId === chipo);
r = await sell([item('RICE', 3)], [cash(30)], { customerId: chipo });
check('points earned', r.status === 200 && r.body.pointsEarned === 30, r.body);
let info = (await call('GET', `/api/pos/customers/${chipo}`)).body;
check('card holds them, and the cost is booked', info.points === 30 && info.pointsWorth === 1.5 && (await bal('6780')) === 1.5 && (await bal('2291')) === -1.5, info);
r = await sell([item('RICE', 1)], [{ method: 'Loyalty points', amount: 1 }, cash(9)], { customerId: chipo });
const pointsSale = r.body.id;
info = (await call('GET', `/api/pos/customers/${chipo}`)).body;
check('points pay part, and earn only on money', r.status === 200 && r.body.pointsEarned === 9 && info.points === 30 - 20 + 9, { r: r.body, info });
check('not more points than held', (await sell([item('RICE', 1)], [{ method: 'Loyalty points', amount: 10 }], { customerId: chipo })).status === 400);
await call('POST', `/api/pos/sales/${pointsSale}/void?reason=test`);
info = (await call('GET', `/api/pos/customers/${chipo}`)).body;
check('void restores the points', info.points === 30 && (await bal('2291')) === -1.5, { info, l: await bal('2291') });

// on account
check('no credit without a limit', (await sell([item('RICE', 1)], [{ method: 'On account', amount: 10 }], { customerId: chipo })).status === 400);
const school = (await call('POST', '/api/customers', { name: 'Kopje School', paymentTermsDays: 30, creditLimit: 25, active: true })).body;
const schoolId = school?.id ?? (await call('GET', '/api/trade-options')).body.customers.find(c => c.name === 'Kopje School').id;
r = await sell([item('RICE', 2)], [{ method: 'On account', amount: 20 }], { customerId: schoolId });
check('sold on account', r.status === 200 && (await call('GET', `/api/trade/invoices/${r.body.invoiceId}`)).body.document.outstanding === 20, r.body);
const credit = r.body;
check('not over the limit', (await sell([item('RICE', 1)], [{ method: 'On account', amount: 10 }], { customerId: schoolId })).status === 400);
const back = (method, sale, code, quantity) => call('POST', `/api/pos/sales/${sale}/return`, { tillId: till, items: [{ productId: p(code), quantity }], method, reason: 'test' });
check('no cash back on an unpaid sale', (await back('Cash', credit.id, 'RICE', 1)).status === 400);
r = await back('On account', credit.id, 'RICE', 1);
check('return comes off the account', r.status === 200 && (await call('GET', `/api/trade/invoices/${credit.invoiceId}`)).body.document.outstanding === 10, r);
const paid = (await sell([item('RICE', 1)], [cash(10)], { customerId: chipo })).body;
r = await back('Gift voucher', paid.id, 'RICE', 1);
check('return as a voucher', r.status === 200 && /^GV-/.test(r.body.voucherCode), r);
check('points taken back on a return', (await call('GET', `/api/pos/customers/${chipo}`)).body.points === 30, (await call('GET', `/api/pos/customers/${chipo}`)).body);
check('receivables agree with what is owed', (await bal('1200')) === 10, await bal('1200'));
const x = (await call('GET', `/api/pos/shifts/${(await call('GET', '/api/pos/tills')).body.tills[0].shiftId}/report`)).body;
check('shift report lists the tenders', ['Cash', 'Swipe', 'On account'].every(m => x.tenders.some(y => y.method === m)), x.tenders);
check('cash-up still agrees', (await call('POST', `/api/pos/tills/${till}/close`, { counted: x.drawers[0].expected })).body.difference === 0, x.drawers);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
