// SMS: gateways (eSolutions, Nhume, Twilio, Africa's Talking, custom), reselling credits, refunds, receipts and reminders.
// Needs the system owner login from backend/config/application.yml, and the backend started with APP_SMS_OVERRIDE_URL=http://localhost:9198
// so that every gateway address is answered by the stand-in server below. node tests/sms-smoke.mjs
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const call = async (method, path, body, who) => {
  const headers = { 'Content-Type': 'application/json' };
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.company) headers['X-Company-Id'] = who.company;
  if (who?.branch) headers['X-Branch-Id'] = who.branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
};
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
const owner = { token: (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken };

// ---- a stand-in for every gateway: it checks the way each one is called, and fails on chosen numbers
const seen = [];
const server = createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    const raw = Buffer.concat(chunks).toString(); const url = req.url.split('?')[0], h = req.headers;
    seen.push({ method: req.method, url, auth: h.authorization, apiKey: h.apikey, custom: h['x-key'], type: h['content-type'], raw });
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const json = () => { try { return JSON.parse(raw); } catch { return {}; } };
    const form = () => Object.fromEntries(new URLSearchParams(raw));
    if (url.endsWith('/single') && req.method === 'POST') {
      if (h.authorization !== 'Basic ' + Buffer.from('esuser:espass').toString('base64')) return send(401, { status: 'FAILED', narrative: 'Bad credentials' });
      const b = json(); return b.destination === '263771111111' ? send(200, { status: 'FAILED', narrative: 'Insufficient credit' }) : send(200, { status: 'PENDING', messageId: 'es-' + b.messageReference });
    }
    if (/\/single\/[^/]+$/.test(url) && req.method === 'GET') return send(200, { status: 'DELIVERED', narrative: 'Delivered to handset' });
    if (url.endsWith('/sms/send')) { if (h.authorization !== 'Bearer nhume-key') return send(401, { error: 'bad key' }); const b = json(); return send(201, { data: { id: 'nh-' + b.to, status: 'queued' } }); }
    if (url.endsWith('/sms/balance')) return send(200, { data: { balance: 500 } });
    if (/\/sms\/messages\//.test(url)) return send(200, { data: { status: 'delivered', provider_message_id: 'p1' } });
    if (url.endsWith('/Messages.json')) { const f = form(); return f.To === '+263772222222' ? send(400, { code: 21211, message: 'Invalid To number' }) : send(201, { sid: 'SM' + f.To.slice(-6), status: 'queued' }); }
    if (/\/Messages\/SM\w+\.json$/.test(url)) return send(200, { status: 'undelivered' });
    if (url.endsWith('/Balance.json')) return send(200, { balance: '12.34', currency: 'USD' });
    if (url.endsWith('/version1/messaging')) { const f = form(); return f.to === '+263773333333' ? send(200, { SMSMessageData: { Message: 'Sent to 0/1', Recipients: [{ statusCode: 403, status: 'InvalidPhoneNumber', number: f.to }] } })
      : send(201, { SMSMessageData: { Message: 'Sent to 1/1', Recipients: [{ statusCode: 101, status: 'Success', messageId: 'ATXid_' + f.to.slice(-4), number: f.to }] } }); }
    if (url.endsWith('/version1/user')) return send(200, { UserData: { balance: 'KES 10.0000' } });
    if (url.endsWith('/custom/send')) { if (h['x-key'] !== 'abc') return send(403, { ok: false }); const b = json(); return send(200, { ok: b.to !== '263774444444' }); }
    send(404, { error: 'unknown ' + url });
  });
}).listen(9198);

