// Saved connections to other systems: a base address and headers written once, picked from a list by webhooks that give only the path.
// Start the backend with WEBHOOK_ALLOW_PRIVATE=true APP_WEBHOOKS_INTERVAL_MS=2000, then: node tests/connection-smoke.mjs
import { createServer } from 'node:http';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
const got = [];
const stub = createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { got.push({ method: req.method, url: req.url, headers: req.headers, body: b }); res.writeHead(200).end('ok'); }); });
await new Promise(r => stub.listen(8091, r));
const call = async (method, path, body, who) => {
  const headers = { 'Content-Type': 'application/json' };
  const t = who ? who.token : token, c = who ? who.company : company, b = who ? who.branch : branch;
  if (t) headers.Authorization = `Bearer ${t}`;
  if (c) { headers['X-Company-Id'] = c; headers['X-Branch-Id'] = b; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text(); let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; } return { status: res.status, body: parsed };
};
async function org(label) {
  const email = `cn-${label}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Conn ${label} ${run}`, companyName: `Co ${label}`, baseCurrency: 'USD', fullName: 'Admin', email, password }, {});
  const tk = (await call('POST', '/api/public/login', { identifier: email, password }, {})).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token: tk })).body;
  return { token: tk, company: me.companyId, branch: me.companies[0].branches[0].id };
}
const A = await org('a'), B = await org('b');
token = A.token; company = A.company; branch = A.branch;
const wait = async (pred, ms = 30000) => { const t0 = Date.now(); while (!got.some(pred) && Date.now() - t0 < ms) await new Promise(r => setTimeout(r, 300)); };

// ---- writing a connection
check('an address with a question mark is refused', (await call('POST', '/api/connections', { name: 'bad', baseUrl: 'http://localhost:8091/x?y=1', active: true })).status === 400);
check('something that is not an address is refused', (await call('POST', '/api/connections', { name: 'bad', baseUrl: 'not an address', active: true })).status === 400);
check('a header this system sets cannot be replaced', (await call('POST', '/api/connections', { name: 'bad', baseUrl: 'http://localhost:8091', headers: 'Content-Type: text/plain', active: true })).status === 400);
const made = await call('POST', '/api/connections', { name: `Palladium ${run}`, baseUrl: 'http://localhost:8091/', headers: 'Authorization: Bearer conn-secret-1\nX-Datasource: DEMO', active: true });
check('a connection is saved, and the trailing slash is dropped', made.status === 200 && made.body.baseUrl === 'http://localhost:8091', made.body);
check('the same name twice is refused', (await call('POST', '/api/connections', { name: `Palladium ${run}`, baseUrl: 'http://localhost:8091', active: true })).status === 400);
const list = (await call('GET', '/api/connections')).body;
const conn = list.find(c => c.name === `Palladium ${run}`);
check('the list shows the address and the header names, never the values', conn.baseUrl === 'http://localhost:8091' && JSON.stringify(conn.headerNames) === '["Authorization","X-Datasource"]' && !JSON.stringify(list).includes('conn-secret-1') && !('headers_cipher' in conn), conn);
check('another organisation does not see it', !(await call('GET', '/api/connections', null, B)).body.some(c => c.id === conn.id));
const probe = await call('POST', `/api/connections/${conn.id}/test`, {});
check('it can be tested: the address answers from this server', probe.status === 200 && probe.body.reached === true && probe.body.status === 200, probe.body);
check('the test carried the connection\'s headers', got.some(g => g.method === 'GET' && g.headers.authorization === 'Bearer conn-secret-1'), got.map(g => g.headers.authorization));
check('another organisation cannot test it', (await call('POST', `/api/connections/${conn.id}/test`, {}, B)).status === 404);

