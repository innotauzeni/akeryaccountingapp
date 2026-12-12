// The field mapper: definitions written from choices (no JSON), against other systems' differently named fields, run end to end.
// Needs the frontend dependencies (it compiles the mapper with esbuild). node tests/mapper-smoke.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const out = join(mkdtempSync(join(tmpdir(), 'mapper-')), 'mapper-spec.mjs');
execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['esbuild', join(here, '../frontend/src/app/features/integrations/mapper-spec.ts'), '--format=esm', `--outfile=${out}`, '--log-level=warning'], { cwd: join(here, '../frontend'), shell: process.platform === 'win32' });
const ms = await import(pathToFileURL(out).href);

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const call = async (method, path, body) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
};
const email = `map-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Map ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Admin', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true });
const taxId = (await call('GET', '/api/trade-options')).body.taxes[0].id;

// the same steps the screen takes: find the items, guess the fields, build, save, send
function plan(target, sample, tweak = () => {}) {
  const found = ms.find(sample), t = ms.TARGETS.find(x => x.id === target);
  const paths = ms.fieldPaths(found.item);
  const choices = ms.guessChoices(t.fields, paths), defaults = {};
  for (const f of t.fields) if (f.defaultValue) defaults[f.key] = f.defaultValue;
  const p = { target, itemsPath: found.itemsPath, keyPath: paths.find(x => /(^|\.)(id|sku|number|code)$/i.test(x)) ?? '', choices, defaults, post: true };
  if (t.invoice) {
    const lists = ms.listPaths(found.item), lp = lists[0] ?? '';
    const lpaths = ms.fieldPaths(lp.split('.').filter(Boolean).reduce((o, k) => o?.[k], found.item)?.[0]);
    const lc = ms.guessChoices(ms.LINE_FIELDS, lpaths), ld = {};
    for (const f of ms.LINE_FIELDS) if (f.defaultValue) ld[f.key] = f.defaultValue;
    p.lines = { path: lp, choices: lc, defaults: ld, taxCodeId: taxId };
  }
  tweak(p);
  return { p, found, paths };
}
async function connect(name, spec, items) {
  const made = await call('POST', '/api/connectors', { name: `${name} ${run}`, spec: JSON.stringify(spec), active: true });
  const sent = await call('POST', `/api/inbound/${made.body.id}`, items);
  return { made, sent };
}

// ---- customers: a system that calls everything something else
const people = { people: [{ id: 7, full_name: 'Ada Lovelace', email_address: `ada-${run}@example.test`, mobile: '0771110000', address: { city: 'Harare' }, credit: '1,500.00' }, { id: 8, full_name: 'Grace Hopper', email_address: `grace-${run}@example.test`, mobile: '0772220000', address: { city: 'Bulawayo' } }] };
const pc = plan('customer', people);
check('the guesses find our fields under the other system\'s names', ['name', 'email', 'phone', 'city', 'creditLimit'].every(k => pc.p.choices[k].mode === 'field') && pc.p.choices.name.path === 'full_name' && pc.p.choices.email.path === 'email_address' && pc.p.choices.phone.path === 'mobile' && pc.p.choices.city.path === 'address.city' && pc.p.choices.creditLimit.path === 'credit', pc.p.choices);
check('nothing is missing, so the mapping can be used', ms.missing(pc.p).length === 0, ms.missing(pc.p));
const specC = ms.buildSpec(pc.p);
check('the list inside the document is found', specC.itemsPath === 'people' && specC.key === 'cus-{{id}}', specC);
const rc = await connect('Customers', specC, people);
check('the definition creates the customers', rc.sent.status === 200 && rc.sent.body.succeeded === 2 && rc.sent.body.failed === 0, rc.sent.body);
const ada = (await call('GET', `/api/customers?q=Ada%20Lovelace`)).body.items[0];
check('with the right fields, the credit limit as a number, and the default terms', ada.email === `ada-${run}@example.test` && ada.phone === '0771110000' && ada.city === 'Harare' && ada.creditLimit === 1500 && ada.paymentTermsDays === 30, ada);
check('the same items sent again make nothing new', (await call('POST', `/api/inbound/${rc.made.body.id}`, people)).body.skipped === 2);

// text written with fields in it, and a code taken from the other system
const names = [{ id: 1, firstName: 'Tendai', lastName: 'Moyo', ref: `TM-${run}`.toUpperCase() }];
const pn = plan('customer', names, p => { p.choices.name = { mode: 'text', text: '{{firstName}} {{lastName}}' }; p.choices.code = { mode: 'field', path: 'ref' }; });
const rn = await connect('Joined names', ms.buildSpec(pn.p), names);
const tm = (await call('GET', `/api/customers?q=Tendai%20Moyo`)).body.items[0];
check('two fields joined into one name, and the other system\'s code kept as the code', rn.sent.body.succeeded === 1 && tm?.name === 'Tendai Moyo' && tm.code === `TM-${run}`.toUpperCase(), [rn.sent.body, tm]);

// ---- suppliers and products
const sup = [{ id: 'S1', supplier_name: `Eastern Mills ${run}`, tel: '0773330000' }];
const ps = plan('supplier', sup);
check('suppliers are created too', (await connect('Suppliers', ms.buildSpec(ps.p), sup)).sent.body.succeeded === 1 && (await call('GET', `/api/suppliers?q=Eastern%20Mills%20${run}`)).body.items.length === 1);
const goods = [{ sku: `FLR-${run}`.toUpperCase(), title: 'Flour 50 kg', price: '32.50', cost: '28', ean: '6001234567890' }];
const pp = plan('product', goods);
const rp = await connect('Products', ms.buildSpec(pp.p), goods);
const flour = (await call('GET', `/api/products?q=Flour`)).body.items[0];
check('products take their code, prices and barcode, and their prices are numbers', rp.sent.body.succeeded === 1 && flour.code === `FLR-${run}`.toUpperCase() && flour.salesPrice === 32.5 && flour.purchasePrice === 28 && flour.barcode === '6001234567890', [rp.sent.body, flour]);

// ---- an invoice with lines, for a customer that is already here
const orders = { orders: [{ number: `WEB-${run}`, date: '12/12/2026', customer: `Ada Lovelace`, currency: 'USD', lines: [{ desc: 'Flour 50 kg', qty: 4, price: '32.50' }, { desc: 'Delivery', qty: 1, price: 10 }] }] };
const pi = plan('invoice', orders);
check('the customer, the date and the lines are guessed', pi.p.choices.customer.path === 'customer' && pi.p.choices.documentDate.path === 'date' && pi.p.lines.path === 'lines' && pi.p.lines.choices.description.path === 'desc' && pi.p.lines.choices.quantity.path === 'qty' && pi.p.lines.choices.unitPrice.path === 'price', [pi.p.choices, pi.p.lines]);
const specI = ms.buildSpec(pi.p);
check('three steps: find the customer, make the invoice, post it', specI.steps.length === 3 && specI.steps[2].path.endsWith('/post'), specI.steps.map(s => s.path));
const ri = await connect('Orders', specI, orders);
check('the invoice is made and posted', ri.sent.status === 200 && ri.sent.body.succeeded === 1, ri.sent.body);
const tb = (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const sales = Math.abs(tb.find(r => r.code === '4100')?.closing ?? 0), vat = Math.abs(tb.find(r => r.code === '2300')?.closing ?? 0);
check('140.00 of sales and 21.00 of VAT at the chosen tax code', Math.round(sales * 100) === 14000 && Math.round(vat * 100) === 2100, [sales, vat]);
const unposted = ms.buildSpec({ ...pi.p, post: false });
check('without posting there are only two steps', unposted.steps.length === 2);

// ---- what is still missing
const bare = plan('customer', [{ id: 1, colour: 'red' }]);
check('a required field with no match is reported in words', JSON.stringify(ms.missing(bare.p)) === '["Name"]', ms.missing(bare.p));
check('an invoice with no customer field is refused', (() => { try { ms.buildSpec({ ...pi.p, choices: { ...pi.p.choices, customer: { mode: 'none' } } }); return false; } catch { return true; } })());
check('an invoice needs its lines to be said', (() => { try { ms.buildSpec({ ...pi.p, lines: { ...pi.p.lines, path: '' } }); return false; } catch { return true; } })());

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
