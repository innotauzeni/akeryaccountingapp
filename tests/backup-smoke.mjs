// Database backups and clearing system errors. Start the backend with
//   APP_BACKUP_DIR=<a temporary folder> APP_BACKUP_MYSQLDUMP=<path to mysqldump>   then:  node tests/backup-smoke.mjs <that folder>
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const BASE = process.env.API ?? 'http://localhost:8095';
const folder = process.argv[2];
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`${key}:\\s*["']?([^"'\\r\\n]+)`))[1];
let failures = 0;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text && text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
}
const signIn = (identifier, pw) => call('POST', '/api/public/login', { identifier, password: pw });
const email = `bk-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Bk ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Sam', email, password });
const user = (await signIn(email, password)).body.accessToken;
const owner = (await signIn(value('username'), value('password'))).body.accessToken;

check('an organisation cannot see backups', (await call('GET', '/api/backups', null, user)).status === 403);
check('an organisation cannot take a backup', (await call('POST', '/api/backups', {}, user)).status === 403);
const list = await call('GET', '/api/backups', null, owner);
check('owner sees the settings and finds mysqldump', list.status === 200 && list.body.settings.programFound === true, list.body.settings);

const made = await call('POST', '/api/backups', {}, owner);
check('backup taken', made.status === 200 && made.body.sizeBytes > 1000, made);
const file = made.body.fileName;
check('file is in the backup folder', existsSync(`${folder}/${file}`) && readdirSync(folder).every(f => !f.endsWith('.part') && !f.endsWith('.cnf')), readdirSync(folder));
const download = await fetch(`${BASE}/api/backups/${made.body.id}/download`, { headers: { Authorization: `Bearer ${owner}` } });
const bytes = Buffer.from(await download.arrayBuffer());
const sql = gunzipSync(bytes).toString('utf8');
check('download is a complete compressed dump', download.status === 200 && sql.includes('CREATE TABLE `journal`') && sql.includes('Dump completed'), sql.slice(0, 200));
check('the dump holds this test organisation', sql.includes(`Bk ${run}`));
check('an organisation cannot download it', (await fetch(`${BASE}/api/backups/${made.body.id}/download`, { headers: { Authorization: `Bearer ${user}` } })).status === 403);
const after = (await call('GET', '/api/backups', null, owner)).body.items[0];
check('listed as done', after.status === 'DONE' && after.kind === 'MANUAL' && after.fileName === file, after);
check('its time is the real time, not shifted by the time zone of the server', Math.abs(Date.parse(after.createdAt) - Date.now()) < 120000, [after.createdAt, new Date().toISOString()]);
check('deleted', (await call('DELETE', `/api/backups/${made.body.id}`, null, owner)).status === 200 && !existsSync(`${folder}/${file}`));
check('delete of an unknown backup is refused', (await call('DELETE', '/api/backups/999999999', null, owner)).status === 404);

// System errors: resolve one, resolve all, delete one, clear the resolved
const report = async text => (await call('POST', '/api/activity/errors', { message: text, route: '/test' }, user)).body.reference;
const refs = [await report(`one ${run}`), await report(`two ${run}`), await report(`three ${run}`)];
const mine = async () => (await call('GET', `/api/errors?size=100&search=${run}`, null, owner)).body.items.filter(e => e.message.endsWith(run));
let rows = await mine();
check('three errors listed as new', rows.length === 3 && rows.every(r => r.status === 'NEW'), rows);
check('an organisation cannot clear errors', (await call('POST', '/api/errors/clear-resolved', {}, user)).status === 403
  && (await call('DELETE', `/api/errors/${rows[0].id}`, null, user)).status === 403);
await call('PUT', `/api/errors/${rows[0].id}`, { status: 'INVESTIGATING', notes: 'looking' }, owner);
check('one marked resolved, its notes kept', (await call('POST', `/api/errors/${rows[0].id}/resolve`, {}, owner)).status === 200);
const detail = (await call('GET', `/api/errors/${rows[0].id}`, null, owner)).body;
check('status and notes', JSON.stringify(detail.fields).includes('RESOLVED') && JSON.stringify(detail.fields).includes('looking'), detail.fields);
const cleared = await call('POST', '/api/errors/clear-resolved', {}, owner);
rows = await mine();
check('only the resolved one is gone', cleared.status === 200 && cleared.body.deleted >= 1 && rows.length === 2 && rows.every(r => r.status === 'NEW'), [cleared.body, rows.length]);
check('one deleted', (await call('DELETE', `/api/errors/${rows[0].id}`, null, owner)).status === 200 && (await mine()).length === 1);
const all = await call('POST', '/api/errors/resolve-all', {}, owner);
check('resolve all', all.status === 200 && (await mine()).every(r => r.status === 'RESOLVED'), all);
await call('POST', '/api/errors/clear-resolved', {}, owner);
check('unknown error is refused', (await call('DELETE', '/api/errors/999999999', null, owner)).status === 404);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
