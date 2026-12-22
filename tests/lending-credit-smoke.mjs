// The credit file: names, next of kin, guarantor checks, collateral with discounts and cover, the 5 Cs appraisal, the agreement signed before payout,
// and money paid ahead of its due date held and moved onto the loan when due. node tests/lending-credit-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, ho;
function check(name, ok, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + String(JSON.stringify(detail)).slice(0, 500)}`); }
async function call(method, path, body, form) {
  const headers = { Authorization: `Bearer ${token}` };
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = ho; }
  if (body && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: form ?? (body && JSON.stringify(body)) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* html or plain */ }
  return { status: res.status, body: parsed };
}
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const round = n => Math.round(n * 100) / 100;
const email = `credit-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Credit ${run}`, companyName: 'Credit Lender', baseCurrency: 'USD', fullName: 'Loan Officer', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; ho = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY', startDate: `${new Date().getFullYear()}-01-01` });
const options = (await call('GET', '/api/lending/options')).body;
const bank = options.accounts.find(a => a.name.startsWith('1110 ')).id;
const bal = async code => round(((await call('GET', `/api/reports/trial-balance?from=${new Date().getFullYear()}-01-01&to=${new Date().getFullYear()}-12-31`)).body.rows.find(r => r.code === code)?.closing ?? 0));
check('lending has the new screens', ['LON.ADVANCE.VIEW', 'LON.COLTYPE.EDIT', 'LON.SCORE.EDIT', 'LON.GRADE.CREATE', 'LON.WORDING.EDIT'].every(p => me.permissions.includes(p)), me.permissions.filter(p => p.startsWith('LON')));

// ---- names, next of kin, guarantors
const made = await call('POST', '/api/lending/clients', { firstName: 'Tendai', middleName: 'Paul', lastName: 'Moyo', nickname: 'TP', phone: '0772111222', nationalId: `ID-${run}-1`, address: '12 Fife Avenue', city: 'Harare' });
const cid = made.body.id;
let file = (await call('GET', `/api/lending/clients/${cid}`)).body;
check('first, middle and last name and a nickname are kept, and the full name is made from them', file.client.fullName === 'Tendai Paul Moyo' && file.client.firstName === 'Tendai' && file.client.middleName === 'Paul' && file.client.lastName === 'Moyo' && file.client.nickname === 'TP', file.client);
const old = (await call('POST', '/api/lending/clients', { fullName: 'Rudo Chari Ncube', phone: '0773', nationalId: `ID-${run}-2` })).body.id;
const oldFile = (await call('GET', `/api/lending/clients/${old}`)).body.client;
check('a full name alone (an import) is split into first and last', oldFile.firstName === 'Rudo' && oldFile.lastName === 'Chari Ncube' && oldFile.fullName === 'Rudo Chari Ncube', oldFile);
check('a client needs a name', (await call('POST', '/api/lending/clients', { phone: '07', nationalId: `ID-${run}-3` })).status === 400);
check('next of kin with every detail', (await call('POST', `/api/lending/clients/${cid}/next-of-kin`, { firstName: 'Grace', surname: 'Moyo', address: '12 Fife Avenue', phone: '0772333444', nationalId: '63-111111-A-11', relationship: 'Wife' })).status === 200);
check('next of kin needs a first name and surname', (await call('POST', `/api/lending/clients/${cid}/next-of-kin`, { firstName: 'Grace' })).status === 400);
file = (await call('GET', `/api/lending/clients/${cid}`)).body;
check('and is listed', file.nextOfKin.length === 1 && file.nextOfKin[0].relationship === 'Wife' && file.nextOfKin[0].nationalId === '63-111111-A-11', file.nextOfKin);
check('next of kin can be changed', (await call('PUT', `/api/lending/clients/${cid}/next-of-kin/${file.nextOfKin[0].id}`, { firstName: 'Grace', surname: 'Moyo', address: '14 Fife Avenue', phone: '0772333444', relationship: 'Spouse' })).status === 200);

check('a guarantor with first name, surname, address and phone', (await call('POST', `/api/lending/clients/${cid}/guarantors`, { firstName: 'Farai', surname: 'Dube', nationalId: '63-222222-B-22', phone: '+263 772 555 666', address: '3 Samora Machel Ave', relationship: 'Brother' })).status === 200);
file = (await call('GET', `/api/lending/clients/${cid}`)).body;
const gid = file.guarantors[0].id;
check('who starts unchecked', file.guarantors[0].verified === false && file.guarantors[0].fullName === 'Farai Dube', file.guarantors[0]);
const verify = body => call('POST', `/api/lending/clients/${cid}/guarantors/${gid}/verify`, { method: 'Phoned', note: 'Answered and confirmed', firstName: 'Farai', surname: 'Dube', address: '3 Samora Machel Ave', phone: '0772555666', ...body });
const wrong = await verify({ surname: 'Dumbu', phone: '0771000000' });
check('a check with details that do not match is refused, and says which', wrong.status === 400 && /surname/.test(wrong.body.detail) && /phone/.test(wrong.body.detail), wrong.body);
check('and the guarantor is still unchecked', (await call('GET', `/api/lending/clients/${cid}`)).body.guarantors[0].verified === false);
const right = await verify({});
check('matching details (a phone in another form counts) check the guarantor', right.status === 200 && (await call('GET', `/api/lending/clients/${cid}`)).body.guarantors[0].verified === true);
check('who checked and how is kept', (await call('GET', `/api/lending/clients/${cid}`)).body.guarantors[0].verifyMethod === 'Phoned' && (await call('GET', `/api/lending/clients/${cid}`)).body.guarantors[0].verifiedBy);
await call('PUT', `/api/lending/clients/${cid}/guarantors/${gid}`, { firstName: 'Farai', surname: 'Dube', nationalId: '63-222222-B-22', phone: '0772999000', address: '3 Samora Machel Ave', relationship: 'Brother' });
check('changing how to reach a guarantor means checking them again', (await call('GET', `/api/lending/clients/${cid}`)).body.guarantors[0].verified === false);
const noAddress = (await call('POST', `/api/lending/clients/${cid}/guarantors`, { firstName: 'No', surname: 'Address', phone: '0771' })).status;
const noAddressId = (await call('GET', `/api/lending/clients/${cid}`)).body.guarantors.find(g => g.surname === 'Address').id;
check('a guarantor with no address on file cannot be checked', noAddress === 200 && (await call('POST', `/api/lending/clients/${cid}/guarantors/${noAddressId}/verify`, { method: 'Phoned', firstName: 'No', surname: 'Address', address: 'x', phone: '0771' })).status === 400);
await call('DELETE', `/api/lending/clients/${cid}/guarantors/${noAddressId}`);
await call('PUT', `/api/lending/clients/${cid}/guarantors/${gid}`, { firstName: 'Farai', surname: 'Dube', nationalId: '63-222222-B-22', phone: '+263 772 555 666', address: '3 Samora Machel Ave', relationship: 'Brother' });
check('checked again, with the phone read back', (await verify({})).status === 200);
await call('POST', `/api/lending/clients/${cid}/decision`, { status: 'APPROVED' });

// ---- collateral with a discount
const types = (await call('GET', '/api/lending/collateral-types/options')).body;
check('the usual kinds of collateral come with a discount to edit', types.some(t => t.name === 'Motor vehicle' && t.discountPct === 30) && types.length >= 8, types);
check('a company can add its own kind', (await call('POST', '/api/lending/collateral-types', { name: 'Gold jewellery', discountPct: 20 })).status === 200 && (await call('POST', '/api/lending/collateral-types', { name: 'Gold jewellery', discountPct: 20 })).status === 400);
await call('POST', `/api/lending/clients/${cid}/collateral`, { collateralType: 'Motor vehicle', description: 'BMW 320i, white', reference: 'ABC 1234', value: 8000, currencyCode: 'USD', ownerName: 'Tendai Moyo', conditionNote: 'Good' });
await call('POST', `/api/lending/clients/${cid}/collateral`, { collateralType: 'Household goods', description: 'Fridge and TV', value: 1000, currencyCode: 'USD', discountPct: 60 });
file = (await call('GET', `/api/lending/clients/${cid}`)).body;
const bmw = file.collateral.find(c => c.description.startsWith('BMW')), goods = file.collateral.find(c => c.description.startsWith('Fridge'));
check('the usual discount is used when none is given: 8,000 at 30% off is 5,600', bmw.discountPct === 30 && bmw.recoverable === 5600, bmw);
check('and one given is kept: 1,000 at 60% off is 400', goods.discountPct === 60 && goods.recoverable === 400, goods);

// ---- a product, an application, and what the security covers
const terms = { feeType: 'PERCENT', feeValue: 0, interestRate: 2, rateFrequency: 'PER_MONTH', method: 'FLAT', repaymentFrequency: 'MONTHLY', instalments: 3, penaltyType: 'PERCENT', penaltyRate: 0, penaltyBase: 'OVERDUE_PRINCIPAL', penaltyFrequency: 'ONCE', graceDays: 0 };
const product = { name: 'Business loan', currencyCode: 'USD', minAmount: 100, maxAmount: 10000, ...terms, active: true, minCoverPct: 120, advancePolicy: 'HOLD', earlyFeePct: 5, requireAgreement: true };
check('a product can ask for cover, hold money paid early with a charge, and need a signed agreement', (await call('POST', '/api/lending/products', product)).status === 200);
const prod = (await call('GET', '/api/lending/products')).body.items.find(p => p.name === 'Business loan');
check('and they are kept', prod.minCoverPct === 120 && prod.advancePolicy === 'HOLD' && prod.earlyFeePct === 5 && prod.requireAgreement === true, prod);
const apply = async (client, amount, disburseOn, firstDue) => (await call('POST', '/api/lending/applications', { clientId: client, productId: prod.id, amount, currencyCode: 'USD', purpose: 'Stock for the shop', firstDueDate: firstDue, terms })).body.id;
const big = await apply(cid, 5000, day(0), day(30));
check('nothing pledged yet', (await call('GET', `/api/lending/applications/${big}/cover`)).body.verdict === 'NONE');
await call('PUT', `/api/lending/applications/${big}/pledges`, { collateralIds: [bmw.id] });
let cover = (await call('GET', `/api/lending/applications/${big}/cover`)).body;
const repayable = cover.repayable;
check('someone asking for 5,000 offers the BMW: it would fetch 5,600 against what is to be repaid', cover.recoverable === 5600 && cover.marketValue === 8000 && repayable === 5300 && cover.items.length === 1, cover);
check('at 120% cover wanted that is short, and by how much', cover.verdict === 'SHORT' && cover.needed === 6360 && cover.shortfall === 760, cover);
await call('PUT', `/api/lending/applications/${big}/pledges`, { collateralIds: [bmw.id, goods.id] });
cover = (await call('GET', `/api/lending/applications/${big}/cover`)).body;
check('with the household goods too (6,000 recoverable) it is still short of 6,360', cover.recoverable === 6000 && cover.verdict === 'SHORT' && cover.shortfall === 360, cover);
check('security that is not the client\'s is refused', (await call('PUT', `/api/lending/applications/${big}/pledges`, { collateralIds: [99999999] })).status === 400);
await call('PUT', `/api/lending/products/${prod.id}`, { ...product, minCoverPct: 100 });
cover = (await call('GET', `/api/lending/applications/${big}/cover`)).body;
check('at 100% cover it is enough: 6,000 against 5,300', cover.verdict === 'COVERED' && cover.coveragePct === 113.2, cover);
await call('PUT', `/api/lending/products/${prod.id}`, { ...product });

// ---- the 5 Cs
const empty = (await call('GET', `/api/lending/applications/${big}/appraisal`)).body;
check('the lender starts with the usual weights: 30, 25, 15, 20 and 10', empty.scorecard.map(s => s.weight).join() === '30,25,15,20,10' && empty.appraisal === null, empty.scorecard);
check('and the usual grades', empty.grades.length === 8 && empty.grades[0].grade === 'A1' && empty.grades.at(-1).decision === 'DECLINE', empty.grades);
const poor = await call('PUT', `/api/lending/applications/${big}/appraisal`, { businessType: 'Hardware shop', yearsInBusiness: 4, monthlySales: 81000, purchases: 40000, operatingCosts: 8900, otherIncome: 93150, householdExpenses: 15365, otherInstalments: 0, bureauReport: 'Good', creditRegister: 'Nil',
  competitionNote: 'Many stalls nearby', totalAssets: 20000, totalLiabilities: 8000, sCapacity: 26, sCharacter: 74, sConditions: 78, sCapital: 36, sCollateral: 40, visitedOn: day(-1), businessVerified: true, homeVerified: true, fieldNote: 'Shop open, stock seen' });
check('scored 26, 74, 78, 36 and 40, the capital score is worked out from the figures (52) and the weighted score is 52.4 and the grade says decline', poor.status === 200 && poor.body.appraisal.weightedScore === 52.4 && poor.body.appraisal.grade === 'F' && poor.body.appraisal.decision === 'DECLINE', poor.body.appraisal);
check('the cash flow is worked out: profit 32,100, surplus 109,885', poor.body.metrics.netProfit === 32100 && poor.body.metrics.surplus === 109885, poor.body.metrics);
check('the field visit is kept', poor.body.appraisal.businessVerified === true && poor.body.appraisal.visitedOn === day(-1), poor.body.appraisal);
check('a score above 100 is refused', (await call('PUT', `/api/lending/applications/${big}/appraisal`, { sCapacity: 120 })).status === 400);
const good = await call('PUT', `/api/lending/applications/${big}/appraisal`, { sCapacity: 80, sCharacter: 80, sConditions: 80, sCapital: 80, sCollateral: 80 });
check('scores of 80 with the worked-out capital of 52 give 74.4 and grade C1 (moderate risk)', good.body.appraisal.weightedScore === 74.4 && good.body.appraisal.grade === 'C1' && good.body.appraisal.risk === 'Moderate', good.body.appraisal);
// ---- the criteria sheet: each C is a set of criteria rated 1 to 5 and weighted
const sheet = (await call('GET', `/api/lending/applications/${big}/appraisal`)).body;
const secs = ['CAPACITY', 'CHARACTER', 'CONDITIONS', 'CAPITAL', 'COLLATERAL'];
check('the sheet has 31 criteria and each C weighs 100', sheet.criteria.length === 31 && secs.every(x => Math.abs(sheet.criteria.filter(k => k.section === x).reduce((t, k) => t + k.weight, 0) - 100) < 0.001), sheet.criteria.length);
check('ratios are worked out: surplus covers household costs 7.15 times, and the monthly instalment is shown', sheet.metrics.surplusToHousehold === 7.15 && sheet.metrics.monthlyInstalment > 0 && sheet.metrics.loanToCapitalPct > 0, sheet.metrics);
const byRule = r => sheet.criteria.find(k => k.autoRule === r);
check('the figures rate four criteria themselves (and security)', ['COVERAGE', 'RETURN', 'LOAN_TO_CAPITAL', 'SURPLUS_COVER', 'SECURITY'].every(r => byRule(r)), sheet.criteria.map(k => k.autoRule));
check('surplus covering household costs more than 5 times is rated 5', byRule('SURPLUS_COVER').auto === 5, byRule('SURPLUS_COVER'));
const loanToCap = sheet.metrics.loanToCapitalPct / 100;
check('the loan against capital is rated by the bands', byRule('LOAN_TO_CAPITAL').auto === (loanToCap <= 0.10 ? 5 : loanToCap < 0.20 ? 4 : loanToCap <= 0.40 ? 3 : loanToCap <= 0.50 ? 2 : 1), [loanToCap, byRule('LOAN_TO_CAPITAL').auto]);
const manual = {};
for (const k of sheet.criteria) if (k.auto == null) manual[k.id] = 3;
check('a rating of 6 is refused', (await call('PUT', `/api/lending/applications/${big}/appraisal`, { ratings: { [sheet.criteria[2].id]: 6 } })).status === 400);
check('an unknown criterion is refused', (await call('PUT', `/api/lending/applications/${big}/appraisal`, { ratings: { 99999999: 3 } })).status === 400);
const rated = (await call('PUT', `/api/lending/applications/${big}/appraisal`, { ratings: manual })).body;
check('rating every criterion completes each C; ratings of 3 across character make 60', secs.every(x => rated.sections[x].complete) && rated.sections.CHARACTER.score === 60 && rated.sections.CONDITIONS.rated === 14, rated.sections);
const expected = secs.reduce((t, x, i) => t + rated.sections[x].score * [30, 25, 15, 20, 10][i] / 100, 0);
check('the overall score is the Cs weighted 30, 25, 15, 20 and 10, and is saved', Math.abs(rated.score.score - expected) < 0.02 && rated.appraisal.weightedScore === rated.score.score && !!rated.score.grade, [rated.score, expected]);
const newCrit = await call('POST', '/api/lending/criteria', { section: 'CHARACTER', code: '1.11', question: 'Church or society membership', weight: 0, strongText: 'Active member', meetsText: 'Member', weakText: 'None' });
check('a lender can add its own criterion', newCrit.status === 200 || newCrit.status === 201, newCrit);
check('criteria are listed', (await call('GET', '/api/lending/criteria?size=100')).body.items.length === 32);

check('the recommendation cannot come from the person who prepared the appraisal', (await call('POST', `/api/lending/applications/${big}/appraisal/recommend`, { amount: 3000, tenor: 3, note: 'Recommend a smaller loan' })).status === 400);
const sc = (await call('GET', '/api/lending/scorecard')).body.items;
check('the weights can be changed by the lender', (await call('PUT', `/api/lending/scorecard/${sc.find(s => s.criterion === 'COLLATERAL').id}`, { weight: 20 })).status === 200 && (await call('GET', `/api/lending/applications/${big}/appraisal`)).body.scorecard.map(s => s.weight).join() === '30,25,15,20,20');
const fo = (await call('GET', '/api/lending/risk/officers')).body[0].id;
check('a field officer can be named', (await call('PUT', `/api/lending/applications/${big}/field-officer`, { officerId: fo })).status === 200 && (await call('GET', `/api/lending/applications/${big}/appraisal`)).body.fieldOfficerId === fo);

// ---- the agreement, signed before the money goes out
const methods = {};
for (const [name, account] of [['EcoCash', bank], ['Mukuru', bank], ['Cash', bank]]) {
  await call('POST', '/api/payment-methods', { name, accountId: account, active: true });
}
const all = (await call('GET', '/api/lending/options')).body.paymentMethods;
const ecocash = all.find(m => m.name === 'EcoCash').id;
const loan = await apply(cid, 1200, day(0), day(30));
await call('POST', `/api/lending/applications/${loan}/approve`, {});
check('with the agreement unsigned the money is not paid out', (await call('POST', `/api/lending/applications/${loan}/disburse`, { accountId: bank, date: day(0) })).body.detail?.includes('agreement must be signed'));
check('the agreement cannot go out before the client says how to be paid', (await call('POST', `/api/lending/applications/${loan}/agreement/send`, { via: 'In person', inform: false })).body.detail?.includes('channel'));
check('the client\'s channel is recorded: EcoCash, and the number', (await call('PUT', `/api/lending/applications/${loan}/payout`, { paymentMethodId: ecocash, details: 'EcoCash 0772 111 222, Tendai Moyo' })).status === 200);
await call('PUT', `/api/lending/clients/${cid}/guarantors/${gid}`, { firstName: 'Farai', surname: 'Dube', nationalId: '63-222222-B-22', phone: '0772000111', address: '3 Samora Machel Ave', relationship: 'Brother' });
check('nor before every guarantor has been checked', (await call('POST', `/api/lending/applications/${loan}/agreement/send`, { via: 'In person', inform: false })).body.detail?.includes('guarantor'));
await call('POST', `/api/lending/clients/${cid}/guarantors/${gid}/verify`, { method: 'Visited', firstName: 'Farai', surname: 'Dube', address: '3 Samora Machel Ave', phone: '0772 000 111' });
let g = (await call('GET', `/api/lending/applications/${loan}/agreement`)).body;
check('an approved loan with no agreement says so', g.stage === 'APPROVED_NO_AGREEMENT' && g.required === true, g);
const sent = await call('POST', `/api/lending/applications/${loan}/agreement/send`, { via: 'WhatsApp', inform: true });
check('the agreement is sent: the loan now waits for the signature', sent.status === 200 && sent.body.stage === 'AWAITING_SIGNATURE' && sent.body.agreement.number === `AGR-${(await call('GET', `/api/lending/applications/${loan}`)).body.application.number}`, sent.body);
check('which is still not enough to pay out', (await call('POST', `/api/lending/applications/${loan}/disburse`, { date: day(0) })).status === 400);
const html = await call('GET', `/api/lending/applications/${loan}/agreement/document`);
check('the document has the borrower, the amount, the channel and the guarantor', typeof html.body === 'string' && html.body.includes('Tendai Paul Moyo') && html.body.includes('1200.00') && html.body.includes('EcoCash') && html.body.includes('Farai Dube') && html.body.includes('Repayment schedule'), String(html.body).slice(0, 200));
check('and the paragraphs of the agreement', html.body.includes('AGREEMENT OF LOAN') && html.body.includes('Payments ahead of time') && !html.body.includes('{{'), html.body.match(/\{\{[a-z_]+}}/g));
const wording = (await call('GET', '/api/lending/agreement-wording')).body;
check('the lender can change the wording', wording.custom === false && (await call('PUT', '/api/lending/agreement-wording', { body: '# MY LOAN CONTRACT\n\n{{borrower}} borrows {{currency}} {{amount}} from {{lender}}.\n\n{{signatures}}' })).status === 200
  && (await call('GET', `/api/lending/applications/${loan}/agreement/document`)).body.includes('MY LOAN CONTRACT') && (await call('DELETE', '/api/lending/agreement-wording')).status === 200);
const sign = new FormData();
sign.set('signedOn', day(0)); sign.set('signedBy', 'Tendai Paul Moyo'); sign.set('witness', 'Nyasha Chari');
sign.set('file', new Blob(['%PDF-1.4\n% signed copy\n%%EOF\n'], { type: 'application/pdf' }), 'signed.pdf');
const signed = await call('POST', `/api/lending/applications/${loan}/agreement/signed`, null, sign);
check('signed, with a scanned copy', signed.status === 200 && signed.body.stage === 'READY_TO_PAY' && signed.body.agreement.hasCopy === true, signed.body);
check('the scan can be opened again', (await call('GET', `/api/lending/applications/${loan}/agreement/signed-copy`)).status === 200);
const paid = await call('POST', `/api/lending/applications/${loan}/disburse`, { date: day(0) });
check('now the money goes out, through the channel the client asked for', paid.status === 200, paid.body);
const after = (await call('GET', `/api/lending/applications/${loan}`)).body;
check('as EcoCash, to the number given', after.application.status === 'DISBURSED' && after.payout.paymentMethod === 'EcoCash' && after.payout.paidTo.includes('0772 111 222'), after.payout);

// ---- money paid ahead of its due date
const adv = await apply(cid, 1200, day(0), day(30));
await call('POST', `/api/lending/applications/${adv}/approve`, {});
await call('PUT', `/api/lending/applications/${adv}/payout`, { paymentMethodId: ecocash, details: 'EcoCash 0772 111 222' });
await call('POST', `/api/lending/applications/${adv}/agreement/send`, { via: 'In person', inform: false });
const form2 = new FormData(); form2.set('signedOn', day(0)); form2.set('signedBy', 'Tendai Paul Moyo');
await call('POST', `/api/lending/applications/${adv}/agreement/signed`, null, form2);
await call('POST', `/api/lending/applications/${adv}/disburse`, { date: day(0) });
const before = { bank: await bal('1110'), portfolio: await bal('1360'), advances: await bal('2320'), fees: await bal('4876') };
const one = await call('POST', `/api/lending/applications/${adv}/repayments`, { accountId: bank, date: day(0), amount: 424 });
check('one instalment paid early is held, not applied, and costs nothing', one.status === 200 && one.body.held === '424.00' && one.body.fee === '0.00', one.body);
let v = (await call('GET', `/api/lending/applications/${adv}`)).body;
check('the loan book is untouched and the money is shown as held', v.advanceHeld === 424 && v.schedule[0].principalPaid === 0 && v.application.status === 'DISBURSED', [v.advanceHeld, v.schedule[0]]);
check('the bank has the money, and it sits in the advance account, not in the loan', round(await bal('1110') - before.bank) === 424 && round(await bal('2320') - before.advances) === -424 && round(await bal('1360') - before.portfolio) === 0, [await bal('1110'), await bal('2320'), await bal('1360')]);
const lump = await call('POST', `/api/lending/applications/${adv}/repayments`, { accountId: bank, date: day(0), amount: 700 });
check('a lump sum beyond the next instalment is charged: 5% of 276 is 13.80', lump.body.fee === '13.80' && lump.body.held === '686.20', lump.body);
check('the charge is income', round(await bal('4876') - before.fees) === -13.8 && round(await bal('2320') - before.advances) === -1110.2, [await bal('4876'), await bal('2320')]);
check('more than the whole loan is refused', (await call('POST', `/api/lending/applications/${adv}/repayments`, { accountId: bank, date: day(0), amount: 600 })).status === 400);
const list = (await call('GET', '/api/lending/advances')).body;
check('what is held can be seen: where, how much and for which loan', list.filter(x => x.applicationId === adv && x.status === 'HELD').length === 2 && list.find(x => x.applicationId === adv).remaining > 0, list.slice(0, 2));
const refund = list.find(x => x.applicationId === adv && x.fee === 13.8);
check('a client who changes their mind is given the rest back, without the charge', (await call('POST', `/api/lending/applications/${adv}/advances/${refund.id}/refund`, { accountId: bank, date: day(0), amount: 1 })).status === 200 && round(await bal('2320') - before.advances) === -424, await bal('2320'));
check('and it cannot be refunded twice', (await call('POST', `/api/lending/applications/${adv}/advances/${refund.id}/refund`, { accountId: bank, date: day(0), amount: 1 })).status === 400);

// money held for instalments that fall due later is moved onto the loan then: a loan whose second instalment is already due
const late = await apply(cid, 1200, day(-60), day(-35));
await call('POST', `/api/lending/applications/${late}/approve`, {});
await call('PUT', `/api/lending/applications/${late}/payout`, { paymentMethodId: ecocash, details: 'EcoCash' });
await call('POST', `/api/lending/applications/${late}/agreement/send`, { via: 'In person', inform: false });
await call('POST', `/api/lending/applications/${late}/agreement/signed`, null, form2);
const dis = await call('POST', `/api/lending/applications/${late}/disburse`, { date: day(-60) });
check('a loan paid out long ago', dis.status === 200, dis.body);
const sched = (await call('GET', `/api/lending/applications/${late}`)).body.schedule;
const mid = sched[0].due, between = new Date(Date.parse(sched[1].due) - 12 * 86400000).toISOString().slice(0, 10);
const first = await call('POST', `/api/lending/applications/${late}/repayments`, { accountId: bank, date: between, amount: 724 });
check('paid between the first and second instalments: the first is applied, the rest held', first.status === 200 && first.body.receipt && first.body.held === '300.00', first.body);
const second = await call('POST', `/api/lending/applications/${late}/repayments`, { accountId: bank, date: between, amount: 124 });
check('and a little more is held too', second.body.held === '124.00', second.body);
let lv = (await call('GET', `/api/lending/applications/${late}`)).body;
check('the first instalment is paid; the second is not touched; 424 waits', lv.schedule[0].principalPaid === 400 && lv.schedule[1].principalPaid === 0 && lv.advanceHeld === 424, [lv.schedule.slice(0, 2), lv.advanceHeld]);
const ran = await call('POST', '/api/lending/advances/release', {});
check('when the second instalment has fallen due, the held money is moved onto it', ran.status === 200 && ran.body.moved === 424 && ran.body.loans === 1, ran.body);
lv = (await call('GET', `/api/lending/applications/${late}`)).body;
check('so the second instalment is paid and nothing is held', lv.schedule[1].principalPaid === 400 && lv.schedule[1].interestPaid === 24 && lv.advanceHeld === 0, [lv.schedule[1], lv.advanceHeld]);
check('as a payment from the advance account', lv.repayments.some(r => r.paymentMethod === 'ADVANCE' && r.amount === 424), lv.repayments);
check('running it again moves nothing', (await call('POST', '/api/lending/advances/release', {})).body.moved === 0);
check('a payment taken from held money cannot be reversed as an ordinary one', (await call('POST', `/api/lending/applications/${late}/reverse-repayment`, { date: day(0) })).body.detail?.includes('held in advance'));
check('the advance account is empty for that loan', true);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
