// A demonstration microfinance lender with loans at every stage of the credit file: one being appraised against a BMW, one approved with the agreement not yet sent,
// one waiting for the client's signature, one signed and ready to pay out, and a running loan with money paid ahead of time held for it. Everything is invented.
//
//   node tools/demo/loan-seed.mjs --api http://localhost:8195 --email owner@lender-demo.example --password ...
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const EMAIL = arg('email', 'owner@lender-demo.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);
let token, company, branch;
const failures = [];
async function call(method, path, body, form) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  if (body && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: form ?? (body && JSON.stringify(body)) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  if (res.status >= 300) failures.push(`${method} ${path}: ${res.status} ${String(text).slice(0, 200)}`);
  return parsed;
}
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
await call('POST', '/api/public/signup', { organisationName: 'Mutare Micro Finance', companyName: 'Mutare Micro Finance', baseCurrency: 'USD', fullName: 'Nyasha Chari', email: EMAIL, password: PASSWORD, modules: ['LOANS'] });
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD }))?.accessToken;
if (!token) { console.error('Could not sign in\n' + failures.join('\n')); process.exit(1); }
const me = await call('GET', '/api/me');
company = me.companyId; branch = me.companies[0].branches[0].id;
const options = await call('GET', '/api/lending/options');
const bank = options.accounts.find(a => a.name.startsWith('1110 ')).id;
for (const name of ['EcoCash', 'Mukuru', 'Cash', 'Bank transfer']) await call('POST', '/api/payment-methods', { name, accountId: bank, active: true });
const methods = (await call('GET', '/api/lending/options')).paymentMethods;
const ecocash = methods.find(m => m.name === 'EcoCash').id, mukuru = methods.find(m => m.name === 'Mukuru').id;

const terms = { feeType: 'PERCENT', feeValue: 7.5, interestRate: 10, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 6, penaltyType: 'PERCENT', penaltyRate: 2, penaltyBase: 'OVERDUE_INSTALMENT', penaltyFrequency: 'MONTHLY', graceDays: 3 };
await call('POST', '/api/lending/products', { name: 'Micro business loan', currencyCode: 'USD', minAmount: 100, maxAmount: 10000, ...terms, insurancePercent: 1, active: true, minCoverPct: 100, advancePolicy: 'HOLD', earlyFeePct: 5, requireAgreement: true, requireCreditReview: true, reminderDays: 3 });
await call('POST', '/api/lending/products', { name: 'Salary advance', currencyCode: 'USD', minAmount: 100, maxAmount: 3000, ...terms, insurancePercent: 1, active: true, minCoverPct: 0, advancePolicy: 'HOLD', earlyFeePct: 5, requireAgreement: true, requireCreditReview: false, reminderDays: 3 });
const product = (await call('GET', '/api/lending/products')).items.find(p => p.name === 'Micro business loan');

const client = async (firstName, middleName, lastName, nickname, phone, id, address) => {
  const made = await call('POST', '/api/lending/clients', { firstName, middleName, lastName, nickname, phone, nationalId: id, address, city: 'Mutare', employer: 'Self employed', monthlyIncome: 900 });
  await call('POST', `/api/lending/clients/${made.id}/decision`, { status: 'APPROVED' });
  return made.id;
};
const kin = (id, firstName, surname, relationship, phone, nationalId, address) => call('POST', `/api/lending/clients/${id}/next-of-kin`, { firstName, surname, relationship, phone, nationalId, address });
const guarantor = async (id, firstName, surname, phone, address, relationship, check) => {
  await call('POST', `/api/lending/clients/${id}/guarantors`, { firstName, surname, phone, address, relationship, nationalId: '63-' + Math.floor(100000 + Math.random() * 899999) + '-X-12' });
  if (check) {
    const g = (await call('GET', `/api/lending/clients/${id}`)).guarantors.at(-1);
    await call('POST', `/api/lending/clients/${id}/guarantors/${g.id}/verify`, { method: 'Phoned', note: 'Answered and read the details back', firstName, surname, address, phone });
  }
};
const quick = (await call('GET', '/api/lending/products')).items.find(p => p.name === 'Salary advance');
const apply = async (clientId, amount, purpose, firstDue, disburseOn, chosen = quick) => (await call('POST', '/api/lending/applications', { clientId, productId: chosen.id, amount, currencyCode: 'USD', purpose, firstDueDate: firstDue, terms })).id;
const sign = async (id, name) => {
  const form = new FormData(); form.set('signedOn', day(0)); form.set('signedBy', name); form.set('witness', 'Nyasha Chari');
  await call('POST', `/api/lending/applications/${id}/agreement/signed`, null, form);
};

