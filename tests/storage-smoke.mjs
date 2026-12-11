// Document storage: company and branch folders, local disk and an S3-compatible bucket, limits and billing.
// Needs the system owner login from backend/config/application.yml. node tests/storage-smoke.mjs
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { execSync } from 'node:child_process';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, p, body, token, extra = {}) {
  const headers = { ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...extra };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + p, { method, headers, body: body instanceof FormData ? body : body && JSON.stringify(body) });
  const buf = Buffer.from(await res.arrayBuffer()); let b = null; try { b = buf.length ? JSON.parse(buf.toString('utf8')) : null; } catch { b = buf; }
  return { status: res.status, body: b, raw: buf, type: res.headers.get('content-type'), disposition: res.headers.get('content-disposition') };
}
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
// start from a fresh choice, so the test can be run again: local disk, no bucket details saved
execSync('"C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe" -uroot telaccount -e "update storage_config set provider=\'LOCAL\', endpoint=null, region=null, bucket=null, access_key=null, secret_cipher=null, max_file_mb=20 where id=1"');
const owner = (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken;

// a stand-in for a bucket: path-style PUT / GET / DELETE, checks the key id and that the body matches its signed hash
// the SDK frames a body it signs piece by piece as "<hex size>;chunk-signature=...\r\n<data>\r\n", ending with a zero-size piece
const unchunk = buf => { const out = []; let at = 0; while (at < buf.length) { const eol = buf.indexOf('\r\n', at); const size = parseInt(buf.subarray(at, eol).toString().split(';')[0], 16); if (!size) break; out.push(buf.subarray(eol + 2, eol + 2 + size)); at = eol + 2 + size + 2; } return Buffer.concat(out); };
const bucketFiles = new Map(); const seen = []; let rejectKeys = false;
const s3 = createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    const body = Buffer.concat(chunks); const auth = req.headers.authorization ?? '';
    const key = decodeURIComponent(req.url.split('?')[0]);
    seen.push(`${req.method} ${key}`);
    if (rejectKeys || !auth.includes('Credential=TESTKEY/')) { res.writeHead(403, { 'Content-Type': 'application/xml' }); return res.end('<Error><Code>InvalidAccessKeyId</Code><Message>bad key</Message></Error>'); }
    if (req.method === 'PUT') {
      const claimed = req.headers['x-amz-content-sha256'];
      const ok = claimed === createHash('sha256').update(body).digest('hex') || String(claimed).startsWith('STREAMING') || claimed === 'UNSIGNED-PAYLOAD';
      if (!ok) { res.writeHead(400); return res.end('<Error><Code>XAmzContentSHA256Mismatch</Code></Error>'); }
      bucketFiles.set(key, { body: String(claimed).startsWith('STREAMING') ? unchunk(body) : body, type: req.headers['content-type'] }); res.writeHead(200, { ETag: '"x"' }); return res.end();
    }
    if (req.method === 'GET') { const f = bucketFiles.get(key); if (!f) { res.writeHead(404, { 'Content-Type': 'application/xml' }); return res.end('<Error><Code>NoSuchKey</Code></Error>'); } res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.body.length }); return res.end(f.body); }
    if (req.method === 'DELETE') { bucketFiles.delete(key); res.writeHead(204); return res.end(); }
    res.writeHead(405); res.end();
  });
}).listen(9199);

const pdf = text => Buffer.from(`%PDF-1.4\n% ${text}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
const upload = (token, name, bytes, extra = {}, headers = {}) => {
  const f = new FormData(); f.append('file', new Blob([bytes]), name);
  for (const [k, v] of Object.entries(extra)) f.append(k, v);
  return call('POST', '/api/files', f, token, headers);
};
const signup = async (org, company) => {
  const email = `${org.toLowerCase().replace(/\W+/g, '')}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `${org} ${run}`, companyName: company, baseCurrency: 'USD', fullName: 'Keeper', email, password });
  const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me', null, token)).body;
  return { token, h: { 'X-Company-Id': me.companyId, 'X-Branch-Id': me.companies[0].branches[0].id }, company: me.companyId, branch: me.companies[0].branches[0].id };
};
const A = await signup('Acme', 'Acme Pvt Ltd'), Bo = await signup('Other', 'Other Co');
const fileCall = (who, method, p, body) => call(method, p, body, who.token, who.h);
const STORAGE = '/api/platform/storage';

check('an organisation cannot see the platform storage settings', (await call('GET', STORAGE, null, A.token)).status === 403);
const first = (await call('GET', STORAGE, null, owner)).body;
check('files go to the local disk until the owner chooses a bucket', first.provider === 'LOCAL' && first.hasSecret === false && !('secretKey' in first), first);

