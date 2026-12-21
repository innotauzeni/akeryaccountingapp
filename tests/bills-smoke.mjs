// Selling ZESA tokens, airtime and bills through a vending provider. A stand-in provider speaks the same messages as the real one
// (HTTP Basic, processing codes 310000 to check an account and U50000 to buy), so the test needs no real login. Needs the backend,
// started so that it may call a local address (WEBHOOK_ALLOW_PRIVATE=true).
import http from 'node:http';

const BASE = process.env.API ?? 'http://localhost:8095';
const PORT = 9199;
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
const providerUser = 'till01', providerPassword = `p-${run}`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + String(JSON.stringify(detail)).slice(0, 400)}`);
}
async function call(method, path, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* plain */ }
  return { status: res.status, body: parsed };
}

// ---- the stand-in provider
const seen = [];
const server = http.createServer((req, res) => {
  const ok = req.headers.authorization === 'Basic ' + Buffer.from(`${providerUser}:${providerPassword}`).toString('base64');
  let data = '';
  req.on('data', c => (data += c));
  req.on('end', () => {
    if (!ok) { res.writeHead(401); res.end('{}'); return; }
    if (req.method === 'GET' && req.url.startsWith('/products/merchant/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('[{"productName":"ZETDC_PREPAID"}]'); return; }
    const b = JSON.parse(data || '{}');
    seen.push(b);
    const reply = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ vendorReference: b.vendorReference, transactionReference: 'TR' + seen.length, ...o })); };
    if (b.utilityAccount === 'NOANSWER') { req.socket.destroy(); return; }
    if (b.processingCode === '310000') { b.utilityAccount === '00000' ? reply({ responseCode: '25', narrative: 'Account not found' }) : reply({ responseCode: '00', customerData: 'JOHN DOE', arrears: '0.00' }); return; }
    if (b.utilityAccount === '99999') { reply({ responseCode: '51' }); return; }
    if (b.merchantName === 'ZETDC') { reply({ responseCode: '00', token: '12345678901234567890|45.20|0.15|REC1#09876543210987654321|10.00|0.15|REC2' }); return; }
    if (b.sourceMobile) { reply({ responseCode: '00', initialBalance: '1.00', finalBalance: '6.00' }); return; }
    reply({ responseCode: '00' });
  });
});
await new Promise(r => server.listen(PORT, r));

try {
  const email = `bills-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Bills ${run}`, companyName: 'Corner Shop', baseCurrency: 'USD', fullName: 'Owner', email, password, modules: ['BILLS'] });
  token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me')).body;
  company = me.companyId;
  branch = me.companies[0].branches[0].id;
  check('bill payments get their screens', ['BIL.VEND.CREATE', 'BIL.TXN.VIEW', 'BIL.FLOAT.CREATE', 'BIL.SERVICE.EDIT', 'BIL.SETUP.EDIT'].every(p => me.permissions.includes(p)), me.permissions.filter(p => p.startsWith('BIL')));

  let o = (await call('GET', '/api/bills/options')).body;
  check('the usual services are there, with the ones needing a product switched off', ['ZESA', 'ECONET', 'DSTV', 'NYARADZO'].every(c => o.services.some(s => s.code === c)) && !o.services.some(s => s.code === 'TELONE'), o.services.map(s => s.code));
  check('nothing can be sold before the provider is set up', o.configured === false && (await call('POST', '/api/bills/sell', { service: 'ZESA', account: '1', amount: 10, paidToAccountId: o.accounts[0].id })).status === 400);

  const bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;
  const settings = { enabled: true, baseUrl: `http://localhost:${PORT}/vend`, username: providerUser, password: 'wrong', demoMode: true, demoVendorNumber: 'VE123', liveVendorNumber: '', smsToken: true };
  check('settings saved', (await call('PUT', '/api/bills/settings', settings)).status === 200);
  const shown = (await call('GET', '/api/bills/settings')).body;
  check('the password is never sent back', shown.hasPassword === true && !JSON.stringify(shown).includes('wrong') && shown.password === undefined, shown);
  check('a wrong password is told so', (await call('POST', '/api/bills/settings/test')).body.message?.includes('refused'));
  await call('PUT', '/api/bills/settings', { ...settings, password: providerPassword });
  check('the right one connects', (await call('POST', '/api/bills/settings/test')).body.ok === true);
  check('an empty password keeps the saved one', (await call('PUT', '/api/bills/settings', { ...settings, password: '' })).status === 200 && (await call('POST', '/api/bills/settings/test')).body.ok === true);
  check('only https (or a permitted local address) is accepted', (await call('PUT', '/api/bills/settings', { ...settings, baseUrl: 'ftp://example.com/vend' })).status === 400);

  const sell = (service, account, amount, extra = {}) => call('POST', '/api/bills/sell', { service, account, amount, paidToAccountId: bank, ...extra });
  check('no float, no sale', (await sell('ZESA', '04123456789', 20)).status === 400);
  check('float topped up from the bank', (await call('POST', '/api/bills/float', { date: new Date().toISOString().slice(0, 10), amount: 500, paidFromAccountId: bank, reference: 'EFT 1' })).body.balance === 500);
  check('a top-up must come from a bank or cash account', (await call('POST', '/api/bills/float', { date: new Date().toISOString().slice(0, 10), amount: 5, paidFromAccountId: 999999999 })).status === 400);

  const zesa = o.services.find(s => s.code === 'ZESA');
  const full = (await call('GET', '/api/bills/services?size=50')).body.items.find(s => s.code === 'ZESA');
  check('commission and a fee can be set on a service', (await call('PUT', `/api/bills/services/${full.id}`, { ...full, isAirtime: false, commissionPct: 3, feeFixed: 0.5, feePct: 0, maxAmount: 100, minAmount: 1 })).status === 200);

  const found = await call('POST', '/api/bills/validate', { service: 'ZESA', account: '04123456789' });
  check('the account is checked before money is taken', found.body.success === true && found.body.customerName === 'JOHN DOE', found);
  check('an unknown account is said so', (await call('POST', '/api/bills/validate', { service: 'ZESA', account: '00000' })).body.narrative === 'Account not found');

  const s1 = await sell('ZESA', '04123456789', 20, { customerName: 'John Doe', customerPhone: '0771111111' });
  check('a token is sold, with its units', s1.status === 200 && s1.body.status === 'SUCCESS' && s1.body.token.startsWith('12345678901234567890') && s1.body.units === '10.00' && s1.body.number.startsWith('BIL'), s1);
  check('and put in the books', s1.body.posted === true, s1.body);
  let fl = (await call('GET', '/api/bills/float')).body;
  check('the float falls by the amount less commission (20 less 0.60)', fl.balance === 480.6 && fl.used === 19.4, fl);
  check('and the fee and commission are earned', fl.earned === 1.1, fl.earned);
  check('the amount is outside the limits', (await sell('ZESA', '04123456789', 150)).status === 400 && (await sell('ZESA', '04123456789', 0.5)).status === 400);

  const declined = await sell('ZESA', '99999', 30);
  check('a declined sale is recorded as not sold, and costs nothing', declined.body.status === 'FAILED' && declined.body.narrative === 'Insufficient funds with the provider.' && (await call('GET', '/api/bills/float')).body.balance === 480.6, declined.body);

  const lost = await sell('ZESA', 'NOANSWER', 25);
  check('no answer is not guessed at: the sale waits', lost.body.status === 'UNKNOWN' && /Do not sell again/.test(lost.body.narrative), lost.body);
  check('and its float stays held', (await call('GET', '/api/bills/float')).body.balance === 480.6 - 24.25, (await call('GET', '/api/bills/float')).body);
  const resolved = await call('POST', `/api/bills/transactions/${lost.body.id}/resolve`, { outcome: 'FAILED', note: 'Provider says it did not go through' });
  check('settled by hand as not sold, the float is back', resolved.body.status === 'FAILED' && (await call('GET', '/api/bills/float')).body.balance === 480.6, resolved);
  check('a settled sale cannot be settled again', (await call('POST', `/api/bills/transactions/${lost.body.id}/resolve`, { outcome: 'SUCCESS' })).status === 400);
  const lost2 = await sell('ZESA', 'NOANSWER', 10);
  const through = await call('POST', `/api/bills/transactions/${lost2.body.id}/resolve`, { outcome: 'SUCCESS', token: '55555555555555555555' });
  check('settled by hand as sold, it is posted', through.body.status === 'SUCCESS' && through.body.posted === true && through.body.token === '55555555555555555555', through.body);

  const air = await sell('ECONET', '0771234567', 5);
  const airSent = seen.filter(b => b.sourceMobile).at(-1);
  check('airtime goes to the local number in international form', air.body.status === 'SUCCESS' && airSent.targetMobile === '263771234567' && airSent.utilityAccount === '263771234567' && air.body.finalBalance === '6.00', airSent);
  const sent = seen.filter(b => b.processingCode === 'U50000').at(-1);
  check('the provider is sent cents, the vendor number and the version', sent.transactionAmount === 500 && sent.vendorNumber === 'VE123' && sent.apiVersion === '02' && /^\d{12}$/.test(sent.transmissionDate), sent);
  check('every message has its own reference', new Set(seen.map(b => b.vendorReference)).size === seen.length, seen.map(b => b.vendorReference));
  const dstv = await sell('DSTV', '7012345678', 25);
  check('DStv and other bills work the same way', dstv.body.status === 'SUCCESS' && dstv.body.token === null, dstv.body);

  const list = (await call('GET', '/api/bills/transactions?size=50')).body.items;
  check('every attempt is on the sales list', list.length >= 6 && list.some(t => t.status === 'FAILED') && list.some(t => t.status === 'SUCCESS'), list.length);
  check('and can be filtered', (await call('GET', '/api/bills/transactions?status=FAILED')).body.items.every(t => t.status === 'FAILED'));
  check('a service can be switched off', (await call('PUT', `/api/bills/services/${(await call('GET', '/api/bills/services?size=50')).body.items.find(s => s.code === 'DSTV').id}`, { ...(await call('GET', '/api/bills/services?size=50')).body.items.find(s => s.code === 'DSTV'), isAirtime: false, active: false })).status === 200 && (await sell('DSTV', '1', 5)).status === 400);
  check('a service of the company\'s own', (await call('POST', '/api/bills/services', { code: 'SCHOOLX', name: 'School X fees', merchant: 'SCHOOLX', product: 'SCHOOLX', needsValidation: false, isAirtime: false, needsProduct: false })).status === 200 && (await call('GET', '/api/bills/options')).body.services.some(s => s.code === 'SCHOOLX'));
  check('the same code twice is refused', (await call('POST', '/api/bills/services', { code: 'SCHOOLX', name: 'again', merchant: 'X', product: 'X', needsValidation: false, isAirtime: false, needsProduct: false })).status === 400);
} finally {
  server.close();
}
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
