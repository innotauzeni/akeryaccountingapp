// Bulk set-up for a large lender: standard roles, branches (with their lending limits), staff logins, client files of any size, and
// approval of clients that have been checked. It talks to the same API the screens use, so every rule and every audit entry still applies.
//
//   node tools/onboarding/bulk.mjs <command> [file] --api http://localhost:8100 --email admin@company.example --password "..."
//
// Commands
//   roles                          Create the standard roles (loan officer, teller, branch manager, credit manager, collections, finance, auditor, administrator)
//   branches  branches.csv         Code,Name,Address,Phone,Email,HeadOffice,MaxLoan,MaxPortfolio        (HeadOffice: yes/no; the two limits are optional)
//   users     users.csv            Email,FullName,Role,Branches                                          (Branches: ALL, or codes separated by ;)  -> writes --out credentials.csv
//   clients   clients.csv          FullName,NationalId,DateOfBirth,Phone,Email,Address,City,Country,Employer,MonthlyIncome,NextOfKin   needs --branch CODE; sent in batches
//   approve-clients                Approves clients that are pending and have a national ID. Optional --branch CODE and --note "text"
//   clearing                       Creates the cash account "Migration clearing" that moved loans are paid out of and repaid into, so the real bank is not touched
//   loans  loans.csv [repayments.csv]   Replays running loans and their repayments in date order. loans.csv: LoanRef,Branch,NationalId,Product,Amount,Currency,DisbursedOn,FirstDueOn,InterestRate,RateFrequency,Method,Instalments,Frequency,OfficerEmail,Purpose
//                                  repayments.csv: LoanRef,PaidOn,Amount,Reference. Options: --clearing "name" --accrue --skip-bad --report file.csv. Run again to continue: nothing is entered twice.
//
// Options: --dry-run (check the file and say what would happen, change nothing)  --chunk 500  --out credentials.csv
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const argv = process.argv.slice(2);
const command = argv[0];
const positional = argv.filter((a, i) => i > 0 && !a.startsWith('--') && !(argv[i - 1]?.startsWith('--') && !['--dry-run'].includes(argv[i - 1])));
const opt = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback; };
const DRY = argv.includes('--dry-run');
const BASE = opt('api', 'http://localhost:8100').replace(/\/$/, '');
if (!command || command === 'help' || !opt('email') || !opt('password')) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n'));
  process.exit(command && command !== 'help' ? 1 : 0);
}

// ---- reading a csv file: quotes, commas inside quotes, a byte-order mark, either line ending
function records(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some(x => x.trim() !== '')) rows.push(row); }
  const head = rows.shift().map(h => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  return rows.map(r => key => (r[head.indexOf(key.toLowerCase().replace(/[^a-z0-9]/g, ''))] ?? '').trim());
}
const csvOf = rows => rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
const file = () => { if (!positional[0]) { console.error('Give the csv file.'); stop(); } return readFileSync(positional[0], 'utf8'); };

