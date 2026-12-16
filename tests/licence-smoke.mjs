// Licensing: modules by plan and add-on, user and branch limits, requests for more, trials, enforcement switch, new sign-up trials. Needs the system owner login from backend/config/application.yml.
// API=http://localhost:8195 node tests/licence-smoke.mjs
import { readFileSync } from 'node:fs';
const BASE = process.env.API ?? 'http://localhost:8195';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body, who) {
  const headers = { 'Content-Type': 'application/json' };
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.company) { headers['X-Company-Id'] = who.company; headers['X-Branch-Id'] = who.branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
const owner = { token: (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken };
const L = '/api/platform/licensing', B = '/api/platform/billing';
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

async function organisation(label) {
  const email = `lic-${label}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Lic ${label} ${run}`, companyName: `Lic ${label} Co`, baseCurrency: 'USD', fullName: 'Admin', email, password });
  const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token })).body;
  const who = { token, company: me.companyId, branch: me.companies[0].branches[0].id };
  await call('POST', '/api/accounts/standard', null, who);
  const tenantId = me.tenantId;
  return { who, tenantId, email };
}
const subscribe = (tenantId, planId, status = 'ACTIVE', extra = {}) => call('PUT', `${B}/subscriptions/${tenantId}`, { planId, status, billingCycle: 'MONTHLY', startedOn: day(-1), ...extra }, owner);
const overview = async tenantId => (await call('GET', `${L}/overview${tenantId ? '?tenantId=' + tenantId : ''}`, null, owner)).body;

const o = await overview();
const plan = code => o.plans.find(p => p.code === code);
check('plans know their modules: Starter has none beyond the essentials, Business has payroll and CRM', plan('STARTER').modules.length === 0 && plan('BUSINESS').modules.includes('PAY') && plan('BUSINESS').modules.includes('CRM') && plan('ENTERPRISE').allModules === true, o.plans);
check('industry plans exist: property, transport, school', plan('PROPERTY').modules.includes('REN') && plan('TRANSPORT').modules.includes('TRN') && plan('SCHOOL').modules.includes('SCH'), o.plans.map(p => p.code));
check('every module can be bought as an add-on', ['REN', 'FLT', 'TRN', 'SCH', 'CRM', 'LON', 'PAY'].every(m => o.addons.some(a => a.moduleCode === m)), o.addons);

// an organisation with no subscription is not limited
const a = await organisation('A');
check('no subscription: no limits', (await call('GET', '/api/licence', null, a.who)).body.limited === false && (await call('GET', '/api/rentals/properties', null, a.who)).status === 200);

// Starter: the essentials only, three users, one branch
check('subscribed to Starter', (await subscribe(a.tenantId, plan('STARTER').id)).status === 200);
const mine = (await call('GET', '/api/licence', null, a.who)).body;
check('My Licence: plan, limits and the modules not included', mine.plan === 'Starter' && mine.limited && mine.users.cap === 3 && mine.branches.cap === 1 && mine.modules.find(m => m.code === 'REN').how === 'NOT_LICENSED' && mine.modules.find(m => m.code === 'REN').addonPrice === 30, mine);
check('the essentials still work', (await call('GET', '/api/customers', null, a.who)).status === 200 && (await call('GET', '/api/trade/invoices', null, a.who)).status === 200);
check('a module not in the plan is refused by the API', (await call('GET', '/api/rentals/properties', null, a.who)).status === 403 && (await call('GET', '/api/fleet/vehicles', null, a.who)).status === 403);
check('and is gone from the menu', !JSON.stringify((await call('GET', '/api/me', null, a.who)).body).includes('/rentals/properties'));

// users and branches
const newUser = n => call('POST', '/api/users', { email: `u${n}-${run}@example.test`, fullName: `User ${n}`, password, active: true }, a.who);
check('two more users fit (three in all)', (await newUser(1)).status === 200 && (await newUser(2)).status === 200);
const full = await newUser(3);
check('a fourth user is refused, saying why', full.status === 400 && JSON.stringify(full.body).includes('allows 3 users'), full.body);
check('a second branch is refused', (await call('POST', '/api/branches', { code: 'B2', name: 'Second branch', headOffice: false, active: true }, a.who)).status === 400);

