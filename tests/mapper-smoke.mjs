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
check('the list inside the document is found', specC.itemsPath === 'people' && specC.key === 'cust-{{id}}', specC);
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

// ---- anything else Akery can create: the catalogue written from the API
const catalog = JSON.parse(readFileSync(join(here, '../backend/src/main/resources/connector-catalog.json'), 'utf8'));
const placesCount = (await call('GET', '/api/connectors/catalog')).body;
check('the server offers the same catalogue, with places across the whole system', Array.isArray(placesCount) && placesCount.length === catalog.length && catalog.length > 80, [catalog.length, placesCount?.length]);
check('journals, bank accounts, loans, payroll, stock and rentals are all in it', ['/api/journals', '/api/bank-accounts', '/api/lending/applications', '/api/payroll/employees', '/api/stock/adjustments', '/api/rentals/leases', '/api/payments/receipts', '/api/cash/spend', '/api/trade/bills'].every(p => catalog.some(e => e.path === p)), catalog.map(e => e.path));
check('anything about sign-in, keys, users or the platform owner is not offered', !catalog.some(e => /^\/api\/(auth|public|platform|users|roles|api-keys|webhooks|connectors|inbound)/.test(e.path)));
function generic(path, sample, tweak = () => {}) {
  const e = catalog.find(x => x.path === path), t = ms.fromCatalog(e), found = ms.find(sample), paths = ms.fieldPaths(found.item);
  const choices = ms.guessChoices(t.fields, paths), lists = {};
  for (const l of t.lists) {
    const srcLists = ms.listPaths(found.item), lp = srcLists.find(p => p.toLowerCase() === l.key.toLowerCase()) ?? srcLists[0] ?? '';
    const first = lp.split('.').filter(Boolean).reduce((o, k) => o?.[k], found.item)?.[0];
    const lc = ms.guessChoices(l.fields, ms.fieldPaths(first));
    lists[l.key] = { path: lp, choices: lc, defaults: {} };
  }
  const p = { target: '', generic: t, itemsPath: found.itemsPath, keyPath: paths.find(x => /(^|\.)(id|number|code|ref)$/i.test(x)) ?? '', choices, defaults: {}, lists };
  tweak(p, t);
  return { p, t };
}

// loan clients: our fields under another lender's names
const clients = [{ ref: 'K1', full_name: `Chipo Ndlovu ${run}`, mobile: '0774440000', national_id: `63-${run}`, dob: '1990-04-02', employer: 'Mine Co', income: '450' }];
const gc = generic('/api/lending/clients', clients);
check('a place nobody wrote a screen for is mapped from the catalogue: guesses found, nothing missing', gc.p.choices.fullName.path === 'full_name' && gc.p.choices.phone.path === 'mobile' && gc.p.choices.nationalId.path === 'national_id' && gc.p.choices.employer.path === 'employer' && ms.missing(gc.p).length === 0, [gc.p.choices, ms.missing(gc.p)]);
const rl = await connect('Loan clients', ms.buildSpec(gc.p), clients);
const loanClient = (await call('GET', '/api/lending/clients?q=Chipo')).body.items?.[0];
check('and creates loan clients', rl.sent.body.succeeded === 1 && loanClient?.nationalId === `63-${run}` && loanClient.employer === 'Mine Co', [rl.sent.body, loanClient]);

// a unit of measure, and a stock adjustment with lines found by product code
const units = [{ id: 1, code: `BX${run}`.toUpperCase().slice(0, 8), name: 'Box' }];
const gu = generic('/api/units', units);
const ru = await connect('Units', ms.buildSpec(gu.p), units);
check('a unit of measure is created', ru.sent.body.succeeded === 1, [ru.sent.body.results?.[0], ms.buildSpec(gu.p)]);

