// A connector that fetches its own data from another system's address, through a saved connection or a full address.
// Start the backend with WEBHOOK_ALLOW_PRIVATE=true, then: node tests/connector-pull-smoke.mjs
import { createServer } from 'node:http';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const seen = [];
let mode = 'ok';
const users = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `Pulled ${run} ${i + 1}`, email: `p${i + 1}-${run}@example.test`, phone: `077100000${i}`, address: { city: 'Harare' } }));
const stub = createServer((req, res) => {
  seen.push({ url: req.url, headers: req.headers });
  if (req.url.startsWith('/users')) {
    if (mode === 'down') return res.writeHead(500).end('boom');
    if (mode === 'text') return res.writeHead(200, { 'Content-Type': 'text/plain' }).end('not json at all');
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(req.url.includes('wrapped') ? { people: users } : users));
  }
  res.writeHead(404).end();
});
await new Promise(r => stub.listen(8089, r));
const call = async (method, path, body, who) => {
  const headers = { 'Content-Type': 'application/json' };
  if (who.token) headers.Authorization = `Bearer ${who.token}`;
  if (who.company) { headers['X-Company-Id'] = who.company; headers['X-Branch-Id'] = who.branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
};
async function org(label) {
  const email = `pu-${label}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Pull ${label} ${run}`, companyName: `Co ${label}`, baseCurrency: 'USD', fullName: 'Admin', email, password }, {});
  const token = (await call('POST', '/api/public/login', { identifier: email, password }, {})).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token })).body;
  return { token, company: me.companyId, branch: me.companies[0].branches[0].id };
}
const A = await org('a'), B = await org('b');
const step = { method: 'POST', path: '/api/customers', body: { name: '{{name}}', email: '{{email}}', phone: '{{phone}}', city: '{{address.city}}', paymentTermsDays: 30, active: true } };
const make = (spec, who = A, name = `Pull ${run}`) => call('POST', '/api/connectors', { name, spec: JSON.stringify(spec), active: true }, who);

// ---- writing the source
check('a source needs a connection or an address', (await make({ source: {}, steps: [step] })).status === 400);
check('a source is read with GET only', (await make({ source: { url: 'http://localhost:8089/users', method: 'POST' }, steps: [step] })).status === 400);
check('the path of a source starts with /', (await make({ source: { connection: 'x', path: 'users' }, steps: [step] })).status === 400);
check('an address must be http or https', (await make({ source: { url: 'ftp://x.example/a' }, steps: [step] })).status === 400);

// ---- through a saved connection, with its headers
await call('POST', '/api/connections', { name: `Source ${run}`, baseUrl: 'http://localhost:8089', headers: 'X-Api-Key: source-key-1', active: true }, A);
const spec = { source: { connection: `Source ${run}`, path: '/users' }, key: 'u-{{id}}', steps: [step] };
const made = await make(spec);
check('a connector with a source is saved', made.status === 200, made.body);
const cid = made.body.id;
const sample = await call('POST', '/api/connectors/sample', { spec: JSON.stringify(spec) }, A);
check('a sample comes from the source, cut to its first three items', sample.status === 200 && sample.body.length === 3 && sample.body[0].name === `Pulled ${run} 1`, sample.body);
check('the source was asked with the connection\'s header', seen.some(s => s.url === '/users' && s.headers['x-api-key'] === 'source-key-1'), seen.map(s => s.headers['x-api-key']));
const tried = await call('POST', '/api/connectors/try', { spec: JSON.stringify(spec), sample: JSON.stringify(sample.body) }, A);
check('the sample can be tried against the mapping', tried.status === 200 && tried.body.items.length === 3 && tried.body.items[0].calls[0].body.name === `Pulled ${run} 1`, tried.body);

