// The wallet: bank and mobile-money top-ups with proof and unique references, cash recorded by the owner, buying credits, and bulk messages to every kind of client.
// Needs the system owner login from backend/config/application.yml. node tests/wallet-smoke.mjs
import { readFileSync } from 'node:fs';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const call = async (method, path, body, who) => {
  const headers = {};
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.company) headers['X-Company-Id'] = who.company;
  if (who?.branch) headers['X-Branch-Id'] = who.branch;
  let payload = body;
  if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(BASE + path, { method, headers, body: payload });
  const ct = res.headers.get('content-type') ?? '';
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b, type: ct, length: t.length };
};
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
const owner = { token: (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken };
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

async function org(label) {
  const email = `wal-${label}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Wallet ${label} ${run}`, companyName: `Co ${label}`, baseCurrency: 'USD', fullName: `Admin ${label}`, email, password });
  const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token })).body;
  const who = { token, company: me.companyId, branch: me.companies[0].branches[0].id };
  const tenants = (await call('GET', '/api/platform/sms-credits', null, owner)).body;
  who.tenantId = tenants.find(t => t.organisation === `Wallet ${label} ${run}`).tenantId;
  return who;
}
const A = await org('a'), B = await org('b');

// ---- where organisations pay
const acc = async (kind, name, number, currency = 'USD', extra = {}) => (await call('POST', '/api/platform/wallet/accounts', { kind, name: `${name} ${run}`, accountNumber: number, currency, active: true, sortOrder: 1, bankName: kind === 'BANK' ? 'Test Bank' : null, accountName: 'Akery Test', ...extra }, owner));
check('the owner adds a bank account', (await acc('BANK', 'Bank USD', '1000200030')).status === 200);
check('and a mobile money number', (await acc('ECOCASH', 'EcoCash', '0771234567')).status === 200);
check('and a bank account in ZWG', (await acc('BANK', 'Bank ZWG', '5550001111', 'ZWG')).status === 200);
check('an unknown kind is refused', (await acc('PAYPAL', 'x', '1')).status === 400);
check('an organisation cannot add one', (await call('POST', '/api/platform/wallet/accounts', { kind: 'BANK', name: 'x', accountNumber: '1', currency: 'USD', active: true, sortOrder: 0 }, A)).status === 403);
const accounts = (await call('GET', '/api/platform/wallet/accounts', null, owner)).body.filter(a => a.name.endsWith(run));
const bank = accounts.find(a => a.name.startsWith('Bank USD')).id, eco = accounts.find(a => a.name.startsWith('EcoCash')).id, zwg = accounts.find(a => a.name.startsWith('Bank ZWG')).id;

const ov = (await call('GET', '/api/wallet', null, A)).body;
check('a new wallet is empty and lists the accounts to pay into', ov.balance === 0 && ov.accounts.some(a => a.id === bank) && ov.accounts.some(a => a.id === eco), ov);
check('the ways to pay are offered', ov.methods.BANK_TRANSFER === 'BANK' && ov.methods.ECOCASH === 'ECOCASH', ov.methods);

const topup = (who, fields, file = PNG) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) f.append(k, String(v));
  if (file) f.append('proof', new Blob([file], { type: 'image/png' }), 'proof.png');
  return call('POST', '/api/wallet/topups', f, who);
};
const today = new Date().toISOString().slice(0, 10);
const base = { method: 'BANK_TRANSFER', paymentAccountId: bank, amount: 50, currency: 'USD', paidOn: today, payerName: 'Tendai' };

