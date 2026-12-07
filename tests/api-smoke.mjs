// End-to-end API checks. Run with the backend up: node tests/api-smoke.mjs
// Creates throw-away subscribers in the development database.
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0;

async function call(method, path, { token, company, branch, body } = {}) {
  const headers = { 'Content-Type': 'application/json', 'X-Device-Id': `smoke-${run}` };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}

async function subscriber(tag) {
  const email = `${tag}-${run}@example.test`;
  const signup = await call('POST', '/api/public/signup', {
    body: { organisationName: `${tag} org`, companyName: `${tag} company`, baseCurrency: 'USD', fullName: tag, email, password },
  });
  const login = await call('POST', '/api/public/login', { body: { identifier: email, password } });
  check(`${tag}: signup and login`, signup.status === 200 && login.status === 200, [signup, login]);
  const token = login.body.accessToken;
  const me = (await call('GET', '/api/me', { token })).body;
  return { email, token, me, refresh: login.body.refreshToken };
}

const a = await subscriber('alpha');
const b = await subscriber('beta');
const company = a.me.companyId;
const ho = a.me.companies[0].branches[0].id;

check('administrator sees all subscriber menus and no platform menu', a.me.menu.map(s => s.code).join() === 'FINANCE,ADMINISTRATION', a.me.menu.map(s => s.code));

const harare = await call('POST', '/api/branches', { token: a.token, body: { code: 'HRE', name: 'Harare', headOffice: false, active: true } });
check('create branch', harare.status === 200, harare);
const switched = await call('GET', '/api/me', { token: a.token, company, branch: harare.body.id });
check('head office user switches branch', switched.body.branchId === harare.body.id, switched);

const catalogue = (await call('GET', '/api/menu-catalogue', { token: a.token })).body;
const menus = catalogue.flatMap(s => s.modules.map(m => m.id));
const role = await call('POST', '/api/roles', { token: a.token, body: { name: 'Viewer', menus, permissions: ['ORG.BRANCH.VIEW', 'SEC.USER.VIEW', 'LOG.AUDIT.VIEW'] } });
check('create role', role.status === 200, role);
const clerkEmail = `clerk-${run}@example.test`;
const clerk = await call('POST', '/api/users', { token: a.token, body: { email: clerkEmail, fullName: 'Clerk', password, active: true } });
const grant = await call('POST', '/api/access', { token: a.token, body: { userId: clerk.body.id, branchId: harare.body.id, roleId: role.body.id } });
check('create user and grant one branch', clerk.status === 200 && grant.status === 200, [clerk, grant]);

const c = (await call('POST', '/api/public/login', { body: { identifier: clerkEmail, password } })).body;
const cme = (await call('GET', '/api/me', { token: c.accessToken })).body;
const items = cme.menu.flatMap(s => s.modules.flatMap(m => m.items.map(i => i.code))).sort();
check('menu shows only assigned screens', items.join() === 'LOG.AUDIT,ORG.BRANCH,SEC.USER', items);
check('clerk is placed in the granted branch', cme.branchId === harare.body.id, cme);
check('allowed endpoint works', (await call('GET', '/api/branches', { token: c.accessToken })).status === 200);
const denied = await call('POST', '/api/branches', { token: c.accessToken, body: { code: 'X', name: 'X', headOffice: false, active: true } });
check('API refuses an action without permission', denied.status === 403, denied);
const other = await call('GET', '/api/me', { token: c.accessToken, company, branch: ho });
check('clerk cannot switch to another branch', other.status === 403, other);

check('other subscriber sees only its own companies', (await call('GET', '/api/companies', { token: b.token })).body.total === 1);
const cross = await call('GET', '/api/me', { token: b.token, company, branch: harare.body.id });
check('other subscriber cannot switch into our company', cross.status === 403, cross);
const steal = await call('PUT', `/api/branches/${harare.body.id}`, { token: b.token, body: { code: 'HACK', name: 'Hack', headOffice: false, active: true } });
check('other subscriber cannot edit our branch', steal.status === 404, steal);
const takeover = await call('PUT', `/api/users/${clerk.body.id}`, { token: b.token, body: { email: clerkEmail, fullName: 'x', password, active: true } });
check('other subscriber cannot edit our user', takeover.status === 404, takeover);

const theme = await call('PUT', '/api/settings/COMPANY', { token: a.token, body: { 'theme.primary': '#16a34a' } });
const themed = (await call('GET', '/api/me', { token: a.token })).body.settings['theme.primary'];
check('company theme saved', theme.status === 200 && themed === '#16a34a', [theme, themed]);
const bad = await call('PUT', '/api/settings/COMPANY', { token: a.token, body: { 'theme.primary': 'red;}' } });
check('invalid colour rejected', bad.status === 400, bad);

await call('POST', '/api/activity/ping', { token: a.token, body: { route: '/dashboard', title: 'Dashboard', counting: true } });
await call('POST', '/api/activity/errors', { token: a.token, body: { message: 'sample browser error', route: '/x' } });
await new Promise(r => setTimeout(r, 800));
for (const [path, name] of [['audit', 'audit trail'], ['logins', 'login history'], ['visits', 'page visits']]) {
  const res = await call('GET', `/api/${path}`, { token: a.token });
  check(`${name} recorded`, res.status === 200 && res.body.total > 0, res);
}
check('subscribers cannot see system errors', (await call('GET', '/api/errors', { token: b.token })).status === 403);

