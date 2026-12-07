// Platform email, sign-up verification and bulk email credits.
// Start the backend with MAIL_API_OVERRIDE=http://localhost:8097 and MAIL_ALLOW_PRIVATE=true, then: node tests/email-smoke.mjs
// Nothing is sent to a real provider. Providers created here are removed at the end.
import { createServer } from 'node:http';
import { createServer as createSocket } from 'node:net';
import { readFileSync } from 'node:fs';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`${key}:\\s*["']?([^"'\\r\\n]+)`))[1];
let failures = 0, refuse = false;
const mails = [];
const stub = createServer((req, res) => {
  let body = '';
  req.on('data', d => body += d);
  req.on('end', () => {
    mails.push({ headers: req.headers, body });
    res.writeHead(refuse ? 401 : 202).end(refuse ? 'bad key' : '{}');
  });
});
await new Promise(r => stub.listen(8097, r));

let smtpMessages = 0;
const smtp = createSocket(socket => {
  let data = false, buffer = '';
  socket.write('220 test\r\n');
  socket.on('data', chunk => {
    buffer += chunk.toString();
    let at;
    while ((at = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      if (data) {
        if (line === '.') { data = false; smtpMessages++; socket.write('250 ok\r\n'); }
      } else if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    }
  });
});
await new Promise(r => smtp.listen(8096, r));

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}
const login = async (identifier, pw) => (await call('POST', '/api/public/login', { identifier, password: pw })).body.accessToken;
const wait = ms => new Promise(r => setTimeout(r, ms));

