// Connectors and shaped webhooks: another system's JSON becomes calls to this system's API, and a webhook sends the data in the shape the other system wants.
// Start the backend with WEBHOOK_ALLOW_PRIVATE=true APP_WEBHOOKS_INTERVAL_MS=2000, then: node tests/connector-smoke.mjs
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const got = [];
const stub = createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { got.push({ headers: req.headers, body: b }); res.writeHead(200).end(); }); });
await new Promise(r => stub.listen(8093, r));
const call = async (method, path, body, who = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (who.token) headers.Authorization = `Bearer ${who.token}`;
  if (who.company) headers['X-Company-Id'] = who.company;
  if (who.branch) headers['X-Branch-Id'] = who.branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
};
async function org(label, setup = true) {
  const email = `con-${label}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Conn ${label} ${run}`, companyName: `Co ${label}`, baseCurrency: 'USD', fullName: `Admin ${label}`, email, password });
  const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token })).body;
  const who = { token, company: me.companyId, branch: me.companies[0].branches[0].id };
  if (setup) { await call('POST', '/api/accounts/standard', null, who); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }, who); }
  return who;
}
const A = await org('a'), B = await org('b', false);
const key = async (who, readOnly) => (await call('POST', '/api/api-keys', { name: `k-${readOnly ? 'ro' : 'rw'}-${run}`, readOnly, days: 30 }, who)).body.key;
const rw = await key(A, false), ro = await key(A, true);
const viaKey = (k, branch = A.branch) => ({ token: k, branch });

const customersSpec = JSON.stringify({ itemsPath: 'customers', key: '{{id}}', steps: [{ method: 'POST', path: '/api/customers', body: {
  name: '{{name}}', email: '{{email}}', phone: '{{phone}}', creditLimit: '{{creditLimit|number|default:0}}', paymentTermsDays: '{{terms|int|default:30}}', active: true } }] });
const sample = { customers: [{ id: `C-${run}-1`, name: `Acme ${run}`, email: 'a@acme.test', phone: '0771234567', creditLimit: '5,000.00', terms: 14 }, { id: `C-${run}-2`, name: `Bright ${run}`, creditLimit: 2500 }] };

// ---- writing a definition
check('a definition that is not JSON is refused', (await call('POST', '/api/connectors', { name: 'x', spec: '{nope', active: true }, A)).status === 400);
check('a definition with no steps is refused', (await call('POST', '/api/connectors', { name: 'x', spec: '{"steps": []}', active: true }, A)).status === 400);
check('a step must call this system\'s own API', (await call('POST', '/api/connectors', { name: 'x', spec: '{"steps":[{"method":"GET","path":"https://evil.example/x"}]}', active: true }, A)).status === 400);
check('a connector cannot call connectors', (await call('POST', '/api/connectors', { name: 'x', spec: '{"steps":[{"method":"POST","path":"/api/inbound/1"}]}', active: true }, A)).status === 400);
check('a path cannot climb out of the API', (await call('POST', '/api/connectors', { name: 'x', spec: '{"steps":[{"method":"GET","path":"/api/../actuator"}]}', active: true }, A)).status === 400);
const made = await call('POST', '/api/connectors', { name: `Customers ${run}`, description: 'From the web shop', spec: customersSpec, active: true }, A);
check('a connector is saved', made.status === 200 && made.body.id, made.body);
const cid = made.body.id;
check('and listed', (await call('GET', '/api/connectors', null, A)).body.some(c => c.id === cid && c.name.startsWith('Customers')));
check('another organisation does not see it', !(await call('GET', '/api/connectors', null, B)).body.some(c => c.id === cid));

// ---- trying it out: nothing is sent
const tried = await call('POST', '/api/connectors/try', { spec: customersSpec, sample: JSON.stringify(sample) }, A);
const first = tried.body.items?.[0]?.calls?.[0];
check('the trial shows what would be sent for each item', tried.status === 200 && tried.body.items.length === 2 && first.path === '/api/customers' && first.method === 'POST', tried.body);
check('"5,000.00" became the number 5000, and the term the whole number 14', first.body.creditLimit === 5000 && first.body.paymentTermsDays === 14 && first.body.active === true, first.body);
check('an empty field is left out, and a missing amount takes its default', !('email' in tried.body.items[1].calls[0].body) && tried.body.items[1].calls[0].body.paymentTermsDays === 30, tried.body.items[1]);
check('the trial sent nothing', (await call('GET', `/api/customers?q=Acme%20${run}`, null, A)).body.items.length === 0);

