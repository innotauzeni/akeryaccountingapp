// Logs, roles, bank reconciliation and fixed asset checks: node tests/governance-smoke.mjs
import { readFileSync } from 'node:fs';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
function client(token) {
  const c = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (c.company) headers['X-Company-Id'] = c.company;
    if (c.branch) headers['X-Branch-Id'] = c.branch;
    const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return c;
}
const login = async (id, pw = password) => client((await client()('POST', '/api/public/login', { identifier: id, password: pw })).body.accessToken);

const email = `gov-${run}@example.test`;
await client()('POST', '/api/public/signup', { organisationName: `Gov ${run}`, companyName: 'Gov Co', baseCurrency: 'USD', fullName: 'Admin', email, password });
const admin = await login(email);
const me = (await admin('GET', '/api/me')).body;
admin.company = me.companyId;
const ho = me.companies[0].branches[0].id;
const company2 = (await admin('POST', '/api/companies', { code: 'C02', name: 'Second Co', baseCurrency: 'USD', active: true })).body.id;

// System errors are for the system owner only.
check('company super admin has no system error permission', !me.permissions.some(p => p.startsWith('LOG.ERROR')), me.permissions.filter(p => p.startsWith('LOG')));
check('company super admin cannot read errors', (await admin('GET', '/api/errors')).status === 403);
await admin('POST', '/api/activity/errors', { message: `boom-${run}`, stack: 'at line 1', route: '/x' });

const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
const owner = await login(value('username'), value('password'));
const errors = (await owner('GET', `/api/errors?q=boom-${run}`)).body;
check('owner sees errors of every organisation', errors.total === 1 && errors.items[0].organisation === `Gov ${run}`, errors);
const detail = (await owner('GET', `/api/errors/${errors.items[0].id}`)).body;
check('error detail has the stack trace', detail.blocks.some(b => b[0] === 'Stack trace' && b[1] === 'at line 1'), detail);
check('owner marks it resolved', (await owner('PUT', `/api/errors/${errors.items[0].id}`, { status: 'RESOLVED', notes: 'fixed' })).status === 200);

// Audit
await admin('POST', '/api/branches', { code: 'BYO', name: 'Bulawayo', headOffice: false, active: true });
const audit = (await admin('GET', '/api/audit?f_entity=Branch')).body;
check('company admin sees company audit', audit.total === 1, audit);
const one = (await admin('GET', `/api/audit/${audit.items[0].id}`)).body;
check('audit detail shows what changed', one.blocks.some(b => b[0] === 'After' && b[1].includes('Bulawayo')) && one.fields.some(f => f[0] === 'IP address'), one);
admin.company = company2;
check('another company of the same organisation does not see it', (await admin('GET', `/api/audit/${audit.items[0].id}`)).status === 404);
admin.company = me.companyId;
check('owner sees all audit logs', (await owner('GET', `/api/platform/audit?q=Gov ${run}`)).body.total > 0);
check('subscribers cannot see all audit logs', (await admin('GET', '/api/platform/audit')).status === 403);

// Roles in plain English, per company
const catalogue = (await admin('GET', '/api/menu-catalogue')).body;
const items = catalogue.flatMap(s => s.modules.flatMap(m => m.items));
check('permissions read as sentences', items.find(i => i.code === 'FIN.JOURNAL').sentences.APPROVE === 'Approve or reject Journals', items.find(i => i.code === 'FIN.JOURNAL'));
check('system errors are not offered to roles', !items.some(i => i.code === 'LOG.ERROR'));
const menus = catalogue.flatMap(s => s.modules).map(m => m.id);
const role = await admin('POST', '/api/roles', { name: 'Gov clerk', menus, permissions: ['ORG.BRANCH.VIEW'], thisCompanyOnly: true });
check('company role created', role.status === 200, role);
admin.company = company2;
check('hidden from the other company', !(await admin('GET', '/api/roles')).body.some(r => r.name === 'Gov clerk'));
admin.company = me.companyId;

// Bank reconciliation
admin.branch = ho;
await admin('POST', '/api/accounts/standard');
await admin('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const options = (await admin('GET', '/api/ledger/options')).body;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const money = (kind, amount, account, date) => admin('POST', `/api/cash/${kind}`, { accountId: acc('1110'), documentDate: date, currencyCode: 'USD', description: 't', lines: [{ accountId: acc(account), amount }] });
await money('receive', 1000, '3100', '2026-01-05');
await money('spend', 200, '6200', '2026-01-20');
await money('spend', 50, '6700', '2026-02-02');
const sheet = async () => (await admin('GET', `/api/reconciliations?accountId=${acc('1110')}&to=2026-01-31`)).body;
let s = await sheet();
check('worksheet lists entries up to the statement date', s.open.length === 2 && s.reconciledBalance === 0, s);
const rec = lines => admin('POST', '/api/reconciliations', { accountId: acc('1110'), statementDate: '2026-01-31', statementBalance: 800, lineIds: lines });
check('cannot complete with a difference', (await rec([s.open[0].id])).status === 400);
check('reconciliation completes when it agrees', (await rec(s.open.map(l => l.id))).status === 200);
s = await sheet();
check('cleared entries leave the worksheet', s.open.length === 0 && s.reconciledBalance === 800 && s.history.length === 1, s);
await admin('POST', `/api/reconciliations/${s.history[0].id}/reopen`);
check('reopen brings them back', (await sheet()).open.length === 2);

// Fixed assets
const assetOptions = (await admin('GET', '/api/asset-options')).body;
const pick = (list, code) => list.find(a => a.name.startsWith(code + ' ')).id;
const asset = await admin('POST', '/api/assets', { name: 'Truck', acquiredOn: '2026-01-15', cost: 1000, residualValue: 0, usefulLifeMonths: 3, accumulatedAccountId: pick(assetOptions.assetAccounts, '1590'), expenseAccountId: pick(assetOptions.expenseAccounts, '6600'), active: true });
check('asset registered with an automatic code', asset.status === 200 && (await admin('GET', '/api/assets')).body.items[0].code === 'FA00001', asset);
const bal = async code => Math.round(((await admin('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const jan = await admin('POST', '/api/depreciation', { month: '2026-01' });
check('one month charged', jan.body.total === 333.33 && (await bal('6600')) === 333.33, jan);
check('same month cannot be charged twice', (await admin('POST', '/api/depreciation', { month: '2026-01' })).status === 400);
const rest = await admin('POST', '/api/depreciation', { month: '2026-06' });
check('catches up and ends exactly at cost', rest.body.total === 666.67 && (await bal('1590')) === -1000, rest);
const runs = (await admin('GET', '/api/depreciation')).body;
check('only the latest run can be reversed', (await admin('POST', `/api/depreciation/${runs[1].id}/reverse`)).status === 400);
await admin('POST', `/api/depreciation/${runs[0].id}/reverse`);
check('reversal restores the asset and ledger', (await bal('6600')) === 333.33 && (await admin('GET', '/api/assets')).body.items[0].accumulated === 333.33);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
