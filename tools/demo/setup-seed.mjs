// Creates an empty organisation for the setup video: a sign-in and nothing else, so the video can set up its accounting on screen.
//
//   node tools/demo/setup-seed.mjs --api http://localhost:8195 --email owner@sunshine-demo.example
//
// Options: --company, --password (random if left out, printed at the end)
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Sunshine Academy');
const EMAIL = arg('email', 'owner@sunshine-demo.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);
const res = await fetch(BASE + '/api/public/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Tariro Ndlovu', email: EMAIL, password: PASSWORD }) });
if (res.status >= 300) { console.error(`Sign-up failed: ${res.status} ${await res.text()}`); process.exit(1); }
console.log(`"${COMPANY}" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