// ---- another system knocks
check('without a key the door is shut', (await call('POST', `/api/inbound/${cid}`, sample, { branch: A.branch })).status === 401);
check('a read-only key cannot send data in', (await call('POST', `/api/inbound/${cid}`, sample, viaKey(ro))).status === 403);
check('another organisation\'s key cannot use it', (await call('POST', `/api/inbound/${cid}`, sample, viaKey(await key(B, false), B.branch))).status === 404);
const r1 = await call('POST', `/api/inbound/${cid}`, sample, viaKey(rw));
check('two customers arrive and are both created', r1.status === 200 && r1.body.received === 2 && r1.body.succeeded === 2 && r1.body.failed === 0, r1.body);
const acme = (await call('GET', `/api/customers?q=Acme%20${run}`, null, A)).body.items;
check('with the credit limit and terms that were sent', acme.length === 1 && acme[0].creditLimit === 5000 && acme[0].paymentTermsDays === 14 && acme[0].email === 'a@acme.test', acme);
const r2 = await call('POST', `/api/inbound/${cid}`, sample, viaKey(rw));
check('sending the same again changes nothing', r2.body.skipped === 2 && r2.body.succeeded === 0 && (await call('GET', `/api/customers?q=${run}`, null, A)).body.items.length === 2, r2.body);
const mixed = await call('POST', `/api/inbound/${cid}`, { customers: [{ id: `C-${run}-3`, name: '' }, { id: `C-${run}-4`, name: `Dube ${run}` }] }, viaKey(rw));
check('one bad item fails with its reason and the others still go through', mixed.body.failed === 1 && mixed.body.succeeded === 1 && /Step 1/.test(mixed.body.results[0].error) && mixed.body.results[1].status === 'OK', mixed.body);
const fixed = await call('POST', `/api/inbound/${cid}`, { customers: [{ id: `C-${run}-3`, name: `Chuma ${run}` }] }, viaKey(rw));
check('a failed item can be sent again once it is right', fixed.body.succeeded === 1, fixed.body);
const twin = await call('POST', `/api/inbound/${cid}`, { customers: [{ id: `C-${run}-5`, name: `Twin ${run}` }, { id: `C-${run}-5`, name: `Twin ${run}` }] }, viaKey(rw));
check('the same item twice in one message is done once', twin.body.succeeded === 1 && twin.body.skipped === 1 && (await call('GET', `/api/customers?q=Twin%20${run}`, null, A)).body.items.length === 1, twin.body);
const log = (await call('GET', `/api/connectors/${cid}/log`, null, A)).body;
check('the activity list shows what happened', log.some(l => l.status === 'OK') && log.some(l => l.status === 'FAILED' && l.error), log.slice(0, 3));
check('a person signed in can use the door too', (await call('POST', `/api/inbound/${cid}`, { customers: [{ id: `C-${run}-6`, name: `Person ${run}` }] }, A)).body.succeeded === 1);
check('a connector can be switched off', (await call('PUT', `/api/connectors/${cid}`, { name: `Customers ${run}`, spec: customersSpec, active: false }, A)).status === 200 && (await call('POST', `/api/inbound/${cid}`, sample, viaKey(rw))).status === 400);
await call('PUT', `/api/connectors/${cid}`, { name: `Customers ${run}`, spec: customersSpec, active: true }, A);
check('a body that holds nothing is refused', (await call('POST', `/api/inbound/${cid}`, { customers: [] }, viaKey(rw))).status === 400);

// ---- an order: look up the customer, make the invoice with its lines, post it
const invSpec = JSON.stringify({ itemsPath: 'orders', key: '{{number}}', steps: [
  { method: 'GET', path: '/api/customers?q={{customer.name|urlencode}}' },
  { method: 'POST', path: '/api/trade/invoices', body: { partyId: '{{steps[0].items[0].id}}', documentDate: '{{date|date}}', currencyCode: '{{currency|default:USD}}', taxInclusive: false, reference: '{{number}}',
      lines: { $each: 'items', as: { description: '{{description}}', quantity: '{{qty|number}}', unitPrice: '{{price|number}}' } } } },
  { method: 'POST', path: '/api/trade/invoices/{{steps[1].id}}/post' }] });
