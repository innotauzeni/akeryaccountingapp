// Builds a demo microfinance company: branches, staff, loan products, 100 clients with their loans and repayments in date order,
// interest accruals, payroll, expenses, borrower groups and a provisioning run. The same data every time (fixed random seed).
//
//   node tools/demo/microfinance-seed.mjs --api http://localhost:8195 --company "Demo Microfinance Pvt Ltd" --email admin@demo-mfi.example
//
// Options: --password (random if left out, printed at the end), --start 2025-01-01, --clients 100
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Demo Microfinance Pvt Ltd');
const EMAIL = arg('email', 'admin@demo-mfi.example');
const START = arg('start', '2025-01-01');
const CLIENTS = Number(arg('clients', '100'));
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);
const DOMAIN = EMAIL.split('@')[1];
const TODAY = new Date().toISOString().slice(0, 10);

// ---- plumbing
let token, company, branches = {}, currentBranch = null, calls = 0, failures = [];
async function call(method, path, body, o = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; const b = o.branch === undefined ? currentBranch : o.branch; if (b) headers['X-Branch-Id'] = b; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text(); calls++;
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const must = async (what, p) => { const r = await p; if (r.status >= 300) { failures.push(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); } return r; };
const log = (...a) => console.log(...a);

// ---- a fixed random sequence, so the demo is the same every time
let seed = 20250101;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const chance = p => rnd() < p;
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const months = () => { const out = []; let [y, m] = START.split('-').map(Number); for (;;) { const ym = `${y}-${String(m).padStart(2, '0')}`; if (`${ym}-01` > TODAY) break; out.push(ym); if (++m > 12) { m = 1; y++; } } return out; };
const round2 = n => Math.round(n * 100) / 100;

// ---- who
const FIRST = ['Tendai', 'Rudo', 'Farai', 'Chipo', 'Tatenda', 'Nyasha', 'Tapiwa', 'Ruvimbo', 'Kudakwashe', 'Memory', 'Tinashe', 'Precious', 'Blessing', 'Rumbidzai', 'Simbarashe',
  'Vimbai', 'Takudzwa', 'Shamiso', 'Munyaradzi', 'Tsitsi', 'Panashe', 'Nokuthula', 'Sipho', 'Thandiwe', 'Bongani', 'Nomsa', 'Themba', 'Sibusisiwe', 'Mthulisi', 'Nomalanga',
  'Gift', 'Patience', 'Lovemore', 'Constance', 'Ngoni', 'Fadzai', 'Wellington', 'Loveness', 'Chenai', 'Joseph', 'Rutendo', 'Tafadzwa', 'Anesu', 'Mercy', 'Kuda', 'Beauty',
  'Dumisani', 'Zodwa', 'Lizwe', 'Ntombi', 'Prosper', 'Sandra', 'Tawanda', 'Yeukai', 'Blessed', 'Rosemary', 'Admire', 'Joyce', 'Learnmore', 'Plaxedes'];
const LAST = ['Moyo', 'Ncube', 'Dube', 'Sibanda', 'Ndlovu', 'Mpofu', 'Chikore', 'Makoni', 'Mutasa', 'Chigumba', 'Zhou', 'Mlambo', 'Nyathi', 'Mhlanga', 'Chirwa', 'Gumbo', 'Mapfumo',
  'Mutsvairo', 'Chinhoyi', 'Marufu', 'Mashingaidze', 'Tshuma', 'Khumalo', 'Banda', 'Hove', 'Matsika', 'Mugabe', 'Chivasa', 'Nkomo', 'Masuku', 'Mazarura', 'Madziva', 'Chidzero',
  'Katsande', 'Munemo', 'Mavhunga', 'Tembo', 'Jena', 'Mangwende', 'Murwira'];
const CITIES = { HO: ['Harare', 'Chitungwiza', 'Norton', 'Ruwa'], BYO: ['Bulawayo', 'Gwanda', 'Plumtree'], MUT: ['Mutare', 'Rusape', 'Chipinge'] };
const BUSINESS = ['tuckshop', 'market stall (vegetables)', 'tailoring', 'barber shop', 'welding workshop', 'poultry (broilers)', 'hardware stall', 'mobile phone accessories', 'hair salon',
  'grocery wholesale', 'second-hand clothing', 'bakery', 'maize and groundnuts farming', 'goat rearing', 'carpentry', 'cross-border trading', 'tyre repair', 'catering', 'photocopying and printing', 'brick moulding'];
const EMPLOYERS = ['Ministry of Education (teacher)', 'Zimbabwe Republic Police', 'City of Harare', 'Delta Beverages', 'OK Zimbabwe', 'Mutare City Council', 'Hwange Colliery', 'Nurse, Parirenyatwa Hospital', 'Econet Wireless', 'Dairibord'];
const PURPOSE = { 'Micro-business loan': ['Stock for the shop', 'Buy a new sewing machine', 'Working capital', 'Expand the stall', 'Buy a generator'], 'Salary-based loan': ['School fees', 'Home improvements', 'Medical bills', 'Household furniture'], 'Group loan': ['Group project: vegetable gardens', 'Group project: poultry', 'Group stock purchase'], 'Agricultural loan': ['Seed and fertiliser', 'Irrigation pipes', 'Buy goats', 'Chicken houses'] };

// ---- loan products
const T = (o) => ({ feeType: 'PERCENT', feeValue: 3, interestRate: 6, rateFrequency: 'PER_MONTH', method: 'REDUCING', repaymentFrequency: 'MONTHLY', instalments: 6, penaltyType: 'PERCENT', penaltyRate: 5,
  penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 3, ...o });
const PRODUCTS = [
  { name: 'Micro-business loan', minAmount: 200, maxAmount: 5000, terms: T({ feeValue: 3, interestRate: 6, instalments: 6 }), weight: 40, amounts: [800, 1200, 2000, 3000, 4000, 5000] },
  { name: 'Salary-based loan', minAmount: 100, maxAmount: 3000, terms: T({ feeValue: 2, interestRate: 8, method: 'FLAT', instalments: 4 }), insurancePercent: 2, weight: 25, amounts: [500, 800, 1200, 1800, 2500] },
  { name: 'Group loan', minAmount: 100, maxAmount: 1000, terms: T({ feeValue: 2, interestRate: 5, instalments: 4, graceDays: 5 }), weight: 15, amounts: [200, 300, 500, 700, 1000] },
  { name: 'Agricultural loan', minAmount: 300, maxAmount: 8000, terms: T({ feeValue: 3, interestRate: 5, instalments: 8 }), weight: 20, amounts: [1500, 2500, 4000, 6000, 8000] }];

// ---------------------------------------------------------------------------------------------------------------------
log(`Seeding "${COMPANY}" on ${BASE} ...`);
let r = await call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Demo Administrator', email: EMAIL, password: PASSWORD });
if (r.status >= 300) { console.error('Sign-up failed:', r.status, JSON.stringify(r.body)); process.exit(1); }
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
const hoId = me.companies[0].branches[0].id;
branches.HO = hoId;
await call('PUT', `/api/branches/${hoId}`, { code: 'HO', name: 'Head Office (Harare)', headOffice: true, active: true }, { branch: hoId });
branches.BYO = (await call('POST', '/api/branches', { code: 'BYO', name: 'Bulawayo Branch', headOffice: false, active: true })).body.id;
branches.MUT = (await call('POST', '/api/branches', { code: 'MUT', name: 'Mutare Branch', headOffice: false, active: true })).body.id;
currentBranch = hoId;
await must('chart', call('POST', '/api/accounts/standard'));
await must('FY2025', call('POST', '/api/periods', { name: 'FY2025', startDate: '2025-01-01' }));
await must('FY2026', call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }));
const opts = (await call('GET', '/api/lending/options')).body;
const acct = code => opts.accounts.find(a => a.name.startsWith(code + ' '))?.id;
const BANK = acct('1110');
const tradeOpts = (await call('GET', '/api/trade-options')).body;
const ledger = code => (tradeOpts.accounts ?? opts.accounts).find(a => a.name.startsWith(code + ' '))?.id;