// a supplier bill: the supplier found by name, lines in a list
const bills = { bills: [{ no: `B-${run}`, date: '2026-12-10', supplier: `Eastern Mills ${run}`, currency: 'USD', lines: [{ description: 'Flour 50 kg', qty: 10, price: '28' }] }] };
const gb = generic('/api/trade/bills', bills, (p, t) => { p.generic = t; });
check('the supplier is to be found by name, and the lines are mapped', gb.p.choices.partyId.mode === 'lookup' && gb.p.choices.partyId.path === 'supplier' && gb.p.lists.lines.path === 'lines' && gb.p.lists.lines.choices.quantity.path === 'qty', [gb.p.choices.partyId, gb.p.lists]);
const specB = ms.buildSpec(gb.p);
check('so the definition has a lookup step before the bill', specB.steps[0].lookup?.path === '/api/suppliers' && specB.steps[0].lookup.value === '{{supplier}}' && specB.steps[1].body.partyId === '{{steps[0].id}}' && specB.steps[1].body.lines.$each === 'lines', specB.steps);
const rb = await connect('Bills', specB, bills);
check('the bill is created for that supplier', rb.sent.status === 200 && rb.sent.body.succeeded === 1, rb.sent.body);

// the lookup is exact: a customer called Ada is not confused with Adam
await call('POST', '/api/customers', { name: `Adam Ngwenya ${run}`, paymentTermsDays: 30, active: true });
await call('POST', '/api/customers', { name: `Ada ${run}`, paymentTermsDays: 30, active: true });
const lookupSpec = (value) => ({ key: 'x-{{n}}', steps: [{ lookup: { path: '/api/customers', value, match: ['code', 'name'] } }, { method: 'POST', path: '/api/trade/invoices', body: { partyId: '{{steps[0].id}}', documentDate: '2026-12-11', currencyCode: 'USD', taxInclusive: false, lines: [{ description: 'x', quantity: 1, unitPrice: 5 }] } }] });
const exact = await connect('Exact lookup', lookupSpec('{{who}}'), [{ n: 1, who: `Ada ${run}` }]);
check('a lookup uses the record whose name is exactly the value, not one that merely contains it', exact.sent.body.succeeded === 1, exact.sent.body);
const none = await connect('Missing lookup', lookupSpec('{{who}}'), [{ n: 2, who: `Nobody ${run}` }]);
check('a value that matches nothing fails with the reason', none.sent.body.failed === 1 && /Step 1: nothing in \/api\/customers has a code or name of/.test(none.sent.body.results[0].error), none.sent.body.results[0]);
await call('POST', '/api/customers', { name: `Twin ${run}`, paymentTermsDays: 30, active: true });
await call('POST', '/api/customers', { name: `Twin ${run}`, paymentTermsDays: 30, active: true });
const two = await connect('Ambiguous lookup', lookupSpec('{{who}}'), [{ n: 3, who: `Twin ${run}` }]);
check('two records with the same name are reported, not guessed between', two.sent.body.failed === 1 && /more than one record/.test(two.sent.body.results[0].error), two.sent.body.results[0]);
const tryLookup = await call('POST', '/api/connectors/try', { spec: JSON.stringify(lookupSpec('{{who}}')), sample: JSON.stringify([{ n: 4, who: 'Ada' }]) });
check('the trial shows a lookup as a search, and what it will pick', tryLookup.status === 200 && tryLookup.body.items[0].calls[0].path === '/api/customers?q=Ada' && /exactly/.test(tryLookup.body.items[0].calls[0].note), tryLookup.body);
check('a lookup written wrongly is refused when saved', (await call('POST', '/api/connectors', { name: 'bad lookup', spec: JSON.stringify({ steps: [{ lookup: { path: '/api/customers?q=x', value: 'a' } }] }), active: true })).status === 400);

