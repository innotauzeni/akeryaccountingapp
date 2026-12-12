// The onboarding tool: branches, users, clients, and the loan and repayment loader. node tests/onboarding-smoke.mjs
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, p, body, branch) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; if (branch) headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + p, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const tool = fileURLToPath(new URL('../tools/onboarding/bulk.mjs', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'onb-'));
const email = `onb-${run}@example.test`;
const bulk = (...args) => { const r = spawnSync(process.execPath, [tool, ...args, '--api', BASE, '--email', email, '--password', password], { encoding: 'utf8' }); return { code: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') }; };
const file = (name, text) => { const f = path.join(dir, name); writeFileSync(f, text); return f; };

await call('POST', '/api/public/signup', { organisationName: `Onb ${run}`, companyName: 'Onboard Lender', baseCurrency: 'USD', fullName: 'Admin', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2025', startDate: '2025-01-01' }); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });

// ---- set-up from files
let r = bulk('roles');
check('the standard roles are created', r.code === 0 && /Loan officer: created/.test(r.out) && /System administrator: created/.test(r.out), r.out);
r = bulk('roles');
check('and left alone the second time', /Loan officer: already there/.test(r.out), r.out);
r = bulk('branches', file('branches.csv', 'Code,Name,Address,Phone,Email,HeadOffice,MaxLoan,MaxPortfolio\nHO,Harare Head Office,1 Main St,,,yes,5000,\nBYO,Bulawayo,2 Fife St,,,no,3000,90000\n'));
check('branches load and the head office is renamed, not duplicated', r.code === 0 && /now called Harare Head Office/.test(r.out) && /2 created/.test(r.out), r.out);
check('there are two branches, not three', (await call('GET', '/api/branches?size=50')).body.items.length === 2);
r = bulk('users', file('users.csv', 'Email,FullName,Role,Branches\nlo.' + run + '@example.test,Loan Person,Loan officer,BYO\nbad.' + run + '@example.test,Nobody,Wizard,HO\n'), '--out', path.join(dir, 'cred.csv'));
check('a user with a real role is created, one with a wrong role is reported', /1 created, 1 problems/.test(r.out) && /unknown role "Wizard"/.test(r.out), r.out);
check('its first password is in the file for handing out', /Loan Person/.test(readFileSync(path.join(dir, 'cred.csv'), 'utf8')));

const person = (i, name) => `${name},63-90000${i} A 42,1985-04-1${i},077100000${i},,${i} Main St,Harare,Zimbabwe,Trader,${300 + i * 50},Kin ${i}`;
const people = ['Alice Moyo', 'Brian Ncube', 'Chipo Dube', 'Dumi Sibanda', 'Elias Zhou'];
const head = 'FullName,NationalId,DateOfBirth,Phone,Email,Address,City,Country,Employer,MonthlyIncome,NextOfKin\n';
r = bulk('clients', file('clients.csv', head + people.map((n, i) => person(i + 1, n)).join('\n') + '\n'), '--branch', 'HO');
check('clients load', r.code === 0 && /5 clients loaded as pending/.test(r.out), r.out);
r = bulk('approve-clients', '--branch', 'HO');
check('and are approved in bulk', /5 approved/.test(r.out), r.out);

// ---- the account, and a real bank that must not move
r = bulk('clearing');
check('the migration clearing account is created', /created the cash account/.test(r.out), r.out);
check('and it is not created twice', /already there/.test(bulk('clearing').out));
await call('POST', '/api/bank-accounts', { accountType: 'BANK', bankName: 'Real Bank', accountName: 'Real Bank', accountNumber: '111', currencyCode: 'USD', showOnInvoices: false });
await call('POST', '/api/lending/products', { name: 'Migration loan', currencyCode: 'USD', minAmount: 1, maxAmount: 1000000, feeType: 'PERCENT', feeValue: 0, interestRate: 5, rateFrequency: 'PER_MONTH', method: 'REDUCING',
  repaymentFrequency: 'MONTHLY', instalments: 4, penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0, active: true });

// ---- the loans, with problems in the file first
const lhead = 'LoanRef,Branch,NationalId,Product,Amount,Currency,DisbursedOn,FirstDueOn,InterestRate,RateFrequency,Method,Instalments,Frequency,OfficerEmail,Purpose\n';
const good = [
  'M-001,HO,63-900001 A 42,Migration loan,1000,USD,2026-01-10,2026-02-10,5,per month,reducing,4,monthly,,Stock',
  'M-002,HO,63-900002 A 42,Migration loan,2000,USD,2026-02-05,2026-03-05,,,,,,,',
  'M-003,HO,63-900003 A 42,Migration loan,500,USD,2026-03-01,2026-04-01,6,per month,flat,3,monthly,,Fees',
  'M-004,HO,63-900004 A 42,Migration loan,1500,USD,2026-03-15,2026-04-15,,,,,,,',
  'M-005,HO,63-900005 A 42,Migration loan,800,USD,2026-04-02,2026-05-02,,,,,,,'];
const badRows = ['M-006,HO,63-999999 A 42,Migration loan,300,USD,2026-04-10,2026-05-10,,,,,,,', 'M-007,XXX,63-900001 A 42,Migration loan,300,USD,2026-04-10,2026-05-10,,,,,,,',
  'M-008,HO,63-900001 A 42,Nothing,300,USD,2026-04-10,2026-05-10,,,,,,,', 'M-009,HO,63-900001 A 42,Migration loan,300,USD,2099-01-01,2099-02-01,,,,,,,', 'M-010,HO,63-900001 A 42,Migration loan,300,USD,2026-04-10,2026-04-01,,,,,,,'];
const pay = [['M-001', '2026-02-10', 300], ['M-001', '2026-03-10', 300], ['M-002', '2026-03-05', 700], ['M-003', '2026-04-01', 100], ['M-003', '2026-05-01', 100], ['M-004', '2026-04-15', 400], ['M-005', '2026-05-02', 250]];
const pays = rows => 'LoanRef,PaidOn,Amount,Reference\n' + rows.map(p => p.join(',')).join('\n') + '\n';
const loansBad = file('loans-bad.csv', lhead + [...good, ...badRows].join('\n') + '\n');
const payFile = file('repayments.csv', pays([...pay, ['M-001', '2025-12-01', 50], ['M-404', '2026-03-01', 50], ['M-002', '2026-03-06', -5]]));
r = bulk('loans', loansBad, payFile, '--dry-run', '--report', path.join(dir, 'report.csv'));
check('a file with five bad loans and three bad repayments is refused whole', r.code !== 0 && /Nothing was loaded/.test(r.out), r.out);
for (const why of ['no client with national ID "63-999999 A 42"', 'unknown branch "XXX"', 'unknown product "Nothing"', 'DisbursedOn is in the future', 'FirstDueOn must be after DisbursedOn', 'PaidOn is before the loan was paid out', 'not in the loans file', 'Amount is not a positive number']) {
  check(`it says why: ${why}`, r.out.includes(why), r.out.slice(0, 1500));
}
check('and the problems are written to a file', /M-006/.test(readFileSync(path.join(dir, 'report.csv'), 'utf8')));
check('nothing was created by the dry run', (await call('GET', '/api/lending/applications?size=50')).body.total === 0);

// ---- the real load, with interest accrued month by month
const loansOk = file('loans.csv', lhead + good.join('\n') + '\n'), payOk = file('repayments-ok.csv', pays([...pay, ['M-002', '2026-03-20', 999999]]));
r = bulk('loans', loansOk, payOk, '--accrue', '--report', path.join(dir, 'report2.csv'));
check('the five loans are created and the repayments recorded', r.code === 0 && /5 created/.test(r.out) && /7 recorded/.test(r.out), r.out);
check('a repayment of more than is owed is refused and reported, not forced', /1 refused/.test(r.out) && /999999/.test(readFileSync(path.join(dir, 'report2.csv'), 'utf8')), r.out);
const apps = (await call('GET', '/api/lending/applications?size=50')).body.items;
check('every loan is running and carries its old reference', apps.length === 5 && apps.every(a => a.status === 'DISBURSED' && /^Migrated: M-00\d$/.test(a.notes)), apps.map(a => [a.status, a.notes]));
const m3 = apps.find(a => a.notes === 'Migrated: M-003');
check('the terms in the file win over the product: M-003 is 6% a month flat for 3 instalments', m3.interestRate === 6 && m3.method === 'FLAT' && m3.instalments === 3, m3);
const m2 = apps.find(a => a.notes === 'Migrated: M-002');
check('and blanks take the product\'s terms: M-002 is 5% reducing for 4', m2.interestRate === 5 && m2.method === 'REDUCING' && m2.instalments === 4, m2);
const view1 = (await call('GET', `/api/lending/applications/${apps.find(a => a.notes === 'Migrated: M-001').id}`)).body;
check('M-001 shows both its repayments, on their own dates', view1.repayments.filter(x => x.status === 'POSTED').map(x => x.date).sort().join() === '2026-02-10,2026-03-10', view1.repayments);
const banks = (await call('GET', '/api/bank-accounts?size=50')).body.items;
const real = banks.find(b => b.bankName === 'Real Bank'), clearing = banks.find(b => b.bankName === 'Migration clearing');
check('the real bank was not touched', real.baseBalance === 0 && real.balance === 0, real);
check('the clearing account carries the net effect: paid out 5800, collected 2150', Math.abs(clearing.baseBalance - (2150 - 5800)) < 0.01, clearing);
const accr = (await call('GET', '/api/lending/interest-receivable')).body;
check('the month-end interest runs were made as the history was replayed', accr.runs.length >= 8, accr.runs.length);

// ---- run it again: nothing is entered twice, and a new row is added
r = bulk('loans', loansOk, payOk, '--report', path.join(dir, 'report3.csv'));
check('running it again creates nothing and repeats no repayment', r.code === 0 && /0 created, 5 continued/.test(r.out) && /0 recorded/.test(r.out) && /7 were already there/.test(r.out), r.out);
const more = file('loans2.csv', lhead + [...good, 'M-011,HO,63-900001 A 42,Migration loan,600,USD,2026-05-10,2026-06-10,,,,,,,'].join('\n') + '\n');
const morePay = file('repayments2.csv', pays([...pay, ['M-011', '2026-06-10', 200], ['M-001', '2026-04-10', 150]]));
r = bulk('loans', more, morePay, '--report', path.join(dir, 'report4.csv'));
check('a later file with one more loan and two more repayments adds only those', /1 created, 5 continued/.test(r.out) && /2 recorded/.test(r.out) && /7 were already there/.test(r.out), r.out);
check('six loans now, none doubled', (await call('GET', '/api/lending/applications?size=50')).body.total === 6);
check('and the clearing account moved only by those', Math.abs((await call('GET', '/api/bank-accounts?size=50')).body.items.find(b => b.bankName === 'Migration clearing').baseBalance - (2150 + 350 - 5800 - 600)) < 0.01);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
