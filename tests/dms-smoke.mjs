// Document management: folders and access, upload, search inside files, versions, check-out, review/approve/sign, audit. Needs the backend.
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail).slice(0, 400)}`);
}
async function call(method, path, body, token) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const form = body instanceof FormData;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: form ? body : body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* a file */ }
  return { status: res.status, body: parsed };
}
const login = async email => (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const form = (name, content, fields = {}) => {
  const f = new FormData();
  f.set('file', new Blob([content]), name);
  for (const [k, v] of Object.entries(fields)) f.set(k, String(v));
  return f;
};

const email = `dms-${run}@example.test`, clerkEmail = `clerk-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Dms ${run}`, companyName: 'Docs', baseCurrency: 'USD', fullName: 'Owner', email, password });
const owner = await login(email);
const me = (await call('GET', '/api/me', null, owner)).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
check('the owner has the document rights', ['DMS.DOCUMENT.VIEW', 'DMS.ADMIN.EDIT', 'DMS.AUDIT.VIEW'].every(p => me.permissions.includes(p)));

const menus = (await call('GET', '/api/menu-catalogue', null, owner)).body.flatMap(s => s.modules).map(m => m.id);
const role = async (name, permissions) => (await call('POST', '/api/roles', { name, menus, permissions }, owner)).body.id;
const clerkRole = await role('Clerk', ['DMS.DOCUMENT.VIEW', 'DMS.DOCUMENT.CREATE', 'DMS.DOCUMENT.EDIT']);
const hrRole = await role('HR officer', ['DMS.DOCUMENT.VIEW']);
const clerkUser = await call('POST', '/api/users', { email: clerkEmail, fullName: 'Clerk', password, active: true }, owner);
await call('POST', '/api/access', { userId: clerkUser.body.id, branchId: null, roleId: clerkRole }, owner);
const clerk = await login(clerkEmail);

const folder = async (name, extra = {}) => (await call('POST', '/api/documents/folders', { name, restricted: false, ...extra }, owner)).body.id;
const contracts = await folder('Contracts', { retentionYears: 5 });
const hr = await folder('Human Resources', { restricted: true, access: [{ roleId: hrRole, canEdit: true }] });
const hrSub = await folder('Salaries', { parentId: hr });
check('folders made', contracts > 0 && hr > 0 && hrSub > 0);

const seen = (await call('GET', '/api/documents/options', null, clerk)).body;
check('a clerk does not see the HR folder or what is under it', seen.folders.map(f => f.name).join() === 'Contracts' && seen.types.length > 5, seen.folders);
check('a clerk cannot make folders', (await call('POST', '/api/documents/folders', { name: 'X', restricted: false }, clerk)).status === 403);

const up = await call('POST', '/api/documents', form('supply.txt', 'Supply agreement between the school and Zebra Stationers for exercise books.', { title: 'Stationery supply agreement', folderId: contracts, docType: 'CONTRACT', tags: 'supplier books', expiryDate: '2027-01-15' }), clerk);
check('clerk uploads', up.status === 200 && up.body.ref === 'DOC-00001', up);
const secret = await call('POST', '/api/documents', form('pay.txt', 'Confidential salary schedule', { title: 'Salary schedule', folderId: hrSub }), owner);
check('clerk cannot upload into HR', (await call('POST', '/api/documents', form('a.txt', 'x', { title: 'x', folderId: hr }), clerk)).status === 403);
check('a type not on the list is refused', (await call('POST', '/api/documents', form('a.txt', 'x', { title: 'x', folderId: contracts, docType: 'NOPE' }), clerk)).status === 400);
check('a program file is refused', (await call('POST', '/api/documents', form('a.exe', 'MZ\u0000\u0001\u0002', { title: 'x', folderId: contracts }), clerk)).status === 400);

let found = (await call('GET', '/api/documents?q=exercise', null, clerk)).body;
check('search finds words inside the file', found.total === 1 && found.items[0].snippet.includes('exercise'), found);
check('search does not leak restricted documents', (await call('GET', '/api/documents?q=salary', null, clerk)).body.total === 0 && (await call('GET', '/api/documents?q=salary', null, owner)).body.total === 1);
check('nor can it be opened by number', (await call('GET', `/api/documents/${secret.body.id}`, null, clerk)).status === 404 && (await call('GET', `/api/documents/${secret.body.id}/download`, null, clerk)).status === 404);
const files = (await call('GET', '/api/files', null, owner)).body;
check('library files are not in the general file list', !files.items.some(f => f.purpose === 'DMS'), files);

const id = up.body.id;
await call('POST', `/api/documents/${id}/checkout`, null, clerk);
check('another cannot change a checked-out document', (await call('POST', `/api/documents/${id}/versions`, form('v.txt', 'other'), owner)).status === 400);
const v2 = await call('POST', `/api/documents/${id}/versions`, form('supply-v2.txt', 'Supply agreement, revised: delivery within 14 days.', { comment: 'Added delivery time' }), clerk);
check('new version releases the check-out', v2.status === 200 && v2.body.versionNo === 2, v2);
let doc = (await call('GET', `/api/documents/${id}`, null, clerk)).body;
check('both versions kept', doc.versions.length === 2 && doc.checkedOutBy === null, doc);
check('old version still downloads', String((await call('GET', `/api/documents/${id}/download?version=1`, null, clerk)).body).includes('exercise books'));

const route = (await call('POST', '/api/documents/routes', { name: 'Contract approval', steps: [{ action: 'REVIEW', roleId: clerkRole }, { action: 'SIGN', email }] }, owner)).body.id;
check('route needs someone on each step', (await call('POST', '/api/documents/routes', { name: 'bad', steps: [{ action: 'APPROVE' }] }, owner)).status === 400);
check('sent for approval', (await call('POST', `/api/documents/${id}/submit`, { routeId: route }, clerk)).status === 200);
check('no new version while in review', (await call('POST', `/api/documents/${id}/versions`, form('v.txt', 'sneaky'), clerk)).status === 400);
let task = (await call('GET', '/api/documents/overview', null, clerk)).body.tasks[0];
check('review waits for the clerk', task?.action === 'REVIEW', task);
check('owner cannot take the signature step early', (await call('GET', '/api/documents/overview', null, owner)).body.tasks.length === 0);
check('clerk reviews', (await call('POST', `/api/documents/tasks/${task.id}/decide`, { approve: true, comment: 'Checked' }, clerk)).status === 200);
task = (await call('GET', '/api/documents/overview', null, owner)).body.tasks[0];
check('then it waits for the signature', task?.action === 'SIGN', task);
const bell = (await call('GET', '/api/notifications', null, owner)).body;
check('the bell says so', bell.some(n => n.title?.includes('Documents') || JSON.stringify(n).includes('Documents waiting')), bell);
check('a wrong password cannot sign', (await call('POST', `/api/documents/tasks/${task.id}/decide`, { approve: true, signatureName: 'Owner', password: 'wrong' }, owner)).status === 400);
check('signed with name and password', (await call('POST', `/api/documents/tasks/${task.id}/decide`, { approve: true, signatureName: 'The Owner', password }, owner)).status === 200);
doc = (await call('GET', `/api/documents/${id}`, null, owner)).body;
check('approved, with the signature and file fingerprint', doc.status === 'APPROVED' && doc.tasks[1].signatureName === 'The Owner' && doc.tasks[1].signedHash === doc.versions[0].sha256, doc.tasks);

await call('POST', `/api/documents/${id}/submit`, { routeId: route }, clerk);
task = (await call('GET', '/api/documents/overview', null, clerk)).body.tasks[0];
check('rejecting needs a reason', (await call('POST', `/api/documents/tasks/${task.id}/decide`, { approve: false }, clerk)).status === 400);
await call('POST', `/api/documents/tasks/${task.id}/decide`, { approve: false, comment: 'Wrong price' }, clerk);
check('rejected', (await call('GET', `/api/documents/${id}`, null, clerk)).body.status === 'REJECTED');

check('retention stops deleting', (await call('DELETE', `/api/documents/${id}`, null, owner)).status === 400);
const trail = (await call('GET', '/api/documents/audit', null, owner)).body;
check('audit has uploads, downloads, approvals', ['UPLOAD', 'DOWNLOAD', 'NEW_VERSION', 'SUBMIT', 'REVIEW', 'SIGN', 'REJECT', 'VIEW'].every(a => trail.some(e => e.action === a)), trail.map(e => e.action));
check('a clerk cannot read the audit trail', (await call('GET', '/api/documents/audit', null, clerk)).status === 403);
check('expiring documents are listed', (await call('GET', '/api/documents/overview', null, owner)).body.expiring.some(x => x.id === id));

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