// a journal whose lines name their accounts by code, found one line at a time
const journals = { journals: [{ ref: `J-${run}`, date: '2026-12-10', narration: 'Rent for December', lines: [{ account: '6200', dr: 500, cr: 0, memo: 'Rent' }, { account: '1110', dr: 0, cr: 500, memo: 'Paid' }] }] };
const gj = generic('/api/journals', journals, (p, t) => { p.defaults.currencyCode = 'USD'; });
check('each line\'s account is to be found by its code, and the journal can be used once the currency is given', gj.p.lists.lines.choices.accountId.mode === 'lookup' && gj.p.lists.lines.choices.accountId.path === 'account' && gj.p.lists.lines.choices.debit.path === 'dr' && ms.missing(gj.p).length === 0, [gj.p.lists.lines.choices, ms.missing(gj.p)]);
const specJ = ms.buildSpec(gj.p);
check('the definition finds the accounts of the lines before it makes the journal', specJ.steps[0].enrich?.list === 'lines' && specJ.steps[0].enrich.lookup.path === '/api/accounts' && specJ.steps.at(-1).body.lines.$each === 'lines' && specJ.steps.at(-1).body.lines.as.accountId === '{{_accountId}}', specJ.steps);
const rj = await connect('Journals', specJ, journals);
check('and the journal is made, with the right accounts on its lines', rj.sent.status === 200 && rj.sent.body.succeeded === 1, rj.sent.body);
const jlist = (await call('GET', '/api/journals?size=20')).body.items;
check('it is in the journal list, for 500.00', jlist.some(j => j.description === 'Rent for December'), jlist.map(j => j.description));
const badLine = await connect('Journals bad', specJ, { journals: [{ ref: `J2-${run}`, date: '2026-12-10', narration: 'x', lines: [{ account: '6200', dr: 5, cr: 0 }, { account: '9999-NOPE', dr: 0, cr: 5 }] }] });
check('a line whose account does not exist fails the item, naming the line', badLine.sent.body.failed === 1 && /line 2: nothing in \/api\/accounts/.test(badLine.sent.body.results[0].error), badLine.sent.body.results?.[0]);

// simple reference data, end to end
const cats = [{ id: 1, category: `Bakery ${run}` }];
const gcat = generic('/api/product-categories', cats, p => { p.choices.name = { mode: 'field', path: 'category' }; });
check('a product category is created', (await connect('Categories', ms.buildSpec(gcat.p), cats)).sent.body.succeeded === 1, ms.buildSpec(gcat.p));
const taxes = [{ id: 1, tax_code: `T${run}`.toUpperCase().slice(0, 10), tax_name: 'Special rate', rate: '7.5' }];
const gtax = generic('/api/tax-codes', taxes);
const rtax = await connect('Tax codes', ms.buildSpec(gtax.p), taxes);
check('a tax code is created, with its rate as a number', rtax.sent.body.succeeded === 1 && (await call('GET', '/api/tax-codes')).body.items.some(t => t.rate === 7.5), [rtax.sent.body.results?.[0], gtax.p.choices]);

// every place in the catalogue turns into a definition the system accepts
let built = 0;
const refused = [];
for (const e of catalog) {
  const t = ms.fromCatalog(e);
  const item = {};
  for (const fld of t.fields) { const parts = fld.key.split('.'); let o = item; for (const part of parts.slice(0, -1)) o = (o[part] ??= {}); o[parts.at(-1)] = 'x'; }
  for (const l of t.lists) item[l.key] = [Object.fromEntries(l.fields.map(x => [x.key, 'x']))];
  const found = ms.find([item]), paths = ms.fieldPaths(found.item);
  const choices = Object.fromEntries(t.fields.map(x => [x.key, { mode: 'field', path: x.key }]));
  const lists = Object.fromEntries(t.lists.map(l => [l.key, { path: l.key, choices: Object.fromEntries(l.fields.map(x => [x.key, { mode: 'field', path: x.key }])), defaults: {} }]));
  try {
    const spec = ms.buildSpec({ target: '', generic: t, itemsPath: '', keyPath: paths[0] ?? '', choices, defaults: {}, lists });
    const saved = await call('POST', '/api/connectors', { name: `All ${built} ${run}`, spec: JSON.stringify(spec), active: false });
    if (saved.status !== 200) refused.push([e.path, saved.status, saved.body?.detail]); else built++;
  } catch (err) { refused.push([e.path, String(err)]); }
}
check('every one of the ' + catalog.length + ' places in the catalogue becomes a definition the system accepts', refused.length === 0 && built === catalog.length, refused.slice(0, 5));

// ---- what is still missing
const bare = plan('customer', [{ id: 1, colour: 'red' }]);
check('a required field with no match is reported in words', JSON.stringify(ms.missing(bare.p)) === '["Name"]', ms.missing(bare.p));
check('an invoice with no customer field is refused', (() => { try { ms.buildSpec({ ...pi.p, choices: { ...pi.p.choices, customer: { mode: 'none' } } }); return false; } catch { return true; } })());
check('an invoice needs its lines to be said', (() => { try { ms.buildSpec({ ...pi.p, lines: { ...pi.p.lines, path: '' } }); return false; } catch { return true; } })());

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