const inv = await call('POST', '/api/connectors', { name: `Orders ${run}`, spec: invSpec, active: true }, A);
const order = { orders: [{ number: `WEB-${run}`, date: '12/12/2026', customer: { name: `Acme ${run}` }, items: [{ description: 'Flour 50 kg', qty: 4, price: '32.50' }, { description: 'Delivery', qty: 1, price: 10 }] }] };

// a webhook that fetches the invoice and sends it in the other system's shape
const wk = await key(A, true);
const hookTemplate = JSON.stringify({ event: '{{event}}', order: '{{data.reference|default:none}}', invoiceNumber: '{{data.document.number}}', total: '{{data.document.total|round:2}}', customer: '{{data.document.party}}', source: 'akery' });
check('a webhook cannot fetch from outside the API', (await call('POST', '/api/webhooks', { name: 'bad', url: 'http://localhost:8093/h', events: ['sales_invoice.post'], active: true, fetchPath: 'https://x.example/{recordId}', fetchKey: wk }, A)).status === 400);
check('fetching needs a key', (await call('POST', '/api/webhooks', { name: 'bad', url: 'http://localhost:8093/h', events: ['sales_invoice.post'], active: true, fetchPath: '/api/trade/invoices/{recordId}' }, A)).status === 400);
check('a template must be JSON', (await call('POST', '/api/webhooks', { name: 'bad', url: 'http://localhost:8093/h', events: ['sales_invoice.post'], active: true, template: '{nope' }, A)).status === 400);
const hook = await call('POST', '/api/webhooks', { name: `Shaped ${run}`, url: 'http://localhost:8093/hook', events: ['sales_invoice.post'], active: true, fetchPath: '/api/trade/invoices/{recordId}', fetchKey: wk, template: hookTemplate }, A);
check('a shaped webhook is saved', hook.status === 200 && hook.body.secret, hook.body);
const listed = (await call('GET', '/api/webhooks', null, A)).body.webhooks.find(w => w.name === `Shaped ${run}`);
check('the key is stored but never shown', !!listed.hasFetchKey && listed.fetchPath === '/api/trade/invoices/{recordId}' && !JSON.stringify(listed).includes(wk), listed);
check('saving again without the key keeps it', (await call('PUT', `/api/webhooks/${listed.id}`, { name: `Shaped ${run}`, url: 'http://localhost:8093/hook', events: ['sales_invoice.post'], active: true, fetchPath: '/api/trade/invoices/{recordId}', template: hookTemplate }, A)).status === 200
  && (await call('GET', '/api/webhooks', null, A)).body.webhooks.find(w => w.id === listed.id).hasFetchKey);