// ---- local disk
const doc = pdf('contract');
let r = await upload(A.token, 'Contract 2026.pdf', doc, { entityType: 'INVOICE', entityId: 5 }, A.h);
check('a PDF is uploaded', r.status === 200 && r.body.size === doc.length && r.body.contentType === 'application/pdf', r);
const id1 = r.body.id;
const root = fileURLToPath(new URL('../backend/storage', import.meta.url));
const folders = existsSync(root) ? readdirSync(root).filter(d => d === `acme-pvt-ltd-${A.company}`) : [];
check('the company has a folder named after it', folders.length === 1 && folders[0] === `acme-pvt-ltd-${A.company}`, folders);
const branchFolders = readdirSync(path.join(root, folders[0] ?? ''));
check('with a folder for the branch inside', branchFolders.length === 1 && branchFolders[0].endsWith(`-${A.branch}`), branchFolders);
r = await fileCall(A, 'GET', `/api/files/${id1}/download`);
check('the same bytes come back, as an attachment', r.status === 200 && Buffer.compare(r.raw, doc) === 0 && /attachment/.test(r.disposition ?? ''), r.status);
r = await fileCall(A, 'GET', '/api/files?entityType=INVOICE&entityId=5');
check('files are listed by what they belong to', r.body.total === 1 && r.body.items[0].fileName === 'Contract 2026.pdf', r.body);
check('another organisation cannot download it', (await fileCall(Bo, 'GET', `/api/files/${id1}/download`)).status === 404);
check('nor see it in its list', (await fileCall(Bo, 'GET', '/api/files')).body.total === 0);
check('nor delete it', (await fileCall(Bo, 'DELETE', `/api/files/${id1}`)).status === 404);
check('signed out, nothing is reachable', (await call('GET', `/api/files/${id1}/download`)).status === 401);