// ---- staff and what they may do
const menus = (await call('GET', '/api/menu-catalogue')).body.flatMap(x => x.modules.map(m => m.id));
const officerPerms = ['LON.CLIENT.VIEW', 'LON.CLIENT.CREATE', 'LON.CLIENT.EDIT', 'LON.APPLICATION.VIEW', 'LON.APPLICATION.CREATE', 'LON.APPLICATION.EDIT', 'LON.APPLICATION.SUBMIT', 'LON.REPAYMENT.VIEW',
  'LON.REPAYMENT.CREATE', 'LON.PORTFOLIO.VIEW', 'LON.RISK.VIEW', 'LON.RISK.CREATE', 'LON.GROUP.VIEW', 'LON.PRODUCT.VIEW', 'LON.CALENDAR.VIEW', 'LON.CALC.VIEW'];
const managerPerms = [...officerPerms, 'LON.APPLICATION.APPROVE', 'LON.APPLICATION.POST', 'LON.DISBURSE.POST', 'LON.DISBURSE.VIEW', 'LON.CLIENT.APPROVE', 'LON.REPAYMENT.REVERSE', 'LON.RISK.POST',
  'LON.RISK.EXPORT', 'LON.PORTFOLIO.EXPORT', 'LON.LIMIT.VIEW', 'LON.LIMIT.APPROVE', 'LON.GROUP.CREATE', 'LON.GROUP.EDIT', 'LON.CALENDAR.EDIT'];