const placed = await call('POST', `/api/inbound/${inv.body.id}`, order, viaKey(rw));
check('an order becomes a customer lookup, an invoice with two lines, and a posted invoice', placed.body.succeeded === 1 && placed.body.results[0].steps.length === 3, placed.body);
const ledger = (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31', null, A)).body.rows;
check('the ledger holds the sale: 4 x 32.50 + 10 = 140.00', Math.round(Math.abs(ledger.find(r => r.code === '4100')?.closing ?? 0) * 100) === 14000 && Math.round((ledger.find(r => r.code === '1200')?.closing ?? 0) * 100) === 14000, ledger.filter(r => ['4100', '1200'].includes(r.code)));
const again = await call('POST', `/api/inbound/${inv.body.id}`, order, viaKey(rw));
check('the same order sent again makes no second invoice', again.body.skipped === 1 && (await call('GET', '/api/trade/invoices?size=50', null, A)).body.items.length === 1, again.body);
const unknown = await call('POST', `/api/inbound/${inv.body.id}`, { orders: [{ ...order.orders[0], number: `WEB-X-${run}`, customer: { name: 'Nobody At All' } }] }, viaKey(rw));
check('an order for an unknown customer fails with the reason, and makes no invoice', unknown.body.failed === 1 && /Step 2/.test(unknown.body.results[0].error) && (await call('GET', '/api/trade/invoices?size=50', null, A)).body.items.length === 1, unknown.body);
const nobranch = await call('POST', `/api/inbound/${inv.body.id}`, { orders: [{ ...order.orders[0], number: `WEB-Y-${run}` }] }, { token: rw });
check('with no branch named, the invoice step explains what is missing', nobranch.body.failed === 1 && /Step 2/.test(nobranch.body.results[0].error), nobranch.body);

// the invoice that was posted reaches the other system, fetched and reshaped
const t0 = Date.now();
while (!got.length && Date.now() - t0 < 30000) await new Promise(r => setTimeout(r, 500));
const hit = got[0];
let body = null; try { body = JSON.parse(hit?.body ?? 'null'); } catch { /* checked below */ }
check('the other system receives the data in its own shape', body && body.event === 'sales_invoice.post' && body.order === `WEB-${run}` && body.customer === `Acme ${run}` && body.total === 140 && /^INV\//.test(body.invoiceNumber) && body.source === 'akery', hit?.body);
check('and nothing else from our side', body && !('recordId' in body) && !('data' in body), body);
check('it is signed', hit && hit.headers['x-akery-signature'] === 'sha256=' + createHmac('sha256', hook.body.secret).update(hit.body).digest('hex'), hit?.headers);

// ---- the mapping language
const sampleDoc = { name: '  ada lovelace ', born: '10/12/1815', epoch: 1700000000, flag: 'Yes', amount: '1,234.567', status: 'PAID', missing: null, tags: ['a', 'b'], lines: [{ n: 1, p: 2.5 }, { n: 2, p: 0 }], shop: { id: 7, owner: 'Zed' } };
const tpl = { who: '{{name|trim|upper}}', born: '{{born|date}}', epoch: '{{epoch|date}}', isYes: '{{flag|bool}}', amount: '{{amount|number|round:2}}', status: '{{status|map:PAID=POSTED;OPEN=DRAFT}}',
  gone: '{{missing}}', fallback: '{{missing|default:none}}', sentence: 'Order by {{name|trim}} from shop {{shop.id}} ({{shop.owner|lower}})', second: '{{tags[1]}}', third: '{{tags.0}}', int: '{{amount|number|int}}', neg: '{{amount|number|neg|round:1}}',
  rows: { $each: 'lines', as: { no: '{{n}}', price: '{{p}}', owner: '{{^.shop.owner}}' } }, notThere: '{{nope.deeper}}', replaced: '{{status|replace:P:p}}', dated: '{{born|date:dd/MM/yyyy}}', literal: 7 };
const m = await call('POST', '/api/webhooks/try', { template: JSON.stringify(tpl), sample: JSON.stringify(sampleDoc) }, A);
const o = m.body;
check('text is trimmed and put in capitals', o.who === 'ADA LOVELACE', o);
check('dates in other writings become 2026-12-31 style', o.born === '1815-12-10' && o.epoch === '2023-11-14' && o.dated === '1815-12-10', [o.born, o.epoch, o.dated]);
check('yes becomes true, an amount with commas becomes a number', o.isYes === true && o.amount === 1234.57 && o.int === 1235 && o.neg === -1234.6, o);
check('a code is translated, an empty value falls back, a missing one is left out', o.status === 'POSTED' && o.fallback === 'none' && !('gone' in o) && !('notThere' in o), o);
check('values are put into sentences, and a list is reached by position', o.sentence === 'Order by ada lovelace from shop 7 (zed)' && o.second === 'b' && o.third === 'a', o);
check('a list of lines is mapped line by line, with the whole document in reach', o.rows.length === 2 && o.rows[0].price === 2.5 && o.rows[1].owner === 'Zed' && o.rows[1].price === 0, o.rows);
check('text can be replaced and a fixed number stays a number', o.replaced === 'pAID' && o.literal === 7, o);
check('an unknown filter is refused with its name', (await call('POST', '/api/webhooks/try', { template: '{"a":"{{name|shout}}"}', sample: '{"name":"x"}' }, A)).status === 400);
check('a date that cannot be read is refused', (await call('POST', '/api/webhooks/try', { template: '{"a":"{{d|date}}"}', sample: '{"d":"next week"}' }, A)).status === 400);
check('a number that cannot be read is refused', (await call('POST', '/api/webhooks/try', { template: '{"a":"{{d|number}}"}', sample: '{"d":"lots"}' }, A)).status === 400);

stub.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
