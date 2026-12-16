// School fees: lists, terms, classes, students, fee structure, discounts, billing a term to families, receipts, arrears, reminders, reports: API=http://localhost:8195 node tests/school-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8195';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

const email = `school-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `School ${run}`, companyName: 'Hillside Academy', baseCurrency: 'USD', fullName: 'Bursar', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Moyo Family', phone: '0771234567', paymentTermsDays: 14, active: true });
await call('POST', '/api/customers', { name: 'Ncube Family', paymentTermsDays: 14, active: true });
const opts = async () => (await call('GET', '/api/school/options')).body;
const guardians = (await opts()).guardians;
const moyo = guardians.find(g => g.name.startsWith('Moyo')).id, ncube = guardians.find(g => g.name.startsWith('Ncube')).id;
const bank = (await call('GET', '/api/fleet/options')).body.accounts.find(a => a.name.startsWith('1110 '))?.id;

// lists
const o = await opts();
check('grades, fees, boarding come from lists', o.grades.some(g => g.id === 'FORM1') && o.feeTypes.some(f => f.id === 'TUITION') && o.boardings.some(b => b.id === 'BOARDER') && o.concessionKinds.length >= 4, o);
check('a new kind of fee is added by the school', (await call('POST', '/api/school/lists', { listKey: 'FEE_TYPE', name: 'Computer lab' })).status === 200 && (await opts()).feeTypes.some(f => f.id === 'COMPUTER_LAB'));
check('a rental list cannot be changed here', (await call('POST', '/api/school/lists', { listKey: 'METER_KIND', name: 'Steam' })).status === 400);

// terms and classes
const term = { name: 'Term 1 2027', termYear: 2027, startDate: day(-30), endDate: day(60), dueDate: day(-10) };
check('term added', (await call('POST', '/api/school/terms', term)).status === 200);
check('a duplicate term refused', (await call('POST', '/api/school/terms', term)).status === 400);
check('a term must end after it starts', (await call('POST', '/api/school/terms', { ...term, name: 'Bad', endDate: day(-40) })).status === 400);
const termId = (await opts()).terms[0].id;
check('classes added', (await call('POST', '/api/school/classes', { name: 'Form 1 Blue', grade: 'FORM1', teacher: 'Mrs Dube' })).status === 200 && (await call('POST', '/api/school/classes', { name: 'Grade 3A', grade: 'GRADE3' })).status === 200 && (await call('POST', '/api/school/classes', { name: 'Grade 4A', grade: 'GRADE4' })).status === 200);
check('an unknown grade refused', (await call('POST', '/api/school/classes', { name: 'Mystery', grade: 'FORM9' })).status === 400);
const classes = (await opts()).classes;
const form1 = classes.find(c => c.name === 'Form 1 Blue').id, grade3 = classes.find(c => c.name === 'Grade 3A').id, grade4 = classes.find(c => c.name === 'Grade 4A').id;

// students
const kid = (firstName, lastName, classId, guardianId, boarding) => ({ firstName, lastName, gender: 'F', classId, guardianId, boarding, dateOfBirth: '2012-05-01' });
check('student admitted with a number', (await call('POST', '/api/school/students', kid('Rudo', 'Moyo', form1, moyo, 'BOARDER'))).body.admissionNumber?.startsWith('STU/'));
check('brother in Grade 3', (await call('POST', '/api/school/students', kid('Tinashe', 'Moyo', grade3, moyo, 'DAY'))).status === 200);
check('another family', (await call('POST', '/api/school/students', kid('Sipho', 'Ncube', form1, ncube, 'DAY'))).status === 200);
check('a guardian must be a customer', (await call('POST', '/api/school/students', kid('X', 'Y', form1, 999999, 'DAY'))).status === 400);
check('unknown boarding status refused', (await call('POST', '/api/school/students', kid('X', 'Y', form1, moyo, 'WEEKLY'))).status === 400);
const students = (await call('GET', '/api/school/students')).body.items;
const rudo = students.find(s => s.firstName === 'Rudo'), tinashe = students.find(s => s.firstName === 'Tinashe');
check('student list shows class, grade and guardian', rudo.gradeName === 'Form 1' && rudo.guardian === 'Moyo Family' && rudo.boardingName === 'Boarder' && rudo.guardianPhone === '0771234567', rudo);

// fee structure and a discount
const fee = (name, feeType, amount, extra = {}) => call('POST', '/api/school/fees', { name, feeType, amount, currencyCode: 'USD', ...extra });
check('fees defined', (await fee('Tuition Form 1', 'TUITION', 500, { grade: 'FORM1' })).status === 200 && (await fee('Boarding', 'BOARDING', 300, { boarding: 'BOARDER' })).status === 200
  && (await fee('Tuition Grade 3', 'TUITION', 200, { grade: 'GRADE3' })).status === 200 && (await fee('Development levy', 'LEVY', 50)).status === 200);
check('an unknown fee type refused', (await fee('Bad', 'BRIBE', 5)).status === 400);
check('sibling discount of 10 percent', (await call('POST', '/api/school/concessions', { studentId: tinashe.id, kind: 'SIBLING', percent: 10, note: 'Second child' })).status === 200);
check('a discount over 100 refused', (await call('POST', '/api/school/concessions', { studentId: tinashe.id, kind: 'SIBLING', percent: 150 })).status === 400);

// billing
const prev = (await call('GET', `/api/school/billing/preview?termId=${termId}`)).body;
const net = n => prev.bills.find(b => b.student.startsWith(n)).net;
check('preview: boarder pays tuition, boarding and levy', net('Rudo') === 850, prev.bills);
check('preview: day pupil without boarding', net('Sipho') === 550);
check('preview: sibling discount applied', net('Tinashe') === 225 && prev.bills.find(b => b.student.startsWith('Tinashe')).discountPercent === 10);
check('preview: two families', prev.families === 2 && prev.totals[0].amount === 1625, prev.totals);
const billed = await call('POST', '/api/school/billing', { termId, post: true });
check('billed: one invoice for each family', billed.status === 200 && billed.body.students === 3 && billed.body.invoices === 2 && billed.body.posted === 2, billed);
check('nobody is billed twice', (await call('POST', '/api/school/billing', { termId, post: true })).status === 400);
const invoices = (await call('GET', '/api/trade/invoices')).body.items;
const moyoInv = invoices.find(i => i.partyId === moyo), ncubeInv = invoices.find(i => i.partyId === ncube);
check('the Moyo invoice covers both children', moyoInv.total === 1075 && ncubeInv.total === 550, invoices);
const tb = (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
check('tuition and levy are income of the school, boarding has its own account', tb.find(r => r.code === '4130')?.closing === -1325 && tb.find(r => r.code === '4131')?.closing === -300, [tb.find(r => r.code === '4130'), tb.find(r => r.code === '4131')]);
const stmt = (await call('GET', `/api/school/students/${tinashe.id}/statement`)).body;
check('student statement', stmt.rows.length === 1 && stmt.rows[0].billed === 225 && stmt.rows[0].owing === 225, stmt);

// receipts, arrears and reports
const pay = (partyId, documentId, amount) => call('POST', '/api/payments/receipts', { partyId, bankAccountId: bank, paymentDate: day(0), currencyCode: 'USD', amount, allocations: [{ documentId, amount }] });
check('the Ncube family pays in full', (await pay(ncube, ncubeInv.id, 550)).status === 200);
check('the Moyo family pays part', (await pay(moyo, moyoInv.id, 500)).status === 200);
const arrears = (await call('GET', `/api/school/reports/arrears?termId=${termId}&overdueOnly=true`)).body;
check('arrears: only the family that owes, with children and phone', arrears.length === 1 && arrears[0].guardian === 'Moyo Family' && arrears[0].owing === 575 && arrears[0].daysLate >= 9 && arrears[0].students.includes('Rudo') && arrears[0].phone === '0771234567', arrears);
const coll = (await call('GET', `/api/school/reports/collection?termId=${termId}`)).body;
const collected = coll.reduce((n, r) => n + r.collected, 0), billedTotal = coll.reduce((n, r) => n + r.billed, 0);
check('collection report', billedTotal === 1625 && Math.round(collected) === 1050, coll);
check('student owing follows the payments', Math.round((await call('GET', '/api/school/students')).body.items.find(s => s.firstName === 'Rudo').owing) > 0);
const dry = (await call('POST', '/api/school/reminders', { termId, dryRun: true })).body;
check('reminder preview names the family, the amount and the children', dry.families === 1 && dry.preview[0].text.includes('USD 575.00') && dry.preview[0].text.includes('Rudo Moyo') && dry.preview[0].text.includes('Hillside Academy'), dry);
check('reminders are refused when SMS is not on', (await call('POST', '/api/school/reminders', { termId })).status === 400);

// the overview, enrolment and the year end
const ov = (await call('GET', '/api/school/overview')).body;
check('overview', ov.students.active === 3 && ov.billedStudents === 3 && ov.unbilledStudents === 0 && ov.guardiansOverdue === 1 && ov.term.name === 'Term 1 2027', ov);
const enrol = (await call('GET', '/api/school/reports/enrolment')).body;
check('enrolment by grade and boarding', enrol.length === 3 && enrol.find(e => e.grade === 'Form 1' && e.boarding === 'Boarder')?.students === 1, enrol);
check('move a class up', (await call('POST', '/api/school/classes/promote', { fromClassId: grade3, toClassId: grade4 })).body.students === 1 && (await call('GET', '/api/school/students')).body.items.find(s => s.firstName === 'Tinashe').className === 'Grade 4A');
check('choose a class or completion, not both', (await call('POST', '/api/school/classes/promote', { fromClassId: form1, toClassId: grade4, graduate: true })).status === 400);
check('a student leaves with a reason from the list', (await call('PUT', `/api/school/students/${rudo.id}`, { ...kid('Rudo', 'Moyo', form1, moyo, 'BOARDER'), status: 'LEFT', exitReason: 'TRANSFER' })).status === 200
  && (await call('PUT', `/api/school/students/${rudo.id}`, { ...kid('Rudo', 'Moyo', form1, moyo, 'BOARDER'), status: 'LEFT' })).status === 400);
check('a closed term cannot be billed', (await call('PUT', `/api/school/terms/${termId}`, { ...term, status: 'CLOSED' })).status === 200 && (await call('POST', '/api/school/billing', { termId })).status === 400);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