class Stop extends Error {}
const stop = () => { process.exitCode = 1; throw new Stop(); };
const list = x => Array.isArray(x) ? x : (x?.items ?? []);
try {
// ---- talking to the system
let token, company;
async function call(method, path, body, branch) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; if (branch) headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text(); let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const detail = r => (r.body?.detail ?? JSON.stringify(r.body) ?? '').toString().slice(0, 200);
const login = await call('POST', '/api/public/login', { identifier: opt('email'), password: opt('password') });
if (!login.body?.accessToken) { console.error('Could not sign in:', detail(login)); stop(); }
token = login.body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
const branchList = async () => (await call('GET', '/api/branches?size=1000')).body.items;
const branchByCode = async () => new Map((await branchList()).map(b => [b.code.toUpperCase(), b]));
console.log(`${DRY ? '[dry run] ' : ''}${command} on ${BASE}, company ${me.companies?.find(c => c.id === company)?.name ?? company}`);

// ---- the standard roles
const VIEW_REPORTS = ['RPT.BS.VIEW', 'RPT.PL.VIEW', 'RPT.TRIAL.VIEW', 'RPT.CASHFLOW.VIEW', 'RPT.LEDGER.VIEW', 'RPT.EQUITY.VIEW', 'RPT.YEARS.VIEW', 'RPT.TRANSFER.VIEW', 'RPT.GROUP.VIEW'];
const ROLES = {
  'Loan officer': ['LON.CLIENT.VIEW', 'LON.CLIENT.CREATE', 'LON.CLIENT.EDIT', 'LON.APPLICATION.VIEW', 'LON.APPLICATION.CREATE', 'LON.APPLICATION.EDIT', 'LON.APPLICATION.SUBMIT', 'LON.APPLICATION.PRINT',
    'LON.REPAYMENT.VIEW', 'LON.PORTFOLIO.VIEW', 'LON.RISK.VIEW', 'LON.RISK.CREATE', 'LON.GROUP.VIEW', 'LON.PRODUCT.VIEW', 'LON.CALENDAR.VIEW', 'SET.FILE.VIEW', 'SET.FILE.CREATE'],
  'Teller': ['LON.CLIENT.VIEW', 'LON.APPLICATION.VIEW', 'LON.REPAYMENT.VIEW', 'LON.REPAYMENT.CREATE', 'LON.PORTFOLIO.VIEW', 'LON.DISBURSE.VIEW', 'LON.DISBURSE.POST', 'SET.FILE.VIEW'],
  'Branch manager': ['LON.CLIENT.VIEW', 'LON.CLIENT.CREATE', 'LON.CLIENT.EDIT', 'LON.CLIENT.APPROVE', 'LON.APPLICATION.VIEW',
    'LON.APPLICATION.APPROVE', 'LON.APPLICATION.PRINT', 'LON.DISBURSE.VIEW', 'LON.REPAYMENT.VIEW', 'LON.REPAYMENT.CREATE', 'LON.PORTFOLIO.VIEW', 'LON.PORTFOLIO.EXPORT', 'LON.RISK.VIEW',
    'LON.RISK.CREATE', 'LON.GROUP.VIEW', 'LON.GROUP.CREATE', 'LON.GROUP.EDIT', 'LON.LIMIT.VIEW', 'LON.PRODUCT.VIEW', 'LON.CALENDAR.VIEW', 'SET.FILE.VIEW', 'SET.FILE.CREATE'],
  'Credit manager': ['LON.CLIENT.VIEW', 'LON.CLIENT.EDIT', 'LON.CLIENT.APPROVE', 'LON.APPLICATION.VIEW', 'LON.APPLICATION.APPROVE', 'LON.APPLICATION.PRINT', 'LON.DISBURSE.VIEW',
    'LON.DISBURSE.REVERSE', 'LON.REPAYMENT.VIEW', 'LON.REPAYMENT.REVERSE', 'LON.PORTFOLIO.VIEW', 'LON.PORTFOLIO.EXPORT', 'LON.RISK.VIEW', 'LON.RISK.CREATE', 'LON.RISK.POST', 'LON.RISK.EXPORT', 'LON.GROUP.VIEW',
    'LON.GROUP.CREATE', 'LON.GROUP.EDIT', 'LON.LIMIT.VIEW', 'LON.LIMIT.EDIT', 'LON.LIMIT.APPROVE', 'LON.PRODUCT.VIEW', 'LON.PRODUCT.CREATE', 'LON.PRODUCT.EDIT', 'LON.CALENDAR.VIEW', 'LON.CALENDAR.EDIT',
    'SET.FILE.VIEW', 'SET.FILE.CREATE', 'SET.FILE.DELETE'],
  'Collections officer': ['LON.CLIENT.VIEW', 'LON.APPLICATION.VIEW', 'LON.REPAYMENT.VIEW', 'LON.REPAYMENT.CREATE', 'LON.PORTFOLIO.VIEW', 'LON.PORTFOLIO.EXPORT', 'LON.RISK.VIEW', 'LON.RISK.CREATE', 'LON.RISK.EXPORT', 'LON.GROUP.VIEW', 'COM.SMS.VIEW', 'COM.SMS.CREATE', 'SET.FILE.VIEW'],
  'Finance officer': [...VIEW_REPORTS, 'RPT.BS.EXPORT', 'RPT.PL.EXPORT', 'RPT.TRIAL.EXPORT', 'RPT.CASHFLOW.EXPORT', 'RPT.LEDGER.EXPORT', 'FIN.JOURNAL.VIEW', 'FIN.JOURNAL.CREATE', 'FIN.JOURNAL.EDIT', 'FIN.JOURNAL.SUBMIT', 'FIN.JOURNAL.PRINT',
    'FIN.JOURNAL.EXPORT', 'FIN.ACCOUNT.VIEW', 'FIN.PERIOD.VIEW', 'FIN.RATE.VIEW', 'CSH.BANK.VIEW', 'CSH.RECON.VIEW', 'CSH.RECON.CREATE', 'CSH.RECEIVE.VIEW', 'CSH.RECEIVE.CREATE', 'CSH.SPEND.VIEW',
    'CSH.TRANSFER.VIEW', 'CSH.TRANSFER.CREATE', 'CSH.BRANCH.VIEW', 'CSH.BRANCH.CREATE', 'CSH.BRANCH.RECEIVE', 'LON.PORTFOLIO.VIEW', 'LON.RISK.VIEW', 'LON.REPAYMENT.VIEW', 'SET.FILE.VIEW', 'SET.FILE.CREATE'],
  'Internal auditor': [...VIEW_REPORTS, 'RPT.EXPORTS.VIEW', 'FIN.JOURNAL.VIEW', 'FIN.ACCOUNT.VIEW', 'FIN.PERIOD.VIEW', 'CSH.BANK.VIEW', 'CSH.RECON.VIEW', 'LON.CLIENT.VIEW', 'LON.APPLICATION.VIEW', 'LON.DISBURSE.VIEW', 'LON.REPAYMENT.VIEW',
    'LON.PORTFOLIO.VIEW', 'LON.PORTFOLIO.EXPORT', 'LON.RISK.VIEW', 'LON.RISK.EXPORT', 'LON.GROUP.VIEW', 'LON.LIMIT.VIEW', 'LON.PRODUCT.VIEW', 'LON.CALENDAR.VIEW', 'SEC.SOD.VIEW', 'SEC.USER.VIEW', 'SEC.ROLE.VIEW',
    'SEC.ACCESS.VIEW', 'SEC.SESSION.VIEW', 'SET.FILE.VIEW'],
  'System administrator': ['SEC.USER.VIEW', 'SEC.USER.CREATE', 'SEC.USER.EDIT', 'SEC.USER.EXPORT', 'SEC.USER.RESET_PASSWORD', 'SEC.ROLE.VIEW', 'SEC.ROLE.CREATE', 'SEC.ROLE.EDIT', 'SEC.ROLE.DELETE', 'SEC.ACCESS.VIEW',
    'SEC.ACCESS.CREATE', 'SEC.ACCESS.DELETE', 'SEC.SESSION.VIEW', 'SEC.SESSION.DELETE', 'SEC.POLICY.VIEW', 'SEC.POLICY.EDIT', 'SEC.SOD.VIEW', 'ORG.BRANCH.VIEW', 'ORG.BRANCH.CREATE', 'ORG.BRANCH.EDIT', 'ORG.BRANCH.EXPORT',
    'ORG.COMPANY.VIEW', 'SET.GENERAL.VIEW', 'SET.GENERAL.EDIT', 'SET.NUMBERING.VIEW', 'SET.NUMBERING.EDIT', 'SET.FILE.VIEW'],
};

// ---- the commands
if (command === 'roles') {
  const have = new Map(list((await call('GET', '/api/roles?size=200')).body).map(r => [r.name, r.id]));
  const menus = (await call('GET', '/api/menu-catalogue')).body.flatMap(x => x.modules.map(m => m.id));
  for (const [name, permissions] of Object.entries(ROLES)) {
    if (have.has(name)) { console.log(`  ${name}: already there, left as it is`); continue; }
    if (DRY) { console.log(`  ${name}: would be created with ${permissions.length} permissions`); continue; }
    const r = await call('POST', '/api/roles', { name, description: `${name} (standard role)`, menus, permissions });
    console.log(`  ${name}: ${r.status < 300 ? 'created' : 'FAILED ' + detail(r)}`);
  }
}

if (command === 'branches') {
  const rows = records(file()), have = await branchByCode();
  let made = 0, skipped = 0, problems = 0;
  for (const [i, v] of rows.entries()) {
    const code = v('Code').toUpperCase();
    if (!code || !v('Name')) { console.log(`  line ${i + 2}: needs a Code and a Name`); problems++; continue; }
    const named = have.get(code);
    if (named && !(named.headOffice && /^(y|yes|true|1)$/i.test(v('HeadOffice')))) { skipped++; continue; }
    // Sign-up already made a head office. A head office row renames it (its code stays, because document numbers are built on it) instead of adding a second one.
    const existingHead = named ?? [...have.values()].find(b => b.headOffice);
    if (/^(y|yes|true|1)$/i.test(v('HeadOffice')) && existingHead) {
      if (!DRY) {
        const u = await call('PUT', `/api/branches/${existingHead.id}`, { code: existingHead.code, name: v('Name'), address: v('Address') || null, phone: v('Phone') || null, email: v('Email') || null, headOffice: true, active: true });
        if (u.status >= 300) { console.log(`  line ${i + 2} ${code}: head office not renamed: ${detail(u)}`); problems++; continue; }
        if (v('MaxLoan') || v('MaxPortfolio')) await call('PUT', '/api/lending/limits', { branchId: existingHead.id, maxLoan: v('MaxLoan') ? Number(v('MaxLoan')) : null, maxPortfolio: v('MaxPortfolio') ? Number(v('MaxPortfolio')) : null });
      }
      console.log(`  the existing head office (${existingHead.code}) is now called ${v('Name')}; its code stays ${existingHead.code}`); made++; continue;
    }
    if (DRY) { made++; continue; }
    const r = await call('POST', '/api/branches', { code, name: v('Name'), address: v('Address') || null, phone: v('Phone') || null, email: v('Email') || null, headOffice: /^(y|yes|true|1)$/i.test(v('HeadOffice')), active: true });
    if (r.status >= 300) { console.log(`  line ${i + 2} ${code}: ${detail(r)}`); problems++; continue; }
    made++;
    if (v('MaxLoan') || v('MaxPortfolio')) {
      const l = await call('PUT', '/api/lending/limits', { branchId: r.body.id, maxLoan: v('MaxLoan') ? Number(v('MaxLoan')) : null, maxPortfolio: v('MaxPortfolio') ? Number(v('MaxPortfolio')) : null });
      if (l.status >= 300) { console.log(`  ${code}: branch made, limits not set: ${detail(l)}`); problems++; }
    }
  }
  console.log(`  ${made} ${DRY ? 'would be ' : ''}created, ${skipped} already there, ${problems} problems`);
}

if (command === 'users') {
  const rows = records(file()), branches = await branchByCode();
  const roles = new Map(list((await call('GET', '/api/roles?size=200')).body).map(r => [r.name.toLowerCase(), r.id]));
  const out = [['Email', 'FullName', 'Role', 'Branches', 'Password']];
  let made = 0, problems = 0;
  for (const [i, v] of rows.entries()) {
    const email = v('Email'), role = roles.get(v('Role').toLowerCase());
    const codes = v('Branches').toUpperCase() === 'ALL' ? [null] : v('Branches').split(/[;|]/).map(s => s.trim().toUpperCase()).filter(Boolean);
    const unknown = codes.filter(c => c !== null && !branches.has(c));
    if (!email || !v('FullName') || !role || !codes.length || unknown.length) {
      console.log(`  line ${i + 2} ${email}: ${!role ? 'unknown role "' + v('Role') + '"' : unknown.length ? 'unknown branch ' + unknown.join(',') : 'needs Email, FullName, Role and Branches'}`); problems++; continue;
    }
    if (DRY) { made++; continue; }
    const password = randomBytes(9).toString('base64url') + '-7Qz';
    const u = await call('POST', '/api/users', { email, fullName: v('FullName'), password, active: true });
    if (u.status >= 300) { console.log(`  line ${i + 2} ${email}: ${detail(u)}`); problems++; continue; }
    for (const c of codes) {
      const a = await call('POST', '/api/access', { userId: u.body.id, branchId: c === null ? null : branches.get(c).id, roleId: role });
      if (a.status >= 300) { console.log(`  ${email}: access to ${c ?? 'all branches'} not given: ${detail(a)}`); problems++; }
    }
    out.push([email, v('FullName'), v('Role'), v('Branches'), password]); made++;
  }
  if (!DRY && made) { writeFileSync(opt('out', 'credentials.csv'), csvOf(out)); console.log(`  the first passwords are in ${opt('out', 'credentials.csv')}: hand them out, then delete the file`); }
  console.log(`  ${made} ${DRY ? 'would be ' : ''}created, ${problems} problems`);
}

if (command === 'clients') {
  const code = opt('branch')?.toUpperCase();
  const b = (await branchByCode()).get(code ?? '');
  if (!b) { console.error('Give --branch with a branch code that exists. Clients are kept in one branch each.'); stop(); }
  const rows = records(file()).map((v, i) => ({ line: i + 2, row: {
    fullName: v('FullName'), nationalId: v('NationalId') || null, dateOfBirth: v('DateOfBirth') || null, phone: v('Phone') || null, email: v('Email') || null, address: v('Address') || null,
    city: v('City') || null, country: v('Country') || 'Zimbabwe', employer: v('Employer') || null, monthlyIncome: v('MonthlyIncome') ? Number(v('MonthlyIncome').replace(/,/g, '')) : null, nextOfKin: v('NextOfKin') || null } }));
  const bad = rows.filter(r => !r.row.fullName || Number.isNaN(r.row.monthlyIncome));
  const ids = new Map(); const dup = [];
  for (const r of rows) { const id = r.row.nationalId?.toUpperCase().replace(/\s+/g, ''); if (!id) continue; if (ids.has(id)) dup.push(`${r.line} repeats line ${ids.get(id)} (${r.row.nationalId})`); else ids.set(id, r.line); }
  bad.forEach(r => console.log(`  line ${r.line}: needs a name and a numeric monthly income`));
  dup.slice(0, 20).forEach(d => console.log(`  line ${d}`));
  if (bad.length || dup.length) { console.log(`  Fix these first: ${bad.length} bad rows, ${dup.length} repeated national IDs. Nothing was loaded.`); stop(); }
  const size = Number(opt('chunk', '500')); let done = 0;
  console.log(`  ${rows.length} clients for ${b.name} in batches of ${size}`);
  for (let i = 0; i < rows.length; i += size) {
    const part = rows.slice(i, i + size);
    if (DRY) { done += part.length; continue; }
    const r = await call('POST', '/api/lending/clients/import', part.map(p => p.row), b.id);
    if (r.status >= 300) { console.log(`  rows ${i + 2} to ${i + part.length + 1}: ${detail(r)}\n  Nothing from this batch was saved. ${done} clients are in. Fix the row and run again from line ${i + 2}.`); stop(); }
    done += part.length; console.log(`  ${done} of ${rows.length}`);
  }
  console.log(`  ${done} clients ${DRY ? 'checked' : 'loaded as pending'}`);
}

if (command === 'approve-clients') {
  const code = opt('branch')?.toUpperCase(), branches = await branchByCode();
  const targets = code ? [branches.get(code)].filter(Boolean) : [...branches.values()];
  if (code && !targets.length) { console.error('No branch with that code.'); stop(); }
  const note = opt('note', 'Checked and approved when the client records were moved over');
  let approved = 0, noId = 0, failed = 0;
  for (const b of targets) {
    for (;;) {
      const page = (await call('GET', '/api/lending/clients?f_status=PENDING&page=0&size=200', null, b.id)).body;
      const todo = (page.items ?? []).filter(c => c.status === 'PENDING');
      const ok = todo.filter(c => c.nationalId); noId += todo.length - ok.length;
      if (!ok.length) break;
      if (DRY) { approved += page.total - noId; break; }
      for (const c of ok) { const r = await call('POST', `/api/lending/clients/${c.id}/decision`, { status: 'APPROVED', note }, b.id); r.status < 300 ? approved++ : failed++; }
      if (todo.length - ok.length >= (page.items ?? []).length) break;
      if (ok.length === 0) break;
    }
    console.log(`  ${b.code}: done`);
  }
  console.log(`  ${approved} ${DRY ? 'would be ' : ''}approved, ${failed} failed. ${noId > 0 ? 'Clients with no national ID are left pending.' : ''}`);
}

// ---- the account that migrated loans are paid out of and repaid into, so the real bank is not touched
if (command === 'clearing') {
  const money = list((await call('GET', '/api/trade-options')).body?.moneyAccounts);
  const found = money.find(a => /migration clearing/i.test(a.name));
  if (found) console.log(`  already there: ${found.name}`);
  else if (DRY) console.log('  would create the cash account "Migration clearing"');
  else {
    const base = (await call('GET', '/api/companies')).body?.items?.find(c => c.id === company)?.baseCurrency ?? opt('currency', 'USD');
    const r = await call('POST', '/api/bank-accounts', { accountType: 'CASH', bankName: 'Migration clearing', accountName: 'Migration clearing', currencyCode: base, showOnInvoices: false, active: true });
    console.log(r.status < 300 ? `  created the cash account "Migration clearing" in ${base}` : `  FAILED: ${detail(r)}`);
  }
}

// ---- loans and their repayments, replayed from files in date order through the same steps as the screens
if (command === 'loans') {
  const today = new Date().toISOString().slice(0, 10);
  const loanFile = positional[0], payFile = positional[1];
  if (!loanFile) { console.error('Give loans.csv, and repayments.csv if there are repayments.'); stop(); }
  const date = s => {
    s = (s ?? '').trim(); const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s) ?? (x => x && [x[0], x[3], x[2], x[1]])(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s));
    if (!m) return null;
    const iso = `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    const d = new Date(iso + 'T00:00:00Z'); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
  };
  const number = s => { const n = Number(String(s ?? '').replace(/,/g, '').trim()); return s === '' || Number.isNaN(n) ? null : n; };
  const norm = s => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const RATEF = { PERANNUM: 'PER_ANNUM', ANNUM: 'PER_ANNUM', ANNUAL: 'PER_ANNUM', YEAR: 'PER_ANNUM', YEARLY: 'PER_ANNUM', PERMONTH: 'PER_MONTH', MONTH: 'PER_MONTH', MONTHLY: 'PER_MONTH', PERWEEK: 'PER_WEEK', WEEK: 'PER_WEEK', WEEKLY: 'PER_WEEK', PERDAY: 'PER_DAY', DAY: 'PER_DAY', DAILY: 'PER_DAY' };
  const METHOD = { FLAT: 'FLAT', REDUCING: 'REDUCING', REDUCINGBALANCE: 'REDUCING', DECLINING: 'REDUCING' };
  const FREQ = { DAILY: 'DAILY', WEEKLY: 'WEEKLY', FORTNIGHTLY: 'FORTNIGHTLY', BIWEEKLY: 'FORTNIGHTLY', MONTHLY: 'MONTHLY' };

  // what already exists
  const branches = await branchByCode();
  const products = new Map(list((await call('GET', '/api/lending/products')).body).map(p => [p.name.toLowerCase(), p]));
  const pages = async path => { const out = []; for (let p = 0; ; p++) { const r = (await call('GET', `${path}${path.includes('?') ? '&' : '?'}size=200&page=${p}`)).body; const items = list(r); out.push(...items); if (!items.length || out.length >= (r.total ?? out.length)) break; } return out; };
  const clients = new Map((await pages('/api/lending/clients')).filter(c => c.nationalId).map(c => [norm(c.nationalId), c]));
  const users = new Map((await pages('/api/users')).map(u => [u.email.toLowerCase(), u.id]));
  const migrated = new Map();
  for (const a of await pages('/api/lending/applications')) { const m = /^Migrated: (.+)$/.exec(a.notes ?? ''); if (m) migrated.set(m[1], a); }
  const clearingText = opt('clearing', 'Migration clearing').toLowerCase();
  const money = list((await call('GET', '/api/trade-options')).body?.moneyAccounts).find(a => a.name.toLowerCase().includes(clearingText));

  // read and check the two files
  const problems = [];
  const bad = (line, kind, ref, msg) => problems.push({ line, kind, ref, msg });
  const loans = new Map();
  records(readFileSync(loanFile, 'utf8')).forEach((v, i) => {
    const line = i + 2, ref = v('LoanRef');
    if (!ref) return bad(line, 'loan', '', 'needs a LoanRef');
    if (loans.has(ref)) return bad(line, 'loan', ref, 'LoanRef repeated');
    const b = branches.get(v('Branch').toUpperCase()), c = clients.get(norm(v('NationalId'))), p = products.get(v('Product').toLowerCase());
    const amount = number(v('Amount')), disbursed = date(v('DisbursedOn')), firstDue = date(v('FirstDueOn'));
    const rate = v('InterestRate') === '' ? null : number(v('InterestRate')), inst = v('Instalments') === '' ? null : number(v('Instalments'));
    const rateF = v('RateFrequency') ? RATEF[norm(v('RateFrequency'))] : null, method = v('Method') ? METHOD[norm(v('Method'))] : null, freq = v('Frequency') ? FREQ[norm(v('Frequency'))] : null;
    const officer = v('OfficerEmail') ? users.get(v('OfficerEmail').toLowerCase()) : null;
    const why = !b ? `unknown branch "${v('Branch')}"` : !c ? `no client with national ID "${v('NationalId')}"` : c.status !== 'APPROVED' ? `client ${c.fullName} is ${c.status.toLowerCase()}: approve first`
      : c.branchId !== b.id ? `client ${c.fullName} belongs to another branch` : !p ? `unknown product "${v('Product')}"` : (v('Currency') || p.currencyCode) !== p.currencyCode ? `product is in ${p.currencyCode}, the loan says ${v('Currency')}`
      : amount === null || amount <= 0 ? 'Amount is not a positive number' : !disbursed ? 'DisbursedOn is not a date (write 2025-03-14)' : disbursed > today ? 'DisbursedOn is in the future' : !firstDue ? 'FirstDueOn is not a date'
      : firstDue <= disbursed ? 'FirstDueOn must be after DisbursedOn' : v('InterestRate') !== '' && rate === null ? 'InterestRate is not a number' : v('Instalments') !== '' && (inst === null || inst < 1 || !Number.isInteger(inst)) ? 'Instalments must be a whole number'
      : v('RateFrequency') && !rateF ? `RateFrequency "${v('RateFrequency')}" not understood (per month, per annum, per week, per day)` : v('Method') && !method ? `Method "${v('Method')}" not understood (flat or reducing)`
      : v('Frequency') && !freq ? `Frequency "${v('Frequency')}" not understood (daily, weekly, fortnightly, monthly)` : v('OfficerEmail') && !officer ? `no user with email ${v('OfficerEmail')}` : null;
    if (why) return bad(line, 'loan', ref, why);
    loans.set(ref, { ref, line, branch: b, client: c, product: p, amount, disbursed, firstDue, purpose: v('Purpose') || 'Migrated loan', officer,
      terms: { feeType: p.feeType, feeValue: p.feeValue, interestRate: rate ?? p.interestRate, rateFrequency: rateF ?? p.rateFrequency, method: method ?? p.method, repaymentFrequency: freq ?? p.repaymentFrequency,
        instalments: inst ?? p.instalments, penaltyType: p.penaltyType, penaltyRate: p.penaltyRate, penaltyBase: p.penaltyBase, penaltyFrequency: p.penaltyFrequency, graceDays: p.graceDays }, payments: [] });
  });
  if (payFile) records(readFileSync(payFile, 'utf8')).forEach((v, i) => {
    const line = i + 2, ref = v('LoanRef'), l = loans.get(ref), paid = date(v('PaidOn')), amount = number(v('Amount'));
    const why = !l ? 'LoanRef is not in the loans file (or that loan has a problem)' : !paid ? 'PaidOn is not a date (write 2025-03-14)' : paid > today ? 'PaidOn is in the future' : paid < l.disbursed ? 'PaidOn is before the loan was paid out'
      : amount === null || amount <= 0 ? 'Amount is not a positive number' : null;
    if (why) return bad(line, 'repayment', ref, why);
    l.payments.push({ line, date: paid, amount, reference: v('Reference') || `MIG ${ref}` });
  });
  const clearingNote = money ? '' : ` (create it first with the "clearing" command, or name another with --clearing)`;
  if (!money) bad(0, 'setup', '', `no cash or bank account called "${opt('clearing', 'Migration clearing')}"${clearingNote}`);
  const reportFile = opt('report', 'loader-report.csv');
  const writeReport = () => writeFileSync(reportFile, csvOf([['Line', 'Kind', 'LoanRef', 'Problem'], ...problems.map(p => [p.line, p.kind, p.ref, p.msg])]));
  if (problems.length) {
    console.log(`  ${problems.length} problems in the files:`); problems.slice(0, 40).forEach(p => console.log(`    ${p.kind} line ${p.line}${p.ref ? ' ' + p.ref : ''}: ${p.msg}`));
    if (problems.length > 40) console.log(`    ... and ${problems.length - 40} more, all in ${reportFile}`);
    writeReport();
    if (!argv.includes('--skip-bad') || !money) { console.log(`  Fix them and run again. Nothing was loaded. (--skip-bad loads the rest and leaves these out.)`); stop(); }
    console.log('  --skip-bad: loading everything else');
  }
  const totalPay = [...loans.values()].reduce((s, l) => s + l.payments.length, 0);
  console.log(`  ${loans.size} loans and ${totalPay} repayments to load${[...loans.keys()].filter(r => migrated.has(r)).length ? `; ${[...loans.keys()].filter(r => migrated.has(r)).length} loans are already in and will be continued, not repeated` : ''}`);
  if (DRY) { console.log('  The files are clean. Nothing was loaded (dry run).'); }
  else {
    // the order the work is done in: by date, so interest, penalties and arrears come out as they did
    const events = []; let seq = 0;
    const add = (d, order, type, data) => events.push({ date: d, order, type, seq: seq++, ...data });
    for (const l of loans.values()) { add(l.disbursed, 1, 'disburse', { l }); l.payments.forEach(p => add(p.date, 2, 'pay', { l, p })); }
    if (argv.includes('--accrue')) {
      const first = [...loans.values()].reduce((m, l) => l.disbursed < m ? l.disbursed : m, today);
      for (let [y, m] = first.split('-').map(Number); ; ) { const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); if (`${y}-${String(m).padStart(2, '0')}-01` > today) break; add(end > today ? today : end, 9, 'accrue', {}); if (++m > 12) { m = 1; y++; } }
    }
    events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order || a.seq - b.seq);
    const stats = { created: 0, continued: 0, repaid: 0, skippedRepayments: 0, refusedRepayments: 0, failedLoans: 0, accruals: 0, disbursed: 0, collected: 0 };
    const failedRefs = new Set(); let n = 0;
    for (const e of events) {
      if (++n % 250 === 0) console.log(`  ${n} of ${events.length} (${e.date})`);
      if (e.type === 'accrue') { const r = await call('POST', '/api/lending/interest-accrual', { date: e.date }); if (r.status < 300) stats.accruals++; continue; }
      const l = e.l;
      if (e.type === 'disburse') {
        const bId = l.branch.id; let app = migrated.get(l.ref), id = app?.id, status = app?.status;
        if (!id) {
          const r = await call('POST', '/api/lending/applications', { clientId: l.client.id, productId: l.product.id, amount: l.amount, currencyCode: l.product.currencyCode, purpose: l.purpose, notes: `Migrated: ${l.ref}`, firstDueDate: l.firstDue, terms: l.terms }, bId);
          if (r.status >= 300) { bad(l.line, 'loan', l.ref, `not created: ${detail(r)}`); failedRefs.add(l.ref); stats.failedLoans++; continue; }
          id = r.body.id; status = 'PENDING'; stats.created++;
        } else stats.continued++;
        l.id = id;
        if (['PENDING', 'SUBMITTED', 'REFERRED', 'APPROVED'].includes(status)) {
          if (status !== 'APPROVED') {
            let a = await call('POST', `/api/lending/applications/${id}/approve`, {}, bId);
            if (a.status >= 300 && /Refer it to head office/.test(JSON.stringify(a.body))) { await call('POST', `/api/lending/applications/${id}/refer`, { note: 'Above the branch limit: moved from the old system' }, bId); a = await call('POST', `/api/lending/applications/${id}/head-office/approve`, { note: 'Moved from the old system' }); }
            if (a.status >= 300 && !/already/i.test(JSON.stringify(a.body))) { bad(l.line, 'loan', l.ref, `not approved: ${detail(a)}`); failedRefs.add(l.ref); stats.failedLoans++; continue; }
          }
          const d = await call('POST', `/api/lending/applications/${id}/disburse`, { accountId: money.id, date: l.disbursed }, bId);
          if (d.status >= 300) { bad(l.line, 'loan', l.ref, `not paid out: ${detail(d)}`); failedRefs.add(l.ref); stats.failedLoans++; continue; }
          if (l.officer) await call('PUT', `/api/lending/applications/${id}/officer`, { officerId: l.officer }, bId);
        }
        stats.disbursed += l.amount; continue;
      }
      if (failedRefs.has(l.ref) || !l.id) { stats.refusedRepayments++; continue; }
      if (!l.done) { // what is already recorded on a loan that was started on an earlier run, so nothing is entered twice
        l.done = new Map();
        if (migrated.has(l.ref)) for (const r of list((await call('GET', `/api/lending/applications/${l.id}`, null, l.branch.id)).body?.repayments).filter(r => r.status === 'POSTED')) { const k = `${r.date}|${Number(r.amount).toFixed(2)}`; l.done.set(k, (l.done.get(k) ?? 0) + 1); }
      }
      const key = `${e.p.date}|${e.p.amount.toFixed(2)}`;
      if ((l.done.get(key) ?? 0) > 0) { l.done.set(key, l.done.get(key) - 1); stats.skippedRepayments++; continue; }
      const r = await call('POST', `/api/lending/applications/${l.id}/repayments`, { accountId: money.id, date: e.p.date, amount: e.p.amount, reference: e.p.reference }, l.branch.id);
      if (r.status < 300) { stats.repaid++; stats.collected += e.p.amount; } else { bad(e.p.line, 'repayment', l.ref, `${e.p.date} ${e.p.amount}: ${detail(r)}`); stats.refusedRepayments++; }
    }
    console.log(`\n  Loans: ${stats.created} created, ${stats.continued} continued from an earlier run, ${stats.failedLoans} failed. Total paid out ${stats.disbursed.toFixed(2)}.`);
    console.log(`  Repayments: ${stats.repaid} recorded (${stats.collected.toFixed(2)}), ${stats.skippedRepayments} were already there, ${stats.refusedRepayments} refused.${argv.includes('--accrue') ? ` Interest accrual runs: ${stats.accruals}.` : ''}`);
    if (problems.length) { writeReport(); console.log(`  The problems are listed in ${reportFile}. Fix the files and run the same command again: what is already loaded is not repeated.`); }
    console.log('  Next: compare Portfolio and Arrears, and Portfolio Risk, with the old register branch by branch. The "Migration clearing" account now holds the net cash effect of these loans; clear it with the opening journal.');
  }
}

if (!['roles', 'branches', 'users', 'clients', 'approve-clients', 'clearing', 'loans'].includes(command)) { console.error(`Unknown command "${command}". Run with no arguments to see the list.`); stop(); }

} catch (e) { if (!(e instanceof Stop)) { console.error(e.message ?? e); process.exitCode = 1; } }