const officerRole = (await call('POST', '/api/roles', { name: 'Loan officer', menus, permissions: officerPerms })).body?.id;
const managerRole = (await call('POST', '/api/roles', { name: 'Credit manager', menus, permissions: managerPerms })).body?.id;
const STAFF = [
  { name: 'Tafadzwa Chikore', key: 'HO', role: officerRole, email: 'tafadzwa@' + DOMAIN },
  { name: 'Nomsa Dube', key: 'BYO', role: officerRole, email: 'nomsa@' + DOMAIN },
  { name: 'Farai Mutasa', key: 'MUT', role: officerRole, email: 'farai@' + DOMAIN },
  { name: 'Rudo Makoni', key: null, role: managerRole, email: 'rudo@' + DOMAIN }];
const officers = {};
for (const s of STAFF) {
  const u = await call('POST', '/api/users', { email: s.email, fullName: s.name, password: PASSWORD, active: true });
  if (u.status < 300) { await call('POST', '/api/access', { userId: u.body.id, branchId: s.key ? branches[s.key] : null, roleId: s.role }); if (s.key) officers[s.key] = u.body.id; }
}

// ---- loan set-up: calendar, holidays, products, limits
await call('PUT', '/api/lending/calendar', { saturdayWorking: false, sundayWorking: false });
const holidays = await call('POST', '/api/lending/holidays/import', { years: [2025, 2026, 2027] });
const productIds = {};
for (const p of PRODUCTS) { const x = await must('product', call('POST', '/api/lending/products', { name: p.name, currencyCode: 'USD', minAmount: p.minAmount, maxAmount: p.maxAmount, ...p.terms, active: true, insurancePercent: p.insurancePercent })); }
for (const p of (await call('GET', '/api/lending/products')).body.items) productIds[p.name] = p.id;
await call('PUT', '/api/lending/limits', { branchId: 0, maxLoan: 8000, maxClientLoans: 3, maxClientExposure: 12000 });
await call('PUT', '/api/lending/limits', { branchId: branches.MUT, maxLoan: 3000, maxPortfolio: 120000 });
await call('PUT', '/api/lending/limits', { branchId: branches.BYO, maxLoan: 5000, maxPortfolio: 200000 });

// ---- payroll set-up
const payrollSetup = (await call('GET', '/api/payroll/setup')).body;
const tpl = payrollSetup.templates.find(t => t.currencyCode === 'USD');
if (tpl) await call('PUT', '/api/payroll/tables', { ...tpl, confirmed: true });
const EMPLOYEES = [
  ['Tendai Moyo', 'Managing Director', 1000, 'HO', START], ['Chipo Mapfumo', 'Finance Manager', 700, 'HO', START], ['Rudo Makoni', 'Credit Manager', 650, 'HO', START],
  ['Tafadzwa Chikore', 'Loan Officer', 380, 'HO', START], ['Nomsa Dube', 'Loan Officer', 360, 'BYO', START], ['Farai Mutasa', 'Loan Officer', 340, 'MUT', '2025-03-01'],
  ['Shamiso Chirwa', 'Collections Officer', 320, 'HO', '2025-09-01'], ['Bongani Sibanda', 'Teller', 280, 'BYO', '2026-03-16']];
for (const [fullName, jobTitle, basicSalary, key, startDate] of EMPLOYEES) {
  await must('employee', call('POST', '/api/payroll/employees', { fullName, jobTitle, currencyCode: 'USD', basicSalary, startDate, items: [] }, { branch: branches[key] }));
}

