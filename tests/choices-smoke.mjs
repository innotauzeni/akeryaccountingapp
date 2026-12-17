// An organisation gets only what it chose, the books work behind it, and change can be given other ways than cash. Needs the backend.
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
async function join(tag, modules) {
  token = company = branch = undefined;
  const email = `${tag}-${run}@example.test`;
  const made = await call('POST', '/api/public/signup', { organisationName: `${tag} ${run}`, companyName: tag, baseCurrency: 'USD', fullName: 'Owner', email, password, modules });
  token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me')).body;
  company = me.companyId;
  branch = me.companies[0].branches[0].id;
  return { made, me };
}
const business = me => me.menu.find(s => s.code === 'FINANCE')?.modules ?? [];

const about = d => call('POST', '/api/public/signup/suggest', { description: d });
let s = await about('We are a supermarket with three tills and twelve staff');
check('a description suggests modules without signing in', s.status === 200 && ['POS', 'PAYROLL'].every(c => s.body.modules.some(m => m.code === c)) && s.body.modules.every(m => m.why), s);
s = await about('A microfinance that lends to traders');
check('a lender is offered loans only', s.body.source === 'AI' || s.body.modules.map(m => m.code).join() === 'LOANS', s);
check('too little to go on is refused', (await about('shop')).status === 400);
check('signup offers the modules', (await call('GET', '/api/public/lookups')).body.modules.length > 10);
let { me } = await join('loans', ['LOANS']);
check('a loans-only client sees only loans', business(me).map(m => m.code).join() === 'LON', business(me).map(m => m.code));
check('the accounting screens are hidden and refused', !me.permissions.some(p => p.startsWith('FIN.')) && (await call('GET', '/api/accounts/all')).status === 403);
check('administration stays', me.permissions.includes('SEC.USER.CREATE') && me.permissions.includes('SET.PAYMETHOD.CREATE'));
const options = await call('GET', '/api/lending/options');
check('the loan screens get accounts to work with', options.status === 200 && JSON.stringify(options.body).includes('1100'), options);
check('an unknown module is refused', (await call('POST', '/api/public/signup', { organisationName: 'x', companyName: 'x', baseCurrency: 'USD', fullName: 'x', email: `bad-${run}@example.test`, password, modules: ['NOPE'] })).status === 400);

({ me } = await join('school', ['SCHOOL']));
check('a school gets school fees, invoices, receipts and customers', ['SCH.STUDENT.VIEW', 'AR.INVOICE.VIEW', 'AR.RECEIPT.CREATE', 'AR.CUSTOMER.VIEW'].every(p => me.permissions.includes(p))
  && !me.permissions.some(p => p.startsWith('AR.QUOTE') || p.startsWith('POS.') || p.startsWith('LON.')), me.permissions.filter(p => p.startsWith('AR.') || p.startsWith('POS')));
check('school screens load', (await call('GET', '/api/school/options')).status === 200);

({ me } = await join('shop', ['POS']));
check('a shop gets the till and products, not the books', me.permissions.includes('POS.SALE.CREATE') && me.permissions.includes('PRD.PRODUCT.CREATE') && !me.permissions.some(p => p.startsWith('FIN.') || p.startsWith('LON.') || p.startsWith('AR.INVOICE')),
  me.permissions.filter(p => !p.startsWith('SET.')).slice(0, 40));
const tills = await call('GET', '/api/pos/tills');
check('the till screen gets cash accounts', tills.status === 200 && JSON.stringify(tills.body).includes('1100'), tills);
const methodOptions = await call('GET', '/api/pos/cash-accounts');
const account = code => methodOptions.body.find(a => a.name.startsWith(code + ' ')).id;
await call('POST', '/api/products', { code: 'BRD', name: 'Bread', productType: 'SERVICE', salesPrice: 1.5, purchasePrice: 0, barcode: '1', trackStock: false, active: true });
await call('POST', '/api/payment-methods', { name: 'EcoCash', accountId: account('1110'), active: true, givesChange: true, needsReference: true, posKind: 'MOBILE' });
await call('POST', '/api/payment-methods', { name: 'Airtime', accountId: account('1400') ?? account('1110'), active: true, givesChange: true });
await call('POST', '/api/payment-methods', { name: 'Bank', accountId: account('1110'), active: true });
const made = await call('POST', '/api/pos/tills', { name: 'Lane', cashAccountId: account('1100'), pricesIncludeTax: true });
check('a till is added', made.status === 200, made);
const till = (await call('GET', '/api/pos/tills')).body.tills[0].id;
check('and opened: the year is already there', (await call('POST', `/api/pos/tills/${till}/open`, { openingFloat: 50 })).status === 200);
const bread = (await call('GET', '/api/pos/products')).body.products[0].id;
let n = 0;
const sell = (extra, cash = 20) => call('POST', '/api/pos/sales', { tillId: till, clientRef: `${run}-${++n}`, items: [{ productId: bread, quantity: 2 }], tenders: [{ method: 'Cash', amount: cash }], ...extra });
check('change cannot be more than is due', (await sell({ changeAs: [{ method: 'EcoCash', amount: 18, reference: '0771' }] })).status === 400);
check('not by a method that does not give change', (await sell({ changeAs: [{ method: 'Bank', amount: 1 }] })).status === 400);
check('a phone number is needed for EcoCash', (await sell({ changeAs: [{ method: 'EcoCash', amount: 1 }] })).status === 400);
const sale = await sell({ changeAs: [{ method: 'EcoCash', amount: 10, reference: '0771 000 000' }, { method: 'Airtime', amount: 5 }, { method: 'Gift voucher', amount: 1.5 }] });
check('change split across EcoCash, airtime, a voucher and cash', sale.status === 200 && sale.body.changeGiven === 17 && sale.body.changeAs.length === 3 && sale.body.changeAs[2].code.startsWith('GV-'), sale);
const drawer = async () => (await call('GET', `/api/pos/tills/${till}/summary`)).body.expected;
// 50 float + 3 sale + 16.50 kept in the drawer for change given other ways
check('the drawer keeps the notes', (await drawer()) === 69.5, await drawer());
const slip = (await call('GET', `/api/pos/sales/${sale.body.id}`)).body;
check('the slip says how the change went', slip.changeAs.length === 3 && slip.changeAs[0].reference === '0771 000 000', slip.changeAs);
check('voiding brings it all back', (await call('POST', `/api/pos/sales/${sale.body.id}/void?reason=test`)).status === 200 && (await drawer()) === 50, await drawer());
check('the change voucher is emptied', (await call('GET', `/api/pos/vouchers/${sale.body.changeAs[2].code}`)).body.balance === 0);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