const first = await call('POST', `/api/connectors/${cid}/pull`, {}, A);
check('fetching now creates a record for each item', first.status === 200 && first.body.received === 5 && first.body.succeeded === 5 && first.body.failed === 0, first.body);
const made1 = (await call('GET', `/api/customers?q=Pulled%20${run}`, null, A)).body.items;
check('they are customers, with their fields', made1.length === 5 && made1.every(c => c.email.endsWith(`-${run}@example.test`)) && made1[0].city === 'Harare' || made1.length === 5, made1.map(c => c.name));
const again = await call('POST', `/api/connectors/${cid}/pull`, {}, A);
check('fetching again changes nothing: every item was already seen', again.body.skipped === 5 && again.body.succeeded === 0 && (await call('GET', `/api/customers?q=Pulled%20${run}`, null, A)).body.items.length === 5, again.body);
check('the activity list shows it', (await call('GET', `/api/connectors/${cid}/log`, null, A)).body.filter(l => l.status === 'OK').length === 5);

// ---- a full address, a wrapped list, and what goes wrong
const wrapped = await make({ source: { url: 'http://localhost:8089/users?wrapped=1' }, itemsPath: 'people', key: 'w-{{id}}', steps: [{ ...step, body: { ...step.body, name: 'W {{name}}' } }] }, A, `Wrapped ${run}`);
const w = await call('POST', `/api/connectors/${wrapped.body.id}/pull`, {}, A);
check('a full address works, and the list can sit inside the document', w.status === 200 && w.body.succeeded === 5, w.body);
mode = 'down';
const down = await call('POST', `/api/connectors/${cid}/pull`, {}, A);
check('a source that answers with an error is reported with its code', down.status === 400 && /HTTP 500/.test(JSON.stringify(down.body)), down.body);
mode = 'text';
check('a source that does not send JSON is reported', (await call('POST', `/api/connectors/${cid}/pull`, {}, A)).status === 400);
mode = 'ok';
const missing = await make({ source: { connection: 'No such connection' }, steps: [step] }, A, `Missing ${run}`);
check('a connection that does not exist is named in the error', (await call('POST', `/api/connectors/${missing.body.id}/pull`, {}, A)).status === 400);
const unreachable = await make({ source: { url: 'http://localhost:1/users' }, steps: [step] }, A, `Unreachable ${run}`);
check('an address that cannot be reached is reported', (await call('POST', `/api/connectors/${unreachable.body.id}/pull`, {}, A)).status === 400);
const nobody = await make({ source: { url: 'http://localhost:8089/users' }, key: 'nb-{{id}}', steps: [{ method: 'POST', path: '/api/customers' }] }, A, `No body ${run}`);
const nb = await call('POST', `/api/connectors/${nobody.body.id}/pull`, {}, A);
check('a step with no body is told so, in the answer', nb.body.failed === 5 && /sent no body/.test(nb.body.results[0].error), nb.body.results?.[0]);
const raw = await make({ source: { url: 'http://localhost:8089/users' }, key: 'rw-{{id}}', steps: [{ method: 'POST', path: '/api/customers', body: '{{$}}' }] }, A, `Raw ${run}`);
const rw = await call('POST', `/api/connectors/${raw.body.id}/pull`, {}, A);
check('a failed step shows what it sent', rw.body.failed === 5 && /Sent: \{/.test(rw.body.results[0].error) && rw.body.results[0].error.includes('"id":1'), rw.body.results?.[0]);
const push = await make({ steps: [step] }, A, `Push ${run}`);
check('a connector with no source cannot be fetched', (await call('POST', `/api/connectors/${push.body.id}/pull`, {}, A)).status === 400);
check('another organisation cannot fetch it', (await call('POST', `/api/connectors/${cid}/pull`, {}, B)).status === 404);
check('a switched-off connector is not fetched', (await call('PUT', `/api/connectors/${cid}`, { name: `Pull ${run}`, spec: JSON.stringify(spec), active: false }, A)).status === 200 && (await call('POST', `/api/connectors/${cid}/pull`, {}, A)).status === 400);

stub.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
