// PAYE processing: benefits, deductions, bands, credits, saving a month and carrying it forward. node tests/paye-smoke.mjs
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
const email = `paye-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Paye ${run}`, companyName: 'Paye Co', baseCurrency: 'USD', fullName: 'Payer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body; company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard'); await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });

const bands = '0:0:0,100:20:20,300:25:35,1000:30:85';
const tableBody = { currencyCode: 'USD', name: 'Test', aidsLevy: 3, nssaEmployee: 4.5, nssaEmployer: 4.5, nssaCeiling: 700, trainingLevy: 1, bands };
const form = (extra = {}) => ({ employeeId: emp, payDate: '2026-03-25', currencyCode: 'USD', salary: 1000, ...extra });
let emp;

// nothing is worked out until the tables are confirmed
let r = await call('POST', '/api/payroll/paye/calculate', form());
check('no tax table yet: refused with a reason', r.status === 400 && /tax table/i.test(r.body.detail ?? ''), r);
await call('PUT', '/api/payroll/tables', { ...tableBody, confirmed: true });
r = await call('POST', '/api/payroll/paye/calculate', form());
check('tax table but no PAYE rates yet: refused', r.status === 400 && /PAYE rates/i.test(r.body.detail ?? ''), r);
await call('PUT', '/api/payroll/paye/settings', { currencyCode: 'USD', bonusExempt: 300, airtimePct: 50, furniturePct: 10, loanRatePct: 10, deductionCap: 0,
  creditElderly: 25, creditBlind: 30, creditPhysical: 30, creditMental: 30, confirmed: false });
r = await call('POST', '/api/payroll/paye/calculate', form());
check('rates saved without the tick stay unusable', r.status === 400, r);
await call('PUT', '/api/payroll/paye/settings', { currencyCode: 'USD', bonusExempt: 300, airtimePct: 50, furniturePct: 10, loanRatePct: 10, deductionCap: 0,
  creditElderly: 25, creditBlind: 30, creditPhysical: 30, creditMental: 30, confirmed: true });
await call('PUT', '/api/payroll/paye/vehicle-rates', { currencyCode: 'USD', rates: [{ engineFrom: 1500, benefit: 100 }, { engineFrom: 2500, benefit: 200 }] });
await call('PUT', '/api/payroll/paye/libor', [{ termMonths: 1, ratePct: 1 }, { termMonths: 12, ratePct: 3 }]);

await call('POST', '/api/payroll/employees', { fullName: 'Tariro Moyo', currencyCode: 'USD', basicSalary: 1000, startDate: '2026-01-01', items: [] });
await call('POST', '/api/payroll/employees', { fullName: 'Second Person', currencyCode: 'USD', basicSalary: 800, startDate: '2026-01-01', items: [] });
const setup = (await call('GET', '/api/payroll/paye/setup')).body;
emp = setup.employees.find(e => e.fullName === 'Tariro Moyo').id;
const emp2 = setup.employees.find(e => e.fullName === 'Second Person').id;
check('set-up lists the rates, vehicle and interbank rates', setup.settings.length === 1 && setup.vehicleRates.length === 2 && setup.liborRates.length === 2, setup);

// A: plain salary. NSSA 4.5% of the 700 ceiling = 31.50; taxable 968.50; 25% less 35 = 207.13; AIDS 3% = 6.21
r = await call('POST', '/api/payroll/paye/calculate', form());
const a = r.body;
check('NSSA is taken on salary up to the ceiling: 31.50', a.nssa === 31.5, a);
check('taxable pay is gross less NSSA: 968.50', a.taxable === 968.5, a);
check('income tax uses the band the pay falls in: 207.13', a.incomeTax === 207.13, a);
check('AIDS levy is 3% of the tax after credits: 6.21', a.aidsLevy === 6.21, a);
check('total PAYE is 213.34', a.totalTax === 213.34, a);
check('the band is named for the screen', /above 300 .* 25% less 35/.test(a.bracket ?? ''), a);

// B: bonus over the exempt amount, airtime, furniture, private loan, company car, pension capped, credits
await call('PUT', '/api/payroll/paye/settings', { currencyCode: 'USD', bonusExempt: 300, airtimePct: 50, furniturePct: 10, loanRatePct: 10, deductionCap: 80,
  creditElderly: 25, creditBlind: 30, creditPhysical: 30, creditMental: 30, confirmed: true });
const big = form({ bonus: 500, airtime: 100, furniture: 400, loan: 12000, loanPurpose: 'private', loanInterestPct: 2, loanPeriod: 12, loanDays: 30,
  vehicleEngine: 2000, pension: 50, professionalSubs: 20, elderly: true, medicalAid: 10 });
