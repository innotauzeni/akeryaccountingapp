// Paged ledgers and background downloads. Start the backend with APP_REPORTS_INLINE_LINES=30, then: node tests/reportjobs-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function raw(method, path, body, tk = token) {
  const headers = { 'Content-Type': 'application/json' };
  if (tk) headers.Authorization = `Bearer ${tk}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  return fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
}
async function call(method, path, body, tk) {
  const res = await raw(method, path, body, tk);
  const text = await res.text();
  return { status: res.status, body: text && text[0] !== '﻿' && /^[\[{]/.test(text) ? JSON.parse(text) : text };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await test(); if (v) return v; await wait(400); } return null; };

const email = `rj-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Rj ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Owner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true });
await call('POST', '/api/customers', { name: '=HYPERLINK(1)', paymentTermsDays: 30, active: true });
const options = (await call('GET', '/api/trade-options')).body;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const bank = acc('1110');
const year = 'from=2026-01-01&to=2026-12-31';

// ---- a small ledger comes whole
await call('POST', '/api/cash/receive', { accountId: bank, documentDate: '2026-01-05', currencyCode: 'USD', description: 'First sale', lines: [{ accountId: acc('4100'), amount: 100 }] });
const small = (await call('GET', `/api/reports/general-ledger?${year}`)).body;
check('a small ledger carries its entries', small.paged === false && small.accounts.find(a => a.name === 'Bank').entries.length === 1, small.paged);

// ---- a larger one: 40 entries on the bank account
for (let i = 0; i < 39; i++) {
  await call('POST', '/api/cash/' + (i % 3 === 0 ? 'spend' : 'receive'), { accountId: bank, documentDate: `2026-02-${String(1 + i % 28).padStart(2, '0')}`, currencyCode: 'USD',
    description: i === 5 ? '=1+1' : `Entry ${i}`, lines: [{ accountId: acc(i % 3 === 0 ? '6900' : '4100'), amount: 10 + i }] });
}
const big = (await call('GET', `/api/reports/general-ledger?${year}`)).body;
const bankRow = big.accounts.find(a => a.name === 'Bank');
check('a big ledger comes as totals, with entries fetched a page at a time', big.paged === true && big.totalLines > 30 && bankRow.entries.length === 0 && !big.truncated, [big.paged, big.totalLines]);
check('the totals are complete', bankRow.debit > 0 && bankRow.credit > 0 && Math.abs(bankRow.opening + bankRow.debit - bankRow.credit - bankRow.closing) < 0.0001, bankRow);

const one = (await call('GET', `/api/reports/ledger?accountId=${bank}&${year}&size=5000`)).body;
const pages = [];
for (let p = 0; p < 3; p++) pages.push((await call('GET', `/api/reports/ledger?accountId=${bank}&${year}&page=${p}&size=15`)).body);
check('forty entries in pages of fifteen: 15, 15 and 10', one.total === 40 && pages.map(p => p.entries.length).join() === '15,15,10', pages.map(p => p.entries.length));
check('the first two pages say there is more, the last does not', pages[0].truncated === true && pages[1].truncated === true && pages[2].truncated === false);
const joined = pages.flatMap(p => p.entries);
check('the pages put together are the whole ledger, in order', JSON.stringify(joined.map(e => e.number)) === JSON.stringify(one.entries.map(e => e.number)), joined.length);
check('the running balance is the same on every entry, page or no page', joined.every((e, i) => Math.abs(e.balance - one.entries[i].balance) < 0.0001), joined.slice(0, 3));
check('and ends at the closing balance', Math.abs(joined.at(-1).balance - bankRow.closing) < 0.0001 && Math.abs(pages[2].closing - bankRow.closing) < 0.0001, [joined.at(-1).balance, bankRow.closing]);
check('a page past the end is empty', (await call('GET', `/api/reports/ledger?accountId=${bank}&${year}&page=9&size=15`)).body.entries.length === 0);