// ---- the checks on a payment
check('a bank transfer with proof is accepted', (await topup(A, { ...base, reference: `FT26-${run}-1`, statementReference: `ST-${run}-1` })).status === 200);
const dup = await topup(B, { ...base, reference: `ft26 ${run} 1` });
check('the same reference, written differently, is refused', dup.status === 400 && /already used/i.test(JSON.stringify(dup.body)), dup.body);
const dupStmt = await topup(B, { ...base, reference: `FT26-${run}-other`, statementReference: `st ${run} 1` });
check('the same statement reference on the same account is refused', dupStmt.status === 400 && /statement/i.test(JSON.stringify(dupStmt.body)), dupStmt.body);
check('proof is required', (await topup(A, { ...base, reference: `NOPROOF-${run}` }, null)).status === 400);
check('a reference that is too short is refused', (await topup(A, { ...base, reference: 'AB' })).status === 400);
check('mobile money cannot be paid into a bank account', (await topup(A, { ...base, method: 'ECOCASH', reference: `EC-WRONG-${run}` })).status === 400);
check('the currency must match the account', (await topup(A, { ...base, currency: 'ZWG', reference: `CUR-${run}` })).status === 400);
check('a date in the future is refused', (await topup(A, { ...base, reference: `FUT-${run}`, paidOn: '2099-01-01' })).status === 400);
check('cash cannot be sent from the organisation', (await topup(A, { ...base, method: 'CASH', reference: `CASH-${run}` })).status === 400);
check('a file that is not a picture or document is refused', (await topup(A, { ...base, reference: `TXT-${run}` }, Buffer.from('MZ not a picture'))).status === 400);
check('EcoCash with a screenshot and reference is accepted', (await topup(A, { method: 'ECOCASH', paymentAccountId: eco, amount: 20, currency: 'USD', paidOn: today, reference: `MP260101.1234.${run}`, payerAccount: '0772000111' })).status === 200);
check('the EcoCash reference cannot be used by anyone else', (await topup(B, { method: 'ECOCASH', paymentAccountId: eco, amount: 20, currency: 'USD', reference: `mp260101 1234 ${run}` })).status === 400);

const mine = (await call('GET', '/api/wallet', null, A)).body;
const first = mine.topups.find(t => t.reference === `FT26-${run}-1`), second = mine.topups.find(t => t.method === 'ECOCASH');
check('both are waiting and nothing is in the wallet yet', mine.balance === 0 && first.status === 'PENDING' && second.status === 'PENDING' && first.proofId, mine.topups);
const own = await call('GET', `/api/wallet/topups/${first.id}/proof`, null, A);
check('the organisation can see its own proof', own.status === 200 && own.type.startsWith('image/'), [own.status, own.type]);
check('another organisation cannot', (await call('GET', `/api/wallet/topups/${first.id}/proof`, null, B)).status === 404);
check('an organisation cannot open the owner screens', (await call('GET', '/api/platform/wallet/topups', null, A)).status === 403 && (await call('POST', `/api/platform/wallet/topups/${first.id}/approve`, {}, A)).status === 403);

// ---- the owner checks and loads
const waiting = (await call('GET', '/api/platform/wallet/topups?status=PENDING', null, owner)).body.filter(t => t.tenantId === A.tenantId);
check('the owner sees both, with the organisation and the account', waiting.length === 2 && waiting.every(t => t.organisation.includes(run) && t.accountName), waiting);
const ownerProof = await call('GET', `/api/platform/wallet/proofs/${waiting[0].proofId}`, null, owner);
check('and opens the proof', ownerProof.status === 200 && ownerProof.type.startsWith('image/'), [ownerProof.status, ownerProof.type]);
check('the owner screen only opens proofs of payment', (await call('GET', '/api/platform/wallet/proofs/1', null, owner)).status === 404);
const approve = await call('POST', `/api/platform/wallet/topups/${first.id}/approve`, { note: 'Seen on the statement' }, owner);
check('loading a USD payment puts that amount in the wallet', approve.status === 200 && approve.body.balance === 50, approve.body);
check('loading it twice does nothing more', (await call('POST', `/api/platform/wallet/topups/${first.id}/approve`, {}, owner)).status === 400 && (await call('GET', '/api/wallet', null, A)).body.balance === 50);
const refuse = await call('POST', `/api/platform/wallet/topups/${second.id}/reject`, { note: 'We cannot find this message on the EcoCash statement' }, owner);
check('a payment can be refused with a reason', refuse.status === 200);
check('a refusal needs a reason', (await call('POST', `/api/platform/wallet/topups/${second.id}/reject`, {}, owner)).status === 400);
const after = (await call('GET', '/api/wallet', null, A)).body;
check('the organisation sees the reason and the balance is unchanged', after.topups.find(t => t.id === second.id).status === 'REJECTED' && after.topups.find(t => t.id === second.id).decisionNote.includes('EcoCash') && after.balance === 50);
check('after a refusal the reference can be sent again, corrected', (await topup(A, { method: 'ECOCASH', paymentAccountId: eco, amount: 20, currency: 'USD', reference: `MP260101.1234.${run}` })).status === 200);

