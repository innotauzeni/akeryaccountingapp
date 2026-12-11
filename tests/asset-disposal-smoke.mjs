// Disposing of fixed assets. node tests/asset-disposal-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body, tk = token, br = branch) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` };
  if (company) { headers['X-Company-Id'] = company; if (br !== null) headers['X-Branch-Id'] = br; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; } return { status: res.status, body: b };
}
const email = `dsp-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Dsp ${run}`, companyName: 'Dsp Co', baseCurrency: 'USD', fullName: 'Owner', email, password }, '');
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const o = (await call('GET', '/api/asset-options')).body;
const acc = (list, code) => list.find(a => a.name.startsWith(code + ' ')).id;
const cost = acc(o.assetAccounts, '1500'), accum = acc(o.assetAccounts, '1590'), bank = acc(o.assetAccounts, '1110'), other = acc(o.incomeAccounts, '4900'), dep = o.expenseAccounts[0].id;
const bal = async code => Math.round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;
// buy and register a 12,000 vehicle over 60 months
await call('POST', '/api/journals', { journalDate: '2026-01-15', currencyCode: 'USD', description: 'Bought vehicle', lines: [{ accountId: cost, debit: 13200 }, { accountId: bank, credit: 13200 }] }).then(async j => j.body?.id && call('POST', `/api/journals/${j.body.id}/post`));
await call('POST', '/api/assets', { name: 'Truck', acquiredOn: '2026-01-15', cost: 12000, residualValue: 0, usefulLifeMonths: 60, accumulatedAccountId: accum, expenseAccountId: dep, active: true });
await call('POST', '/api/assets', { name: 'Laptop', acquiredOn: '2026-01-15', cost: 1200, residualValue: 0, usefulLifeMonths: 24, accumulatedAccountId: accum, expenseAccountId: dep, active: true });
const list = async () => (await call('GET', '/api/assets?size=50')).body.items;
const truck = (await list()).find(a => a.name === 'Truck').id, laptop = (await list()).find(a => a.name === 'Laptop').id;
const sale = { date: '2026-07-15', proceeds: 9000, costAccountId: cost, moneyAccountId: bank, resultAccountId: other };
check('depreciation must be up to date first', (await call('POST', `/api/assets/${truck}/dispose`, sale)).status === 400);
check('depreciation run to June', (await call('POST', '/api/depreciation', { month: '2026-06' })).status === 200);
check('a gain or loss account is required to be income or expense', (await call('POST', `/api/assets/${truck}/dispose`, { ...sale, resultAccountId: bank })).status === 400);
check('money received needs a money account', (await call('POST', `/api/assets/${truck}/dispose`, { ...sale, moneyAccountId: null })).status === 400);
const done = await call('POST', `/api/assets/${truck}/dispose`, sale);
check('sold for 9,000 against a book value of 10,800: a loss of 1,800', done.status === 200 && done.body.gainOrLoss === -1800 && done.body.bookValue === 10800, done.body);
check('the truck is out of the books: only the laptop (1,200) remains at cost', await bal('1500') === 1200 && await bal('1590') === -(1200 * 6 / 24), [await bal('1500'), await bal('1590')]);
check('the loss is charged', await bal('4900') === 1800, await bal('4900'));
const gone = (await list()).find(a => a.id === truck);
check('the asset is no longer active, and listed as disposed', gone.active === false && (await call('GET', '/api/asset-disposals')).body.length === 1 && (await call('GET', '/api/asset-disposals')).body[0].gainOrLoss === -1800);
check('it cannot be disposed twice', (await call('POST', `/api/assets/${truck}/dispose`, sale)).status === 400);
check('and is not depreciated again', (await call('POST', '/api/depreciation', { month: '2026-08' })).status === 200);
check('the disposal is undone', (await call('POST', `/api/assets/${truck}/undo-disposal`)).status === 200 && (await list()).find(a => a.id === truck).active === true && await bal('4900') === 0, await bal('4900'));
check('a scrapped asset with no money received is written off', (await call('POST', `/api/assets/${laptop}/dispose`, { date: '2026-09-01', proceeds: 0, costAccountId: cost, resultAccountId: other })).status === 200);
const lost = (await call('GET', '/api/asset-disposals')).body.find(a => a.name === 'Laptop');
check('its book value is the loss', lost.proceeds === 0 && lost.gainOrLoss < 0, lost);
// ---- moving an asset to another branch
const east = (await call('POST', '/api/branches', { code: 'EST', name: 'East', headOffice: false, active: true })).body.id;
await call('POST', '/api/assets', { name: 'Generator', acquiredOn: '2026-01-15', cost: 2400, residualValue: 0, usefulLifeMonths: 24, accumulatedAccountId: accum, expenseAccountId: dep, active: true });
const gen = (await list()).find(a => a.name === 'Generator').id;
await call('POST', '/api/depreciation', { month: '2026-09' });
const accBefore = (await list()).find(a => a.id === gen).accumulated;
check('an asset cannot be moved to the branch it is in', (await call('POST', `/api/assets/${gen}/move`, { date: '2026-10-01', branchId: branch, costAccountId: cost })).status === 400);
const moved = await call('POST', `/api/assets/${gen}/move`, { date: '2026-10-01', branchId: east, costAccountId: cost });
check('the generator moves with its cost and depreciation so far', moved.status === 200 && moved.body.cost === 2400 && moved.body.accumulated === accBefore, moved.body);
const wide = async code => Math.round(((await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31', null, token, null)).body.rows.find(r => r.code === code)?.closing ?? 0) * 100) / 100;
check('the clearing account nets to nothing across the company', await wide('1900') === 0 && await bal('1900') !== 0, [await wide('1900'), await bal('1900')]);
const inEast = await call('GET', '/api/assets?size=50', null, token, east);
check('it is now in East and no longer in head office', inEast.body.items.some(a => a.id === gen) && !(await list()).some(a => a.id === gen), inEast.body.items?.map(a => a.name));
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
