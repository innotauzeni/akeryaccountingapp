// Compulsory two-step sign-in and single sign-on (OpenID Connect) against a small identity provider made here.
// Start the backend with APP_SSO_ALLOW_INSECURE=true, then: node tests/sso-smoke.mjs
import { createServer } from 'node:http';
import { createHash, createHmac, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';

const BASE = process.env.API ?? 'http://localhost:8095';
const IDP = 'http://localhost:8096';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
const domain = `corp${run}.test`;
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

// ---- the identity provider
const b64 = x => Buffer.from(x).toString('base64url');
const good = generateKeyPairSync('rsa', { modulusLength: 2048 });
const evil = generateKeyPairSync('rsa', { modulusLength: 2048 });
let mode = 'ok';
const codes = new Map();
const idp = createServer((req, res) => {
  const url = new URL(req.url, IDP);
  const json = (obj, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(obj));
  if (url.pathname === '/.well-known/openid-configuration') return json({ issuer: IDP, authorization_endpoint: `${IDP}/authorize`, token_endpoint: `${IDP}/token`, jwks_uri: `${IDP}/jwks` });
  if (url.pathname === '/jwks') return json({ keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] });
  if (url.pathname === '/authorize') {
    const code = randomBytes(8).toString('hex');
    codes.set(code, { nonce: url.searchParams.get('nonce'), challenge: url.searchParams.get('code_challenge'), email: url.searchParams.get('login_hint'), client: url.searchParams.get('client_id') });
    return res.writeHead(302, { Location: `${url.searchParams.get('redirect_uri')}?code=${code}&state=${url.searchParams.get('state')}` }).end();
  }
  if (url.pathname === '/token') {
    let data = '';
    req.on('data', d => data += d);
    req.on('end', () => {
      const form = new URLSearchParams(data), issued = codes.get(form.get('code'));
      codes.delete(form.get('code'));
      const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      if (!issued || form.get('client_secret') !== 'the-client-secret' || challenge !== issued.challenge) return json({ error: 'invalid_grant' }, 400);
      const now = Math.floor(Date.now() / 1000);
      const claims = { iss: IDP, aud: mode === 'wrongAudience' ? 'someone-else' : issued.client, sub: 'u-' + issued.email, email: mode.startsWith('email:') ? mode.slice(6) : issued.email,
        nonce: mode === 'wrongNonce' ? 'not-the-nonce' : issued.nonce, iat: now, exp: mode === 'expired' ? now - 3600 : now + 600, ...(mode === 'unverified' ? { email_verified: false } : {}) };
      const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'k1' })), payload = b64(JSON.stringify(claims));
      const key = mode === 'badSignature' ? evil.privateKey : good.privateKey;
      const signature = createSign('RSA-SHA256').update(`${head}.${payload}`).sign(key).toString('base64url');
      json({ access_token: 'x', token_type: 'Bearer', id_token: `${head}.${payload}.${signature}` });
    });
    return;
  }
  res.writeHead(404).end();
});
await new Promise(r => idp.listen(8096, r));

