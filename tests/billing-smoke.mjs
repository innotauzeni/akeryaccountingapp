// What the platform owner charges and earns. Needs the system owner login from backend/config/application.yml. node tests/billing-smoke.mjs
import { readFileSync } from 'node:fs';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
const owner = (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken;
const B = '/api/platform/billing';
const email = `bill-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Bill ${run}`, companyName: 'Bill Co', baseCurrency: 'USD', fullName: 'Client', email, password });
const clientToken = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const month = new Date().toISOString().slice(0, 7);

check('an organisation cannot see the platform billing', (await call('GET', `${B}/overview`, null, clientToken)).status === 403);
const plans = (await call('GET', `${B}/plans`, null, owner)).body;
check('three starting plans and six add-ons, in dollars', plans.plans.length >= 3 && plans.addons.length >= 6 && plans.plans.find(p => p.code === 'STARTER').monthlyPrice === 25, plans);
const business = plans.plans.find(p => p.code === 'BUSINESS').id, loans = plans.addons.find(a => a.code === 'LOANS').id;
const before = (await call('GET', `${B}/overview?month=${month}`, null, owner)).body;
const me = before.clients.find(c => c.organisation === `Bill ${run}`);
check('the new organisation appears, on trial and not yet paying', me && me.status === 'TRIAL' && me.monthly === 0 && me.users >= 1, me);

const sub = await call('PUT', `${B}/subscriptions/${me.tenantId}`, { planId: business, status: 'ACTIVE', billingCycle: 'MONTHLY', startedOn: `${month}-01`, discountPercent: 10, addons: [{ addonId: loans, quantity: 1 }], notes: 'Pilot client' }, owner);
check('subscribed to Business with the loans module and 10% off', sub.status === 200, sub.body);
const after = (await call('GET', `${B}/overview?month=${month}`, null, owner)).body;
const mine = after.clients.find(c => c.tenantId === me.tenantId);
check('it pays (75 + 60) less 10% = 121.50 a month', mine.monthly === 121.5 && mine.status === 'ACTIVE' && mine.plan === 'Business', mine);
check('monthly recurring revenue rose by that, and a year of it is twelve times', Math.round((after.mrr - before.mrr) * 100) / 100 === 121.5 && after.arr === Math.round(after.mrr * 12 * 100) / 100, [before.mrr, after.mrr]);
check('and it shows in the plan totals', after.byPlan.Business >= 121.5, after.byPlan);

const gen = await call('POST', `${B}/invoices/generate`, { month }, owner);
check('this month is billed', gen.status === 200 && gen.body.invoices >= 1, gen.body);
check('once only: billing again makes nothing new', (await call('POST', `${B}/invoices/generate`, { month }, owner)).body.invoices === 0);
const inv = (await call('GET', `${B}/invoices?tenantId=${me.tenantId}`, null, owner)).body[0];
check('the invoice is 121.50, numbered, and open', inv.amount === 121.5 && /^AK-\d{6}-\d{5}$/.test(inv.number) && inv.status === 'OPEN', inv);
const owedBefore = (await call('GET', `${B}/overview?month=${month}`, null, owner)).body;
check('part payment is taken', (await call('POST', `${B}/invoices/${inv.id}/pay`, { paidOn: `${month}-05`, amount: 50, method: 'EcoCash', reference: 'ECO123' }, owner)).status === 200);
check('more than is owed is refused', (await call('POST', `${B}/invoices/${inv.id}/pay`, { paidOn: `${month}-05`, amount: 100 }, owner)).status === 400);
check('the rest is paid and the invoice closes', (await call('POST', `${B}/invoices/${inv.id}/pay`, { paidOn: `${month}-06`, amount: 71.5, method: 'Bank transfer' }, owner)).status === 200 && (await call('GET', `${B}/invoices?tenantId=${me.tenantId}`, null, owner)).body[0].status === 'PAID');
const paid = (await call('GET', `${B}/overview?month=${month}`, null, owner)).body;
check('121.50 was collected this month and the amount owed fell by it', Math.round((paid.collected - owedBefore.collected) * 100) / 100 === 121.5 && Math.round((owedBefore.owed - paid.owed) * 100) / 100 === 121.5, [owedBefore.collected, paid.collected]);

// ---- what it costs to run, and whether the business pays
const cost = await call('POST', `${B}/costs`, { category: 'Servers', description: 'Test server', amount: 300, costDate: `${month}-01`, recurring: true }, owner);
const withCost = (await call('GET', `${B}/overview?month=${month}`, null, owner)).body;
check('a monthly cost lowers the profit', Math.round((withCost.costs - paid.costs) * 100) / 100 === 300 && Math.round((paid.profitExpected - withCost.profitExpected) * 100) / 100 === 300, [paid.costs, withCost.costs]);
check('and the screen says how many clients cover the costs', withCost.breakEvenClients > 0 && withCost.breakEvenClients === Math.ceil(withCost.costs / withCost.averagePerClient), withCost.breakEvenClients);

// ---- slow payers
const late = await call('POST', `${B}/invoices`, { tenantId: me.tenantId, kind: 'SETUP', description: 'Set-up and training', amount: 250, dueOn: '2026-01-01' }, owner);
check('a set-up fee is invoiced', late.status === 200);
const stop = await call('POST', `${B}/subscriptions/suspend-overdue`, { graceDays: 14 }, owner);
check('an organisation far behind is suspended', stop.status === 200 && stop.body.suspended.includes(`Bill ${run}`), stop.body);
check('and cannot sign in', (await call('POST', '/api/public/login', { identifier: email, password })).status !== 200);
await call('POST', `${B}/invoices/${late.body.id}/void`, null, owner);
check('an invoice with nothing paid can be voided', (await call('GET', `${B}/invoices?tenantId=${me.tenantId}&status=VOID`, null, owner)).body.length === 1);
check('reopening it lets people in again', (await call('PUT', `${B}/subscriptions/${me.tenantId}`, { planId: business, status: 'ACTIVE', billingCycle: 'MONTHLY', discountPercent: 10, addons: [{ addonId: loans, quantity: 1 }] }, owner)).status === 200
  && (await call('POST', '/api/public/login', { identifier: email, password })).status === 200);
check('cancelling closes it and counts as lost', (await call('PUT', `${B}/subscriptions/${me.tenantId}`, { planId: business, status: 'CANCELLED', billingCycle: 'MONTHLY' }, owner)).status === 200
  && (await call('GET', `${B}/overview?month=${month}`, null, owner)).body.lostClients >= 1);
await call('DELETE', `${B}/costs/${(await call('GET', `${B}/costs`, null, owner)).body.find(c => c.description === 'Test server').id}`, null, owner);
check('an unknown status is refused', (await call('PUT', `${B}/subscriptions/${me.tenantId}`, { status: 'FREE' }, owner)).status === 400);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
