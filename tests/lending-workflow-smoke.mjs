// The road of a loan: assessed in the field, sent to credit, reviewed by a credit officer, approved, offer letter, signed, paid out; the loan officer's pipeline,
// photographs, tasks and activities, and reminders. node tests/lending-workflow-smoke.mjs (API=http://localhost:8195)
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, ho;
function check(name, ok, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + String(JSON.stringify(detail)).slice(0, 500)}`); }
async function call(method, path, body, o = {}) {
  const headers = { Authorization: `Bearer ${o.token ?? token}` };
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = o.branch === undefined ? ho : o.branch; if (headers['X-Branch-Id'] === null) delete headers['X-Branch-Id']; }
  if (body && !o.form) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: o.form ?? (body && JSON.stringify(body)) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* plain */ }
  return { status: res.status, body: parsed };
}
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const email = `flow-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Flow ${run}`, companyName: 'Flow Lender', baseCurrency: 'USD', fullName: 'Loan Officer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; ho = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY', startDate: `${new Date().getFullYear()}-01-01` });
const bank = (await call('GET', '/api/lending/options')).body.accounts.find(a => a.name.startsWith('1110 ')).id;
check('the new screens are there', ['LON.PIPELINE.VIEW', 'LON.CREDIT.EDIT', 'LON.ACTIVITY.CREATE', 'LON.DOCREQ.EDIT'].every(p => me.permissions.includes(p)), me.permissions.filter(p => p.startsWith('LON')));

// ---- a credit officer who is someone else
const menus = (await call('GET', '/api/menu-catalogue')).body.flatMap(x => x.modules.map(m => m.id));
const role = (await call('POST', '/api/roles', { name: 'Credit officer', menus, permissions: ['LON.APPLICATION.VIEW', 'LON.CREDIT.VIEW', 'LON.CREDIT.EDIT', 'LON.PIPELINE.VIEW', 'LON.ACTIVITY.VIEW'] })).body.id;
const user = (await call('POST', '/api/users', { email: `credit-${run}@example.test`, fullName: 'Credit Officer', password, active: true })).body.id;
await call('POST', '/api/access', { userId: user, branchId: null, roleId: role });
const ct = (await call('POST', '/api/public/login', { identifier: `credit-${run}@example.test`, password })).body.accessToken;

// ---- a civil servant asks for 900 over 4 months
const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 5, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 4, penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
check('a product can ask for credit review and set a reminder', (await call('POST', '/api/lending/products', { name: 'Civil servant loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true, requireCreditReview: true, reminderDays: 2 })).status === 200);
const prod = (await call('GET', '/api/lending/products')).body.items.find(p => p.name === 'Civil servant loan');
check('and they are kept', prod.requireCreditReview === true && prod.reminderDays === 2, prod);
const cid = (await call('POST', '/api/lending/clients', { firstName: 'Chipo', lastName: 'Zhou', phone: '0772333444', nationalId: `ID-${run}-9`, address: '7 Borrowdale Rd', city: 'Harare', employer: 'Ministry of Education', monthlyIncome: 1400 })).body.id;
await call('POST', `/api/lending/clients/${cid}/guarantors`, { firstName: 'Brian', surname: 'Zhou', nationalId: '63-111111-A-11', phone: '0772 888 777', address: '9 Avondale', relationship: 'Brother' });
await call('POST', `/api/lending/clients/${cid}/decision`, { status: 'APPROVED' });
const loan = (await call('POST', '/api/lending/applications', { clientId: cid, productId: prod.id, amount: 900, currencyCode: 'USD', purpose: 'Stock for a tuck shop', firstDueDate: day(30), terms })).body.id;
let j = (await call('GET', `/api/lending/applications/${loan}/journey`)).body;
check('the loan starts at assessment, with seven steps', j.stage === 'ASSESSMENT' && j.steps.length === 7 && j.steps[0].state === 'current', j);
let pipe = (await call('GET', '/api/lending/pipeline?mine=true')).body;
const stageRows = key => pipe.stages.find(s => s.key === key);
check('it shows in the officer\'s pipeline under pending assessment, with its amount', stageRows('ASSESSMENT').rows.some(r => r.id === loan && r.amountApplied === 900 && r.client === 'Chipo Zhou'), stageRows('ASSESSMENT'));
check('the pipeline totals each stage', stageRows('ASSESSMENT').count >= 1 && stageRows('ASSESSMENT').total >= 900 && pipe.stages.length === 7, pipe.stages.map(s => [s.key, s.count]));
check('approving is refused until credit has been through it', (await call('POST', `/api/lending/applications/${loan}/approve`, {})).body.detail?.includes('credit review'));

// ---- the field visit: the 5 Cs and photographs
const early = await call('POST', `/api/lending/applications/${loan}/submit-to-credit`);
check('sending to credit is refused without a finished appraisal and photographs', early.status === 400 && early.body.detail.includes('appraisal') && early.body.detail.includes('photograph'), early.body);
await call('PUT', `/api/lending/applications/${loan}/appraisal`, { businessType: 'Tuck shop', yearsInBusiness: 3, monthlySales: 3000, purchases: 1500, operatingCosts: 300, otherIncome: 1400, householdExpenses: 600, bsCash: 200, bsStock: 1500, bsBusinessFixed: 1200, bsHouseholdFixed: 3000, guarantorIncome: 1500, businessVisitOn: day(-1), homeVisitOn: day(-1), businessVerified: true, homeVerified: true });
const sheet = (await call('GET', `/api/lending/applications/${loan}/appraisal`)).body;
const ratings = {};
for (const k of sheet.criteria) if (k.auto === null) ratings[k.id] = 4;
const scored = (await call('PUT', `/api/lending/applications/${loan}/appraisal`, { ratings })).body;
check('the 5 Cs are rated and give a score the lender considers', scored.score.score >= 55 && scored.score.decision === 'CONSIDER', scored.score);
const noPhotos = await call('POST', `/api/lending/applications/${loan}/submit-to-credit`);
check('photographs are still needed', noPhotos.status === 400 && noPhotos.body.detail.includes('photograph') && !noPhotos.body.detail.includes('appraisal'), noPhotos.body);
const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9])], { type: 'image/jpeg' });
const upload = async (category, blob = jpeg) => { const f = new FormData(); f.set('category', category); f.set('caption', 'Front of the shop'); f.set('file', blob, 'shop.jpg'); return call('POST', `/api/lending/applications/${loan}/photos`, null, { form: f }); };
check('a photo of a made-up kind is refused', (await upload('Selfie')).status === 400);
check('a file that is not a picture is refused', (await upload('Business premises', new Blob(['hello'], { type: 'text/plain' }))).status === 400);
check('a photo of the business is kept', (await upload('Business premises')).status === 200 && (await upload('Home')).status === 200);
const photos = (await call('GET', `/api/lending/applications/${loan}/photos`)).body;
check('photos are listed with their kind and who took them', photos.length === 2 && photos[0].category === 'Business premises' && photos[0].takenBy, photos);
const img = await fetch(`${BASE}/api/lending/photos/${photos[0].id}`, { headers: { Authorization: `Bearer ${token}`, 'X-Company-Id': company, 'X-Branch-Id': ho } });
check('and can be opened', img.status === 200 && img.headers.get('content-type') === 'image/jpeg', img.status);

// ---- sent to credit
const sent = await call('POST', `/api/lending/applications/${loan}/submit-to-credit`);
check('the loan officer sends it to credit', sent.status === 200 && sent.body.stage === 'CREDIT', sent.body);
check('it cannot be sent twice', (await call('POST', `/api/lending/applications/${loan}/submit-to-credit`)).status === 400);
pipe = (await call('GET', '/api/lending/pipeline')).body;
check('the pipeline moves it to pending credit review', stageRows('CREDIT').rows.some(r => r.id === loan) && !stageRows('ASSESSMENT').rows.some(r => r.id === loan));
check('still not approvable', (await call('POST', `/api/lending/applications/${loan}/approve`, {})).status === 400);
let n = (await call('GET', '/api/notifications', null, { token: ct })).body;
check('the credit officer is told a loan is waiting', n.some(x => x.title === 'Loans waiting for credit review' && x.count >= 1), n);

// ---- the credit officer
const review = (await call('GET', `/api/lending/applications/${loan}/credit-review`, null, { token: ct })).body;
check('the review shows the client\'s record, other open applications, the checklist and what stops it', review.history.length === 0 && Array.isArray(review.pending) && review.documents.length === 7 && review.issues.length > 0, review);
check('missing documents block the recommendation', review.issues.some(i => i.level === 'BLOCK' && i.text.includes('Documents are missing')), review.issues);
check('a loan officer who is also the preparer cannot review his own', (await call('POST', `/api/lending/applications/${loan}/credit-review/recommend`, { note: 'ok' })).body.detail?.includes('someone other'));
const early2 = await call('POST', `/api/lending/applications/${loan}/credit-review/recommend`, { note: 'Looks fine' }, { token: ct });
check('the credit officer cannot recommend with documents missing', early2.status === 400 && early2.body.detail.includes('Documents'), early2.body);
const tick = review.documents.map(d => ({ itemId: d.itemId, received: true, note: null }));
const ticked = await call('PUT', `/api/lending/applications/${loan}/credit-docs`, { items: tick }, { token: ct });
check('the documents are ticked off', ticked.status === 200 && ticked.body.documents.every(d => d.received), ticked.body);
const back = await call('POST', `/api/lending/applications/${loan}/credit-review/return`, { note: 'Add the guarantor payslip' }, { token: ct });
check('the credit officer can send it back with a reason', back.status === 200 && back.body.state.creditStatus === 'RETURNED', back.body);
j = (await call('GET', `/api/lending/applications/${loan}/journey`)).body;
check('and it returns to the loan officer at assessment, showing why', j.stage === 'ASSESSMENT' && j.returned && j.creditNote === 'Add the guarantor payslip', j);
n = (await call('GET', '/api/notifications')).body;
check('the loan officer is told it came back', n.some(x => x.title === 'Loans credit sent back to you'), n);
check('sent again', (await call('POST', `/api/lending/applications/${loan}/submit-to-credit`)).status === 200);
const blocked = (await call('GET', `/api/lending/applications/${loan}/credit-review`, null, { token: ct })).body;
check('documents ticked earlier are still ticked', blocked.documents.every(d => d.received) && blocked.clear === true, blocked.issues);
const rec = await call('POST', `/api/lending/applications/${loan}/credit-review/recommend`, { note: 'Good payer, security covers, recommend' }, { token: ct });
check('the credit officer recommends', rec.status === 200 && rec.body.state.creditStatus === 'RECOMMENDED' && rec.body.state.creditBy, rec.body.state);
j = (await call('GET', `/api/lending/applications/${loan}/journey`)).body;
check('and it moves to pending approval', j.stage === 'APPROVAL', j);
n = (await call('GET', '/api/notifications')).body;
check('the approver is told one is waiting', n.some(x => x.title === 'Loans waiting for approval'), n);

// ---- approval, offer letter, signature, pay out
check('approved', (await call('POST', `/api/lending/applications/${loan}/approve`, {})).status === 200);
j = (await call('GET', `/api/lending/applications/${loan}/journey`)).body;
check('it waits for the offer letter', j.stage === 'OFFER', j);
await call('POST', '/api/payment-methods', { name: 'EcoCash', accountId: bank, active: true });
const ecocash = (await call('GET', '/api/lending/options')).body.paymentMethods.find(m => m.name === 'EcoCash').id;
await call('PUT', `/api/lending/applications/${loan}/payout`, { paymentMethodId: ecocash, details: 'EcoCash 0772333444' });
const g = (await call('GET', `/api/lending/clients/${cid}`)).body.guarantors[0];
await call('POST', `/api/lending/clients/${cid}/guarantors/${g.id}/verify`, { method: 'Phoned', firstName: 'Brian', surname: 'Zhou', phone: '0772888777', address: '9 Avondale' });
check('the offer letter goes out', (await call('POST', `/api/lending/applications/${loan}/agreement/send`, { via: 'In person', inform: false })).status === 200);
check('it waits for the signature', (await call('GET', `/api/lending/applications/${loan}/journey`)).body.stage === 'SIGNATURE');
const sign = new FormData(); sign.set('signedOn', day(0)); sign.set('signedBy', 'Chipo Zhou');
check('signed', (await call('POST', `/api/lending/applications/${loan}/agreement/signed`, null, { form: sign })).status === 200);
check('it waits for finance to pay out', (await call('GET', `/api/lending/applications/${loan}/journey`)).body.stage === 'DISBURSEMENT');
n = (await call('GET', '/api/notifications')).body;
check('finance is told a signed loan is ready', n.some(x => x.title === 'Signed loans ready to pay out'), n);
check('paid out', (await call('POST', `/api/lending/applications/${loan}/disburse`, { date: day(0) })).status === 200);
check('the loan is running', (await call('GET', `/api/lending/applications/${loan}/journey`)).body.stage === 'RUNNING' && (await call('GET', '/api/lending/pipeline')).body.stages.find(s => s.key === 'RUNNING').count >= 1);

// ---- activities and tasks
check('the activity types are the lender\'s own list', (await call('GET', '/api/lending/lists/activity/options')).body.some(t => t.name === 'Phone call'));
check('an activity of a made-up type is refused', (await call('POST', '/api/lending/activities', { applicationId: loan, kind: 'Telepathy' })).status === 400);
check('an activity needs a loan or a client', (await call('POST', '/api/lending/activities', { kind: 'Phone call' })).status === 400);
const act = await call('POST', '/api/lending/activities', { applicationId: loan, kind: 'Phone call', outcome: 'Client says salary comes on the 25th', promiseDate: day(10), promiseAmount: 300, followUpOn: day(3) });
check('a call is recorded with the client\'s promise and a follow-up date', act.status === 200, act.body);
let acts = (await call('GET', `/api/lending/activities?applicationId=${loan}`)).body.items;
check('it is listed against the loan', acts.length === 1 && acts[0].kind === 'Phone call' && acts[0].promiseAmount === 300 && acts[0].officer === 'Loan Officer', acts);
let tasks = (await call('GET', '/api/lending/tasks')).body;
check('the follow-up and the promise each made a task', tasks.tasks.filter(t => t.loan).length === 2 && tasks.tasks.some(t => t.dueOn === day(3)) && tasks.tasks.some(t => t.dueOn === day(10) && t.title.includes('promised')), tasks.tasks);
check('a task cannot point at a client that is not this company\'s', (await call('POST', '/api/lending/tasks', { title: 'Sneaky', dueOn: day(0), clientId: 999999999 })).status === 404);
const mine = await call('POST', '/api/lending/tasks', { title: 'Visit the tuck shop', dueOn: day(0), clientId: cid });
check('an officer adds his own task', mine.status === 200);
check('a task is done with a note', (await call('POST', `/api/lending/tasks/${mine.body.id}/done`, { note: 'Visited, stock looks fine' })).status === 200);
tasks = (await call('GET', '/api/lending/tasks?status=DONE')).body;
check('and moves to done', tasks.tasks.length === 1 && tasks.tasks[0].doneNote === 'Visited, stock looks fine');

// ---- reminders: an instalment due in two days, one due today, one a week late
check('a product without credit review', (await call('POST', '/api/lending/products', { name: 'Quick loan', currencyCode: 'USD', minAmount: 100, maxAmount: 5000, ...terms, active: true, reminderDays: 2 })).status === 200);
const quick = (await call('GET', '/api/lending/products')).body.items.find(p => p.name === 'Quick loan');
const running = async (firstDue, on = day(0)) => {
  const id = (await call('POST', '/api/lending/applications', { clientId: cid, productId: quick.id, amount: 400, currencyCode: 'USD', purpose: 'Reminder test', firstDueDate: firstDue, terms })).body.id;
  await call('POST', `/api/lending/applications/${id}/approve`, {});
  await call('POST', `/api/lending/applications/${id}/disburse`, { accountId: bank, date: on, paymentMethodId: ecocash });
  return id;
};
const soon = await running(day(2)), today = await running(day(0)), weekLate = await running(day(-7), day(-30));
const rem = (await call('POST', '/api/lending/reminders/run')).body;
check('the officer gets a task for what is due today and for what is late', rem.tasks === 2, rem);
const due = (await call('GET', '/api/lending/tasks')).body.tasks.filter(t => t.automatic);
check('named with the client and the instalment', due.length === 2 && due.some(t => t.title.startsWith('Collect today')) && due.some(t => t.title.startsWith('Overdue 7 days')), due);
n = (await call('GET', '/api/notifications')).body;
check('and the officer is told what is due today and what is overdue', n.some(x => x.title === 'Instalments due today on your loans') && n.some(x => x.title === 'Your loans with instalments overdue') && n.some(x => x.title === 'Your follow-up tasks due today or late'), n);
const rem2 = (await call('POST', '/api/lending/reminders/run')).body;
check('and running it again sends nothing twice', rem2.sms === 0 && rem2.tasks === 0, rem2);

// ---- how the officer is doing
const sum = (await call('GET', '/api/lending/activities/summary')).body;
const mineRow = sum.find(s => s.officer === 'Loan Officer');
check('the manager sees each officer: loans held, money out, arrears nobody has called about, calls made, open tasks', mineRow && mineRow.running === 4 && mineRow.inArrears === 1 && mineRow.untouched === 1 && mineRow.activities === 1 && mineRow.openTasks >= 2 && mineRow.outstanding > 0, sum);
check('a credit officer cannot add activities', (await call('POST', '/api/lending/activities', { applicationId: loan, kind: 'Phone call' }, { token: ct })).status === 403);
check('lists are the lender\'s own: add a photo type', (await call('POST', '/api/lending/lists/photo', { name: 'Neighbours' })).status === 200 && (await call('GET', '/api/lending/lists/photo/options')).body.some(x => x.name === 'Neighbours'));
check('and a duplicate is refused', (await call('POST', '/api/lending/lists/photo', { name: 'Neighbours' })).status === 400);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