// ---- the same codes an authenticator app shows
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const decode = s => Buffer.from([...s].map(c => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('').match(/.{8}/g).map(b => parseInt(b, 2)));
const codeAt = (secret, step) => {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', decode(secret)).update(counter).digest(), o = hash[hash.length - 1] & 15;
  return String((((hash[o] & 0x7f) << 24) | (hash[o + 1] << 16) | (hash[o + 2] << 8) | hash[o + 3]) % 1_000_000).padStart(6, '0');
};
const step = () => Math.floor(Date.now() / 30000);

// ---- an organisation with an administrator and an employee
const admin = `admin@${domain}`, staff = `staff@${domain}`, outsider = `outsider@${domain}`;
await call('POST', '/api/public/signup', { organisationName: `Corp ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Admin', email: admin, password });
const login = (email, pw = password) => call('POST', '/api/public/login', { identifier: email, password: pw });
const adminToken = (await login(admin)).body.accessToken;
await call('POST', '/api/users', { email: staff, fullName: 'Staff', password, active: true }, adminToken);

// ======== compulsory two-step sign-in
const adminSetup = await call('POST', '/api/auth/mfa/setup', {}, adminToken);
await call('POST', '/api/auth/mfa/enable', { code: codeAt(adminSetup.body.secret, step()) }, adminToken);
check('the policy screen lists people and whether they use two-step', (await call('GET', '/api/security/policy', null, adminToken)).body.people.length === 2);
check('compulsory two-step is switched on', (await call('PUT', '/api/security/policy', { requireTwoStep: true }, adminToken)).status === 200);
const staffToken = (await login(staff)).body.accessToken;
check('without it set up, work screens are refused', (await call('GET', '/api/dashboard?from=2026-01-01&to=2026-12-31', null, staffToken)).status === 403);
const me = (await call('GET', '/api/me', null, staffToken)).body;
check('but the profile still loads and says what to do', me.mustSetUpTwoStep === true, me.mustSetUpTwoStep);
const setup = await call('POST', '/api/auth/mfa/setup', {}, staffToken);
check('and setting it up works', setup.status === 200);
check('a wrong code does not get past', (await call('POST', '/api/auth/mfa/enable', { code: '000000' }, staffToken)).status === 400);
const enrolled = await call('POST', '/api/auth/mfa/enable', { code: codeAt(setup.body.secret, step()) }, staffToken);
check('after setting it up, work screens open', enrolled.status === 200 && (await call('GET', '/api/dashboard?from=2026-01-01&to=2026-12-31', null, staffToken)).status === 200);
check('and it no longer asks', (await call('GET', '/api/me', null, staffToken)).body.mustSetUpTwoStep === false);
check('the policy screen shows who has set it up', (await call('GET', '/api/security/policy', null, adminToken)).body.people.find(p => p.email === staff).twoStep === true);

// ======== single sign-on
const policy = (extra = {}) => ({ issuer: IDP, clientId: 'akery-test', clientSecret: 'the-client-secret', emailDomains: domain, enabled: true, enforce: false, ...extra });
// a second employee who never sets it up, for the checks below
await call('POST', '/api/users', { email: `late@${domain}`, fullName: 'Late', password, active: true }, adminToken);
const lateToken = (await login(`late@${domain}`)).body.accessToken;
check('an employee who has not set it up is held while the policy is on', (await call('GET', '/api/dashboard?from=2026-01-01&to=2026-12-31', null, lateToken)).status === 403);

check('an unreachable identity provider is refused with a reason', (await call('PUT', '/api/security/sso', policy({ issuer: 'http://localhost:9' }), adminToken)).status === 400);
check('a secret is needed the first time', (await call('PUT', '/api/security/sso', policy({ clientSecret: '' }), adminToken)).status === 400);
check('bad domains are refused', (await call('PUT', '/api/security/sso', policy({ emailDomains: 'not a domain' }), adminToken)).status === 400);
check('compulsory is refused before one sign-in has worked', (await call('PUT', '/api/security/sso', policy({ enforce: true, clientSecret: '' }), adminToken)).status === 400);
check('single sign-on is saved', (await call('PUT', '/api/security/sso', policy(), adminToken)).status === 200);
const shown = (await call('GET', '/api/security/policy', null, adminToken)).body;
check('the secret is never sent back', shown.sso.issuer === IDP && shown.sso.hasSecret === true && !JSON.stringify(shown).includes('the-client-secret') && !('clientSecret' in shown.sso), shown.sso);
check('the address to give the identity provider is shown', shown.redirectUri.endsWith('/api/public/sso/callback'), shown.redirectUri);

// what the browser does: start, go to the provider, come back to us, swap the ticket
async function browse(email) {
  const started = await call('POST', '/api/public/sso/start', { email });
  if (started.status !== 200) return { status: started.status, body: started.body };
  const toProvider = await fetch(started.body.url, { redirect: 'manual' });
  const back = new URL(toProvider.headers.get('location'));
  const callbackUrl = BASE + back.pathname + back.search;
  const landed = await fetch(callbackUrl, { redirect: 'manual' });
  const where = landed.headers.get('location') ?? '';
  return { callbackUrl, where, ticket: where.includes('#ticket=') ? where.split('#ticket=')[1] : null, error: where.includes('ssoError=') ? decodeURIComponent(where.split('ssoError=')[1].replaceAll('+', ' ')) : null };
}
const exchange = ticket => call('POST', '/api/public/sso/exchange', { ticket });

mode = 'ok';
const ok = await browse(staff);
check('a person from the company signs in and gets a ticket, not a token in the address', !!ok.ticket && ok.where.startsWith('/sso-done#ticket=') && !ok.where.includes('accessToken'), ok.where);
const swapped = await exchange(ok.ticket);
check('the ticket becomes a session', swapped.status === 200 && !!swapped.body.accessToken, swapped.body);
check('it is the right person', (await call('GET', '/api/me', null, swapped.body.accessToken)).body.email === staff);
check('a ticket works only once', (await exchange(ok.ticket)).status === 401);
const replay = await fetch(ok.callbackUrl, { redirect: 'manual' });
check('a return trip cannot be replayed', (replay.headers.get('location') ?? '').includes('ssoError='), replay.headers.get('location'));
check('one good sign-in proves it works', (await call('GET', '/api/security/policy', null, adminToken)).body.sso.verifiedAt !== null);

for (const [label, how, wanted] of [
  ['an answer for another application', 'wrongAudience', ''], ['an answer to a different sign-in (nonce)', 'wrongNonce', ''], ['an answer signed with another key', 'badSignature', ''],
  ['an expired answer', 'expired', ''], ['an unverified email', 'unverified', 'verified'], ['an email from another company', 'email:someone@other.test', 'domain'],
]) {
  mode = how;
  const r = await browse(staff);
  check(`refused: ${label}`, !r.ticket && !!r.error && r.error.includes(wanted), r);
}
mode = 'ok';
const stranger = await browse(outsider);
check('someone not added here is told so and gets nothing', !stranger.ticket && stranger.error.includes('has not been added'), stranger);
check('an address with no single sign-on is refused', (await browse('someone@unknown-company.test')).status === 404);
check('the client secret is checked by the provider', (await call('PUT', '/api/security/sso', policy({ clientSecret: 'wrong-secret' }), adminToken)).status === 200 && !(await browse(staff)).ticket);
await call('PUT', '/api/security/sso', policy({ clientSecret: 'the-client-secret' }), adminToken);
check('and with the right one it works again', !!(await browse(staff)).ticket);

// ======== compulsory single sign-on
check('compulsory single sign-on can now be switched on', (await call('PUT', '/api/security/sso', policy({ enforce: true, clientSecret: '' }), adminToken)).status === 200);
const refused = await login(staff);
check('passwords are then refused', refused.status === 403 && /single sign-on/i.test(refused.body.detail), refused.body);
const viaSso = await exchange((await browse(admin)).ticket);
check('but the company account still works', viaSso.status === 200);
// two-step is still compulsory here, and the employee who never set it up comes in through the company account
const lateViaSso = await exchange((await browse(`late@${domain}`)).ticket);
check('a session from the company account is not held to two-step (the provider did it)', lateViaSso.status === 200 && (await call('GET', '/api/dashboard?from=2026-01-01&to=2026-12-31', null, lateViaSso.body.accessToken)).status === 200);
check('and says nothing needs setting up', (await call('GET', '/api/me', null, lateViaSso.body.accessToken)).body.mustSetUpTwoStep === false);
const off = await call('PUT', '/api/security/sso', policy({ enforce: false, clientSecret: '' }), viaSso.body.accessToken);
check('compulsory single sign-on is switched off again, from a company session', off.status === 200, off.body);
const back = await login(staff);
check('and passwords work again (staff still has two-step on, so asks for the code)', back.status === 200 && back.body.mfaRequired === true, back.body);

idp.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