// ---- withdrawing, other currencies, the limit
const w = await topup(A, { ...base, reference: `WITHDRAW-${run}`, amount: 5 });
const wid = (await call('GET', '/api/wallet', null, A)).body.topups.find(t => t.reference === `WITHDRAW-${run}`).id;
check('a waiting payment can be withdrawn', (await call('POST', `/api/wallet/topups/${wid}/cancel`, {}, A)).status === 200);
check('and sent again with the same reference', (await topup(A, { ...base, reference: `WITHDRAW-${run}`, amount: 5 })).status === 200);
const zw = await topup(A, { method: 'BANK_TRANSFER', paymentAccountId: zwg, amount: 1000, currency: 'ZWG', paidOn: today, reference: `ZWG-${run}-1` });
const zid = (await call('GET', '/api/wallet', null, A)).body.topups.find(t => t.reference === `ZWG-${run}-1`)?.id;
check('a ZWG payment is accepted', zw.status === 200 && zid, zw.body);
check('it cannot be loaded without saying how many dollars it is worth', (await call('POST', `/api/platform/wallet/topups/${zid}/approve`, {}, owner)).status === 400);
check('with the dollars worked out it is loaded', (await call('POST', `/api/platform/wallet/topups/${zid}/approve`, { credited: 12.5, note: 'At 80' }, owner)).body.balance === 62.5);
const limit = [];
for (let i = 0; i < 6; i++) limit.push((await topup(A, { ...base, reference: `LIM-${run}-${i}`, amount: 1 })).status);
check('no more than five payments can wait at once', limit.filter(s => s === 200).length <= 5 && limit.includes(400), limit);

// ---- cash goes to the owner
check('cash is recorded by the owner and loaded at once', (await call('POST', '/api/platform/wallet/cash', { tenantId: A.tenantId, amount: 10, receipt: `RC-${run}`, note: 'Paid at the office' }, owner)).body.balance === 72.5);
check('the same receipt number cannot be used twice', (await call('POST', '/api/platform/wallet/cash', { tenantId: A.tenantId, amount: 10, receipt: `rc ${run}` }, owner)).status === 400);
check('an organisation cannot record cash', (await call('POST', '/api/platform/wallet/cash', { tenantId: A.tenantId, amount: 999 }, A)).status === 403);
check('cash without a receipt number gets one of its own', (await call('POST', '/api/platform/wallet/cash', { tenantId: A.tenantId, amount: 2.5 }, owner)).body.balance === 75);