// 1. Tendai: asking for 5,000 against a BMW, being appraised
const tendai = await client('Tendai', 'Paul', 'Moyo', 'TP', '0772 111 222', '63-111222-A-45', '12 Fife Avenue, Mutare');
await kin(tendai, 'Grace', 'Moyo', 'Wife', '0772 333 444', '63-445566-B-11', '12 Fife Avenue, Mutare');
await guarantor(tendai, 'Farai', 'Dube', '0772 555 666', '3 Samora Machel Avenue, Mutare', 'Brother', true);
await call('POST', `/api/lending/clients/${tendai}/collateral`, { collateralType: 'Motor vehicle', description: 'BMW 320i, white, 2012', reference: 'AEW 2908', value: 8500, currencyCode: 'USD', ownerName: 'Tendai Paul Moyo', conditionNote: 'Fair, serviced' });
await call('POST', `/api/lending/clients/${tendai}/collateral`, { collateralType: 'Household goods', description: 'Samsung fridge and 55 inch TV', value: 1700, currencyCode: 'USD' });
const a1 = await apply(tendai, 5000, 'Stock for the hardware shop', day(30), undefined, product);
const col = (await call('GET', `/api/lending/clients/${tendai}`)).collateral;
await call('PUT', `/api/lending/applications/${a1}/pledges`, { collateralIds: col.map(c => c.id) });
await call('PUT', `/api/lending/applications/${a1}/appraisal`, { businessType: 'Hardware shop', yearsInBusiness: 4, monthsAssessed: 'July, August, September', businessVisitOn: day(-2), homeVisitOn: day(-2), monthlySales: 14000, purchases: 7000, operatingCosts: 1200,
  otherIncome: 650, householdExpenses: 1536, otherInstalments: 0, bsCash: 600, bsBank: 400, bsStock: 5500, bsBusinessFixed: 7000, bsHouseholdFixed: 6500, bsBusinessCreditors: 0, bsLongTerm: 0, guarantorIncome: 1450, guarantorDebt: 0,
  bureauReport: 'FCB: good', creditRegister: 'Nil', tradeReferences: 'Two suppliers confirm regular payment', competitiveAdvantage: 'Nearest hardware shop is 6 km away', visitedOn: day(-2), businessVerified: true, homeVerified: true,
  fieldNote: 'Shop open, good stock seen, books kept in an exercise book' });
const sheet = (await call('GET', `/api/lending/applications/${a1}/appraisal`));
const ratings = {};
sheet.criteria.forEach((k, i) => { if (k.auto === null) ratings[k.id] = [4, 3, 4, 3, 5, 3, 4][i % 7]; });
await call('PUT', `/api/lending/applications/${a1}/appraisal`, { ratings });
// field photographs, then sent to credit
import { deflateSync, crc32 } from 'node:zlib';
const png = (w, h, [r, g, b]) => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; const shade = 1 - (y / h) * 0.35; raw[o] = r * shade; raw[o + 1] = g * shade; raw[o + 2] = b * shade; } }
  const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, crc]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
for (const [category, caption, colour] of [['Business premises', 'Hardware shop on the main road', [200, 120, 60]], ['Stock', 'Cement, paint and tools on the shelves', [90, 130, 170]], ['Home', 'Family home, Dangamvura', [110, 160, 110]], ['Paying bills (receipts)', 'ZESA and rates receipts, all up to date', [170, 150, 90]]]) {
  const f = new FormData(); f.set('category', category); f.set('caption', caption); f.set('file', new Blob([png(480, 300, colour)], { type: 'image/png' }), 'visit.png');
  await call('POST', `/api/lending/applications/${a1}/photos`, null, f);
}
await call('POST', `/api/lending/applications/${a1}/submit-to-credit`);
// a credit officer, who looks at it next
const menus = (await call('GET', '/api/menu-catalogue')).flatMap(x => x.modules.map(m => m.id));
const role = (await call('POST', '/api/roles', { name: 'Credit officer', menus, permissions: ['LON.APPLICATION.VIEW', 'LON.CLIENT.VIEW', 'LON.CREDIT.VIEW', 'LON.CREDIT.EDIT', 'LON.PIPELINE.VIEW', 'LON.ACTIVITY.VIEW', 'LON.PORTFOLIO.VIEW'] }))?.id;
const creditUser = (await call('POST', '/api/users', { email: 'credit@' + EMAIL.split('@')[1], fullName: 'Rufaro Mlambo (credit officer)', password: PASSWORD, active: true }))?.id;
await call('POST', '/api/access', { userId: creditUser, branchId: null, roleId: role });

// 2. Rudo: approved, paying out to EcoCash, agreement not sent
const rudo = await client('Rudo', null, 'Ncube', null, '0773 222 111', '63-222333-C-12', '45 Aerodrome Road, Mutare');
await kin(rudo, 'Peter', 'Ncube', 'Husband', '0773 999 000', '63-777888-D-22', '45 Aerodrome Road, Mutare');
await guarantor(rudo, 'Sibongile', 'Moyo', '0712 456 789', '10 Chimanimani Road, Mutare', 'Sister', true);
const a2 = await apply(rudo, 1200, 'Buying and selling clothes', day(30));
await call('POST', `/api/lending/applications/${a2}/approve`, {});
await call('PUT', `/api/lending/applications/${a2}/payout`, { paymentMethodId: ecocash, details: 'EcoCash 0773 222 111, Rudo Ncube' });

