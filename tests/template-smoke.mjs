// Print designs, the AI designer and proforma invoices. Start the backend with
//   APP_AI_BASEURL=http://localhost:8098
// then: node tests/template-smoke.mjs   (a stand-in answers for the AI service; any saved AI key is put back afterwards)
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`${key}:\\s*["']?([^"'\\r\\n]+)`))[1];
const MYSQL = process.env.MYSQL ?? 'C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe';
const sql = text => execSync(`"${MYSQL}" -uroot -N telaccount`, { input: text }).toString();
let failures = 0, token, company, branch, answer = 'ok';
const asked = [];

const design = { page: { size: 'A4', color: '#ffffff', accent: '#aa0000' }, elements: [
  { type: 'value', field: 'title', x: 10, y: 10, w: 80, h: 9 }, { type: 'script', text: 'x' }, { type: 'items', x: 9999, color: 'red;}body{', tableStyle: 'striped' }] };
const stub = createServer((req, res) => {
  let body = '';
  req.on('data', d => body += d);
  req.on('end', () => {
    asked.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: answer === 'ok' ? 'end_turn' : 'refusal', stop_sequence: null,
      content: answer === 'ok' ? [{ type: 'text', text: JSON.stringify(design) }] : [], usage: { input_tokens: 1, output_tokens: 1 },
    }));
  });
});
await new Promise(r => stub.listen(8098, r));

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const signIn = async (identifier, pw) => (await call('POST', '/api/public/login', { identifier, password: pw })).body.accessToken;

