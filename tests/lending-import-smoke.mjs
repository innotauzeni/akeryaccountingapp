// Importing loan clients. node tests/lending-import-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body, tk = token) {
  const headers = { 'Content-Type': 'application/json' };
  if (tk) headers.Authorization = `Bearer ${tk}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const email = `lci-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Lci ${run}`, companyName: 'Lci Co', baseCurrency: 'USD', fullName: 'Owner', email, password }, '');
token = (await call('POST', '/api/public/login', { identifier: email, password }, '')).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
const row = (n, id, extra = {}) => ({ fullName: `Client ${n}`, nationalId: id, phone: `077${100000 + n}`, city: 'Harare', monthlyIncome: 400, ...extra });
const url = '/api/lending/clients/import';
check('a file with one bad row saves nothing, and names the row', (await call('POST', url, [row(1, `ID-${run}-1`), row(2, `ID-${run}-2`, { email: 'not-an-email' })])).status === 400 && (await call('GET', '/api/lending/clients')).body.total === 0);
const dup = await call('POST', url, [row(1, `ID-${run}-1`), row(2, `ID-${run}-1`)]);
check('the same national ID twice in one file is refused with its row', dup.status === 400 && /Row 3/.test(JSON.stringify(dup.body)), dup.body);
const ok = await call('POST', url, [row(1, `ID-${run}-1`), row(2, `ID-${run}-2`), row(3, `ID-${run}-3`)]);
check('three clients are imported', ok.status === 200 && ok.body.created === 3, ok.body);
const list = (await call('GET', '/api/lending/clients')).body;
check('they start as pending, each with a client code', list.total === 3 && list.items.every(c => c.status === 'PENDING' && /^LC/.test(c.code)), list.items);
check('importing the same people again is refused', (await call('POST', url, [row(9, `ID-${run}-2`)])).status === 400);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