// 3. Farai: agreement sent, waiting for the signature, wants Mukuru
const farai = await client('Farai', 'Joseph', 'Mutasa', 'Jose', '0774 777 888', '63-333444-E-33', '8 Hobhouse Road, Mutare');
await kin(farai, 'Memory', 'Mutasa', 'Mother', '0774 111 000', '63-100200-F-44', '8 Hobhouse Road, Mutare');
const a3 = await apply(farai, 800, 'Poultry feed', day(30));
await call('POST', `/api/lending/applications/${a3}/approve`, {});
await call('PUT', `/api/lending/applications/${a3}/payout`, { paymentMethodId: mukuru, details: 'Mukuru: Farai Joseph Mutasa, ID 63-333444-E-33, collects in Mutare' });
await call('POST', `/api/lending/applications/${a3}/agreement/send`, { via: 'WhatsApp', inform: false });

// 4. Chipo: signed, ready to pay out
const chipo = await client('Chipo', null, 'Zhou', null, '0775 123 321', '63-444555-G-55', '22 Dangamvura, Mutare');
await kin(chipo, 'Tonderai', 'Zhou', 'Brother', '0775 444 321', '63-101010-H-66', '22 Dangamvura, Mutare');
await guarantor(chipo, 'Alice', 'Zhou', '0775 000 999', '22 Dangamvura, Mutare', 'Mother', true);
const a4 = await apply(chipo, 600, 'Tuckshop stock', day(30));
await call('POST', `/api/lending/applications/${a4}/approve`, {});
await call('PUT', `/api/lending/applications/${a4}/payout`, { paymentMethodId: ecocash, details: 'EcoCash 0775 123 321' });
await call('POST', `/api/lending/applications/${a4}/agreement/send`, { via: 'In person', inform: false });
await sign(a4, 'Chipo Zhou');

// 5. Nomsa: a running loan, first instalment paid, and money paid ahead of time held for the next ones
const nomsa = await client('Nomsa', null, 'Sibanda', null, '0776 333 222', '63-555666-J-77', '3 Sakubva Road, Mutare');
await kin(nomsa, 'Sipho', 'Sibanda', 'Husband', '0776 000 111', '63-909090-K-88', '3 Sakubva Road, Mutare');
const a5 = await apply(nomsa, 1500, 'Hair salon equipment', day(-10));
await call('POST', `/api/lending/applications/${a5}/approve`, {});
await call('PUT', `/api/lending/applications/${a5}/payout`, { paymentMethodId: ecocash, details: 'EcoCash 0776 333 222' });
await call('POST', `/api/lending/applications/${a5}/agreement/send`, { via: 'In person', inform: false });
await sign(a5, 'Nomsa Sibanda');
await call('POST', `/api/lending/applications/${a5}/disburse`, { date: day(-40) });
await call('POST', `/api/lending/applications/${a5}/repayments`, { accountId: bank, date: day(-8), amount: 400 });
await call('POST', `/api/lending/applications/${a5}/repayments`, { accountId: bank, date: day(-1), amount: 1000, reference: 'EcoCash 7HG2K91' });

// 6. Tatenda: a loan two months in, nothing paid; the loan officer has called, promised dates and follow-ups
const tatenda = await client('Tatenda', null, 'Gumbo', null, '0774 888 111', '63-121212-M-14', '22 Chikanga Road, Mutare');
await kin(tatenda, 'Rumbi', 'Gumbo', 'Wife', '0774 777 000', '63-343434-N-15', '22 Chikanga Road, Mutare');
const a6 = await apply(tatenda, 800, 'Welding machine and rods', day(-40));
await call('POST', `/api/lending/applications/${a6}/approve`, {});
await call('PUT', `/api/lending/applications/${a6}/payout`, { paymentMethodId: ecocash, details: 'EcoCash 0774 888 111' });
await call('POST', `/api/lending/applications/${a6}/agreement/send`, { via: 'In person', inform: false });
await sign(a6, 'Tatenda Gumbo');
await call('POST', `/api/lending/applications/${a6}/disburse`, { date: day(-70) });
await call('POST', '/api/lending/activities', { applicationId: a6, kind: 'Phone call', occurredAt: day(-5) + 'T10:30', outcome: 'Client says the welding orders were slow; will pay half when the Chitungwiza job is paid', promiseDate: day(4), promiseAmount: 150, followUpOn: day(2) });
await call('POST', '/api/lending/activities', { applicationId: a5, kind: 'Field visit', outcome: 'Salon busy, six customers in an hour. Stock and equipment as in the appraisal', followUpOn: day(7) });
await call('POST', '/api/lending/tasks', { title: 'Take the new loan forms to the Sakubva market traders', dueOn: day(1) });
await call('POST', '/api/lending/reminders/run');

if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration lender "Mutare Micro Finance" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
