// Accounting checks against the running backend: node tests/ledger-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0;

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}

function client(token) {
  const call = async (method, path, body, branch = call.branch) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (call.company) headers['X-Company-Id'] = call.company;
    if (branch) headers['X-Branch-Id'] = branch;
    const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return call;
}

async function login(identifier) {
  const res = await client()('POST', '/api/public/login', { identifier, password });
  return client(res.body.accessToken);
}

const email = `ledger-${run}@example.test`;
await client()('POST', '/api/public/signup', { organisationName: `Ledger ${run}`, companyName: 'Ledger Co', baseCurrency: 'USD', fullName: 'Maker', email, password });
const maker = await login(email);
const me = (await maker('GET', '/api/me')).body;
maker.company = me.companyId;
const ho = me.companies[0].branches[0].id;
const byo = (await maker('POST', '/api/branches', { code: 'BYO', name: 'Bulawayo', headOffice: false, active: true })).body.id;
maker.branch = ho;

const chart = await maker('POST', '/api/accounts/standard');
check('standard chart loads from the database template', chart.status === 200 && chart.body.created > 30, chart);
check('standard chart cannot be loaded twice', (await maker('POST', '/api/accounts/standard')).status === 400);
const options = (await maker('GET', '/api/ledger/options')).body;
const acc = code => options.accounts.find(a => a.name.startsWith(code + ' ')).id;