// asking for more, and the owner saying yes
check('ask for a module', (await call('POST', '/api/licence/requests', { kind: 'MODULE', moduleCode: 'REN', note: 'We manage flats' }, a.who)).status === 200);
check('asking twice is refused', (await call('POST', '/api/licence/requests', { kind: 'MODULE', moduleCode: 'REN' }, a.who)).status === 400);
check('ask for two more users', (await call('POST', '/api/licence/requests', { kind: 'USERS', quantity: 2 }, a.who)).status === 200);
const open = (await overview(a.tenantId)).requests.filter(r => r.tenantId === a.tenantId);
check('the owner sees both requests', open.length === 2 && open.some(r => r.kind === 'MODULE' && r.moduleCode === 'REN'), open);
for (const r of open) check('approved: ' + r.kind, (await call('POST', `${L}/requests/${r.id}/approve`, { note: 'Done' }, owner)).status === 200);
check('the module now works', (await call('GET', '/api/rentals/properties', null, a.who)).status === 200);
const after = (await call('GET', '/api/licence', null, a.who)).body;
check('My Licence shows it as an add-on, and the new user limit', after.modules.find(m => m.code === 'REN').how === 'ADDON' && after.users.cap === 5 && after.requests.every(r => r.status === 'DONE'), after);
check('two more users fit now', (await newUser(3)).status === 200 && (await newUser(4)).status === 200 && (await newUser(5)).status === 400);

// a plan the owner makes up: CRM only
const code = `LIC${run}`.toUpperCase().slice(0, 12);
check('a new plan', (await call('POST', `${B}/plans`, { code, name: `Custom ${run}`, monthlyPrice: 40, includedUsers: 5, includedBranches: 2 }, owner)).status === 200);
const custom = (await overview(a.tenantId)).plans.find(p => p.code === code);
check('a new plan allows every module until modules are chosen', custom.allModules === true);
check('then only the chosen modules', (await call('PUT', `${L}/plans/${custom.id}/modules`, { allModules: false, modules: ['CRM'] }, owner)).status === 200);
const b = await organisation('B');
await subscribe(b.tenantId, custom.id);
check('CRM works on the custom plan, payroll and rentals do not', (await call('GET', '/api/crm/leads', null, b.who)).status === 200 && (await call('GET', '/api/rentals/properties', null, b.who)).status === 403);
check('an unknown module is refused', (await call('PUT', `${L}/plans/${custom.id}/modules`, { allModules: false, modules: ['NOPE'] }, owner)).status === 400);

// trials
const c = await organisation('C');
await subscribe(c.tenantId, plan('BUSINESS').id, 'TRIAL', { trialEndsOn: day(-1) });
const blocked = await call('GET', '/api/customers', null, c.who);
check('an ended trial blocks work, saying why', blocked.status === 403 && JSON.stringify(blocked.body).includes('free trial ended'), blocked);
const why = await call('GET', '/api/licence', null, c.who);
check('but My Licence still opens, to show why', why.status === 200 && why.body.blockedReason?.includes('trial ended'), why.body);
check('activated again, it works', (await subscribe(c.tenantId, plan('BUSINESS').id, 'ACTIVE')).status === 200 && (await call('GET', '/api/customers', null, c.who)).status === 200);
const d = await organisation('D');
await subscribe(d.tenantId, plan('STARTER').id, 'TRIAL', { trialEndsOn: day(10) });
check('a running trial works', (await call('GET', '/api/customers', null, d.who)).status === 200);

// switching enforcement off for one organisation
check('enforcement can be switched off', (await call('PUT', `${L}/clients/${d.tenantId}/enforcement`, { enforce: false }, owner)).status === 200 && (await call('GET', '/api/rentals/properties', null, d.who)).status === 200);
check('and on again', (await call('PUT', `${L}/clients/${d.tenantId}/enforcement`, { enforce: true }, owner)).status === 200 && (await call('GET', '/api/rentals/properties', null, d.who)).status === 403);
check('no subscription, no switch', (await call('PUT', `${L}/clients/${(await organisation('E')).tenantId}/enforcement`, { enforce: true }, owner)).status === 400);

// what new sign-ups get
check('new sign-ups get a free trial on a plan', (await call('PUT', `${L}/defaults`, { defaultPlanId: plan('STARTER').id, trialDays: 7, contactText: 'Call 0777 000 000' }, owner)).status === 200);
const f = await organisation('F');
const fo = (await overview(f.tenantId)).clients.find(x => x.tenantId === f.tenantId);
check('the new organisation is on a 7 day trial of Starter', fo.status === 'TRIAL' && fo.plan === 'Starter' && fo.trialDaysLeft === 7 && fo.enforced === true, fo);
check('and sees the provider\'s contact', (await call('GET', '/api/licence', null, f.who)).body.contact === 'Call 0777 000 000');
await call('PUT', `${L}/defaults`, { defaultPlanId: null, trialDays: 14, contactText: null }, owner);
const g = await organisation('G');
check('with no default plan chosen, a new sign-up is not limited', !(await overview(g.tenantId)).clients.find(x => x.tenantId === g.tenantId).enforced);

// the owner's view
const view = (await overview(a.tenantId)).clients.find(x => x.tenantId === a.tenantId);
check('the owner sees usage against the limit', view.users === 5 && view.userCap === 5 && view.atLimit === true && view.modules.includes('REN'), view);
check('an organisation cannot open the owner licensing console', (await call('GET', `${L}/overview`, null, a.who)).status === 403);
check('or approve its own request', (await call('POST', `${L}/requests/1/approve`, {}, a.who)).status === 403);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