const signup = async name => {
  const email = `${name}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `${name} ${run}`, companyName: `${name} Co`, baseCurrency: 'USD', fullName: 'Admin', email, password });
  const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token })).body;
  return { token, company: me.companyId, branch: me.companies[0].branches[0].id, tenantId: me.tenantId };
};
const org = await signup('Smsco'), other = await signup('Other');
const tenants = (await call('GET', '/api/platform/sms-credits', null, owner)).body;
const mine = tenants.find(t => t.organisation === `Smsco ${run}`).tenantId;

// ---- the owner connects gateways
let r = await call('GET', '/api/platform/sms', null, owner);
check('the owner sees the gateway types: eSolutions, Nhume, Twilio, Africa\'s Talking and a custom one', ['ESOLUTIONS', 'NHUME', 'TWILIO', 'AFRICASTALKING', 'CUSTOM_API'].every(t => r.body.types.some(x => x.id === t)), r.body.types?.map(t => t.id));
check('an organisation cannot see or change the gateways', (await call('GET', '/api/platform/sms', null, org)).status === 403 && (await call('GET', '/api/platform/sms-credits', null, org)).status === 403);
const make = (name, providerType, values, extra = {}) => call('POST', '/api/platform/sms', { name: name + ' ' + run, providerType, senderId: '', costPerSms: 0.02, values, defaultProvider: false, active: true, ...extra }, owner);
check('a gateway needs its keys', (await make('Bad', 'ESOLUTIONS', { baseUrl: 'https://bmg.example/api', username: 'u' })).status === 400);
await make('eSolutions', 'ESOLUTIONS', { baseUrl: 'https://bmg.example/api', username: 'esuser', password: 'espass' }, { senderId: 'AKERY', defaultProvider: true });
await make('Nhume', 'NHUME', { apiKey: 'nhume-key' }, { senderId: 'AKERYSMS' });
await make('Twilio', 'TWILIO', { accountSid: 'ACtest', authToken: 'twilio-token' }, { senderId: '+15005550006' });
await make('Africa\'s Talking', 'AFRICASTALKING', { username: 'atuser', apiKey: 'at-key' }, { costPerSms: 0.03 });
await make('Other gateway', 'CUSTOM_API', { url: 'https://sms.example/custom/send', headerName: 'X-Key', headerValue: 'abc', contentType: 'JSON', body: '{"from": "{{from}}", "to": "{{to}}", "message": "{{text}}"}', successContains: '"ok":true' }, { senderId: 'ACME' });
r = await call('GET', '/api/platform/sms', null, owner);
const providers = r.body.providers;
const P = name => providers.find(p => p.name === name + ' ' + run);
check('five gateways are saved, one of them the default', ['eSolutions', 'Nhume', 'Twilio', "Africa's Talking", 'Other gateway'].every(n => P(n)) && P('eSolutions').defaultProvider === true, providers.map(p => p.name));
check('keys are stored but never sent back', P('eSolutions').storedSecrets.includes('password') && !JSON.stringify(r.body).includes('espass') && !JSON.stringify(r.body).includes('twilio-token') && !JSON.stringify(r.body).includes('nhume-key'));

// ---- each gateway is called the way it expects
const test = async (name, to = '0775550001') => { seen.length = 0; return { r: (await call('POST', `/api/platform/sms/${P(name).id}/test`, { to, text: 'Hello from the test' }, owner)).body, sent: [...seen] }; };
let t = await test('eSolutions');
check('eSolutions: basic sign-in, JSON with originator, destination 2637…, a reference, an empty send time', t.r.ok === true && t.sent[0].url === '/api/single' && t.sent[0].auth === 'Basic ' + Buffer.from('esuser:espass').toString('base64')
  && (b => b.originator === 'AKERY' && b.destination === '263775550001' && b.messageText === 'Hello from the test' && b.messageReference.length === 10 && b.sendDateTime === '')(JSON.parse(t.sent[0].raw)), t);
t = await test('eSolutions', '0771111111');
check('eSolutions: a 200 reply that says FAILED is a failure, with its reason', t.r.ok === false && /Insufficient credit/.test(t.r.message), t.r);
t = await test('Nhume');
check('Nhume: bearer key and a JSON body with from, to and message, and its balance is read', t.r.ok === true && t.sent[0].url === '/api/v1/sms/send' && t.sent[0].auth === 'Bearer nhume-key' && JSON.parse(t.sent[0].raw).to === '263775550001' && JSON.parse(t.sent[0].raw).from === 'AKERYSMS' && /500/.test(t.r.balance), t);
t = await test('Twilio');
const twilio = new URLSearchParams(t.sent[0].raw);
check('Twilio: basic sign-in with the SID, form To with a plus, From and Body', t.r.ok === true && /\/Accounts\/ACtest\/Messages\.json$/.test(t.sent[0].url) && t.sent[0].auth === 'Basic ' + Buffer.from('ACtest:twilio-token').toString('base64')
  && twilio.get('To') === '+263775550001' && twilio.get('From') === '+15005550006' && twilio.get('Body') === 'Hello from the test' && /12\.34/.test(t.r.balance), t);
t = await test('Twilio', '0772222222');
check('Twilio: a refusal is reported in its own words', t.r.ok === false && /Invalid To number/.test(t.r.message), t.r);
t = await test('Africa\'s Talking');
const at = new URLSearchParams(t.sent[0].raw);
check('Africa\'s Talking: apiKey header, form username, to with a plus and message', t.r.ok === true && t.sent[0].apiKey === 'at-key' && at.get('username') === 'atuser' && at.get('to') === '+263775550001' && at.get('message') === 'Hello from the test' && !at.has('from'), t);
t = await test('Africa\'s Talking', '0773333333');
check('Africa\'s Talking: a status other than 100, 101 or 102 is a failure', t.r.ok === false && /InvalidPhoneNumber/.test(t.r.message), t.r);
t = await test('Other gateway');
check('Custom: the header, and a body filled in from the template', t.r.ok === true && t.sent[0].custom === 'abc' && JSON.parse(t.sent[0].raw).to === '263775550001' && JSON.parse(t.sent[0].raw).from === 'ACME', t);
t = await test('Other gateway', '0774444444');
check('Custom: a reply without the words the owner chose is a failure', t.r.ok === false, t.r);

// ---- selling credits
let sent = await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0771234567', text: 'Hello' }, org);
check('an organisation that has not been given SMS cannot send', sent.status === 403, sent);
const grant = (extra = {}) => call('PUT', `/api/platform/sms-credits/${mine}`, { enabled: true, providerId: P('eSolutions').id, credits: 0, ...extra }, owner);
r = await grant({ credits: 10, price: 5, currency: 'USD', note: 'First bundle', pricePerSms: 0.5, senderId: 'ACME', invoice: true });
check('the owner switches SMS on and sells 10 credits for 5 dollars, with an invoice', r.status === 200, r);
check('the organisation sees 10 credits', (await call('GET', '/api/sms', null, org)).body.balance === 10);
const invoices = (await call('GET', `/api/platform/billing/invoices?tenantId=${mine}`, null, owner)).body;
check('and an SMS invoice for 5.00 was raised', (Array.isArray(invoices) ? invoices : invoices.items ?? []).some(i => i.kind === 'SMS' && i.amount === 5), invoices);
check('the sale is in its history', (await call('GET', `/api/platform/sms-credits/${mine}/history`, null, owner)).body[0].change === 10);

// ---- sending
const quote = await call('POST', '/api/sms/quote', { audience: 'LIST', numbers: '0771234567, +263 77 123 4568, abc', text: 'Hello {company}' }, org);
check('a quote counts the usable numbers and the credits, and drops what is not a number', quote.body.recipients === 2 && quote.body.credits === 2 && quote.body.enough === true && quote.body.example === 'Hello Smsco Co', quote.body);
seen.length = 0;
sent = await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0771234567, +263 77 123 4568', text: 'Hello {company}' }, org);
check('two messages are sent and cost two credits', sent.body.queued === 2 && (await call('GET', '/api/sms', null, org)).body.balance === 8, sent.body);
let msgs = (await call('GET', '/api/sms/messages', null, org)).body;
check('both are recorded as sent, with the organisation\'s own sender name', msgs.total === 2 && msgs.items.every(m => m.status === 'SENT') && seen.filter(s => s.url === '/api/single').every(s => JSON.parse(s.raw).originator === 'ACME'), [msgs.items, seen.map(s => s.raw)]);
const long = 'x'.repeat(170);
await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0771234567', text: long }, org);
check('a message over 160 characters is two parts and costs two credits', (await call('GET', '/api/sms', null, org)).body.balance === 6);
await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0771234567', text: 'Moyo ā ' + 'y'.repeat(70) }, org);
check('a message with a character outside the standard alphabet is counted in 70s: two credits for 77 characters', (await call('GET', '/api/sms', null, org)).body.balance === 4);
check('a list with no usable number is refused', (await call('POST', '/api/sms/send', { audience: 'LIST', numbers: 'abc, 12', text: 'Hi' }, org)).status === 400);

// ---- a refusal gives the credit back
sent = await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0771111111', text: 'This will be refused' }, org);
msgs = (await call('GET', '/api/sms/messages?status=FAILED', null, org)).body;
check('a message the gateway refuses is marked failed with its reason', msgs.total === 1 && /Insufficient credit/.test(msgs.items[0].error), msgs);
check('and its credit is returned', (await call('GET', '/api/sms', null, org)).body.balance === 4);
check('the owner sees the return in the history', (await call('GET', `/api/platform/sms-credits/${mine}/history`, null, owner)).body.some(h => /Returned/.test(h.note ?? '')));
r = await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0771234567, 0771234568, 0771234569, 0771234570, 0771234571', text: 'Five messages' }, org);
check('sending to more people than there are credits stops when they run out and says so', r.body.queued === 4 && r.body.refused === 1 && /credit/.test(r.body.reason), r.body);
check('credits are never negative', (await call('GET', '/api/sms', null, org)).body.balance === 0);
r = await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0771234567', text: 'One more' }, org);
check('with no credits nothing is queued', r.body.queued === 0 && /credit/.test(r.body.reason), r.body);

// ---- delivery reports
await grant({ credits: 20, price: 8, currency: 'USD' });
check('the other organisation cannot see this one\'s messages', (await call('GET', '/api/sms/messages', null, other)).body.total === 0);
r = await call('POST', '/api/sms/refresh', null, org);
check('asking the gateway marks delivered messages as delivered', r.body.changed >= 1 && (await call('GET', '/api/sms/messages?status=DELIVERED', null, org)).body.total >= 1, r.body);

// ---- the gateway can be changed for one organisation
const moved = await grant({ providerId: P('Nhume').id });
seen.length = 0;
const viaNhume = await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0779998888', text: 'Via Nhume' }, org);
check('after the owner moves the organisation to Nhume, its messages go there', seen.some(s => s.url === '/api/v1/sms/send' && JSON.parse(s.raw).to === '263779998888'), [moved, viaNhume, seen.map(s => s.url), P('Nhume')]);
await grant({ providerId: P('Twilio').id });
seen.length = 0; await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0779998888', text: 'Via Twilio' }, org);
check('and to Twilio, with the organisation\'s sender name', seen.some(s => /Messages\.json$/.test(s.url) && new URLSearchParams(s.raw).get('From') === 'ACME'), seen.map(s => s.raw));
check('a gateway that has sent messages cannot be deleted', (await call('DELETE', `/api/platform/sms/${P('Nhume').id}`, null, owner)).status === 400);

// ---- loans: receipts and reminders
await grant({ providerId: P('eSolutions').id, credits: 0 });
await call('POST', '/api/accounts/standard', null, org); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }, org);
const today = new Date().toISOString().slice(0, 10), plus = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
// a due date that falls on a weekend moves to the next working day, so the loans are due on a weekday
let DUE = 10;
while ([0, 6].includes(new Date(plus(DUE) + 'T12:00:00Z').getUTCDay())) DUE++;
const bank = (await call('GET', '/api/lending/options', null, org)).body.accounts.find(a => a.name.startsWith('1110 ')).id;
const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 5, rateFrequency: 'PER_MONTH', method: 'REDUCING', repaymentFrequency: 'MONTHLY', instalments: 3, penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
await call('POST', '/api/lending/products', { name: 'Small', currencyCode: 'USD', minAmount: 10, maxAmount: 9000, ...terms, active: true }, org);
const product = (await call('GET', '/api/lending/products', null, org)).body.items[0];
const client = (await call('POST', '/api/lending/clients', { fullName: 'Tendai Moyo', phone: '0771234567', nationalId: `63-${run} A 42`, city: 'Harare' }, org)).body.id;
await call('POST', `/api/lending/clients/${client}/decision`, { status: 'APPROVED' }, org);
const loan = (await call('POST', '/api/lending/applications', { clientId: client, productId: product.id, amount: 600, currencyCode: 'USD', purpose: 'Stock', firstDueDate: plus(DUE), terms }, org)).body.id;
await call('POST', `/api/lending/applications/${loan}/approve`, {}, org);
await call('PUT', '/api/settings/COMPANY', { 'sms.receipt': 'true', 'sms.disbursed': 'true' }, org);
const left = (await call('GET', '/api/sms', null, org)).body.balance;
await grant({ credits: -left, note: 'Taken back' });
check('with no credits left, a payout still goes through', (await call('POST', `/api/lending/applications/${loan}/disburse`, { accountId: bank, date: today }, org)).status === 200);
await new Promise(r => setTimeout(r, 1500));
check('and no SMS was sent or charged for it', (await call('GET', '/api/sms/messages', null, org)).body.items.every(m => m.purpose !== 'PAYOUT') && (await call('GET', '/api/sms', null, org)).body.balance === 0);
const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await new Promise(r => setTimeout(r, 250)); } };
await grant({ credits: 10, price: 4, currency: 'USD' });
const loan2 = (await call('POST', '/api/lending/applications', { clientId: client, productId: product.id, amount: 300, currencyCode: 'USD', purpose: 'Stock', firstDueDate: plus(DUE), terms }, org)).body.id;
await call('POST', `/api/lending/applications/${loan2}/approve`, {}, org);
await call('POST', `/api/lending/applications/${loan2}/disburse`, { accountId: bank, date: today }, org);
const payout = await waitFor(async () => (await call('GET', '/api/sms/messages', null, org)).body.items.find(m => m.purpose === 'PAYOUT'));
check('with credits, a payout tells the client the amount and the first due date', payout && /USD 300\.00/.test(payout.body) && payout.body.includes(plus(DUE)) && payout.body.startsWith('Dear Tendai'), payout);
const pay = await call('POST', `/api/lending/applications/${loan2}/repayments`, { accountId: bank, date: today, amount: 50 }, org);
const receipt = await waitFor(async () => (await call('GET', '/api/sms/messages', null, org)).body.items.find(m => m.purpose === 'RECEIPT'));
check('a repayment sends the receipt, with its number, amount and balance', receipt && receipt.body.includes(pay.body.receipt) && /USD 50\.00/.test(receipt.body) && /Balance USD/.test(receipt.body), receipt);
const before = (await call('GET', '/api/sms', null, org)).body.balance;
let rem = await call('POST', '/api/sms/reminders', { date: plus(DUE - 3) }, org);
check('3 days before the due date a reminder goes to each loan with something due: two loans, two reminders', rem.body.sent === 2, rem.body);
rem = await call('POST', '/api/sms/reminders', { date: plus(DUE - 3) }, org);
check('running it again sends nobody twice', rem.body.sent === 0 && rem.body.skipped >= 2, rem.body);
check('each reminder costs a credit', (await call('GET', '/api/sms', null, org)).body.balance === before - 2);
rem = await call('POST', '/api/sms/reminders', { date: plus(DUE + 1) }, org);
const late = (await call('GET', '/api/sms/messages?q=days late', null, org)).body;
check('a day after the due date, the "days late" reminder goes', rem.body.sent === 2 && late.total === 2 && /1 days late/.test(late.items[0].body), [rem.body, late]);
check('a day more than a month away is refused', (await call('POST', '/api/sms/reminders', { date: plus(90) }, org)).status === 400);

// ---- what the owner earned
const summary = (await call('GET', '/api/platform/sms-credits/summary', null, owner)).body;
check('the owner\'s summary shows credits sold, what they earned, what was sent and what the gateways cost', summary.creditsSold >= 40 && summary.revenue >= 17 && summary.segmentsSent > 5 && summary.gatewayCost > 0, summary);
await grant({ enabled: false });
check('switching an organisation off stops its sending', (await call('POST', '/api/sms/send', { audience: 'LIST', numbers: '0771234567', text: 'Off' }, org)).status === 403);
server.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