r = await call('POST', '/api/payroll/paye/calculate', big); const b = r.body;
check('only the bonus above the exempt amount is taxed: 200', b.bonusTaxable === 200, b);
check('airtime is taxed at the set share: 50', b.airtimeTaxable === 50, b);
check('furniture benefit is 10%: 40', b.furnitureTaxable === 40, b);
check('private loan benefit uses the official rate plus the interbank rate: 108.49', b.loanBenefit === 108.49, b);
check('company car benefit comes from the engine size: 100', b.vehicleBenefit === 100, b);
check('gross is every benefit added: 1498.49', b.gross === 1498.49, b);
check('pension, arrears and NSSA are capped together at 80; other deductions are not: 100', b.deductions === 100, b);
check('income tax at 30% less 85: 334.55', b.incomeTax === 334.55, b);
check('credits are the elderly credit plus medical aid: 35', b.credits === 35, b);
check('AIDS levy is worked on the tax after credits: 8.99', b.aidsLevy === 8.99, b);
check('total PAYE is 308.54', b.totalTax === 308.54, b);
r = await call('POST', '/api/payroll/paye/calculate', { ...big, loanPurpose: 'business' });
check('a loan that is not private gives no benefit', r.body.loanBenefit === 0, r.body);
r = await call('POST', '/api/payroll/paye/calculate', { ...big, nssaApplies: false });
check('an employee outside NSSA pays none', r.body.nssa === 0, r.body);

// saving and reading back
r = await call('POST', '/api/payroll/paye/records', big);
check('a month is saved for an employee', r.status === 200 && r.body.id > 0, r);
const id1 = r.body.id;
r = await call('POST', '/api/payroll/paye/records', form({ salary: 1000 }));
check('saving the same month again replaces it, not duplicates it', r.status === 200, r);
const month = (await call('GET', '/api/payroll/paye/report?period=2026-03')).body;
check('the month has one record for the employee', month.rows.length === 1 && month.rows[0].employeeName === 'Tariro Moyo', month);
check('the monthly total matches the record', month.totals.totalTax === 213.34 && month.totals.grossIncome === 1000, month.totals);
await call('POST', '/api/payroll/paye/records', form({ employeeId: emp2, salary: 800 }));
const two = (await call('GET', '/api/payroll/paye/report?period=2026-03')).body;
check('two employees add up in the monthly summary', two.rows.length === 2 && two.totals.grossIncome === 1800, two.totals);
const one = (await call('GET', `/api/payroll/paye/records/${two.rows[0].id}`)).body;
check('one record carries the company name and employee details for the payslip', one.companyName === 'Paye Co' && !!one.employeeName, one);

// carry into April: salary follows the employee, a bonus is not repeated
await call('POST', '/api/payroll/paye/records', form({ salary: 1000, bonus: 400, payDate: '2026-03-25' }));
await call('PUT', `/api/payroll/employees/${emp}`, { fullName: 'Tariro Moyo', currencyCode: 'USD', basicSalary: 1200, startDate: '2026-01-01', items: [] });
r = await call('POST', '/api/payroll/paye/generate', { payDate: '2026-04-25', currencyCode: 'USD' });
check('April is carried forward from March for both employees', r.status === 200 && r.body.created === 2 && r.body.from === '2026-03', r);
const apr = (await call('GET', '/api/payroll/paye/report?period=2026-04')).body;
const tariro = apr.rows.find(x => x.employeeName === 'Tariro Moyo');
check('April uses the new salary and drops the one-off bonus', tariro.grossIncome === 1200, tariro);
r = await call('POST', '/api/payroll/paye/generate', { payDate: '2026-04-25', currencyCode: 'USD' });
check('carrying forward twice creates nothing new', r.body.created === 0, r);
r = await call('POST', '/api/payroll/paye/generate', { payDate: '2026-01-25', currencyCode: 'USD' });
check('nothing earlier to carry from: refused', r.status === 400, r);

const year = (await call('GET', '/api/payroll/paye/report?year=2026')).body;
const y = year.rows.find(x => x.employeeName === 'Tariro Moyo');
check('the yearly summary adds each employee’s months', y.months === 2 && y.grossIncome === 1100 + 1200, y);
const periods = (await call('GET', '/api/payroll/paye/periods')).body;
check('periods list March and April', periods.length === 2 && periods[0].period === '2026-04', periods);
const last = (await call('GET', `/api/payroll/paye/employee/${emp}`)).body;
check('the latest saved figures come back for an employee', last.period === '2026-04' && last.salary === 1200, last);

// removing and boundaries
r = await call('DELETE', `/api/payroll/paye/records/${tariro.id}`);
check('a record can be deleted', r.status === 200 || r.status === 204, r);
r = await call('POST', '/api/payroll/paye/records', form({ employeeId: 999999999 }));
check('an employee from nowhere is refused', r.status === 400 || r.status === 404, r);
r = await call('POST', '/api/payroll/paye/records', { ...form(), employeeId: null });
check('no employee chosen is refused', r.status === 400, r);
r = await call('POST', '/api/payroll/paye/calculate', { ...form(), currencyCode: 'EUR' });
check('a currency with no table is refused', r.status === 400, r);
r = await call('GET', '/api/payroll/paye/report');
check('a report needs a month or a year', r.status === 400, r);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED'); process.exit(failures ? 1 : 0);
