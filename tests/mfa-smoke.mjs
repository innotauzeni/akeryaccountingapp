// Two-step sign-in with an authenticator app: node tests/mfa-smoke.mjs
import { createHmac } from 'node:crypto';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0;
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

// The same codes an authenticator app shows (RFC 6238, SHA-1, 30 seconds, six digits)
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function decode(secret) {
  let bits = '';
  for (const c of secret) bits += ALPHABET.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
}
function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', decode(secret)).update(counter).digest();
  const offset = hash[hash.length - 1] & 0x0f;
  const n = ((hash[offset] & 0x7f) << 24) | (hash[offset + 1] << 16) | (hash[offset + 2] << 8) | hash[offset + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
const stepNow = () => Math.floor(Date.now() / 30000);
const wrong = real => String((Number(real) + 1) % 1_000_000).padStart(6, '0');

const email = `mfa-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Mfa ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Owner', email, password });
const login = (identifier = email, pw = password) => call('POST', '/api/public/login', { identifier, password: pw });
const plain = await login();
check('without two-step, sign-in gives the sessions at once', plain.status === 200 && !!plain.body.accessToken && !plain.body.mfaRequired, plain.body);
const token = plain.body.accessToken;
check('it is off to begin with', (await call('GET', '/api/auth/mfa', null, token)).body.enabled === false);

// ---- turning it on
const setup = await call('POST', '/api/auth/mfa/setup', {}, token);
const secret = setup.body.secret;
check('setup gives a key and an app link', setup.status === 200 && /^[A-Z2-7]{32}$/.test(secret) && setup.body.uri.startsWith('otpauth://totp/') && setup.body.uri.includes(`secret=${secret}`), setup.body);
check('a wrong code does not turn it on', (await call('POST', '/api/auth/mfa/enable', { code: wrong(codeAt(secret, stepNow())) }, token)).status === 400
  && (await call('GET', '/api/auth/mfa', null, token)).body.enabled === false);
let used = stepNow();
const enabled = await call('POST', '/api/auth/mfa/enable', { code: codeAt(secret, used) }, token);
const recovery = enabled.body?.recoveryCodes ?? [];
check('the right code turns it on and gives ten recovery codes', enabled.status === 200 && recovery.length === 10 && recovery.every(c => /^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(c)) && new Set(recovery).size === 10, enabled.body);
check('the status says so', (await call('GET', '/api/auth/mfa', null, token)).body.recoveryCodesLeft === 10);
check('it cannot be set up again while on', (await call('POST', '/api/auth/mfa/setup', {}, token)).status === 400);

// ---- signing in
const first = await login();
check('with it on, the password alone gives no session', first.status === 200 && first.body.mfaRequired === true && !!first.body.mfaToken && !first.body.accessToken, first.body);
check('a wrong password still fails as before', (await login(email, 'not-the-password-1')).status === 401);
check('a wrong code is refused', (await call('POST', '/api/public/login/mfa', { mfaToken: first.body.mfaToken, code: wrong(codeAt(secret, used + 1)) })).status === 401);
check('a made-up word is refused', (await call('POST', '/api/public/login/mfa', { mfaToken: 'f'.repeat(64), code: '123456' })).status === 401);

// the code of the step just used in enabling cannot be used again; the next step's code can
const replay = await login();
check('a code already used is refused', (await call('POST', '/api/public/login/mfa', { mfaToken: replay.body.mfaToken, code: codeAt(secret, used) })).status === 401);
used = stepNow() + 1;
const fresh = await login();
const done = await call('POST', '/api/public/login/mfa', { mfaToken: fresh.body.mfaToken, code: codeAt(secret, used) });
check('the next code signs in', done.status === 200 && !!done.body.accessToken, done.body);
check('and the session works', (await call('GET', '/api/me', null, done.body.accessToken)).status === 200);
check('that word cannot be used twice', (await call('POST', '/api/public/login/mfa', { mfaToken: fresh.body.mfaToken, code: codeAt(secret, used + 1) })).status === 401);

// five wrong codes void the sign-in, even if the sixth is right
const guess = await login();
for (let i = 0; i < 5; i++) await call('POST', '/api/public/login/mfa', { mfaToken: guess.body.mfaToken, code: '000000' });
check('five wrong codes void it', (await call('POST', '/api/public/login/mfa', { mfaToken: guess.body.mfaToken, code: codeAt(secret, used + 1) })).status === 401);

// ---- recovery codes
const viaRecovery = await login();
const recovered = await call('POST', '/api/public/login/mfa', { mfaToken: viaRecovery.body.mfaToken, code: recovery[0].toLowerCase() });
check('a recovery code signs in (any case)', recovered.status === 200 && !!recovered.body.accessToken, recovered.body);
const again = await login();
check('and works only once', (await call('POST', '/api/public/login/mfa', { mfaToken: again.body.mfaToken, code: recovery[0] })).status === 401);
check('nine are left', (await call('GET', '/api/auth/mfa', null, recovered.body.accessToken)).body.recoveryCodesLeft === 9);

// ---- turning it off needs the password and a code
const session = recovered.body.accessToken;
check('off needs the right password', (await call('POST', '/api/auth/mfa/disable', { password: 'not-the-password-1', code: recovery[1] }, session)).status === 400);
check('off needs a right code', (await call('POST', '/api/auth/mfa/disable', { password, code: '000000' }, session)).status === 400);
check('with both it goes off', (await call('POST', '/api/auth/mfa/disable', { password, code: recovery[1] }, session)).status === 200
  && (await call('GET', '/api/auth/mfa', null, session)).body.enabled === false);
const back = await login();
check('sign-in is as before', !!back.body.accessToken && !back.body.mfaRequired, back.body);

// ---- an administrator removes it for someone who lost their phone
const adminToken = back.body.accessToken;
const otherEmail = `mfa-b-${run}@example.test`;
const other = await call('POST', '/api/users', { email: otherEmail, fullName: 'Second', password, active: true }, adminToken);
const otherSession = (await login(otherEmail)).body.accessToken;
const otherSetup = await call('POST', '/api/auth/mfa/setup', {}, otherSession);
await call('POST', '/api/auth/mfa/enable', { code: codeAt(otherSetup.body.secret, stepNow() + 1) }, otherSession);
check('the second person now has it on', (await login(otherEmail)).body.mfaRequired === true);
check('a person cannot reset another one without the right', (await call('POST', `/api/users/${other.body.id}/two-step/reset`, {}, otherSession)).status === 403);
check('the administrator resets it', (await call('POST', `/api/users/${other.body.id}/two-step/reset`, {}, adminToken)).status === 200);
check('they sign in with the password alone', !!(await login(otherEmail)).body.accessToken);
check('and the reset is in the audit trail', JSON.stringify((await call('GET', '/api/audit?size=20', null, adminToken)).body).includes('RESET_MFA'));

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
