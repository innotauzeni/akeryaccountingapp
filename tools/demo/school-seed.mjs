// Prepares a demonstration school for the school fees video: Hillside Academy, a primary and secondary school with ten families, twenty-two students in six classes, a fee structure,
// some sibling discounts and a bursary, and a billed and part-paid term behind it so that the arrears report has something to say. The coming term (Term 1 2027) is NOT made:
// the video adds it, sets a fee for it and bills it on screen. Everything is invented.
//
//   node tools/demo/school-seed.mjs --api http://localhost:8195 --company "Hillside Academy" --email bursar@hillside-demo.example
//
// Options: --password (random if left out, printed at the end)
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Hillside Academy');
const EMAIL = arg('email', 'bursar@hillside-demo.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);

let token, company, branch;
const failures = [];
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const must = async (what, p) => { const r = await p; if (r.status >= 300) failures.push(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 220)}`); return r; };
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

await must('signup', call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Grace Mutendi', email: EMAIL, password: PASSWORD }));
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD })).body?.accessToken;
if (!token) { console.error('Could not sign in'); process.exit(1); }
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await must('chart', call('POST', '/api/accounts/standard'));
await must('period', call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }));

const families = ['Moyo', 'Ncube', 'Dube', 'Sibanda', 'Chikwanha', 'Mutasa', 'Phiri', 'Banda', 'Nkomo', 'Zhou'];
for (const [i, f] of families.entries()) await must('family ' + f, call('POST', '/api/customers', { name: `${f} Family`, phone: `077100${String(i + 1).padStart(4, '0')}`, paymentTermsDays: 14, active: true }));
const options = async () => (await call('GET', '/api/school/options')).body;
let o = await options();
const family = n => o.guardians.find(g => g.name.startsWith(n)).id;

for (const [name, grade, teacher] of [['Grade 5A', 'GRADE5', 'Mr Banda'], ['Grade 6A', 'GRADE6', 'Mrs Zulu'], ['Grade 7A', 'GRADE7', 'Mr Chuma'], ['Form 1 Blue', 'FORM1', 'Mrs Dube'], ['Form 1 Red', 'FORM1', 'Mr Sithole'], ['Form 2 Blue', 'FORM2', 'Mrs Ncube']])
  await must('class ' + name, call('POST', '/api/school/classes', { name, grade, teacher }));
o = await options();
const cls = n => o.classes.find(c => c.name === n).id;

await must('term 3', call('POST', '/api/school/terms', { name: 'Term 3 2026', termYear: 2026, startDate: day(-105), endDate: day(-10), dueDate: day(-90) }));
o = await options();
const term3 = o.terms.find(t => t.name === 'Term 3 2026').id;

for (const [name, feeType, amount, extra] of [['Tuition Grade 5', 'TUITION', 180, { grade: 'GRADE5' }], ['Tuition Grade 6', 'TUITION', 190, { grade: 'GRADE6' }], ['Tuition Grade 7', 'TUITION', 200, { grade: 'GRADE7' }],
  ['Tuition Form 1', 'TUITION', 320, { grade: 'FORM1' }], ['Tuition Form 2', 'TUITION', 330, { grade: 'FORM2' }], ['Boarding', 'BOARDING', 250, { boarding: 'BOARDER' }], ['Development levy', 'LEVY', 40, {}], ['Sports and clubs', 'SPORTS', 25, {}]])
  await must('fee ' + name, call('POST', '/api/school/fees', { name, feeType, amount, currencyCode: 'USD', ...extra }));

const kids = [
  ['Tinashe', 'Moyo', 'M', 'Grade 5A', 'Moyo', 'DAY'], ['Rudo', 'Moyo', 'F', 'Form 1 Blue', 'Moyo', 'BOARDER'], ['Sipho', 'Ncube', 'M', 'Grade 7A', 'Ncube', 'DAY'], ['Thandi', 'Ncube', 'F', 'Grade 5A', 'Ncube', 'DAY'],
  ['Farai', 'Dube', 'M', 'Form 2 Blue', 'Dube', 'BOARDER'], ['Nyasha', 'Dube', 'F', 'Grade 6A', 'Dube', 'DAY'], ['Tendai', 'Sibanda', 'M', 'Form 1 Red', 'Sibanda', 'DAY'], ['Chiedza', 'Sibanda', 'F', 'Grade 7A', 'Sibanda', 'DAY'],
  ['Tatenda', 'Chikwanha', 'M', 'Form 1 Blue', 'Chikwanha', 'BOARDER'], ['Vimbai', 'Chikwanha', 'F', 'Grade 6A', 'Chikwanha', 'DAY'], ['Takudzwa', 'Mutasa', 'M', 'Form 2 Blue', 'Mutasa', 'DAY'], ['Anesu', 'Phiri', 'M', 'Grade 5A', 'Phiri', 'DAY'],
  ['Rutendo', 'Phiri', 'F', 'Grade 7A', 'Phiri', 'DAY'], ['Kuda', 'Banda', 'M', 'Form 1 Red', 'Banda', 'FLEXI'], ['Mazvita', 'Banda', 'F', 'Grade 6A', 'Banda', 'DAY'], ['Nomsa', 'Nkomo', 'F', 'Form 1 Blue', 'Nkomo', 'BOARDER'],
  ['Bongani', 'Nkomo', 'M', 'Grade 5A', 'Nkomo', 'DAY'], ['Lindiwe', 'Zhou', 'F', 'Grade 7A', 'Zhou', 'DAY'], ['Tapiwa', 'Zhou', 'M', 'Form 2 Blue', 'Zhou', 'DAY'], ['Shamiso', 'Mutasa', 'F', 'Grade 6A', 'Mutasa', 'DAY'],
  ['Munashe', 'Dube', 'M', 'Grade 5A', 'Dube', 'DAY'], ['Ruvimbo', 'Sibanda', 'F', 'Form 1 Red', 'Sibanda', 'DAY'],
];
for (const [firstName, lastName, gender, klass, fam, boarding] of kids)
  await must('student ' + firstName, call('POST', '/api/school/students', { firstName, lastName, gender, classId: cls(klass), guardianId: family(fam), boarding, dateOfBirth: '2013-03-12', admittedOn: day(-400) }));
const students = (await call('GET', '/api/school/students?size=200')).body.items;
const kid = n => students.find(s => s.firstName === n).id;
for (const n of ['Thandi', 'Chiedza', 'Munashe', 'Ruvimbo']) await must('sibling ' + n, call('POST', '/api/school/concessions', { studentId: kid(n), kind: 'SIBLING', percent: 10, note: 'Second child at the school' }));
await must('bursary', call('POST', '/api/school/concessions', { studentId: kid('Nomsa'), kind: 'BURSARY', percent: 50, note: 'Church bursary' }));

// term 3 was billed three months ago: some families paid, some paid part, some have not paid
const billed = await must('bill term 3', call('POST', '/api/school/billing', { termId: term3, post: true }));
const invoices = (await call('GET', '/api/trade/invoices?size=200')).body.items;
const bank = (await call('GET', '/api/fleet/options')).body.accounts.find(a => a.name.startsWith('1110 '))?.id;
let i = 0;
for (const inv of invoices.sort((a, b) => a.id - b.id)) {
  const share = [1, 0.5, 0][i++ % 3];
  if (share > 0) await must('receipt', call('POST', '/api/payments/receipts', { partyId: inv.partyId, bankAccountId: bank, paymentDate: day(-60), currencyCode: 'USD', amount: Math.round(inv.total * share * 100) / 100, allocations: [{ documentId: inv.id, amount: Math.round(inv.total * share * 100) / 100 }] }));
}

if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration school "${COMPANY}" is ready (${billed.body?.students ?? 0} students billed for Term 3 2026).\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