// ---- a webhook that picks it from the list and gives only the path
const hook = { name: `Via connection ${run}`, events: ['sales_invoice.post'], active: true, endpointId: conn.id, path: '/api/hook' };
check('a path is needed with a connection', (await call('POST', '/api/webhooks', { ...hook, name: 'x1', path: '' })).status === 400);
check('and it must start with /', (await call('POST', '/api/webhooks', { ...hook, name: 'x2', path: 'api/hook' })).status === 400);
check('an unknown connection is refused', (await call('POST', '/api/webhooks', { ...hook, name: 'x3', endpointId: 999999999 })).status === 400);
const bConn = (await call('POST', '/api/connections', { name: `B ${run}`, baseUrl: 'http://localhost:8091', active: true }, B)).body;
const bList = (await call('GET', '/api/connections', null, B)).body;
check('another organisation\'s connection cannot be used', (await call('POST', '/api/webhooks', { ...hook, name: 'x4', endpointId: bList[0].id })).status === 400);
check('without a connection a full address is needed', (await call('POST', '/api/webhooks', { name: 'x5', events: ['sales_invoice.post'], active: true })).status === 400);
const saved = await call('POST', '/api/webhooks', { ...hook, headers: 'X-Token: own-token' });
check('the webhook is saved with the connection and the path', saved.status === 200, saved.body);
const wh = (await call('GET', '/api/webhooks')).body.webhooks.find(w => w.name === hook.name);
check('the list shows where it goes: the base address and the path', wh.url === 'http://localhost:8091/api/hook' && wh.endpointId === conn.id && wh.path === '/api/hook', wh);
got.length = 0;
await call('POST', `/api/webhooks/${wh.id}/test`, {});
await wait(g => g.url === '/api/hook');
const one = got.find(g => g.url === '/api/hook');
check('the message goes to the base address and path, with the connection\'s headers and its own', one && one.method === 'POST' && one.headers.authorization === 'Bearer conn-secret-1' && one.headers['x-datasource'] === 'DEMO' && one.headers['x-token'] === 'own-token', one?.headers);

// ---- a header of the webhook's own beats the connection's
await call('PUT', `/api/webhooks/${wh.id}`, { name: hook.name, events: hook.events, active: true, endpointId: conn.id, path: '/api/hook', headers: 'Authorization: Bearer specific-key' });
got.length = 0;
await call('POST', `/api/webhooks/${wh.id}/test`, {});
await wait(g => g.url === '/api/hook');
check('the webhook\'s own header replaces the connection\'s of the same name', got[0]?.headers.authorization === 'Bearer specific-key' && got[0]?.headers['x-datasource'] === 'DEMO', got[0]?.headers);

// ---- changing the connection changes every webhook that uses it
const edit = await call('PUT', `/api/connections/${conn.id}`, { name: `Palladium ${run}`, baseUrl: 'http://localhost:8091/prefix', active: true, headers: 'X-Datasource: SECOND' });
check('the connection can be changed', edit.status === 200, edit.body);
await call('PUT', `/api/webhooks/${wh.id}`, { name: hook.name, events: hook.events, active: true, endpointId: conn.id, path: '/api/hook', clearHeaders: true });
got.length = 0;
await call('POST', `/api/webhooks/${wh.id}/test`, {});
await wait(g => g.url === '/prefix/api/hook');
check('the webhook now goes to the new base address, with the new headers', got[0]?.url === '/prefix/api/hook' && got[0]?.headers['x-datasource'] === 'SECOND' && !got[0]?.headers.authorization, got[0]);
check('the list shows the new address', (await call('GET', '/api/webhooks')).body.webhooks.find(w => w.id === wh.id).url === 'http://localhost:8091/prefix/api/hook');

// ---- switching off, and removing
await call('PUT', `/api/connections/${conn.id}`, { name: `Palladium ${run}`, baseUrl: 'http://localhost:8091/prefix', active: false });
got.length = 0;
await call('POST', `/api/webhooks/${wh.id}/test`, {});
const t0 = Date.now(); let failed = null;
while (!failed && Date.now() - t0 < 30000) { failed = (await call('GET', '/api/webhooks')).body.deliveries.find(d => d.error && /switched off/.test(d.error)); if (!failed) await new Promise(r => setTimeout(r, 500)); }
check('a connection that is switched off sends nothing and says why', !!failed && got.length === 0, failed);
check('a connection in use cannot be deleted', (await call('DELETE', `/api/connections/${conn.id}`)).status === 400);
await call('DELETE', `/api/webhooks/${wh.id}`);
check('once no webhook uses it, it can be deleted', (await call('DELETE', `/api/connections/${conn.id}`)).status === 200 && !(await call('GET', '/api/connections')).body.some(c => c.id === conn.id));

stub.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
