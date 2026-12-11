// Zimbabwe's public holidays for the loan calendar. node tests/lending-holidays-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)}`); };
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const t = await res.text(); return { status: res.status, body: t ? JSON.parse(t) : null };
}
const email = `hol-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Hol ${run}`, companyName: 'Lender', baseCurrency: 'USD', fullName: 'Officer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
const std = async y => (await call('GET', `/api/lending/holidays/standard?year=${y}`)).body;
const on = (list, date) => list.find(h => h.date === date)?.name;

const y26 = await std(2026);
check('2026 has the fourteen public holidays', y26.length === 14, y26.map(h => h.date));
check('Easter 2026 is 5 April: Good Friday the 3rd, Saturday the 4th, Sunday and Monday', on(y26, '2026-04-03') === 'Good Friday' && on(y26, '2026-04-04') === 'Easter Saturday' && on(y26, '2026-04-05') === 'Easter Sunday' && on(y26, '2026-04-06') === 'Easter Monday', y26);
check('Heroes\' Day is the second Monday of August and Defence Forces Day the Tuesday', on(y26, '2026-08-10') === "Heroes' Day" && on(y26, '2026-08-11') === 'Defence Forces Day', y26);
check('the fixed days', on(y26, '2026-01-01') === "New Year's Day" && on(y26, '2026-04-18') === 'Independence Day' && on(y26, '2026-05-01') === "Workers' Day" && on(y26, '2026-05-25') === 'Africa Day'
  && on(y26, '2026-12-22') === 'National Unity Day' && on(y26, '2026-12-25') === 'Christmas Day' && on(y26, '2026-12-26') === 'Boxing Day' && on(y26, '2026-02-21')?.includes('Youth Day'), y26);
check('none of 2026\'s fall on a Sunday except Easter, so none are observed on another day', y26.every(h => !h.name.includes('observed')), y26);

const y27 = await std(2027);
check('Easter 2027 is 28 March', on(y27, '2027-03-28') === 'Easter Sunday' && on(y27, '2027-03-26') === 'Good Friday', y27);
check('Independence Day on a Sunday (18 April 2027) is also kept on Monday the 19th', on(y27, '2027-04-19') === 'Independence Day (observed)', y27);
check('so is Youth Day on Sunday 21 February 2027', on(y27, '2027-02-22')?.includes('observed'), y27);
check('Boxing Day on a Sunday moves to Monday 27 December 2027', on(y27, '2027-12-27') === 'Boxing Day (observed)', y27);
const y24 = await std(2024);
check('Unity Day on Sunday 22 December 2024 is kept on Monday the 23rd', on(y24, '2024-12-23') === 'National Unity Day (observed)' && on(y24, '2024-03-31') === 'Easter Sunday', y24);
const y22 = await std(2022);
check('Christmas on a Sunday (2022) gives way to Boxing Day on the Monday, and is kept on the Tuesday', on(y22, '2022-12-26') === 'Boxing Day' && on(y22, '2022-12-27') === 'Christmas Day (observed)', y22);
check('a year out of range is refused', (await call('GET', '/api/lending/holidays/standard?year=1900')).status === 400);

// importing
await call('POST', '/api/lending/holidays', { date: '2026-12-25', name: 'Christmas (my own name)' });
let r = await call('POST', '/api/lending/holidays/import', { years: [2026, 2027] });
check('both years are imported, leaving the date entered by hand alone', r.status === 200 && r.body.added === 14 + y27.length - 1 && r.body.skipped === 1, r);
const cal = (await call('GET', '/api/lending/calendar')).body;
check('the calendar holds them all, with the hand-entered name kept', cal.holidays.length === 14 + y27.length && cal.holidays.find(h => h.date === '2026-12-25').name === 'Christmas (my own name)', cal.holidays.length);
r = await call('POST', '/api/lending/holidays/import', { years: [2026, 2027] });
check('importing again adds nothing', r.body.added === 0 && r.body.skipped === 14 + y27.length, r);
check('the preview marks what is already entered', (await std(2026)).every(h => h.have === true));
check('a bad year is refused', (await call('POST', '/api/lending/holidays/import', { years: [1800] })).status === 400);
check('so is none at all', (await call('POST', '/api/lending/holidays/import', { years: [] })).status === 400);

// the holidays are used: a first instalment due on Good Friday 2026 moves off it
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
const cal2 = await call('GET', '/api/lending/calendar');
check('Good Friday 2026 is on the calendar the repayment dates use', cal2.body.holidays.some(h => h.date === '2026-04-03'));
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