const owner = await login(value('username'), value('password'));
const before = (await call('GET', '/api/platform/email', null, owner)).body;
check('owner sees provider types', before.types.length >= 19, before.types?.length);
const created = [];
try {
  const save = (type, values, extra = {}) => call('POST', '/api/platform/email',
    { name: `${type} ${run}`, providerType: type, fromAddress: 'no-reply@example.com', fromName: 'Akery', values, defaultSender: false, active: true, ...extra }, owner);
  check('missing key refused', (await save('SENDGRID', {})).status === 400);

  const fields = { apiKey: 'test-key-123', apiSecret: 'test-secret', domain: 'mg.example.com', region: 'US', url: 'https://api.example.com/send' };
  const apiTypes = before.types.filter(t => t.fields.some(f => f.key === 'apiKey'));
  for (const t of apiTypes) await save(t.id, fields);
  await save('CUSTOM_API', { url: 'https://api.example.com/send', headerName: 'Authorization', headerValue: 'Bearer test-key-123', body: '{"to":"{{to}}","message":"{{text}}"}' });
  let view = (await call('GET', '/api/platform/email', null, owner));
  const mine = view.body.providers.filter(p => p.name.endsWith(run));
  created.push(...mine.map(p => p.id));
  check('all API providers saved', mine.length === apiTypes.length + 1, mine.length);
  check('keys never returned', !view.text.includes('test-key-123') && !view.text.includes('test-secret'));
  for (const p of mine) {
    const n = mails.length;
    const t = await call('POST', `/api/platform/email/${p.id}/test`, { to: 'someone@example.com' }, owner);
    check(`${p.providerType} sends`, t.status === 200 && mails.length === n + 1 && decodeURIComponent(mails[n].body).includes('someone@example.com'), t.body);
  }
  await save('SMTP', { host: 'localhost', port: '8096', security: 'NONE', username: 'u', password: '' });
  const relay = (await call('GET', '/api/platform/email', null, owner)).body.providers.find(p => p.name === `SMTP ${run}`);
  created.push(relay.id);
  const relayed = await call('POST', `/api/platform/email/${relay.id}/test`, { to: 'someone@example.com' }, owner);
  check('SMTP sends', relayed.status === 200 && smtpMessages === 1, relayed.body);
  const nhume = mine.find(p => p.providerType === 'NHUME');
  await call('POST', `/api/platform/email/${nhume.id}/test`, { to: 'someone@example.com' }, owner);
  const sentToNhume = mails.at(-1), fieldsSent = JSON.parse(sentToNhume.body);
  check('Nhume request matches its documentation', sentToNhume.headers.authorization === 'Bearer test-key-123'
    && ['from', 'from_name', 'to', 'subject', 'html', 'text'].every(k => typeof fieldsSent[k] === 'string'), fieldsSent);
  const resend = mine.find(p => p.providerType === 'RESEND');
  await call('PUT', `/api/platform/email/${resend.id}`, { name: resend.name, providerType: 'RESEND', fromAddress: 'no-reply@example.com', fromName: 'Akery', values: {}, defaultSender: true, active: true }, owner);
  await call('PUT', '/api/platform/email/options', { verifyEmail: true }, owner);

  // sign-up verification
  check('verification is required', (await call('GET', '/api/public/signup/requirements')).body.verifyEmail === true);
  const email = `v-${run}@example.com`;
  const signup = token => call('POST', '/api/public/signup', { organisationName: `Org ${run}`, companyName: 'Co', baseCurrency: 'USD', businessCategoryId: null, fullName: 'Vee', email, password, verificationToken: token });
  check('sign-up without code refused', (await signup(null)).status === 400);
  let n = mails.length;
  check('code sent', (await call('POST', '/api/public/signup/code', { email })).status === 200 && mails.length === n + 1);
  const code = JSON.parse(mails[n].body).subject.match(/\d{6}/)[0];
  check('second code too soon refused', (await call('POST', '/api/public/signup/code', { email })).status === 429);
  check('wrong code refused', (await call('POST', '/api/public/signup/verify', { email, code: code === '000000' ? '000001' : '000000' })).status === 400);
  const ok = await call('POST', '/api/public/signup/verify', { email, code });
  check('right code accepted', ok.status === 200 && ok.body.token, ok.body);
  check('forged token refused', (await signup('nonsense')).status === 400);
  const done = await signup(ok.body.token);
  check('verified sign-up works', done.status === 200, done.body);

  // reselling and bulk email
  const org = await login(email, password);
  check('subscriber cannot see providers', (await call('GET', '/api/platform/email', null, org)).status === 403);
  check('subscriber cannot see credits', (await call('GET', '/api/platform/email-credits', null, org)).status === 403);
  const bulk = { subject: 'Hello', body: 'Dear {name}, news', audience: 'LIST', addresses: 'a@example.com, b@example.com', replyTo: null };
  check('bulk refused until enabled', (await call('POST', '/api/bulk-email', bulk, org)).status === 403);
  const account = (await call('GET', '/api/platform/email-credits', null, owner)).body.find(a => a.organisation === `Org ${run}`);
  const grant = credits => call('PUT', `/api/platform/email-credits/${account.tenantId}`, { enabled: true, providerId: null, credits, price: 5, currency: 'USD', note: 'test' }, owner);
  check('grant credits', (await grant(3)).status === 200);
  check('cannot remove more than held', (await grant(-10)).status === 400);
  n = mails.length;
  const sent = await call('POST', '/api/bulk-email', bulk, org);
  check('campaign queued', sent.status === 200 && sent.body.queued === 2, sent.body);
  await wait(1500);
  let o = (await call('GET', '/api/bulk-email', null, org)).body;
  check('campaign delivered, credits used', mails.length === n + 2 && o.balance === 1 && o.campaigns[0].status === 'SENT', o);
  check('not enough credits refused', (await call('POST', '/api/bulk-email', bulk, org)).status === 400);
  refuse = true;
  await call('POST', '/api/bulk-email', { ...bulk, addresses: 'c@example.com' }, org);
  await wait(1500);
  o = (await call('GET', '/api/bulk-email', null, org)).body;
  check('failed send returns the credit', o.balance === 1 && o.campaigns[0].status === 'FAILED', o);
  refuse = false;
  // Replies must reach the sender whichever provider carries the campaign.
  await grant(mine.length);
  for (const p of mine.filter(p => p.providerType !== 'CUSTOM_API')) {
    await call('PUT', `/api/platform/email-credits/${account.tenantId}`, { enabled: true, providerId: p.id, credits: 0, price: null, currency: null, note: null }, owner);
    n = mails.length;
    await call('POST', '/api/bulk-email', { ...bulk, addresses: 'r@example.com', replyTo: 'replies@example.com' }, org);
    await wait(700);
    check(`${p.providerType} carries reply-to`, mails[n]?.body.includes('replies@example.com'), mails[n]?.body.slice(0, 200));
  }
  const history = (await call('GET', `/api/platform/email-credits/${account.tenantId}/history`, null, owner)).body;
  check('credit history kept', history.length > 4, history);
} finally {
  for (const id of created) await call('DELETE', `/api/platform/email/${id}`, null, owner);
  await call('PUT', '/api/platform/email/options', { verifyEmail: before.verifyEmail }, owner);
  stub.close();
  smtp.close();
}
check('verification off again with no provider', (await call('GET', '/api/public/signup/requirements')).body.verifyEmail === false);
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