// ---- clients: 100 distinct people, spread over the three branches
const used = new Set(); const people = [];
const BRANCH_MIX = ['HO', 'HO', 'HO', 'HO', 'HO', 'HO', 'BYO', 'BYO', 'BYO', 'MUT', 'MUT'];
while (people.length < CLIENTS) {
  const name = `${pick(FIRST)} ${pick(LAST)}`; if (used.has(name)) continue; used.add(name);
  const key = pick(BRANCH_MIX);
  const born = between(1964, 2003);
  people.push({ name, key, phone: `07${pick(['7', '8', '1', '3'])}${between(1000000, 9999999)}`, nationalId: `${pick(['63', '08', '29', '50', '75', '44'])}-${between(100000, 999999)} ${pick('ABCDEFGHJKLMNPQRSTVWXYZ'.split(''))} ${between(10, 99)}`,
    dob: `${born}-${String(between(1, 12)).padStart(2, '0')}-${String(between(1, 28)).padStart(2, '0')}`, city: pick(CITIES[key]), income: between(2, 20) * 50,
    business: chance(0.7) ? pick(BUSINESS) : null, employer: chance(0.3) ? pick(EMPLOYERS) : null });
}

// ---- loan plan: about 130 loans over the months, more as the company grows
const monthsList = months();
const plans = [];
const target = Math.round(CLIENTS * 2.5);
const weights = monthsList.map((_, i) => 1 + i * 0.35);
const totalWeight = weights.reduce((a, b) => a + b, 0);
monthsList.forEach((ym, i) => {
  const n = Math.max(1, Math.round(target * weights[i] / totalWeight));
  for (let k = 0; k < n && plans.length < target; k++) {
    const person = plans.length < CLIENTS ? people[plans.length] : pick(people.filter(p => p.firstLoanDate && p.firstLoanDate < addDays(`${ym}-01`, -150)));
    if (!person) continue;
    const prod = (() => { let x = rnd() * 100; for (const p of PRODUCTS) { if ((x -= p.weight) < 0) return p; } return PRODUCTS[0]; })();
    const day = between(2, 26);
    const date = `${ym}-${String(day).padStart(2, '0')}`;
    if (date > addDays(TODAY, -1)) continue;
    if (!person.firstLoanDate) person.firstLoanDate = date;
    let amount = pick(prod.amounts);
    if (person.key === 'MUT' && amount > 3000) amount = 3000;
    const dow = new Date(date + 'T00:00:00Z').getUTCDay();
    const first = addDays(date, 30);
    plans.push({ person, prod, amount, date: dow === 0 ? addDays(date, 1) : dow === 6 ? addDays(date, 2) : date, firstDue: first });
  }
});
// every client must have a loan: anyone left over borrows in the most recent months
for (const p of people) if (!p.firstLoanDate) { const prod = PRODUCTS[0]; const d = addDays(TODAY, -between(10, 60)); p.firstLoanDate = d; plans.push({ person: p, prod, amount: pick(prod.amounts), date: d, firstDue: addDays(d, 30) }); }

// behaviour of each borrower: most pay on time, some are late, a few fall behind
for (const pl of plans) {
  const x = rnd();
  pl.profile = x < 0.80 ? 'good' : x < 0.93 ? 'late' : x < 0.965 ? 'partial' : x < 0.985 ? 'default' : 'early';
  pl.stopAfter = between(1, 3);
  if (pl.person.key === 'MUT') pl.amount = Math.min(pl.amount, 3000);
}