// ---- what is accepted
check('a file named .pdf that is not a PDF is refused', (await upload(A.token, 'fake.pdf', Buffer.from('<html><script>alert(1)</script></html>'), {}, A.h)).status === 400);
check('a program is refused', (await upload(A.token, 'setup.exe', Buffer.from('MZ....'), {}, A.h)).status === 400);
check('a web page is refused', (await upload(A.token, 'page.html', Buffer.from('<html></html>'), {}, A.h)).status === 400);
check('a picture with the wrong extension is refused', (await upload(A.token, 'photo.png', pdf('x'), {}, A.h)).status === 400);
check('an empty file is refused', (await upload(A.token, 'empty.pdf', Buffer.alloc(0), {}, A.h)).status === 400);
check('a real PNG is accepted', (await upload(A.token, 'logo.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]), { purpose: 'BRANDING' }, A.h)).status === 200);
check('a folder trick in the name stays inside the folder', (await upload(A.token, '../../evil.pdf', pdf('e'), {}, A.h)).status === 200);
check('and nothing was written outside the company folder', !existsSync(path.join(root, '..', 'evil.pdf')) && !existsSync(path.join(root, 'evil.pdf')));
check('what a file belongs to needs both parts', (await upload(A.token, 'half.pdf', pdf('h'), { entityType: 'INVOICE' }, A.h)).status === 400);

// ---- size limits and a space limit
const small = await call('PUT', STORAGE, { provider: 'LOCAL', maxFileMb: 1 }, owner);
check('the owner can lower the largest file', small.status === 200, small);
const big = Buffer.concat([pdf('big'), Buffer.alloc(1.5 * 1024 * 1024)]);
check('a file over the limit is refused', (await upload(A.token, 'big.pdf', big, {}, A.h)).status === 400);
await call('PUT', STORAGE, { provider: 'LOCAL', maxFileMb: 20 }, owner);
const tenantA = (await call('GET', '/api/platform/storage/usage', null, owner)).body.organisations.find(o => o.organisation === `Acme ${run}`);
check('the owner sees what the organisation stores', tenantA && tenantA.files >= 3 && tenantA.bytes > 0, tenantA);
await call('PUT', `${STORAGE}/cap/${tenantA.tenantId}`, { capGb: 0.00001 }, owner);
r = await upload(A.token, 'over.pdf', Buffer.concat([pdf('o'), Buffer.alloc(20000)]), {}, A.h);
check('an organisation at its space limit cannot upload', r.status === 400 && /full/.test(r.body.detail ?? ''), r);
await call('PUT', `${STORAGE}/cap/${tenantA.tenantId}`, { capGb: null }, owner);
check('removing the limit lets it upload again', (await upload(A.token, 'over.pdf', Buffer.concat([pdf('o'), Buffer.alloc(20000)]), {}, A.h)).status === 200);

// ---- usage and delete
const usage = (await fileCall(A, 'GET', '/api/files/usage')).body;
check('the company sees its usage by branch', usage.companyBytes > 0 && usage.byBranch.length === 1 && usage.byBranch[0].files >= 4, usage);
const before = usage.companyBytes;
r = await fileCall(A, 'DELETE', `/api/files/${id1}`);
check('a file is deleted', r.status === 200 || r.status === 204, r);
check('it is gone from the disk', !readdirSync(path.join(root, folders[0], branchFolders[0]), { recursive: true }).some(f => String(f).endsWith('Contract 2026.pdf')));
check('and from the list and downloads', (await fileCall(A, 'GET', `/api/files/${id1}/download`)).status === 404 && (await fileCall(A, 'GET', '/api/files?entityType=INVOICE&entityId=5')).body.total === 0);
check('the space it used is freed', (await fileCall(A, 'GET', '/api/files/usage')).body.companyBytes === before - doc.length);

// ---- a bucket
const cfg = { provider: 'S3', endpoint: 'http://localhost:9199', region: 'auto', bucket: 'akery-test', accessKey: 'TESTKEY', secretKey: 'testsecret0123456789', pathStyle: true, maxFileMb: 20 };
check('bucket details need a secret key the first time', (await call('PUT', STORAGE, { ...cfg, secretKey: '' }, owner)).status === 400);
check('and a plain https or http endpoint', (await call('PUT', STORAGE, { ...cfg, endpoint: 'ftp://x' }, owner)).status === 400);
check('the bucket details are saved', (await call('PUT', STORAGE, cfg, owner)).status === 200);
const saved = (await call('GET', STORAGE, null, owner)).body;
check('the secret is kept but never sent back', saved.provider === 'S3' && saved.bucket === 'akery-test' && saved.hasSecret === true && !JSON.stringify(saved).includes('testsecret'), saved);
const stored = (await call('GET', '/api/platform/storage', null, owner)).raw.toString();
check('it is stored encrypted', !(await import('node:child_process').then(m => m.execSync('"C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe" -uroot telaccount -N -e "select secret_cipher from storage_config"').toString())).includes('testsecret'));
r = await call('POST', `${STORAGE}/test`, null, owner);
check('the test button writes, reads back and deletes a file', r.body.ok === true && seen.some(s => s.startsWith('PUT /akery-test/_akery-check/')) && seen.some(s => s.startsWith('DELETE /akery-test/_akery-check/')), { body: r.body, seen });
rejectKeys = true;
r = await call('POST', `${STORAGE}/test`, null, owner);
check('a wrong key is reported, not hidden', r.body.ok === false && r.body.message.length > 0, r.body);
rejectKeys = false;

const invoice = pdf('bucket copy');
r = await upload(A.token, 'Statement.pdf', invoice, { purpose: 'STATEMENT' }, A.h);
check('a file is uploaded to the bucket', r.status === 200, r);
const idB = r.body.id;
const keyInBucket = [...bucketFiles.keys()].find(k => k.endsWith('Statement.pdf'));
check('inside the company and branch folders', keyInBucket && keyInBucket.startsWith(`/akery-test/acme-pvt-ltd-${A.company}/`) && keyInBucket.includes(`-${A.branch}/statement/`), [...bucketFiles.keys()]);
r = await fileCall(A, 'GET', `/api/files/${idB}/download`);
check('it comes back from the bucket intact', r.status === 200 && Buffer.compare(r.raw, invoice) === 0, r.status);
const old = (await fileCall(A, 'GET', '/api/files?q=logo')).body.items[0];
r = await fileCall(A, 'GET', `/api/files/${old.id}/download`);
check('files saved on the disk before the switch still open', r.status === 200 && r.raw.length === 48, r.status);
check('a delete removes it from the bucket', (await fileCall(A, 'DELETE', `/api/files/${idB}`)).status < 300 && ![...bucketFiles.keys()].some(k => k.endsWith('Statement.pdf')));
await call('PUT', STORAGE, { provider: 'LOCAL', maxFileMb: 20 }, owner);
const back = (await call('GET', STORAGE, null, owner)).body;
check('switching back keeps the bucket details', back.provider === 'LOCAL' && back.bucket === 'akery-test' && back.hasSecret === true, back);

// ---- charging for space
const plan = await call('POST', '/api/platform/billing/plans', { code: `ST${run}`.toUpperCase().slice(0, 20), name: 'Storage test', monthlyPrice: 10, includedUsers: 5, includedBranches: 1, includedStorageGb: 0, storagePricePerGb: 1000 }, owner);
check('a plan can set its included space and the price of extra space', plan.status === 200, plan);
const plans = (await call('GET', '/api/platform/billing/plans', null, owner)).body.plans;
const mine = plans.find(p => p.name === 'Storage test');
check('the plan list shows them', mine && mine.includedStorageGb === 0 && mine.storagePricePerGb === 1000, mine);
const month = new Date().toISOString().slice(0, 7);
await call('PUT', `/api/platform/billing/subscriptions/${tenantA.tenantId}`, { planId: mine.id, status: 'ACTIVE', billingCycle: 'MONTHLY', startedOn: `${month}-01`, discountPercent: 0, addons: [] }, owner);
const gen = await call('POST', '/api/platform/billing/invoices/generate', { month }, owner);
check('billing adds an invoice for the extra space', gen.status === 200 && gen.body.storageInvoices >= 1, gen);
const invoices = (await call('GET', `/api/platform/billing/invoices?month=${month}`, null, owner)).body;
const list = Array.isArray(invoices) ? invoices : invoices.items ?? invoices.invoices ?? [];
const storageInv = list.find(i => i.kind === 'STORAGE' && i.organisation === `Acme ${run}`);
check('it names the space used, included and extra', storageInv && /GB used/.test(storageInv.description) && storageInv.amount >= 100, storageInv ?? list.slice(0, 2));
const again = await call('POST', '/api/platform/billing/invoices/generate', { month }, owner);
check('running billing again does not charge twice', again.body.storageInvoices === 0, again.body);

s3.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