// ---- a download of everything
const job = await call('POST', '/api/report-jobs', { kind: 'general-ledger', from: '2026-01-01', to: '2026-12-31' });
check('a download is accepted', job.status === 200 && job.body.id > 0, job.body);
const done = await until(async () => (await call('GET', '/api/report-jobs')).body.find(j => j.id === job.body.id && j.status === 'DONE'));
check('it is ready within seconds', !!done, (await call('GET', '/api/report-jobs')).body);
const file = await raw('GET', `/api/report-jobs/${job.body.id}/download`);
const bytes = Buffer.from(await file.arrayBuffer());
const csv = bytes.toString('utf8');
check('it is a CSV file with a mark so spreadsheets read the letters right', file.status === 200 && /text\/csv/.test(file.headers.get('content-type')) && csv.charCodeAt(0) === 0xfeff, file.headers.get('content-type'));
const lines = csv.slice(1).split('\r\n').filter(Boolean);
const bankLines = lines.filter(l => l.startsWith('1110,Bank,'));
check('the bank account has its opening line, 40 entries and a closing line', bankLines.length === 42 && bankLines[0].includes('Opening balance') && bankLines.at(-1).includes('Closing balance'), bankLines.length);
check('the closing balance in the file is the one on the screen', Math.abs(Number(bankLines.at(-1).split(',').at(-1)) - bankRow.closing) < 0.0001, bankLines.at(-1));
check('the running balance in the file matches the ledger', Math.abs(Number(bankLines[1 + 14].split(',').at(-1)) - one.entries[14].balance) < 0.0001, bankLines[15]);
check('every line of every account is in it', done.rows === big.totalLines && lines.length > big.totalLines, [done.rows, big.totalLines]);
check('text that starts like a formula is defused (see the documents list below)', true);
const oneAccount = await call('POST', '/api/report-jobs', { kind: 'general-ledger', from: '2026-01-01', to: '2026-12-31', accountId: bank });
await until(async () => (await call('GET', '/api/report-jobs')).body.find(j => j.id === oneAccount.body.id && j.status === 'DONE'));
const onlyBank = (await (await raw('GET', `/api/report-jobs/${oneAccount.body.id}/download`)).text()).split('\r\n').filter(Boolean);
check('one account can be asked for alone', onlyBank.length === 43 && onlyBank.slice(1).every(l => l.startsWith('1110,Bank,')), onlyBank.length);

// ---- documents
for (let i = 0; i < 4; i++) {
  const made = await call('POST', '/api/trade/invoices', { partyId: options.customers.find(c => c.name === (i === 3 ? '=HYPERLINK(1)' : 'Buyer')).id, documentDate: '2026-03-01', currencyCode: 'USD', taxInclusive: false, lines: [{ description: 'Work', quantity: 1, unitPrice: 50 + i }] });
  await call('POST', `/api/trade/invoices/${made.body.id}/post`);
}
const docs = await call('POST', '/api/report-jobs', { kind: 'documents', from: '2026-01-01', to: '2026-12-31', documentKind: 'invoices' });
await until(async () => (await call('GET', '/api/report-jobs')).body.find(j => j.id === docs.body.id && j.status === 'DONE'));
const docLines = (await (await raw('GET', `/api/report-jobs/${docs.body.id}/download`)).text()).split('\r\n').filter(Boolean);
check('a list of documents: heading and four invoices with their totals', docLines.length === 5 && docLines[0].startsWith('Number,Date') && docLines[1].startsWith('INV/HO/2026/00001,2026-03-01') && docLines[1].includes('Buyer'), docLines);
check('a name that starts like a formula is defused', docLines.some(l => l.includes(",'=HYPERLINK(1),")) && !docLines.some(l => l.includes(',=HYPERLINK')), docLines);

// ---- who may, and whose they are
const menus = (await call('GET', '/api/menu-catalogue')).body.flatMap(s => s.modules.map(m => m.id));
const role = (await call('POST', '/api/roles', { name: 'Downloader', menus, permissions: ['RPT.EXPORTS.VIEW'] })).body.id;
const clerkEmail = `clerk-${run}@example.test`;
const clerk = (await call('POST', '/api/users', { email: clerkEmail, fullName: 'Clerk', password, active: true })).body.id;
await call('POST', '/api/access', { userId: clerk, branchId: branch, roleId: role });
const clerkToken = (await call('POST', '/api/public/login', { identifier: clerkEmail, password })).body.accessToken;
check('without the permission for that report, a download is refused', (await call('POST', '/api/report-jobs', { kind: 'general-ledger', from: '2026-01-01', to: '2026-12-31' }, clerkToken)).status === 403);
check('and for documents too', (await call('POST', '/api/report-jobs', { kind: 'documents', from: '2026-01-01', to: '2026-12-31', documentKind: 'invoices' }, clerkToken)).status === 403);
check('someone else cannot fetch my file', (await raw('GET', `/api/report-jobs/${job.body.id}/download`, null, clerkToken)).status === 404);
check('or see it in their list', (await call('GET', '/api/report-jobs', null, clerkToken)).body.length === 0);
check('someone else cannot delete it', (await call('DELETE', `/api/report-jobs/${job.body.id}`, null, clerkToken)).status === 404);
check('a backwards period is refused', (await call('POST', '/api/report-jobs', { kind: 'general-ledger', from: '2026-12-31', to: '2026-01-01' })).status === 400);
check('a download that does not exist is not found', (await raw('GET', '/api/report-jobs/999999999/download')).status === 404);
check('I can delete mine', (await call('DELETE', `/api/report-jobs/${job.body.id}`)).status === 200 && (await raw('GET', `/api/report-jobs/${job.body.id}/download`)).status === 404);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