// ---- clients are created as the first loan is applied for
const clientIds = new Map();
async function ensureClient(p) {
  if (clientIds.has(p.name)) return clientIds.get(p.name);
  const c = await must('client', call('POST', '/api/lending/clients', { fullName: p.name, phone: p.phone, nationalId: p.nationalId, dateOfBirth: p.dob, city: p.city, country: 'Zimbabwe',
    address: `${between(1, 999)} ${pick(['Mbare Road', 'Samora Machel Avenue', 'Josiah Tongogara Street', 'Herbert Chitepo Street', 'Fife Avenue', 'Main Street', 'Sherwood Drive'])}, ${p.city}`,
    employer: p.employer ?? (p.business ? `Self-employed: ${p.business}` : null), monthlyIncome: p.income, nextOfKin: `${pick(FIRST)} ${p.name.split(' ')[1]} (${pick(['spouse', 'brother', 'sister', 'mother', 'father'])})` }, { branch: branches[p.key] }));
  const id = c.body?.id; clientIds.set(p.name, id);
  await call('POST', `/api/lending/clients/${id}/decision`, { status: 'APPROVED', note: 'KYC complete' }, { branch: branches[p.key] });
  await call('POST', `/api/lending/clients/${id}/guarantors`, { fullName: `${pick(FIRST)} ${pick(LAST)}`, nationalId: `${pick(['63', '08', '29'])}-${between(100000, 999999)} ${pick(['A', 'B', 'C', 'D'])} ${between(10, 99)}`, phone: `0771${between(100000, 999999)}`, relationship: pick(['Spouse', 'Brother', 'Employer', 'Neighbour', 'Church elder']) }, { branch: branches[p.key] });
  if (chance(0.55)) await call('POST', `/api/lending/clients/${id}/collateral`, { collateralType: pick(['Household goods', 'Livestock', 'Motor vehicle', 'Equipment', 'Stock in trade']), description: `${pick(['Fridge and TV', 'Five cattle', 'Toyota Hilux', 'Sewing machines', 'Shop stock'])}`, reference: `COL-${between(1000, 9999)}`, value: between(3, 40) * 100, currencyCode: 'USD' }, { branch: branches[p.key] });
  return id;
}

// ---- the timeline: loans paid out, instalments paid, month-end work, all in date order
let seq = 0;
const events = [];
const add = (date, order, type, data = {}) => events.push({ date, order, type, seq: seq++, ...data });
for (const pl of plans) add(pl.date, 1, 'disburse', { pl });
for (const ym of monthsList) {
  const end = monthEnd(ym) > TODAY ? TODAY : monthEnd(ym);
  add(end, 9, 'accrue');
  add(`${ym}-25` > TODAY ? TODAY : `${ym}-25`, 3, 'payroll', { ym });
  add(end, 3, 'expenses', { ym });
  if (ym > START.slice(0, 7)) add(`${ym}-15`, 3, 'remit', { ym });
}
add('2025-01-02', 0, 'capital', { amount: 150000, note: 'Share capital subscribed by the founders' });
add('2025-07-01', 0, 'capital', { amount: 100000, note: 'Additional share capital: expansion to Bulawayo and Mutare' });
add('2026-03-02', 0, 'capital', { amount: 60000, note: 'Additional share capital' });
events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order || a.seq - b.seq);