const saved = sql('select * from ai_config').trim();
if (saved) sql('create table ai_config_keep as select * from ai_config; delete from ai_config;');
try {
  const email = `tpl-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Tpl ${run}`, companyName: 'Design Co', baseCurrency: 'USD', fullName: 'Designer', email, password });
  token = await signIn(email, password);
  const me = (await call('GET', '/api/me')).body;
  company = me.companyId;
  branch = me.companies[0].branches[0].id;
  check('the menus are there for an administrator', ['SET.TEMPLATE.CREATE', 'AR.PROFORMA.POST'].every(p => me.permissions.includes(p)), me.permissions.length);

  const make = (name, documentType, isDefault) => call('POST', '/api/document-templates', { name, documentType, isDefault, spec: design });
  const first = await make('First', '*', true);
  check('design saved', first.status === 200, first.body);
  const list = (await call('GET', '/api/document-templates')).body;
  check('unknown elements, unsafe colours and wild positions are corrected', list[0].spec.elements.length === 2 && list[0].spec.elements[1].color === '#0f172a' && list[0].spec.elements[1].x === 250, list[0].spec);
  await make('Second', '*', true);
  await make('Invoices only', 'invoice', true);
  const after = (await call('GET', '/api/document-templates')).body;
  check('one default per document type', after.filter(t => t.isDefault).map(t => t.name).sort().join() === 'Invoices only,Second', after.map(t => [t.name, t.isDefault]));
  const active = (await call('GET', '/api/document-templates/active')).body;
  check('printing gets the defaults', active['*'] && active.invoice, Object.keys(active));
  check('unknown document type refused', (await make('Bad', 'nonsense', false)).status === 400);
  check('duplicate name refused', (await make('First', '*', false)).status === 400);

  check('AI says it is not set up', (await call('POST', '/api/document-templates/generate', { prompt: 'blue', documentType: 'invoice' })).status === 400);
  check('only the system owner can set the key', (await call('PUT', '/api/document-templates/ai', { apiKey: 'sk-test', model: 'claude-opus-5-5', enabled: true })).status === 403);
  const user = { token, company, branch };
  company = branch = null;
  token = await signIn(value('username'), value('password'));
  check('owner saves the key', (await call('PUT', '/api/document-templates/ai', { apiKey: 'sk-ant-test-not-real', model: 'claude-opus-5-5', enabled: true })).status === 200);
  const status = (await call('GET', '/api/document-templates/ai')).body;
  check('the key is never sent back', status.hasKey && !JSON.stringify(status).includes('sk-ant'), status);
  check('and is stored encrypted', !sql('select key_cipher from ai_config').includes('sk-ant'));
  ({ token, company, branch } = user);

  let r = await call('POST', '/api/document-templates/generate', { prompt: 'a red one', documentType: 'invoice' });
  check('AI design comes back cleaned', r.status === 200 && r.body.spec.page.accent === '#aa0000' && r.body.spec.elements.length === 2, r.body);
  const req = asked.at(-1);
  check('request has model, schema and fallback', req.body.model === 'claude-opus-5-5' && req.body.output_config.format.type === 'json_schema' && req.body.fallbacks === 'default' && String(req.headers['anthropic-beta']).includes('server-side-fallback'), { url: req.url, body: Object.keys(req.body) });
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  await call('POST', '/api/document-templates/generate', { documentType: 'invoice', file: { name: 'old.png', mediaType: 'image/png', data: png } });
  check('a picture of an old invoice is sent as a picture', asked.at(-1).body.messages[0].content[0].type === 'image', asked.at(-1).body.messages[0].content);
  await call('POST', '/api/document-templates/generate', { documentType: 'invoice', file: { name: 'old.pdf', mediaType: 'application/pdf', data: png } });
  check('a PDF is sent as a document', asked.at(-1).body.messages[0].content[0].type === 'document');
  await call('POST', '/api/document-templates/generate', { documentType: 'invoice', file: { name: 'old.rdl', mediaType: 'text/xml', data: Buffer.from('<Report/>').toString('base64') } });
  check('a layout file is sent as text', asked.at(-1).body.messages[0].content[0].text?.includes('<Report/>'));
  answer = 'refusal';
  r = await call('POST', '/api/document-templates/generate', { prompt: 'x', documentType: 'invoice' });
  check('a refusal is explained', r.status === 400 && r.body.detail.includes('declined'), r.body);

  // A design shared by the platform reaches organisations that have none of their own. Payslips are used so that
  // nothing already set up on this machine is disturbed.
  const kept = { token, company, branch };
  const payslip = async () => (await call('GET', '/api/document-templates/active')).body.payslip;
  company = branch = null;
  token = await signIn(value('username'), value('password'));
  const platform = await call('POST', '/api/document-templates', { name: `Shared ${run}`, documentType: 'payslip', isDefault: true, shared: true, spec: design });
  const other = `other-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Other ${run}`, companyName: 'Other Co', baseCurrency: 'USD', fullName: 'Other', email: other, password });
  token = await signIn(other, password);
  check('a platform design reaches another organisation', (await payslip())?.page.accent === '#aa0000', await call('GET', '/api/document-templates/active'));
  await call('POST', '/api/document-templates', { name: 'Own', documentType: '*', isDefault: true, spec: { page: { accent: '#00aa00' }, elements: [] } });
  const own = (await call('GET', '/api/document-templates/active')).body;
  check('their own design for all documents wins', !own.payslip && own['*'].page.accent === '#00aa00', own);
  token = await signIn(value('username'), value('password'));
  await call('DELETE', `/api/document-templates/${platform.body.id}`);
  ({ token, company, branch } = kept);

  await call('POST', '/api/accounts/standard');
  await call('POST', '/api/customers', { name: 'Buyer Ltd', paymentTermsDays: 30, active: true });
  const options = (await call('GET', '/api/sales/options')).body;
  const pro = await call('POST', '/api/sales/proformas', { partyId: options.parties[0]?.id, orderDate: '2026-03-01', currencyCode: 'USD', lines: [{ description: 'Goods', quantity: 2, unitPrice: 50 }] });
  check('proforma created', pro.status === 200, pro.body);
  const one = (await call('GET', `/api/sales/proformas/${pro.body?.id}`)).body;
  check('with its own number', one?.order?.number?.startsWith('PRO/'), one?.order);
  check('it is not listed as a quotation', (await call('GET', '/api/sales/quotations')).body.total === 0);
  check('marked as sent', (await call('POST', `/api/sales/proformas/${pro.body.id}/issue`)).status === 200);
  check('accepted into a sales order', (await call('POST', `/api/sales/proformas/${pro.body.id}/accept`, { date: '2026-03-02' })).status === 200);
  check('nothing was posted to the ledger', (await call('GET', '/api/journals')).body.total === 0);
} finally {
  sql('delete from ai_config;');
  if (saved) sql('insert into ai_config select * from ai_config_keep; drop table ai_config_keep;');
  stub.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
