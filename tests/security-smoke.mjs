// Forgot password and per-computer limits. Start the backend with
//   MAIL_API_OVERRIDE=http://localhost:8097 FAILED_LOGINS_PER_15_MIN=1000 SIGNUPS_PER_HOUR=1000
// then: node tests/security-smoke.mjs        
// For the limits: restart with APP_THROTTLE_FAILEDLOGINS=3 APP_THROTTLE_SIGNUPSPERHOUR=2, empty the
// throttle_event table, then: node tests/security-smoke.mjs limits
// Any email provider created here is removed at the end.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`${key}:\\s*["']?([^"'\\r\\n]+)`))[1];
let failures = 0;
const mails = [];
const stub = createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { mails.push(b); res.writeHead(202).end('{}'); }); });
await new Promise(r => stub.listen(8097, r));

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const signIn = (identifier, pw) => call('POST', '/api/public/login', { identifier, password: pw });
const signup = email => call('POST', '/api/public/signup', { organisationName: `Sec ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Sam', email, password });

if (!process.argv.includes('limits')) {
const owner = (await signIn(value('username'), value('password'))).body.accessToken;
const before = (await call('GET', '/api/platform/email', null, owner)).body;
let provider;
try {
  const email = `sec-${run}@example.com`;
  check('account created', (await signup(email)).status === 200);
  check('reset unavailable without email set up', before.providers.length || (await call('POST', '/api/public/password/forgot', { email })).status === 400);
  await call('PUT', '/api/platform/email/options', { verifyEmail: false }, owner);
  await call('POST', '/api/platform/email', { name: `Reset ${run}`, providerType: 'RESEND', fromAddress: 'no-reply@example.com', fromName: 'Akery', values: { apiKey: 'k' }, defaultSender: true, active: true }, owner);
  provider = (await call('GET', '/api/platform/email', null, owner)).body.providers.find(p => p.name === `Reset ${run}`).id;

  const old = (await signIn(email, password)).body;
  for (let i = 0; i < 5; i++) await signIn(email, 'wrong-password-here');
  check('account locks after five wrong passwords', (await signIn(email, password)).status === 401);

  let n = mails.length;
  check('unknown address answers the same', (await call('POST', '/api/public/password/forgot', { email: `nobody-${run}@example.com` })).status === 200);
  await wait(800);
  check('and sends nothing', mails.length === n);
  check('code requested', (await call('POST', '/api/public/password/forgot', { email })).status === 200);
  await wait(1200);
  check('code emailed', mails.length === n + 1, mails.length - n);
  const code = JSON.parse(mails[n]).subject.match(/\d{6}/)[0];
  const reset = (c, pw) => call('POST', '/api/public/password/reset', { email, code: c, password: pw });
  check('wrong code refused', (await reset(code === '000000' ? '000001' : '000000', 'Brand-new-pass-1')).status === 400);
  check('weak password refused and code kept', (await reset(code, 'short')).status === 400);
  check('password changed', (await reset(code, 'Brand-new-pass-1')).status === 200);
  check('code cannot be used again', (await reset(code, 'Another-pass-22')).status === 400);
  check('new password works, lock lifted', (await signIn(email, 'Brand-new-pass-1')).status === 200);
  check('old password does not', (await signIn(email, password)).status === 401);
  check('other sessions were signed out', (await call('GET', '/api/me', null, old.accessToken)).status === 401);

  n = mails.length;
  await call('POST', '/api/public/password/forgot', { email: before.ownerEmail ?? value('email') });
  await wait(800);
  check('the system owner is never reset by email', mails.length === n);
} finally {
  if (provider) await call('DELETE', `/api/platform/email/${provider}`, null, owner);
  await call('PUT', '/api/platform/email/options', { verifyEmail: before.verifyEmail }, owner);
  stub.close();
}

} else {
  stub.close();
}
if (process.argv.includes('limits')) {
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await signIn(`ghost${i}-${run}@example.com`, 'wrong-password-here')).status);
  check('one computer guessing many accounts is stopped', statuses.includes(429), statuses);
  const made = [];
  for (let i = 0; i < 4; i++) made.push((await signup(`lim${i}-${run}@example.com`)).status);
  check('mass sign-ups are stopped', made.includes(429), made);
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