const loans = []; // what was actually created
let paid = 0, accruals = 0, journalsMade = 0, payruns = 0;
const refused = [];
async function runEvent(e) {
  if (e.type === 'capital') {
    const j = await must('capital', call('POST', '/api/journals', { journalDate: e.date, currencyCode: 'USD', description: e.note, lines: [{ accountId: BANK, debit: e.amount }, { accountId: ledger('3100'), credit: e.amount }] }, { branch: hoId }));
    if (j.body?.id) await call('POST', `/api/journals/${j.body.id}/post`, null, { branch: hoId });
    journalsMade++; return;
  }
  if (e.type === 'expenses') {
    for (const key of ['HO', 'BYO', 'MUT']) {
      if (key === 'MUT' && e.ym < '2025-03') continue;
      if (key === 'BYO' && e.ym < '2025-02') continue;
      const rent = { HO: 700, BYO: 400, MUT: 300 }[key], util = { HO: 200, BYO: 120, MUT: 100 }[key] + between(-20, 20), trans = { HO: 300, BYO: 180, MUT: 160 }[key] + between(-30, 40);
      const general = { HO: 180, BYO: 100, MUT: 90 }[key] + between(-20, 30), bankc = { HO: 60, BYO: 30, MUT: 25 }[key] + between(-5, 10);
      const total = rent + util + trans + general + bankc;
      const j = await must('expenses', call('POST', '/api/journals', { journalDate: e.date, currencyCode: 'USD', description: `Branch running costs ${e.ym}`, lines: [
        { accountId: ledger('6200'), debit: rent }, { accountId: ledger('6300'), debit: util }, { accountId: ledger('6400'), debit: trans }, { accountId: ledger('6900'), debit: general },
        { accountId: ledger('6700'), debit: bankc }, { accountId: BANK, credit: total }] }, { branch: branches[key] }));
      if (j.body?.id) await call('POST', `/api/journals/${j.body.id}/post`, null, { branch: branches[key] });
      journalsMade++;
    }
    return;
  }
  if (e.type === 'remit') {
    // pay over what payroll withheld last month: PAYE and AIDS levy, NSSA, and the training levy
    const tbRes = (await call('GET', `/api/reports/trial-balance?from=${e.date.slice(0, 4)}-01-01&to=${e.date}`, null, { branch: null })).body;
    const lines = [];
    let total = 0;
    for (const code of ['2420', '2430', '2440']) {
      const owed = round2(-(tbRes.rows?.find(x => x.code === code)?.closing ?? 0));
      if (owed > 0) { lines.push({ accountId: ledger(code), debit: owed }); total += owed; }
    }
    if (total <= 0) return;
    lines.push({ accountId: BANK, credit: round2(total) });
    const j = await must('remit', call('POST', '/api/journals', { journalDate: e.date, currencyCode: 'USD', description: `Remitted to ZIMRA, NSSA and ZIMDEF for ${e.ym}`, lines }, { branch: hoId }));
    if (j.body?.id) await call('POST', `/api/journals/${j.body.id}/post`, null, { branch: hoId });
    journalsMade++; return;
  }
  if (e.type === 'payroll') {
    const run = await call('POST', '/api/payroll/runs', { month: e.ym, payDate: e.date, currencyCode: 'USD' }, { branch: hoId });
    if (run.status >= 300) { failures.push(`payroll ${e.ym}: ${JSON.stringify(run.body).slice(0, 160)}`); return; }
    await must('post payroll', call('POST', `/api/payroll/runs/${run.body.id}/post`, null, { branch: hoId }));
    await must('pay payroll', call('POST', `/api/payroll/runs/${run.body.id}/pay`, { accountId: BANK, date: e.date }, { branch: hoId }));
    payruns++; return;
  }
  if (e.type === 'accrue') {
    const a = await call('POST', '/api/lending/interest-accrual', { date: e.date }, { branch: null });
    if (a.status < 300) accruals++; return;
  }
  if (e.type === 'disburse') {
    const pl = e.pl, bId = branches[pl.person.key];
    const clientId = await ensureClient(pl.person);
    if (!clientId) return;
    const app = await call('POST', '/api/lending/applications', { clientId, productId: productIds[pl.prod.name], amount: pl.amount, currencyCode: 'USD', purpose: pick(PURPOSE[pl.prod.name]), firstDueDate: pl.firstDue, terms: pl.prod.terms }, { branch: bId });
    if (app.status >= 300) { refused.push(`${pl.person.name} ${pl.amount}: ${JSON.stringify(app.body).slice(0, 120)}`); return; }
    const id = app.body.id;
    let ap = await call('POST', `/api/lending/applications/${id}/approve`, {}, { branch: bId });
    if (ap.status >= 300 && /Refer it to head office/.test(JSON.stringify(ap.body))) {
      await call('POST', `/api/lending/applications/${id}/refer`, { note: 'Above the branch limit' }, { branch: bId });
      ap = await call('POST', `/api/lending/applications/${id}/head-office/approve`, { note: 'Approved by the credit manager' }, { branch: null });
    }
    if (ap.status >= 300) { refused.push(`${pl.person.name} ${pl.amount}: ${JSON.stringify(ap.body).slice(0, 140)}`); return; }
    const d = await call('POST', `/api/lending/applications/${id}/disburse`, { accountId: BANK, date: pl.date }, { branch: bId });
    if (d.status >= 300) { refused.push(`disburse ${pl.person.name}: ${JSON.stringify(d.body).slice(0, 140)}`); return; }
    if (officers[pl.person.key]) await call('PUT', `/api/lending/applications/${id}/officer`, { officerId: officers[pl.person.key] }, { branch: bId });
    const view = (await call('GET', `/api/lending/applications/${id}`, null, { branch: bId })).body;
    const loan = { id, pl, bId, number: view.application?.number, paidCount: 0, lastPaid: pl.date };
    loans.push(loan);
    const rows = view.schedule ?? [];
    rows.forEach((row, i) => {
      const due = row.due ?? row.dueDate;
      let when = due, mode = 'full';
      if (pl.profile === 'late') when = addDays(due, between(3, 12));
      if (pl.profile === 'partial') mode = 'partial';
      if (pl.profile === 'default' && i >= pl.stopAfter) return;
      if (pl.profile === 'partial' && i >= 5 && chance(0.5)) return;
      if (pl.profile === 'early') { if (i === Math.min(1, rows.length - 2)) { add(addDays(due, 4), 2, 'settle', { loan }); } if (i >= 1) return; }
      if (when > TODAY) return;
      const next = rows[i + 1]; if (next && when >= (next.due ?? next.dueDate)) when = addDays(next.due ?? next.dueDate, -1);
      add(when, 2, 'pay', { loan, mode, row: i });
    });
    events.push(); events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order || a.seq - b.seq);
    return;
  }
  if (e.type === 'pay' || e.type === 'settle') {
    const loan = e.loan, view = (await call('GET', `/api/lending/applications/${loan.id}`, null, { branch: loan.bId })).body;
    if (!view?.application || view.application.status !== 'DISBURSED') return;
    const rows = view.schedule ?? [];
    const dueNow = rows.filter(x => (x.due ?? x.dueDate) <= e.date).reduce((s, x) => s + (x.principal - x.principalPaid) + (x.interest - x.interestPaid - (x.interestWaived ?? 0)), 0);
    const date = e.date < loan.lastPaid ? loan.lastPaid : e.date;
    const post = (amount, settle) => call('POST', `/api/lending/applications/${loan.id}/repayments`, { accountId: BANK, date, amount, settle: settle || undefined }, { branch: loan.bId });
    let res;
    if (e.type === 'settle') {
      res = await post(1000000, true);
      const m = /Only ([\d.]+) is owed/.exec(JSON.stringify(res.body));
      if (m) res = await post(Number(m[1]), true);
    } else {
      let amount = round2(e.mode === 'partial' ? dueNow * between(80, 98) / 100 : dueNow);
      if (amount < 1) return;
      res = await post(amount, false);
      const m = /Only ([\d.]+) is owed/.exec(JSON.stringify(res.body));
      if (res.status >= 300 && m) res = await post(Math.min(amount, Number(m[1])), false);
    }
    if (res.status < 300) { paid++; loan.lastPaid = date; loan.paidCount++; } else refused.push(`pay ${loan.number} ${date}: ${JSON.stringify(res.body).slice(0, 110)}`);
  }
}
// the event list grows while it runs (instalments are added once a loan is paid out), so work through it in date order
while (events.length) {
  events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order || a.seq - b.seq);
  const e = events.shift();
  if (e.date > TODAY) continue;
  await runEvent(e);
  if ((calls % 400) < 3) log(`  ${e.date}: ${calls} calls, ${loans.length} loans, ${paid} repayments`);
}

