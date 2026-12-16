// Setup assistant and module accounts. Needs the backend with APP_GEMINI_BASEURL=http://localhost:8096, and the system owner login
// from backend/config/application.yml to save a key: node tests/setup-smoke.mjs
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const asked = [];
const gemini = createServer((req, res) => {
  let body = '';
  req.on('data', d => body += d);
  req.on('end', () => {
    asked.push({ url: req.url, key: req.headers['x-goog-api-key'], body: JSON.parse(body) });
    const answer = { summary: 'A private school with buses.', vatRegistered: true,
      modules: [{ code: 'SCHOOL', why: 'Term fees' }, { code: 'NOPE', why: 'made up' }, { code: 'FLEET', why: 'Buses' }],
      accounts: [{ code: '4141', name: 'Uniform sales', type: 'income' }, { code: 'abc', name: 'Bad', type: 'INCOME' }],
      firstSteps: ['Load the chart'] };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
  });
});
await new Promise(r => gemini.listen(8096, r));

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body, who) {
  const headers = { 'Content-Type': 'application/json' };
  if (who) headers.Authorization = `Bearer ${who}`;
  else {
    if (token) headers.Authorization = `Bearer ${token}`;
    if (company) headers['X-Company-Id'] = company;
    if (branch) headers['X-Branch-Id'] = branch;
  }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `setup-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Setup ${run}`, companyName: 'School', baseCurrency: 'USD', fullName: 'Head', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;

let s = (await call('GET', '/api/setup/status')).body;
check('a new company has nothing set up', s.accounts === 0 && s.periods === 0 && s.owner === false, s);
let a = await call('POST', '/api/setup/advise', { description: 'We are a private school with two buses and a tuck shop. We employ 20 staff.' });
if (!s.ai) {
  const codes = a.body.modules?.map(m => m.code) ?? [];
  check('rules suggest school, fleet, till and payroll', a.status === 200 && a.body.source === 'RULES' && ['SALES', 'SCHOOL', 'FLEET', 'POS', 'PAYROLL'].every(c => codes.includes(c)) && !codes.includes('RENTAL'), a);
}
check('a client cannot save the AI key', (await call('PUT', '/api/setup/gemini', { apiKey: 'stolen' })).status === 403);

// module accounts
await call('POST', '/api/accounts/standard');
let mods = (await call('GET', '/api/setup/accounts')).body;
check('modules listed with their accounts', mods.length >= 6 && mods.find(m => m.module === 'FLEET').rows.length === 2, mods);
const all = async () => (await call('GET', '/api/accounts/all')).body.accounts;
const fuel = (await all()).find(x => x.code === '6410');
check('standard chart already covers fleet', mods.find(m => m.module === 'FLEET').missing === 0 && !!fuel);
const sql = q => execFileSync('C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe', ['-uroot', 'telaccount', '-e', q]);
sql(`delete from account where id = ${fuel.id}`);
mods = (await call('GET', '/api/setup/accounts')).body;
check('a removed account shows as missing', mods.find(m => m.module === 'FLEET').missing === 1, mods.find(m => m.module === 'FLEET'));
const loaded = await call('POST', '/api/setup/accounts/FLEET/load');
check('loading creates only what is missing', loaded.status === 200 && loaded.body.created === 1, loaded);
check('loading again creates nothing', (await call('POST', '/api/setup/accounts/FLEET/load')).body.created === 0);
const own = await call('POST', '/api/setup/accounts/keys/FLEET_FUEL/account', { code: '6415', name: 'Diesel' });
check('own account created and used', own.status === 200, own);
mods = (await call('GET', '/api/setup/accounts')).body;
const row = mods.find(m => m.module === 'FLEET').rows.find(r => r.key === 'FLEET_FUEL');
check('fuel now goes to the own account', row.own && row.account === '6415 Diesel', row);
const income = (await all()).find(x => x.code === '4100');
check('the wrong type is refused', (await call('PUT', '/api/setup/accounts/keys/FLEET_FUEL', { accountId: income.id })).status === 400);
check('unknown module', (await call('POST', '/api/setup/accounts/XYZ/load')).status === 404);
s = (await call('GET', '/api/setup/status')).body;
check('status counts the accounts', s.accounts > 50, s);

// the Gemini path, when the owner login is available
let config = '';
try { config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8'); } catch { /* no owner login here */ }
const value = key => config.match(new RegExp(`^\\s*${key}:\\s*['"]?([^'"\\r\\n]+)`, 'm'))?.[1]?.trim();
if (value('username') && !s.ai) {
  const owner = (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken;
  const saved = await call('PUT', '/api/setup/gemini', { apiKey: 'test-gemini-key', model: 'gemini-test' }, owner);
  check('the owner saves a key', saved.status === 200, saved);
  a = await call('POST', '/api/setup/advise', { description: 'We are a private school with two buses.' });
  check('Gemini is asked with the key and model', asked[0]?.key === 'test-gemini-key' && asked[0].url.includes('gemini-test:generateContent') && asked[0].body.generationConfig.responseSchema, asked[0]);
  check('unknown modules and bad accounts are dropped', a.body.source === 'AI' && a.body.modules.map(m => m.code).join() === 'SCHOOL,FLEET' && a.body.accounts.length === 1 && a.body.accounts[0].type === 'INCOME', a);
  sql('update ai_config set gemini_key_cipher = null, gemini_model = null');
}
gemini.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
