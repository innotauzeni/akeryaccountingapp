// Creates a demonstration organisation for document management: departments as folders (some restricted), two staff, an approval route and a dozen
// invented documents as real PDFs, so search, preview and approval have something to show. Everything is invented.
//
//   node tools/demo/dms-seed.mjs --api http://localhost:8195
//
// Options: --company, --email (the manager), --password (random if left out, printed at the end)
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Kopje Holdings');
const EMAIL = arg('email', 'manager@kopje-demo.example');
const CLERK = EMAIL.replace(/^[^@]+/, 'officer');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);
let token, company, branch;
const failures = [];
async function call(method, path, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const form = body instanceof FormData;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: form ? body : body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  if (res.status >= 300) failures.push(`${method} ${path}: ${res.status} ${String(text).slice(0, 200)}`);
  return parsed;
}
/** A one-page PDF with a heading and lines of text. */
export function pdf(title, lines) {
  const esc = s => s.replace(/[\\()]/g, '\\$&');
  const content = `BT /F1 18 Tf 60 780 Td (${esc(title)}) Tj /F1 11 Tf 0 -34 Td 16 TL ${lines.map(l => `(${esc(l)}) Tj T*`).join(' ')} ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

await call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Nyasha Dube', email: EMAIL, password: PASSWORD });
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD }))?.accessToken;
if (!token) { console.error('Could not sign in\n' + failures.join('\n')); process.exit(1); }
const me = await call('GET', '/api/me');
company = me.companyId; branch = me.companies[0].branches[0].id;
const menus = (await call('GET', '/api/menu-catalogue')).flatMap(s => s.modules).map(m => m.id);
const role = async (name, permissions) => (await call('POST', '/api/roles', { name, menus, permissions })).id;
const officer = await role('Records officer', ['DMS.DOCUMENT.VIEW', 'DMS.DOCUMENT.CREATE', 'DMS.DOCUMENT.EDIT']);
const hrRole = await role('Human Resources', ['DMS.DOCUMENT.VIEW']);
const user = await call('POST', '/api/users', { email: CLERK, fullName: 'Tinashe Moyo', password: PASSWORD, active: true });
await call('POST', '/api/access', { userId: user.id, branchId: null, roleId: officer });
await call('POST', '/api/customers', { name: 'Zebra Stationers', paymentTermsDays: 30, active: true });

const folder = async (name, extra = {}) => (await call('POST', '/api/documents/folders', { name, restricted: false, ...extra })).id;
const contracts = await folder('Contracts', { retentionYears: 7 });
const finance = await folder('Finance');
const policies = await folder('Policies');
const hr = await folder('Human Resources', { restricted: true, access: [{ roleId: hrRole, canEdit: true }] });
const projects = await folder('Projects');
await call('POST', '/api/documents/routes', { name: 'Contract approval', steps: [{ action: 'REVIEW', roleId: officer }, { action: 'SIGN', email: EMAIL }] });
await call('POST', '/api/documents/routes', { name: 'Manager approval', steps: [{ action: 'APPROVE', email: EMAIL }] });
const party = (await call('GET', '/api/documents/options')).parties[0]?.id;

const docs = [
  ['Office lease agreement', contracts, 'CONTRACT', 'lease rent Harare', '2027-01-31', ['Lease of office space at 12 Samora Machel Avenue.', 'Monthly rent: USD 1,800. Term: 3 years.', 'Notice period: three calendar months.']],
  ['Internet service contract', contracts, 'CONTRACT', 'internet provider', '2027-02-10', ['Fibre internet, 100 Mbps, for head office.', 'Renews yearly unless cancelled.']],
  ['Cleaning services agreement', contracts, 'CONTRACT', 'cleaning', null, ['Daily cleaning of offices and washrooms.']],
  ['Annual budget 2027', finance, 'REPORT', 'budget', null, ['Revenue budget and departmental spending limits for 2027.']],
  ['Audit management letter 2025', finance, 'LETTER', 'audit', null, ['Findings and recommendations from the external auditors.']],
  ['Leave policy', policies, 'POLICY', 'leave annual sick', '2027-06-30', ['Every employee earns 2.5 days of annual leave per month.', 'Sick leave requires a medical certificate after two days.']],
  ['Procurement policy', policies, 'POLICY', 'purchasing tender', null, ['Three quotations are required above USD 500.']],
  ['Employment contract - sample officer', hr, 'HR', 'employment', null, ['Confidential. Terms of employment.']],
  ['Warehouse extension plan', projects, 'DRAWING', 'warehouse build', null, ['Site plan and bill of quantities for the warehouse extension.']],
  ['Board minutes September 2026', finance, 'MINUTES', 'board', null, ['Resolutions of the board meeting held in September.']],
];
for (const [title, folderId, docType, tags, expiry, lines] of docs) {
  const f = new FormData();
  f.set('file', new Blob([pdf(title, lines)], { type: 'application/pdf' }), title.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.pdf');
  f.set('title', title); f.set('folderId', folderId); f.set('docType', docType); f.set('tags', tags);
  if (expiry) f.set('expiryDate', expiry);
  if (title === 'Office lease agreement' && party) f.set('partyId', party);
  await call('POST', '/api/documents', f);
}
if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration company "${COMPANY}" is ready.\n  manager: ${EMAIL}\n  officer: ${CLERK}\n  password (both): ${PASSWORD}`);