// ---- groups: solidarity groups made of the clients who took group loans; each group loan is linked to its group
let groupsMade = 0, membersMade = 0, groupLoansLinked = 0;
const groupNames = [['Mbare Women Traders', 'HO', 'TUESDAY'], ['Chitungwiza Tailors', 'HO', 'THURSDAY'], ['Makokoba Vendors', 'BYO', 'WEDNESDAY'], ['Gwanda Gardeners', 'BYO', 'FRIDAY'], ['Sakubva Market Group', 'MUT', 'MONDAY'], ['Dangamvura Poultry Club', 'MUT', 'SATURDAY']];
const allApps = [];
for (let p = 0; ; p++) { const page = (await call('GET', `/api/lending/applications?size=100&page=${p}`, null, { branch: null })).body; allApps.push(...(page.items ?? [])); if (!page.items?.length || allApps.length >= page.total) break; }
for (const key of ['HO', 'BYO', 'MUT']) {
  const made = [];
  for (const [name, k, day] of groupNames.filter(g => g[1] === key)) {
    const g = await call('POST', '/api/lending/groups', { name, meetingDay: day, officerId: officers[key], notes: 'Weekly meeting, savings and loan repayments' }, { branch: branches[key] });
    if (g.status < 300) { groupsMade++; made.push({ id: g.body.id, members: 0 }); } else failures.push('group ' + name + ': ' + JSON.stringify(g.body).slice(0, 120));
  }
  if (!made.length) continue;
  const memberOf = new Map();
  let n = 0;
  for (const a of allApps.filter(x => x.product === 'Group loan' && x.branchId === branches[key] && (x.status === 'DISBURSED' || x.status === 'CLOSED'))) {
    let grp = memberOf.get(a.clientId);
    if (!grp) {
      grp = made[n++ % made.length]; memberOf.set(a.clientId, grp);
      const m = await call('POST', `/api/lending/groups/${grp.id}/members`, { clientId: a.clientId, role: grp.members === 0 ? 'CHAIR' : 'MEMBER' }, { branch: branches[key] });
      if (m.status < 300) { grp.members++; membersMade++; } else failures.push('group member: ' + JSON.stringify(m.body).slice(0, 120));
    }
    const link = await call('PUT', `/api/lending/applications/${a.id}/group`, { groupId: grp.id }, { branch: branches[key] });
    if (link.status < 300) groupLoansLinked++; else failures.push('group link: ' + JSON.stringify(link.body).slice(0, 120));
  }
}