const refreshed = await call('POST', '/api/public/refresh', { body: { refreshToken: a.refresh } });
check('refresh token works', refreshed.status === 200, refreshed);
check('used refresh token is rejected', (await call('POST', '/api/public/refresh', { body: { refreshToken: a.refresh } })).status === 401);
await call('POST', '/api/auth/logout', { token: c.accessToken });
check('token stops working after logout', (await call('GET', '/api/me', { token: c.accessToken })).status === 401);

// ---- passwords, usernames, search, filters
const reset = await call('POST', `/api/users/${clerk.body.id}/password`, { token: a.token, body: { password: `${password}-reset` } });
const relogin = await call('POST', '/api/public/login', { body: { identifier: clerkEmail, password: `${password}-reset` } });
check('super admin resets a user password', reset.status === 200 && relogin.status === 200, [reset, relogin]);
const noReset = await call('POST', `/api/users/${clerk.body.id}/password`, { token: relogin.body.accessToken, body: { password } });
check('user without the permission cannot reset passwords', noReset.status === 403, noReset);

const uname = `clerk_${run}`;
await call('PUT', '/api/auth/profile', { token: relogin.body.accessToken, body: { fullName: 'Clerk', username: uname } });
check('sign in with username', (await call('POST', '/api/public/login', { body: { identifier: uname, password: `${password}-reset` } })).status === 200);
const changed = await call('POST', '/api/auth/password', { token: relogin.body.accessToken, body: { currentPassword: `${password}-reset`, newPassword: password } });
check('user changes own password', changed.status === 200, changed);

const found = await call('GET', '/api/search?q=Harare', { token: a.token });
check('global search finds the branch', found.body.some(h => h.type === 'Branch'), found);
const filtered = await call('GET', '/api/branches?q=har&f_headOffice=false&sort=name,asc', { token: a.token });
check('list search and filter', filtered.body.total === 1, filtered);

// ---- platform owner. Credentials come from the git-ignored config, never from this file.
const config = (await import('node:fs')).readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
const ownerLogin = await call('POST', '/api/public/login', { body: { identifier: value('username'), password: value('password') } });
check('system owner signs in with username', ownerLogin.status === 200, ownerLogin.status);
const o = ownerLogin.body.accessToken;
const ome = (await call('GET', '/api/me', { token: o })).body;
check('owner sees platform menu', ome.systemOwner && ome.menu.some(s => s.code === 'PLATFORM'), ome.menu);

const allUsers = (await call('GET', `/api/platform/users?q=${encodeURIComponent(a.email)}`, { token: o })).body.items;
check('owner finds users of any organisation', allUsers.length === 1, allUsers);
const alpha = allUsers[0].tenantId;
const tenantCall = (method, path, body) => fetch(BASE + path, { method, headers: { Authorization: `Bearer ${o}`, 'X-Tenant-Id': alpha, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
const inside = await (await tenantCall('GET', '/api/me')).json();
check('owner enters a subscriber organisation', inside.tenantId === alpha && inside.companyId === company, inside);
await tenantCall('PUT', '/api/settings/COMPANY', { 'brand.name': 'Alpha Books' });
const trail = (await call('GET', '/api/audit?f_entity=Setting', { token: a.token })).body.items;
check('subscriber sees "System support", not the owner email', trail[0].userEmail === 'System support', trail[0]);

check('subscriber cannot open platform screens', (await call('GET', '/api/platform/users', { token: a.token })).status === 403);
const spoof = await call('GET', '/api/me', { token: b.token });
const spoofed = await fetch(BASE + '/api/me', { headers: { Authorization: `Bearer ${b.token}`, 'X-Tenant-Id': alpha } }).then(r => r.json());
check('subscriber cannot switch tenant with a header', spoofed.tenantId === spoof.body.tenantId, spoofed);
const listed = (await call('GET', '/api/users?size=200', { token: a.token })).body.items;
check('owner is invisible to subscribers', !listed.some(u => u.email === ome.email), listed);
const grab = await call('PUT', '/api/roles/1', { token: a.token, body: { name: 'X', menus: [], permissions: ['PLT.USER.VIEW'] } });
check('platform permissions cannot be put on a role', grab.status === 400, grab);

const as = await call('POST', `/api/platform/users/${clerk.body.id}/impersonate`, { token: o });
const asMe = as.body && (await call('GET', '/api/me', { token: as.body.accessToken })).body;
check('owner signs in as a user', asMe?.email === clerkEmail && asMe.impersonating, [as, asMe]);
check('cannot change password while signed in as another user', (await call('POST', '/api/auth/password', { token: as.body.accessToken, body: { currentPassword: password, newPassword: password } })).status === 403);
const seen = (await call('GET', '/api/sessions?size=200', { token: a.token })).body.items.filter(s => s.user === clerkEmail);
const ownerReset = await call('POST', `/api/platform/users/${clerk.body.id}/password`, { token: o, body: { password } });
check('owner resets any password', ownerReset.status === 200, ownerReset);

await call('PUT', `/api/platform/tenants/${alpha}`, { token: o, body: { active: false } });
check('suspended organisation is shut out', (await call('GET', '/api/me', { token: a.token })).status === 401);
await call('PUT', `/api/platform/tenants/${alpha}`, { token: o, body: { active: true } });
await call('POST', '/api/auth/logout', { token: o });

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