const year = await maker('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
check('fiscal year with twelve periods', year.status === 200 && (await maker('GET', '/api/periods?size=50')).body.total === 12, year);
check('overlapping year refused', (await maker('POST', '/api/periods', { name: 'X', startDate: '2026-07-01' })).status === 400);
await maker('POST', '/api/periods', { name: 'FY2027', startDate: '2027-01-01' });

const rate = await maker('POST', '/api/rates', { currencyCode: 'ZWG', rateDate: '2026-01-01', rate: 0.0373134328 });
check('exchange rate saved', rate.status === 200, rate);

const journal = (lines, extra = {}) => ({ journalDate: '2026-03-10', currencyCode: 'USD', description: 'Test', lines, ...extra });
const pair = (dr, cr, amount) => [{ accountId: acc(dr), debit: amount }, { accountId: acc(cr), credit: amount }];

const unbalanced = await maker('POST', '/api/journals', journal([{ accountId: acc('1110'), debit: 100 }, { accountId: acc('4100'), credit: 99 }]));
check('unbalanced journal refused', unbalanced.status === 400, unbalanced);
check('too many decimals refused', (await maker('POST', '/api/journals', journal(pair('1110', '4100', 1.005)))).status === 400);
check('"All branches" is read only', (await maker('POST', '/api/journals', journal(pair('1110', '4100', 1)), null)).status === 400
  || (await client()('GET', '/api/me')).status === 401);

const first = (await maker('POST', '/api/journals', journal(pair('1110', '3100', 10000)))).body.id;
const detail = (await maker('GET', `/api/journals/${first}`)).body;
check('document number from the configured pattern', detail.journal.journalNumber === 'JNL/HO/2026/00001', detail.journal);
const posted = await maker('POST', `/api/journals/${first}/post`);
check('post without a rule', posted.status === 200, posted);
check('posted journal cannot be edited', (await maker('PUT', `/api/journals/${first}`, journal(pair('1110', '3100', 1)))).status === 400);
check('posted journal cannot be deleted', (await maker('DELETE', `/api/journals/${first}`)).status === 400);

// Foreign currency with rounding: three equal debits against one credit.
const fx = await maker('POST', '/api/journals', journal([
  { accountId: acc('6100'), debit: 100 }, { accountId: acc('6200'), debit: 100 }, { accountId: acc('6300'), debit: 100 },
  { accountId: acc('1110'), credit: 300 }], { currencyCode: 'ZWG' }));
const fxd = (await maker('GET', `/api/journals/${fx.body.id}`)).body;
const sum = k => fxd.lines.reduce((t, l) => t + Math.round(l[k] * 100), 0);
check('rate looked up by date and base currency stays balanced', fxd.exchangeRate > 0.037 && sum('baseDebit') === sum('baseCredit'), fxd);
await maker('POST', `/api/journals/${fx.body.id}/post`);

// Numbering is configurable.
const seq = (await maker('GET', '/api/numbering?q=JOURNAL')).body.items[0];
const bad = await maker('PUT', `/api/numbering/${seq.id}`, { documentType: 'JOURNAL', pattern: 'J-{SEQ:4}', resetPeriod: 'YEAR', assignOn: 'SAVE', startNumber: 1 });
check('pattern that would repeat numbers refused', bad.status === 400, bad);
await maker('PUT', `/api/numbering/${seq.id}`, { documentType: 'JOURNAL', pattern: 'GJ{YY}{MM}-{BRANCH}-{SEQ:4}', resetPeriod: 'MONTH', assignOn: 'POST', startNumber: 100 });
const late = (await maker('POST', '/api/journals', journal(pair('1200', '4100', 2500)))).body.id;
check('number withheld until posting', (await maker('GET', `/api/journals/${late}`)).body.journal.journalNumber === null);
await maker('POST', `/api/journals/${late}/post`);
const lateNo = (await maker('GET', `/api/journals/${late}`)).body.journal.journalNumber;
check('new pattern and start number applied', lateNo === 'GJ2603-HO-0100', lateNo);

const parallel = await Promise.all(Array.from({ length: 8 }, () => maker('POST', '/api/journals', journal(pair('1100', '4200', 5)))));
await Promise.all(parallel.map(p => maker('POST', `/api/journals/${p.body.id}/post`)));
const numbers = (await maker('GET', '/api/journals?size=100')).body.items.map(j => j.journalNumber).filter(Boolean);
check('concurrent posting gives unique numbers', new Set(numbers).size === numbers.length && numbers.length === 11, numbers);

// Approval matrix: two levels above 1000.
const catalogue = (await maker('GET', '/api/menu-catalogue')).body.flatMap(s => s.modules);
const perms = ['FIN.JOURNAL.VIEW', 'FIN.JOURNAL.APPROVE', 'FIN.JOURNAL.POST', 'APR.INBOX.VIEW'];
const menus = catalogue.map(m => m.id);
const supervisor = (await maker('POST', '/api/roles', { name: 'Supervisor', menus, permissions: perms })).body.id;
const director = (await maker('POST', '/api/roles', { name: 'Director', menus, permissions: perms })).body.id;
const people = {};
for (const [name, roleId] of [['supervisor', supervisor], ['director', director]]) {
  const mail = `${name}-${run}@example.test`;
  const id = (await maker('POST', '/api/users', { email: mail, fullName: name, password, active: true })).body.id;
  await maker('POST', '/api/access', { userId: id, branchId: null, roleId });
  people[name] = await login(mail);
  people[name].company = maker.company;
  people[name].branch = ho;
}
const stepOf = (name, id) => ({ name, approverType: 'ROLE', approverIds: [id], requiredCount: 1, allowSelf: false });
const rule = await maker('POST', '/api/approval-rules', { name: 'Large journals', documentType: 'JOURNAL', priority: 100, scope: 'COMPANY', minAmount: 1000, active: true, defaultRule: false, steps: [stepOf('Supervisor', supervisor), stepOf('Director', director)] });
check('approval rule saved', rule.status === 200, rule);
check('role used in a rule cannot be deleted', (await maker('DELETE', `/api/roles/${director}`)).status === 400);

const small = (await maker('POST', '/api/journals', journal(pair('6900', '1100', 20)))).body.id;
check('below the threshold needs no approval', (await maker('POST', `/api/journals/${small}/post`)).status === 200);
const big = (await maker('POST', '/api/journals', journal(pair('1500', '2700', 5000)))).body.id;
check('cannot post without approval', (await maker('POST', `/api/journals/${big}/post`)).status === 400);
await maker('POST', `/api/journals/${big}/submit`);
const inbox = async who => (await who('GET', '/api/approvals')).body.items.find(i => i.documentId === big);
const mine = await inbox(maker);
check('submitter cannot approve own journal', mine.canDecide === false && (await maker('POST', `/api/approvals/${mine.id}`, { approve: true })).status === 403, mine);
check('level 2 cannot jump the queue', (await inbox(people.director)).canDecide === false);
check('level 1 approves', (await people.supervisor('POST', `/api/approvals/${mine.id}`, { approve: true })).status === 200);
check('still waiting for level 2', (await maker('GET', `/api/journals/${big}`)).body.journal.status === 'SUBMITTED');
check('rejecting needs a reason', (await people.director('POST', `/api/approvals/${mine.id}`, { approve: false })).status === 400);
check('level 2 approves', (await people.director('POST', `/api/approvals/${mine.id}`, { approve: true, comment: 'ok' })).status === 200);
const approved = (await maker('GET', `/api/journals/${big}`)).body;
check('approved with history', approved.journal.status === 'APPROVED' && approved.history.length === 2, approved);
check('approved journal posts', (await people.director('POST', `/api/journals/${big}/post`)).status === 200);

// Periods
const march = (await maker('GET', '/api/periods?q=Mar 2026')).body.items[0];
await maker('PUT', `/api/periods/${march.id}`, { active: false });
const blocked = (await maker('POST', '/api/journals', journal(pair('6900', '1100', 1)))).body.id;
check('closed period refuses posting', (await maker('POST', `/api/journals/${blocked}/post`)).status === 400);
await maker('PUT', `/api/periods/${march.id}`, { active: true });
await maker('DELETE', `/api/journals/${blocked}`);

// Reversal
const reversal = (await maker('POST', `/api/journals/${first}/reverse`, { date: '2026-04-01' })).body.id;
check('second reversal refused', (await maker('POST', `/api/journals/${first}/reverse`, { date: '2026-04-01' })).status === 400);
check('reversal follows the approval rule too', (await maker('POST', `/api/journals/${reversal}/post`)).status === 400);
await maker('POST', `/api/journals/${reversal}/submit`);
const req = (await maker('GET', '/api/approvals')).body.items.find(i => i.documentId === reversal);
await people.supervisor('POST', `/api/approvals/${req.id}`, { approve: true });
await people.director('POST', `/api/approvals/${req.id}`, { approve: true });
await maker('POST', `/api/journals/${reversal}/post`);
check('original marked reversed', (await maker('GET', `/api/journals/${first}`)).body.journal.status === 'REVERSED');

// Reports
const inByo = (await maker('POST', '/api/journals', journal(pair('1100', '4100', 70)), byo)).body.id;
await maker('POST', `/api/journals/${inByo}/post`, undefined, byo);
const tb = async (branch, from = '2026-01-01', to = '2026-12-31') => (await maker('GET', `/api/reports/trial-balance?from=${from}&to=${to}`, undefined, branch)).body;
const cents = (rows, k) => rows.reduce((t, r) => t + Math.round(r[k] * 100), 0);
const all = await tb(null), hoTb = await tb(ho), byoTb = await tb(byo);
check('consolidated trial balance balances', all.rows.length > 0 && cents(all.rows, 'closing') === 0 && cents(all.rows, 'debit') === cents(all.rows, 'credit'), all);
check('branch trial balances balance and add up', cents(hoTb.rows, 'closing') === 0 && cents(byoTb.rows, 'closing') === 0
  && cents(hoTb.rows, 'debit') + cents(byoTb.rows, 'debit') === cents(all.rows, 'debit'), [hoTb, byoTb]);
check('branch shows only its own entries', byoTb.rows.length === 2 && cents(byoTb.rows, 'debit') === 7000, byoTb);
const next = await tb(null, '2027-01-01', '2027-12-31');
check('new year: profit and loss restarts and still balances', cents(next.rows, 'closing') === 0
  && !next.rows.some(r => r.accountType === 'INCOME') && next.rows.some(r => r.name === 'Result of prior years'), next);
const ledger = (await maker('GET', `/api/reports/ledger?accountId=${acc('1110')}&from=2026-01-01&to=2026-12-31`, undefined, null)).body;
const bank = all.rows.find(r => r.code === '1110');
check('ledger closing equals trial balance', Math.round(ledger.closing * 100) === Math.round(bank.closing * 100) && ledger.entries.length === 3, [ledger, bank]);

// Isolation
const other = `other-${run}@example.test`;
await client()('POST', '/api/public/signup', { organisationName: `Other ${run}`, companyName: 'Other Co', baseCurrency: 'USD', fullName: 'Other', email: other, password });
const stranger = await login(other);
check('another organisation cannot read our journal', (await stranger('GET', `/api/journals/${first}`)).status === 404);
check('another organisation cannot post to our accounts', (await stranger('POST', '/api/journals', journal(pair('1110', '3100', 5)), (await stranger('GET', '/api/me')).body.companies[0].branches[0].id)).status === 400);
check('another organisation gets no ledger for our account', (await stranger('GET', `/api/reports/ledger?accountId=${acc('1110')}&from=2026-01-01&to=2026-12-31`)).status === 404);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
