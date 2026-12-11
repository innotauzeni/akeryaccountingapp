// Company codes are made from the name and number, not fixed. node tests/company-code-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
}
const email = `code-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Code ${run}`, companyName: 'Yambukai Microfinance Pvt Ltd', baseCurrency: 'USD', fullName: 'Owner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId;
const list = async () => (await call('GET', '/api/companies')).body.items;
let first = (await list())[0];
check('a new organisation\'s company gets a code from its name and number', /^YAM-\d{4,}$/.test(first.code) && first.code !== 'C01', first.code);
check('the number is the company\'s own', first.code === `YAM-${String(first.id).padStart(4, '0')}`, first);

const make = async (name, code) => (await call('POST', '/api/companies', { ...(code === undefined ? {} : { code }), name, baseCurrency: 'USD', active: true }));
let r = await make('Beta Traders (Pvt) Ltd');
check('a company created with no code gets one', r.status === 200 && /^BET-\d{4,}$/.test(r.body.code), r);
const dup = await make('Beta Traders (Pvt) Ltd', '');
check('a blank code is the same as none, and two with the same name get different codes', dup.status === 200 && dup.body.code !== r.body.code && /^BET-/.test(dup.body.code), [r.body.code, dup.body.code]);
r = await make('A1', null);
check('a very short name is padded: AXX-', r.status === 200 && /^AXX-\d{4,}$/.test(r.body.code), r.body);
r = await make('Own Code Ltd', 'MY-CODE');
check('a code that is typed in is kept', r.status === 200 && r.body.code === 'MY-CODE', r.body);
const mine = r.body;
company = mine.id; // a company is edited while it is the one selected
const upd = await call('PUT', `/api/companies/${mine.id}`, { code: '', name: 'Own Code Ltd', baseCurrency: 'USD', active: true });
check('editing with the code left blank keeps the existing code', upd.status === 200 && upd.body.code === 'MY-CODE', upd);
check('a code over 20 characters is refused', (await make('Long Code Ltd', 'X'.repeat(21))).status === 400);
check('the same typed code twice is refused', (await make('Other Ltd', 'MY-CODE')).status >= 400);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