// ---- buying credits
await call('PUT', '/api/platform/wallet/prices', { sms: null, email: null }, owner);
check('SMS is not on yet, so credits cannot be bought', (await call('POST', '/api/wallet/buy-credits', { kind: 'SMS', credits: 10 }, A)).status === 400);
await call('PUT', `/api/platform/sms-credits/${A.tenantId}`, { enabled: true, providerId: null, credits: 0, pricePerSms: 0.02 }, owner);
await call('PUT', `/api/platform/email-credits/${A.tenantId}`, { enabled: true, providerId: null, credits: 0 }, owner);
check('email has no price until the owner sets one', (await call('POST', '/api/wallet/buy-credits', { kind: 'EMAIL', credits: 10 }, A)).status === 400);
check('the owner sets the email price', (await call('PUT', '/api/platform/wallet/prices', { sms: 0.03, email: 0.01 }, owner)).status === 200);
const buySms = await call('POST', '/api/wallet/buy-credits', { kind: 'SMS', credits: 100 }, A);
check('100 SMS credits at the organisation\'s own price of 0.02 cost 2.00', buySms.status === 200 && buySms.body.cost === 2 && buySms.body.balance === 73, buySms.body);
const buyMail = await call('POST', '/api/wallet/buy-credits', { kind: 'EMAIL', credits: 200 }, A);
check('200 email credits at 0.01 cost 2.00', buyMail.status === 200 && buyMail.body.cost === 2 && buyMail.body.balance === 71, buyMail.body);
const credits = (await call('GET', '/api/wallet', null, A)).body.credits;
check('the credits are in the organisation\'s accounts', credits.sms === 100 && credits.email === 200, credits);
check('more than the wallet holds is refused', (await call('POST', '/api/wallet/buy-credits', { kind: 'SMS', credits: 1000000 }, A)).status === 400);
check('an organisation with no wallet money cannot buy', (await call('POST', '/api/wallet/buy-credits', { kind: 'SMS', credits: 1 }, B)).status === 400);
check('the owner can correct a wallet', (await call('POST', '/api/platform/wallet/adjust', { tenantId: A.tenantId, amount: -1, note: 'Fee taken twice' }, owner)).body.balance === 70);
check('but not take away more than it holds', (await call('POST', '/api/platform/wallet/adjust', { tenantId: A.tenantId, amount: -5000, note: 'x' }, owner)).status === 400);
const hist = (await call('GET', '/api/wallet', null, A)).body.transactions;
check('the history adds up to the balance', Math.round(hist.reduce((s, x) => s + x.amount, 0) * 100) === 7000 && hist[0].balanceAfter === 70, hist.length);
const board = (await call('GET', '/api/platform/wallet/wallets', null, owner)).body.find(x => x.tenantId === A.tenantId);
check('the owner sees loaded, spent and waiting', board.balance === 70 && board.loaded === 75 && board.spent === 4 && board.pending >= 1, board);

// ---- bulk messages to every kind of client
const customer = (await call('POST', '/api/customers', { name: `Buyer ${run}`, phone: '0771112222', email: `buyer-${run}@example.test`, paymentTermsDays: 30, active: true }, A));
await call('POST', '/api/suppliers', { name: `Seller ${run}`, phone: '0773334444', email: `seller-${run}@example.test`, paymentTermsDays: 30, active: true }, A);
await call('POST', '/api/lending/clients', { fullName: `Loan Client ${run}`, phone: '0775556666', email: `client-${run}@example.test`, nationalId: `ID-${run}`, city: 'Harare' }, A);
const quote = aud => call('POST', '/api/sms/quote', { audience: aud, text: 'Hello {name}, from {company}' }, A);
const q1 = await quote('CUSTOMERS'), q2 = await quote('SUPPLIERS'), q3 = await quote('LOAN_CLIENTS');
check('SMS can go to every customer with a phone number', q1.status === 200 && q1.body.recipients === 1 && q1.body.example.startsWith('Hello Buyer'), q1.body);
check('to every supplier', q2.status === 200 && q2.body.recipients === 1 && q2.body.example.startsWith('Hello Seller'), q2.body);
check('and to every loan client', q3.status === 200 && q3.body.recipients === 1 && q3.body.example.startsWith('Hello Loan'), q3.body);
const sent = await call('POST', '/api/sms/send', { audience: 'CUSTOMERS', text: 'Special offer this week from {company}' }, A);
check('a send to customers is queued', sent.status === 200 && sent.body.queued === 1, sent.body);
const mail = (await call('GET', '/api/bulk-email', null, A)).body;
check('email counts customers, suppliers and loan clients', mail.customers === 1 && mail.suppliers === 1 && mail.loanClients === 1, mail);
const mailSend = await call('POST', '/api/bulk-email', { subject: 'Hello', body: 'Dear {name}, news from us.', audience: 'LOAN_CLIENTS', addresses: '', replyTo: `wal-a-${run}@example.test` }, A);
check('an email to loan clients is accepted as an audience (it stops only because no email provider is connected)', mailSend.status === 403 && /not switched on/i.test(JSON.stringify(mailSend.body)), mailSend.body);
check('an organisation that is not switched on is refused', (await call('POST', '/api/sms/send', { audience: 'CUSTOMERS', text: 'x' }, B)).status === 403);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