// ---- follow-ups on loans that are behind, then restructure two and write off two
await call('POST', '/api/lending/risk/refresh', {}, { branch: null });
const late = (await call('GET', '/api/lending/risk/loans?size=200', null, { branch: null })).body;
const behind = late.items ?? [];
for (const item of behind.slice(0, 12)) {
  await call('POST', `/api/lending/applications/${item.id}/followups`, { note: pick(['Client promised to pay after month-end.', 'Visited the business: trading is slow, agreed a smaller payment.', 'Phoned: the client is away, spoke to the guarantor.', 'Employer confirmed salary is paid late this month.']), promiseDate: addDays(TODAY, between(3, 14)), promiseAmount: between(40, 200) }, { branch: null });
}
const oldest = behind.filter(x => x.days > 120).sort((a, b) => b.days - a.days);
const toWriteOff = oldest.slice(0, 25), toReschedule = behind.filter(x => x.days > 20 && x.days <= 60).slice(0, 2);
const loanById = new Map(loans.map(l => [l.id, l]));
for (const x of toWriteOff) await must('write-off', call('POST', `/api/lending/applications/${x.id}/write-off`, { date: TODAY, note: 'No contact for four months, collateral not recoverable' }, { branch: loanById.get(x.id)?.bId }));
for (const x of toReschedule) await must('reschedule', call('POST', `/api/lending/applications/${x.id}/reschedule`, { instalments: 6, firstDueDate: addDays(TODAY, 30), reason: 'Seasonal cash-flow: the client was given more time' }, { branch: loanById.get(x.id)?.bId }));
const prov = await call('POST', '/api/lending/risk/provision', { date: TODAY }, { branch: null });

// ---- summary, for the documents
const year = TODAY.slice(0, 4);
const trial = (await call('GET', `/api/reports/trial-balance?from=${year}-01-01&to=${TODAY}`, null, { branch: null })).body;
const trialPrev = (await call('GET', `/api/reports/trial-balance?from=${Number(year) - 1}-01-01&to=${Number(year) - 1}-12-31`, null, { branch: null })).body;
const balance = (code, t = trial) => round2(t.rows?.find(x => x.code === code)?.closing ?? 0);
const risk = (await call('GET', '/api/lending/risk/summary', null, { branch: null })).body;
const summary = {
  company: COMPANY, email: EMAIL, api: BASE, from: START, to: TODAY, calls, clients: clientIds.size, loansCreated: loans.length, repayments: paid, accrualRuns: accruals, payrollRuns: payruns, journals: journalsMade,
  holidays: holidays.body, refused: refused.length, failures: failures.length,
  balances: { bank: balance('1110'), portfolio: balance('1360'), allowance: balance('1365'), interestReceivable: balance('1366'), shareCapital: balance('3100'), interestIncome: balance('4850'), feeIncome: balance('4860'), penaltyIncome: balance('4870'),
    salaries: balance('6100'), rent: balance('6200'), loanLossExpense: balance('6850'),
    previousYear: { interestIncome: balance('4850', trialPrev), feeIncome: balance('4860', trialPrev), penaltyIncome: balance('4870', trialPrev), salaries: balance('6100', trialPrev), rent: balance('6200', trialPrev) } },
  risk: risk.total, buckets: risk.buckets?.map(b => [b.bucket, b.loans, b.principal]), provision: prov.body,
  groups: groupsMade, groupMembers: membersMade, groupLoansLinked, staff: Object.keys(officers).length, writtenOff: toWriteOff.length, rescheduled: toReschedule.length, officers, branches, sample: { loanNumbers: loans.slice(0, 5).map(l => l.number), password: PASSWORD } };
log(JSON.stringify(summary, null, 2));
if (refused.length) log('\nLoans or payments the system refused (first 10):\n' + refused.slice(0, 10).join('\n'));
if (failures.length) log('\nOther problems (first 10):\n' + failures.slice(0, 10).join('\n'));
import('node:fs').then(fs => fs.writeFileSync(arg('out', 'microfinance-demo-summary.json'), JSON.stringify({ ...summary, sample: { ...summary.sample, password: undefined } }, null, 2)));
