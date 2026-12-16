// School fees, fuller: examination entries (ZIMSEC), trips with consent, hostels and beds, fee accounts, and the money going to the right accounts: API=http://localhost:8195 node tests/school-extras-smoke.mjs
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

const email = `schx-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `SchX ${run}`, companyName: 'Hillside High', baseCurrency: 'USD', fullName: 'Bursar', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Moyo Family', phone: '0771234567', paymentTermsDays: 14, active: true });
await call('POST', '/api/customers', { name: 'Ncube Family', paymentTermsDays: 14, active: true });
await call('POST', '/api/customers', { name: 'Dube Family', paymentTermsDays: 14, active: true });
const opts = async () => (await call('GET', '/api/school/options')).body;
let o = await opts();
const fam = n => o.guardians.find(g => g.name.startsWith(n)).id;
const tbRows = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tbRows()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;

// lists for exams and trips, and the student's information
check('exam boards, levels, Zimbabwean subjects and kinds of trip come from lists', o.examBoards.some(b => b.id === 'ZIMSEC') && o.examLevels.some(l => l.id === 'OLEVEL') && o.subjects.some(s => s.id === 'SHONA') && o.subjects.some(s => s.id === 'COMBINED_SCIENCE') && o.tripKinds.length >= 4, o.subjects?.length);
check('a school adds its own subject', (await call('POST', '/api/school/lists', { listKey: 'SUBJECT', name: 'Bible Studies' })).status === 200 && (await opts()).subjects.some(s => s.id === 'BIBLE_STUDIES'));
await call('POST', '/api/school/classes', { name: 'Form 4A', grade: 'FORM4' });
o = await opts();
const form4 = o.classes.find(c => c.name === 'Form 4A').id;
const kid = (first, last, guardianId, boarding, gender, extra = {}) => ({ firstName: first, lastName: last, gender, classId: form4, guardianId, boarding, dateOfBirth: '2010-02-02', idNumber: '63-123456 K 42', emergencyContact: 'Gogo Moyo', emergencyPhone: '0772000111', medicalNotes: 'Asthma', previousSchool: 'Hope Primary', ...extra });
for (const k of [kid('Rudo', 'Moyo', fam('Moyo'), 'BOARDER', 'F'), kid('Tino', 'Moyo', fam('Moyo'), 'BOARDER', 'M'), kid('Sipho', 'Ncube', fam('Ncube'), 'DAY', 'M'), kid('Nomsa', 'Dube', fam('Dube'), 'BOARDER', 'F')]) await call('POST', '/api/school/students', k);
const students = (await call('GET', '/api/school/students')).body.items;
const s = n => students.find(x => x.firstName === n);
check('the student record keeps ID number, emergency contact, medical notes and previous school', s('Rudo').idNumber === '63-123456 K 42' && s('Rudo').emergencyPhone === '0772000111' && s('Rudo').medicalNotes === 'Asthma' && s('Rudo').previousSchool === 'Hope Primary', s('Rudo'));

// ---- examination entries
const session = { board: 'ZIMSEC', examLevel: 'OLEVEL', name: 'November 2026 O-Level', examYear: 2026, feePerSubject: 25, lateFee: 10, currencyCode: 'USD', entryDeadline: day(20), centreNumber: '140123' };
check('exam session needs a fee', (await call('POST', '/api/school/exams/sessions', { ...session, feePerSubject: null })).status === 400);
check('exam session added', (await call('POST', '/api/school/exams/sessions', session)).status === 200);
const ses = (await call('GET', '/api/school/exams/sessions')).body.items[0].id;
const subjects = ['ENGLISH', 'MATHEMATICS', 'SHONA', 'COMBINED_SCIENCE', 'HISTORY'];
check('an unknown subject refused', (await call('POST', `/api/school/exams/sessions/${ses}/entries`, { studentIds: [s('Rudo').id], subjects: ['ASTROLOGY'] })).status === 400);
const entered = await call('POST', `/api/school/exams/sessions/${ses}/entries`, { studentIds: [s('Rudo').id, s('Tino').id, s('Sipho').id, s('Nomsa').id], subjects });
check('four candidates entered for five subjects each', entered.status === 200 && entered.body.entered === 4 && entered.body.late === false, entered.body);
check('entering again changes nothing', (await call('POST', `/api/school/exams/sessions/${ses}/entries`, { studentIds: [s('Rudo').id], subjects })).body.alreadyEntered === 1);
let ex = (await call('GET', `/api/school/exams/sessions/${ses}/entries`)).body;
check('fee is 25 for each of 5 subjects = 125, with the list the board needs', ex.entries.length === 4 && ex.entries.every(e => e.fee === 125 && e.subjectCount === 5) && ex.totals.fees === 500 && ex.totals.subjects === 20 && ex.entries[0].idNumber, ex.totals);
const rudoEntry = ex.entries.find(e => e.student === 'Rudo Moyo');
check('the board\'s candidate number is recorded', (await call('PUT', `/api/school/exams/entries/${rudoEntry.id}`, { candidateNumber: '1401230045' })).status === 200);
check('dropping a subject lowers the fee', (await call('PUT', `/api/school/exams/entries/${rudoEntry.id}`, { subjects: ['ENGLISH', 'MATHEMATICS', 'SHONA', 'HISTORY'] })).status === 200
  && (await call('GET', `/api/school/exams/sessions/${ses}/entries`)).body.entries.find(e => e.id === rudoEntry.id).fee === 100);
check('a withdrawn candidate is not billed', (await call('PUT', `/api/school/exams/entries/${ex.entries.find(e => e.student === 'Nomsa Dube').id}`, { status: 'WITHDRAWN' })).status === 200);
const billedEx = await call('POST', `/api/school/exams/sessions/${ses}/bill`, { post: true });
check('billed: one invoice for the Moyo family (two children) and one for the Ncubes', billedEx.status === 200 && billedEx.body.entries === 3 && billedEx.body.invoices === 2 && billedEx.body.amount === 350 && billedEx.body.posted === 2, billedEx);
check('exam fees are held as a liability for the board, not income', await bal('2280') === -350 && await bal('4130') === 0, [await bal('2280'), await bal('4130')]);
check('nothing is left to bill', (await call('POST', `/api/school/exams/sessions/${ses}/bill`, { post: true })).status === 400);
check('billed subjects cannot change', (await call('PUT', `/api/school/exams/entries/${rudoEntry.id}`, { subjects: ['ENGLISH'] })).status === 400 && (await call('PUT', `/api/school/exams/entries/${rudoEntry.id}`, { status: 'WITHDRAWN' })).status === 400);
ex = (await call('GET', `/api/school/exams/sessions/${ses}/entries`)).body;
check('the totals show billed and owing', ex.totals.billed === 350 && ex.totals.owing === 350 && ex.totals.collected === 0 && ex.totals.unbilled === 0, ex.totals);
check('the fee cannot change once billed', (await call('PUT', `/api/school/exams/sessions/${ses}`, { ...session, feePerSubject: 30 })).status === 400);
const late = { ...session, name: 'Late session', entryDeadline: day(-3) };
await call('POST', '/api/school/exams/sessions', late);
const lateId = (await call('GET', '/api/school/exams/sessions')).body.items.find(x => x.name === 'Late session').id;
const lateEntry = await call('POST', `/api/school/exams/sessions/${lateId}/entries`, { studentIds: [s('Sipho').id], subjects: ['ENGLISH', 'MATHEMATICS'] });
check('an entry after the deadline carries the late fee: 2 x 25 + 10', lateEntry.body.late === true && (await call('GET', `/api/school/exams/sessions/${lateId}/entries`)).body.entries[0].fee === 60);

// ---- trips
const trip = { name: 'Great Zimbabwe tour', kind: 'EDUCATIONAL', destination: 'Masvingo', tripDate: day(30), returnDate: day(31), costPerStudent: 40, currencyCode: 'USD', capacity: 2, consentDeadline: day(10), teacherInCharge: 'Mr Banda' };
check('trip added', (await call('POST', '/api/school/trips', trip)).status === 200);
const tripId = (await call('GET', '/api/school/trips')).body.items[0].id;
check('a trip cannot return before it leaves', (await call('POST', '/api/school/trips', { ...trip, name: 'Bad', returnDate: day(20) })).status === 400);
check('consent needs who gave it', (await call('POST', `/api/school/trips/${tripId}/entries`, { studentIds: [s('Rudo').id], consent: true })).status === 400);
check('booked with the parent\'s consent', (await call('POST', `/api/school/trips/${tripId}/entries`, { studentIds: [s('Rudo').id], consent: true, consentBy: 'Mrs Moyo' })).body.booked === 1);
check('booked without consent yet', (await call('POST', `/api/school/trips/${tripId}/entries`, { studentIds: [s('Tino').id], consent: false })).body.booked === 1);
check('the trip is full at two places', (await call('POST', `/api/school/trips/${tripId}/entries`, { studentIds: [s('Sipho').id], consent: true, consentBy: 'Mr Ncube' })).status === 400);
let te = (await call('GET', `/api/school/trips/${tripId}/entries`)).body;
check('the booking list shows consent, emergency contact and medical notes for the teacher', te.entries.length === 2 && te.entries.find(e => e.student === 'Rudo Moyo').consent === true && te.entries[0].medicalNotes === 'Asthma' && te.entries[0].emergencyPhone === '0772000111', te.entries);
const billedTrip = await call('POST', `/api/school/trips/${tripId}/bill`, { post: true });
check('only the student with consent is billed', billedTrip.status === 200 && billedTrip.body.students === 1 && billedTrip.body.amount === 40, billedTrip);
check('trip money is income of its own', await bal('4132') === -40);
const tinoBooking = te.entries.find(e => e.student === 'Tino Moyo');
check('consent is given later, then he is billed', (await call('PUT', `/api/school/trips/entries/${tinoBooking.id}`, { consent: true, consentBy: 'Mrs Moyo' })).status === 200 && (await call('POST', `/api/school/trips/${tripId}/bill`, { post: true })).body.amount === 40);
te = (await call('GET', `/api/school/trips/${tripId}/entries`)).body;
check('the trip is its own cost centre: its income is there to set the costs against', te.totals.ledgerIncome === 80 && te.totals.billed === 80 && te.totals.surplus === 80, te.totals);
check('a billed booking cannot be cancelled without a credit note', (await call('PUT', `/api/school/trips/entries/${tinoBooking.id}`, { status: 'CANCELLED' })).status === 400);

// ---- hostels and beds
check('hostels added: boys and girls', (await call('POST', '/api/school/hostels', { name: 'Hillside Boys', gender: 'M', capacity: 1, warden: 'Mr Sithole' })).status === 200 && (await call('POST', '/api/school/hostels', { name: 'Hillside Girls', gender: 'F', capacity: 2, warden: 'Mrs Zulu' })).status === 200);
o = await opts();
const boys = o.hostels.find(h => h.name === 'Hillside Boys').id, girls = o.hostels.find(h => h.name === 'Hillside Girls').id;
check('a day scholar has no bed', (await call('POST', '/api/school/accommodation', { studentId: s('Sipho').id, hostelId: boys, room: '1', bed: 'A' })).status === 400);
check('a girl cannot sleep in the boys\' hostel', (await call('POST', '/api/school/accommodation', { studentId: s('Rudo').id, hostelId: boys })).status === 400);
check('a boy is placed', (await call('POST', '/api/school/accommodation', { studentId: s('Tino').id, hostelId: boys, room: '1', bed: 'A' })).status === 200);
check('the hostel is full at one bed', (await call('POST', '/api/school/accommodation', { studentId: s('Rudo').id, hostelId: boys })).status === 400);
check('girls placed, a bed is taken once', (await call('POST', '/api/school/accommodation', { studentId: s('Rudo').id, hostelId: girls, room: '2', bed: 'B' })).status === 200 && (await call('POST', '/api/school/accommodation', { studentId: s('Nomsa').id, hostelId: girls, room: '2', bed: 'B' })).status === 400);
const places = (await call('GET', '/api/school/accommodation')).body.items;
check('who sleeps where', places.length === 2 && places.find(p => p.student === 'Rudo Moyo').hostel === 'Hillside Girls' && places[0].current, places);
check('a student has one place at a time', (await call('POST', '/api/school/accommodation', { studentId: s('Rudo').id, hostelId: girls, room: '3', bed: 'A' })).status === 400);
const occ = (await call('GET', '/api/school/reports/hostels')).body;
check('occupancy report', occ.find(h => h.hostel === 'Hillside Boys').percent === 100 && occ.find(h => h.hostel === 'Hillside Girls').free === 1, occ);
const nobed = (await call('GET', '/api/school/reports/boarders-without-bed')).body;
check('boarders without a bed are listed', nobed.length === 1 && nobed[0].student === 'Nomsa Dube', nobed);
check('the student list shows the hostel', (await call('GET', '/api/school/students')).body.items.find(x => x.firstName === 'Rudo').hostel === 'Hillside Girls');
check('a stay is ended with a last day', (await call('PUT', `/api/school/accommodation/${places.find(p => p.student === 'Tino Moyo').id}`, { studentId: s('Tino').id, hostelId: boys, toDate: day(-1) })).status === 200 && (await call('GET', '/api/school/reports/hostels')).body.find(h => h.hostel === 'Hillside Boys').free === 1);

// ---- which account each kind of fee goes to
const fa = (await call('GET', '/api/school/fee-accounts')).body;
check('every kind of fee has an account: boarding, examination fees and trips have their own', fa.find(f => f.feeType === 'BOARDING').account.startsWith('4131') && fa.find(f => f.feeType === 'EXAM').account.startsWith('2280') && fa.find(f => f.feeType === 'TRIP').account.startsWith('4132') && fa.find(f => f.feeType === 'TUITION').account.startsWith('4130'), fa);
await call('POST', '/api/school/terms', { name: 'Term 3 2026', termYear: 2026, startDate: day(-30), endDate: day(60), dueDate: day(-5) });
o = await opts();
const term = o.terms[0].id;
await call('POST', '/api/school/fees', { name: 'Tuition Form 4', feeType: 'TUITION', amount: 300, currencyCode: 'USD', grade: 'FORM4' });
await call('POST', '/api/school/fees', { name: 'Boarding', feeType: 'BOARDING', amount: 200, currencyCode: 'USD', boarding: 'BOARDER' });
check('term billing sends tuition and boarding to different accounts', (await call('POST', '/api/school/billing', { termId: term, post: true })).status === 200 && await bal('4130') === -1200 && await bal('4131') === -600, [await bal('4130'), await bal('4131')]);
const other = o.accounts.find(a => a.name.startsWith('4132'));
check('the school can send a kind of fee to another account', (await call('PUT', '/api/school/fee-accounts/TUITION', { accountId: other.id })).status === 200);
check('a non-income account is refused', (await call('PUT', '/api/school/fee-accounts/TUITION', { accountId: 1 })).status === 400);
check('an unknown kind of fee is not found', (await call('PUT', '/api/school/fee-accounts/NOTHING', { accountId: other.id })).status === 404);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
