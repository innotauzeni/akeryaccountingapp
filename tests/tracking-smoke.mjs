// Sign-in history and audit trail checks: node tests/tracking-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
const AGENT = 'Mozilla/5.0 (Linux; Android 9.0; JKM-LX1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36';
let failures = 0;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body, token, device = `d-${run}`) {
  const headers = { 'Content-Type': 'application/json', 'User-Agent': AGENT, 'X-Device-Id': device };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `track-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Track ${run}`, companyName: 'Track Co', baseCurrency: 'USD', fullName: 'Tracker', email, password });
await call('POST', '/api/public/login', { identifier: email, password: 'wrong-password' });
const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;

const device = { screen: '360x780 @3', timezone: 'Africa/Harare', language: 'en-US', processors: 8, memory: 4, platform: 'Android', platformVersion: '9.0.0', model: 'JKM-LX1', evil: 'x' };
await call('POST', '/api/activity/ping', { route: '/dashboard', title: 'Dashboard', counting: true, device }, token);
await new Promise(r => setTimeout(r, 2100));
await call('POST', '/api/activity/ping', { route: '/m/branches', title: 'Branches', counting: true }, token);
await call('POST', '/api/branches', { code: 'BYO', name: 'Bulawayo', headOffice: false, active: true }, token);

const list = (await call('GET', '/api/logins', undefined, token)).body;
const mine = list.items.find(r => r.result === 'Signed in now');
check('sign-ins list success and failure', list.total === 2 && list.items.some(r => r.result === 'Failed sign-in') && !!mine, list);
check('device is described', mine.device.includes('Phone') && mine.device.includes('JKM-LX1') && mine.device.includes('Chrome 138'), mine);
check('local address is labelled, not looked up', mine.location === 'Local / office network', mine);
const d = (await call('GET', `/api/logins/${mine.id}`, undefined, token)).body;
check('details: device facts kept, unknown keys dropped', d.device.processors === '8' && !('evil' in d.device) && d.fingerprint.length === 64, d.device);
check('details: screens with active time', d.screens.length === 2 && d.screens[0].activeSeconds >= 2 && d.screens[1].title === 'Branches', d.screens);
check('details: changes made in the session', d.changes.some(c => c.record.startsWith('Branch #')), d.changes);
check('unusual filter shows only the failure', (await call('GET', '/api/logins?unusual=true', undefined, token)).body.total === 1);
check('search by browser', (await call('GET', '/api/logins?q=Chrome 138', undefined, token)).body.total === 2);
const patterns = (await call('GET', '/api/logins/patterns', undefined, token)).body;
check('patterns by user', patterns.length === 1 && patterns[0].successes === 1 && patterns[0].failures === 1, patterns);
const usage = (await call('GET', '/api/logins/usage', undefined, token)).body;
check('usage report', usage.Screens.length === 2 && usage.Devices[0].label === 'Phone', usage);

const audit = (await call('GET', '/api/audit?f_entity=Branch', undefined, token)).body.items[0];
check('audit row reads: who, changes, device', audit.userName === 'Tracker' && audit.changes.includes('name: — → Bulawayo') && audit.device.startsWith('Chrome 138'), audit);

const other = (await call('POST', '/api/public/login', { identifier: email, password }, undefined, `other-${run}`)).body.accessToken;
const after = (await call('GET', '/api/logins', undefined, token)).body.items;
const second = after.find(r => r.canEnd);
check('a second device is flagged new and can be ended', !!second && second.newDevice, after);
check('ending it signs that device out', (await call('POST', `/api/logins/${second.id}/end`, {}, token)).status === 200 && (await call('GET', '/api/me', undefined, other)).status === 401);
await call('POST', '/api/activity/idle', {}, token);
check('idle sign-out ends the session', (await call('GET', '/api/me', undefined, token)).status === 401);
const third = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const history = (await call('GET', '/api/logins', undefined, third)).body.items.map(r => r.result);
check('history says how each ended', history.includes('Signed out: inactive') && history.includes('Signed out by an administrator'), history);

const stranger = `track-other-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Other ${run}`, companyName: 'Other', baseCurrency: 'USD', fullName: 'O', email: stranger, password });
const st = (await call('POST', '/api/public/login', { identifier: stranger, password })).body.accessToken;
check('another organisation cannot open our sign-in', (await call('GET', `/api/logins/${mine.id}`, undefined, st)).status === 404);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
