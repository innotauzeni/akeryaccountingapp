// Bank statement files, matching and reconciliation: node tests/statement-smoke.mjs
import { execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}

// The readers run in the browser, so compile them here to test them.
const frontend = fileURLToPath(new URL('../frontend', import.meta.url));
const out = join(mkdtempSync(join(tmpdir(), 'stmt-')), 'parser.mjs');
execSync(`npx esbuild src/app/features/banking/statement-parser.ts --format=esm --outfile="${out}"`, { cwd: frontend, stdio: 'ignore' });
const p = await import(pathToFileURL(out).href);

check('day-first and other dates', p.parseDate('05/03/2026') === '2026-03-05' && p.parseDate('5-Mar-26') === '2026-03-05' && p.parseDate('03/25/2026', true) === '2026-03-25' && p.parseDate('31/02/2026') === null);
check('amount styles', p.parseAmount('1,234.50') === 1234.5 && p.parseAmount('1.234,50') === 1234.5 && p.parseAmount('(50.00)') === -50 && p.parseAmount('50.00 DR') === -50 && p.parseAmount('abc') === null);
const csv = p.mapCsv(p.readCsv('CBZ Bank statement\nAccount;0123\nTransaction Date;Narrative;Ref;Debit;Credit;Balance\n01/03/2026;"Sale; cash";A1;;300,00;300,00\n02/03/2026;Bank charges;;5,00;;295,00\n;Closing balance;;;;295,00\n'));
check('CSV with preamble, semicolons and two money columns', csv.lines.length === 2 && csv.skipped === 1 && csv.lines[0].amount === 300 && csv.lines[0].description === 'Sale; cash' && csv.lines[1].amount === -5, csv);
const ofx = p.parseOfx('<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260302120000<TRNAMT>-5.00<FITID>X9<NAME>Charges &amp; fees\n</STMTTRN></BANKTRANLIST>');
check('OFX', ofx.length === 1 && ofx[0].date === '2026-03-02' && ofx[0].amount === -5 && ofx[0].reference === 'X9' && ofx[0].description === 'Charges & fees', ofx);
const qif = p.parseQif('!Type:Bank\nD01/03/2026\nT300.00\nPCustomer\nNA1\n^\nD02/03/2026\nT-5.00\nPCharges\n^\n');
check('QIF', qif.length === 2 && qif[0].amount === 300 && qif[1].date === '2026-03-02', qif);
const mt = p.parseMt940(':20:X\n:61:2603010301CR300,00NTRFA1//B\n:86:Cash sale\n:61:260302D5,00NCHGNONREF\n:86:Charges\n');
check('MT940', mt.length === 2 && mt[0].amount === 300 && mt[0].reference === 'A1' && mt[1].amount === -5 && mt[1].description === 'Charges', mt);

async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `stmt-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Stmt ${run}`, companyName: 'Stmt Co', baseCurrency: 'USD', fullName: 'Teller', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/bank-accounts', { accountType: 'BANK', bankName: 'CBZ', accountName: 'Stmt Co', accountNumber: '1', currencyCode: 'USD' });
const options = (await call('GET', '/api/trade-options')).body;
const bank = options.moneyAccounts[0].id;
const account = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;
const receive = (amount, documentDate, reference) => call('POST', '/api/cash/receive', { accountId: bank, documentDate, currencyCode: 'USD', reference, description: 'Sale', lines: [{ accountId: account('4100'), amount }] });
await receive(300, '2026-03-01', 'INV-A1');
await receive(40, '2026-03-02');
await receive(60, '2026-03-02');
await receive(75, '2026-03-03');
await receive(75, '2026-03-03');

const line = (date, description, amount, reference = '') => ({ date, description, amount, reference });
const lines = [line('2026-03-02', 'Transfer INV-A1', 300), line('2026-03-03', 'Cash deposit', 100), line('2026-03-04', 'Deposit', 75),
  line('2026-03-05', 'Bank charge 001', -5), line('2026-03-05', 'Bank charge 001', -5)];
const load = () => call('POST', '/api/bank-statements', { accountId: bank, lines });
let r = await load();
check('imported, identical charges both kept, sure match made', r.body.added === 5 && r.body.matched === 1, r.body);
r = await load();
check('loading again adds nothing', r.body.added === 0 && r.body.duplicates === 5, r.body);
const sheet = async () => (await call('GET', `/api/bank-statements?accountId=${bank}`)).body;
let s = await sheet();
const find = (amount, status = 'OPEN') => s.lines.find(l => l.amount === amount && l.status === status);
check('two equal candidates are suggested, not guessed', find(75).suggestions.length === 2, find(75));
const entry = amount => s.unmatched.find(e => e.amount === amount).id;
check('wrong total refused', (await call('POST', `/api/bank-statements/${find(100).id}/match`, { journalLineIds: [entry(40)] })).status === 400);
check('one deposit matched to two receipts', (await call('POST', `/api/bank-statements/${find(100).id}/match`, { journalLineIds: [entry(40), entry(60)] })).status === 200);

const charge = find(-5);
const expense = (options.accounts.find(a => /bank charge/i.test(a.name)) ?? options.accounts.find(a => a.name.startsWith('6'))).id;
const spent = await call('POST', '/api/cash/spend', { accountId: bank, documentDate: '2026-03-05', currencyCode: 'USD', description: charge.description, lines: [{ accountId: expense, amount: 5 }] });
check('charge recorded as money spent', spent?.status === 200, spent?.body);
check('and matched to its line', (await call('POST', `/api/bank-statements/${charge.id}/match`, { cashDocumentId: spent?.body.id })).status === 200);
s = await sheet();
check('the next charge remembers the account', find(-5).suggestedAccountId > 0, find(-5));

const worksheet = (await call('GET', `/api/reconciliations?accountId=${bank}&to=2026-03-31`)).body;
const ticked = worksheet.open.filter(l => l.onStatement);
check('reconciliation knows what the statement confirms', ticked.length === 4, worksheet.open);
check('reconciliation completes with them', (await call('POST', '/api/reconciliations', { accountId: bank, statementDate: '2026-03-31', statementBalance: 395, lineIds: ticked.map(l => l.id) })).status === 200);
check('reconciled lines cannot be unmatched', (await call('POST', `/api/bank-statements/${find(300, 'MATCHED').id}/unmatch`)).status === 400);
check('ignore and bring back', (await call('POST', `/api/bank-statements/${find(75).id}/ignore`)).status === 200);

const key = await call('POST', '/api/api-keys', { name: 'Bank feed', readOnly: false });
if (key.status === 200) {
  const user = token;
  token = key.body.key;
  r = await call('POST', '/api/bank-statements', { accountId: bank, lines: [line('2026-03-10', 'Pushed by the bank', 12)] });
  check('another system can push lines with a system key', r.status === 200 && r.body.added === 1, r.body);
  token = user;
} else check('system key made', false, key.body);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
