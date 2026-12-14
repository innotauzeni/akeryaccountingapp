// Builds a demo building-supplies company with a working CRM: three salespeople, leads from different sources, deals at every stage, wins and
// losses over several months, deals gone quiet, follow-ups, notes, customers, quotations and an unpaid invoice. Everything is invented.
//
//   node tools/demo/crm-seed.mjs --api http://localhost:8195 --company "Bulawayo Building Supplies" --email admin@demo-bbs.example --spread
//
// --spread   moves the dates of the demo records into the past (a few months of history) by updating the development database directly with the
//            mysql program, so the overview shows cycle times, monthly results and quiet deals. Use it ONLY on a development database.
// --mysql    path to mysql (default: the Laragon one)     --db  database name (default: telaccount)
// --password the password for all three logins (random if left out, printed at the end)
import { execSync } from 'node:child_process';
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const flag = name => process.argv.includes(`--${name}`);
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const COMPANY = arg('company', 'Bulawayo Building Supplies');
const EMAIL = arg('email', 'admin@demo-bbs.example');
const PASSWORD = arg('password', `Demo-${Math.random().toString(36).slice(2, 8)}-${Math.random().toString(36).slice(2, 8)}9`);
const MYSQL = arg('mysql', 'C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe');
const DB = arg('db', 'telaccount');
const failures = [];

async function call(method, path, body, who) {
  const headers = { 'Content-Type': 'application/json' };
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.company) { headers['X-Company-Id'] = who.company; headers['X-Branch-Id'] = who.branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: res.status, body: parsed };
}
const must = async (what, p) => { const r = await p; if (r.status >= 300) failures.push(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); return r; };

// ---- the company and its people
await must('signup', call('POST', '/api/public/signup', { organisationName: COMPANY, companyName: COMPANY, baseCurrency: 'USD', fullName: 'Tendai Moyo', email: EMAIL, password: PASSWORD }));
const login = async identifier => (await call('POST', '/api/public/login', { identifier, password: PASSWORD })).body?.accessToken;
const admin = { token: await login(EMAIL) };
if (!admin.token) { console.error('Could not sign in'); process.exit(1); }
const me = (await call('GET', '/api/me', null, admin)).body;
admin.company = me.companyId; admin.branch = me.companies[0].branches[0].id;
await must('chart', call('POST', '/api/accounts/standard', null, admin));
await must('period', call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' }, admin));

const menus = (await call('GET', '/api/menu-catalogue', null, admin)).body.flatMap(s => s.modules.map(m => m.id));
// a salesperson sees only their own work; a team leader sees their team's too; the administrator sees everyone's
const repPermissions = [
  'CRM.OVERVIEW.VIEW', 'CRM.AI.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.PIPELINE.CREATE', 'CRM.PIPELINE.EDIT', 'CRM.LEAD.VIEW', 'CRM.LEAD.CREATE', 'CRM.LEAD.EDIT',
  'CRM.ACTIVITY.VIEW', 'CRM.ACTIVITY.CREATE', 'CRM.ACTIVITY.EDIT', 'CRM.TEAM.VIEW', 'AR.CUSTOMER.VIEW', 'AR.CUSTOMER.CREATE', 'AR.QUOTE.VIEW', 'AR.QUOTE.CREATE'];
const role = (await must('role', call('POST', '/api/roles', { name: 'Sales rep', menus, permissions: repPermissions }, admin))).body?.id;
const leaderRole = (await must('leader role', call('POST', '/api/roles', { name: 'Team leader', menus, permissions: [...repPermissions, 'CRM.PIPELINE.VIEW_TEAM', 'CRM.TEAM.EDIT'] }, admin))).body?.id;
const domain = EMAIL.split('@')[1];
const people = { admin: { ...admin, email: EMAIL, name: 'Tendai Moyo' } };
for (const [key, name, mail] of [['rudo', 'Rudo Chikwanha', `rudo@${domain}`], ['farai', 'Farai Ndlovu', `farai@${domain}`]]) {
  const id = (await must(key, call('POST', '/api/users', { email: mail, fullName: name, password: PASSWORD, active: true }, admin))).body?.id;
  await must(key + ' access', call('POST', '/api/access', { userId: id, branchId: null, roleId: key === 'rudo' ? leaderRole : role }, admin));
  people[key] = { token: await login(mail), company: admin.company, branch: admin.branch, email: mail, name };
}

// ---- a team, this year's targets and the morning email
const team = (await must('team', call('POST', '/api/crm/teams', { name: 'Bulawayo sales' }, admin))).body?.id;
await must('team members', call('PUT', `/api/crm/teams/${team}/members`, { members: [{ email: people.rudo.email, lead: true }, { email: people.farai.email, lead: false }] }, admin));
const thisMonth = new Date().toISOString().slice(0, 7);
await must('target rudo', call('PUT', '/api/crm/targets', { month: thisMonth, owner: people.rudo.email, amount: 8000, months: 6 }, admin));
await must('target farai', call('PUT', '/api/crm/targets', { month: thisMonth, owner: people.farai.email, amount: 5000, months: 6 }, admin));
await must('target admin', call('PUT', '/api/crm/targets', { month: thisMonth, owner: EMAIL, amount: 2000, months: 6 }, admin));
await must('target company', call('PUT', '/api/crm/targets', { month: thisMonth, amount: 15000, months: 6 }, admin));
// the morning email on, the AI on, and no discount over 10% without a manager's approval
await must('company rules', call('PUT', '/api/crm/settings', { digestEnabled: true, aiEnabled: true, maxDiscount: 10 }, admin));

// ---- leads: [name, contact, phone, email, source, owner, status, days since added, notes]
const LEADS = [
  ['Gweru Roofing Co', 'Blessing Sibanda', '0772 000 101', 'blessing@gweruroofing.example', 'Referral', 'rudo', 'QUALIFIED', 40, 'Roofs about ten houses a month. Wants a steady cement and sheeting supplier.'],
  ['Ncube Brothers Construction', 'Themba Ncube', '0773 000 102', 'themba@ncubebros.example', 'Website', 'rudo', 'QUALIFIED', 55, 'Building a clinic in Plumtree.'],
  ['Hillside Estates', 'Mrs Patience Moyo', '0712 000 103', 'patience@hillside.example', 'Referral', 'farai', 'QUALIFIED', 62, 'Developer with 40 stands. Needs bricks and cement over six months.'],
  ['Sunrise Lodge', 'Mr Kudakwashe', '0774 000 104', 'kuda@sunriselodge.example', 'Facebook', 'farai', 'CONTACTED', 20, 'Extending the lodge, 6 new rooms.'],
  ['Matopos Mission School', 'Sister Agnes', '0775 000 105', '', 'Walk-in', 'admin', 'CONTACTED', 33, 'Classroom block. Wants a quotation for roofing.'],
  ['Mpilo Road Hardware', 'Nomsa Dube', '0776 000 106', 'nomsa@mpilohw.example', 'Referral', 'rudo', 'CONTACTED', 12, 'A retailer wanting to resell our paint.'],
  ['Tshabalala Plumbing', 'Joseph Tshabalala', '0777 000 107', 'joseph@tshaplumb.example', 'Event', 'farai', 'NEW', 6, 'Met at the Bulawayo trade fair.'],
  ['Khumalo Interiors', 'Sibusisiwe Khumalo', '0778 000 108', 'sibu@khumalointeriors.example', 'Instagram', 'farai', 'NEW', 4, 'Tiles and ceiling boards.'],
  ['City Fresh Supermarket', 'Mr Gumbo', '0779 000 109', 'gumbo@cityfresh.example', 'Website', 'admin', 'NEW', 3, 'New store, needs shelving brackets and paint.'],
  ['Lupane Borehole Drillers', 'Elias Mpofu', '0712 000 110', '', 'Walk-in', 'rudo', 'NEW', 2, ''],
  ['Mahlangu Farm', 'Mr Mahlangu', '0713 000 111', '', 'Facebook', 'admin', 'NEW', 1, 'Fencing and a new barn.'],
  ['Joshua Mqabuko Garage', '', '0714 000 112', '', '', 'admin', 'NEW', 50, ''],
  ['Victoria Falls Safari Camp', 'Lindiwe Banda', '0715 000 113', 'lindiwe@vfcamp.example', 'Website', 'rudo', 'CONTACTED', 75, 'Quoted last year; went quiet.'],
  ['Bulawayo City Council Works', 'Mr Phiri', '0716 000 114', 'phiri@council.example', 'Tender', 'admin', 'LOST', 90, 'Went with a cheaper supplier.'],
  ['Esigodini Primary', 'Mrs Chuma', '0717 000 115', '', 'Referral', 'farai', 'QUALIFIED', 28, 'School toilets block.'],
  ['Nkulumane Builders', 'Dumisani Ncube', '0718 000 116', 'dumisani@nkbuilders.example', 'Event', 'rudo', 'CONTACTED', 18, ''],
  ['Cowdray Park Tuckshop Group', 'Mrs Mutasa', '0719 000 117', '', 'Walk-in', 'farai', 'NEW', 9, 'Five tuckshops needing paint.'],
  ['Hwange Lodge Group', 'Mr Sithole', '0720 000 118', 'sithole@hwangelodges.example', 'Referral', 'rudo', 'QUALIFIED', 35, 'Renovating three lodges before the season.'],
];
const created = {};
for (const [name, contact, phone, email, source, who, status, , notes] of LEADS) {
  const p = people[who];
  await must('lead ' + name, call('POST', '/api/crm/leads', { name, contact, phone, email: email || null, source, notes }, p));
}
const leadList = (await call('GET', '/api/crm/leads', null, admin)).body;
for (const [name, , , , , who, status] of LEADS) {
  const l = leadList.find(x => x.name === name);
  created[name] = l.id;
  if (status !== 'NEW') await must('status ' + name, call('PUT', `/api/crm/leads/${l.id}`, { name: l.name, contact: l.contact, phone: l.phone, email: l.email, source: l.source, status, notes: l.notes }, people[who]));
}

// ---- deals: [title, lead, stage, amount, chance, expected close in days (negative = late), owner, days since opened, closed days ago, lost reason, next step, quiet?]
const DEALS = [
  ['Roofing sheets and cement, 10 houses', 'Gweru Roofing Co', 'NEGOTIATION', 12400, 60, 12, 'rudo', 28, 0, '', 'Agree the delivery schedule', false],
  ['Clinic build: cement, bricks, steel', 'Ncube Brothers Construction', 'PROPOSAL', 18600, 40, 25, 'rudo', 30, 0, '', 'Send the revised bill of quantities', false],
  ['Hillside Estates: phase 1 bricks', 'Hillside Estates', 'NEGOTIATION', 15800, 70, 8, 'farai', 45, 0, '', 'Get the director to sign', false],
  ['Sunrise Lodge rooms', 'Sunrise Lodge', 'PROSPECT', 5200, 25, 30, 'farai', 14, 0, '', 'Visit the site', false],
  ['Matopos classroom roofing', 'Matopos Mission School', 'PROPOSAL', 6900, 35, -9, 'admin', 33, 0, '', 'Call Sister Agnes about the board meeting', false],
  ['Mpilo Road Hardware: paint range', 'Mpilo Road Hardware', 'PROPOSAL', 3400, 50, 15, 'rudo', 10, 0, '', 'Send the price list', false],
  ['Safari camp renovation', 'Victoria Falls Safari Camp', 'PROPOSAL', 9800, 30, -20, 'rudo', 75, 0, '', 'Call to ask if the project is still on', true],
  ['Esigodini toilets block', 'Esigodini Primary', 'PROSPECT', 2600, 30, -3, 'farai', 26, 0, '', '', true],
  ['Hwange lodges: roofing and paint', 'Hwange Lodge Group', 'NEGOTIATION', 21500, 55, 20, 'rudo', 33, 0, '', 'Meet the manager on site', false],
  ['Nkulumane Builders: monthly cement', 'Nkulumane Builders', 'PROSPECT', 4800, 20, 35, 'rudo', 16, 0, '', '', false],
  ['Hillside Estates: cement trial', 'Hillside Estates', 'WON', 4200, 100, 0, 'farai', 70, 52, '', '', false],
  ['Gweru Roofing: first order', 'Gweru Roofing Co', 'WON', 3100, 100, 0, 'rudo', 40, 22, '', '', false],
  ['Council depot paint', 'Bulawayo City Council Works', 'LOST', 7400, 0, 0, 'admin', 95, 68, 'Price: a competitor was cheaper', '', false],
  ['Safari camp: last year\'s quote', 'Victoria Falls Safari Camp', 'LOST', 8800, 0, 0, 'rudo', 150, 100, 'Project cancelled', '', false],
  ['Tshabalala Plumbing: pipes', 'Tshabalala Plumbing', 'LOST', 1900, 0, 0, 'farai', 60, 35, 'Price: a competitor was cheaper', '', false],
  ['Ncube Brothers: small order', 'Ncube Brothers Construction', 'WON', 2700, 100, 0, 'rudo', 58, 40, '', '', false],
];
const dealIds = {};
for (const [title, lead, stage, amount, chance, inDays, who, , , lost, next] of DEALS) {
  const closed = stage === 'WON' || stage === 'LOST';
  const expected = closed ? null : new Date(Date.now() + inDays * 86400000).toISOString().slice(0, 10);
  const p = people[who];
  await must('deal ' + title, call('POST', '/api/crm/opportunities', { title, leadId: created[lead], stage: closed ? 'PROSPECT' : stage, amount, probability: chance || 50, expectedClose: expected, nextStep: next || null }, p));
}
const dealList = (await call('GET', '/api/crm/opportunities', null, admin)).body.opportunities;
for (const [title, , stage, amount, chance, , who, , , lost] of DEALS) {
  const d = dealList.find(x => x.title === title);
  dealIds[title] = d.id;
  if (stage === 'WON' || stage === 'LOST') await must('close ' + title, call('PUT', `/api/crm/opportunities/${d.id}`, { title: d.title, leadId: d.leadId, partyId: d.partyId, stage, amount, probability: chance, expectedClose: d.expectedClose, lostReason: lost || null }, people[who]));
}

// ---- notes and follow-ups (none on the deals that have gone quiet)
const iso = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const quiet = new Set(DEALS.filter(d => d[11]).map(d => d[0]));
const NOTES = [
  ['Roofing sheets and cement, 10 houses', 'rudo', 'Visited their yard. They roof about ten houses a month and pay within 14 days. Asked for 3% off if we deliver.'],
  ['Hillside Estates: phase 1 bricks', 'farai', 'Director liked the sample bricks. Wants a price held for 30 days.'],
  ['Hwange lodges: roofing and paint', 'rudo', 'Three lodges must be ready before the season starts in May.'],
  ['Clinic build: cement, bricks, steel', 'rudo', 'The architect sent a bill of quantities. Our steel prices are higher than theirs.'],
];
for (const [title, who, body] of NOTES) await must('note', call('POST', '/api/crm/notes', { opportunityId: dealIds[title], body }, people[who]));
await must('note', call('POST', '/api/crm/notes', { leadId: created['Gweru Roofing Co'], body: 'Met Blessing at the trade fair. Very keen, pays on time.' }, people.rudo));
const ACTIVITIES = [
  ['CALL', 'Call Blessing about delivery dates', 1, 'rudo', 'Roofing sheets and cement, 10 houses', false],
  ['MEETING', 'Site meeting at Hwange', 5, 'rudo', 'Hwange lodges: roofing and paint', false],
  ['EMAIL', 'Send revised bill of quantities', 0, 'rudo', 'Clinic build: cement, bricks, steel', false],
  ['CALL', 'Get Hillside director to sign', -2, 'farai', 'Hillside Estates: phase 1 bricks', false],
  ['VISIT', 'Visit Sunrise Lodge site', 3, 'farai', 'Sunrise Lodge rooms', false],
  ['CALL', 'Chase Sister Agnes on the board decision', -5, 'admin', 'Matopos classroom roofing', false],
  ['TASK', 'Prepare price list for Mpilo Road Hardware', 2, 'rudo', 'Mpilo Road Hardware: paint range', false],
  ['CALL', 'Intro call', -12, 'rudo', 'Gweru Roofing: first order', true, 'Happy with the samples.'],
  ['MEETING', 'Contract signing', -22, 'farai', 'Hillside Estates: cement trial', true, 'Signed. First delivery done.'],
];
for (const [kind, subject, days, who, title, done, outcome] of ACTIVITIES) {
  if (quiet.has(title)) continue;
  const r = await must('activity', call('POST', '/api/crm/activities', { kind, subject, dueDate: iso(days), opportunityId: dealIds[title] }, people[who]));
  if (done) {
    const list = (await call('GET', '/api/crm/activities', null, admin)).body;
    const a = list.find(x => x.subject === subject);
    if (a) await must('done', call('POST', `/api/crm/activities/${a.id}/done`, { outcome }, people[who]));
  }
}
for (const [name, who] of [['Mpilo Road Hardware', 'rudo'], ['Tshabalala Plumbing', 'farai']]) {
  await must('lead follow-up', call('POST', '/api/crm/activities', { kind: 'CALL', subject: `Call ${name}`, dueDate: iso(name.startsWith('Mpilo') ? 0 : 1), leadId: created[name] }, people[who]));
}

// ---- products on two deals; the second has a discount above the limit, so it waits for the administrator
for (const [name, price] of [['IBR roofing sheet 3 m', 14.5], ['Cement 50 kg', 22], ['Face bricks (per 1000)', 185]]) await must('product ' + name, call('POST', '/api/products', { name, productType: 'GOODS', salesPrice: price, purchasePrice: price * 0.7, trackStock: true, active: true }, admin));
const found = async q => (await call('GET', `/api/crm/product-search?q=${encodeURIComponent(q)}`, null, admin)).body?.[0];
const sheet = await found('IBR'), cement = await found('Cement'), bricks = await found('Face');
if (sheet && cement && bricks) {
  await must('items one', call('PUT', `/api/crm/opportunities/${dealIds['Roofing sheets and cement, 10 houses']}/lines`, { lines: [
    { productId: sheet.id, description: sheet.name, quantity: 400, unitPrice: 14.5, discountPercent: 3 }, { productId: cement.id, description: cement.name, quantity: 300, unitPrice: 22, discountPercent: 3 }] }, people.rudo));
  await must('items two', call('PUT', `/api/crm/opportunities/${dealIds['Hillside Estates: phase 1 bricks']}/lines`, { lines: [
    { productId: bricks.id, description: bricks.name, quantity: 80, unitPrice: 185, discountPercent: 14 }, { productId: cement.id, description: cement.name, quantity: 150, unitPrice: 22, discountPercent: 14 }] }, people.farai));
}

// ---- a website form, three enquiries (one from someone already a lead), and the address for customers' email replies
const form = (await must('form', call('POST', '/api/crm/captures', { name: 'Website contact form', source: 'Website form', teamId: team, thankYouUrl: null }, admin))).body;
const enquire = (fields) => fetch(`${BASE}/api/public/crm-capture/${form.token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields) });
await enquire({ name: 'Sibanda Plumbing & Gas', phone: '0773 000 321', email: 'info@sibandaplumbing.example', message: 'Need a price for 200 m of 20 mm pipe and fittings.' });
await enquire({ name: 'Mrs Dlamini', phone: '0712 000 654', message: 'Do you deliver to Nkulumane? I need 20 bags of cement.' });
await enquire({ name: 'Hillside Estates', phone: '+263 712 000 103', message: 'Please call me about the second phase.' });
const inbox = (await must('inbound', call('POST', '/api/crm/inbound/new-secret', null, admin))).body;
await fetch(`${BASE}/api/public/crm-email/${inbox.token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ From: 'Mr Sithole <sithole@hwangelodges.example>', Subject: 'Re: Quotation for the lodges', TextBody: 'Thank you for the quotation. We would like to go ahead with the roofing first. Can you start on the 12th?\n\nOn Mon, 2 Dec 2026, Sales wrote:\n> Please find our quotation attached.', MessageID: `demo-reply-1` }) });

// ---- customers, a quotation and an unpaid invoice
const customers = {};
for (const name of ['Gweru Roofing Co', 'Hillside Estates', 'Ncube Brothers Construction']) {
  const r = await must('convert ' + name, call('POST', `/api/crm/leads/${created[name]}/convert`, {}, admin));
  customers[name] = r.body?.customerId;
}
const today = iso(0);
const quote = await must('quotation', call('POST', '/api/sales/quotations', { partyId: customers['Gweru Roofing Co'], orderDate: today, currencyCode: 'USD', notes: 'Roofing sheets and cement, 10 houses', lines: [{ description: 'IBR roofing sheets 3 m', quantity: 400, unitPrice: 14.5 }, { description: 'Cement 50 kg', quantity: 300, unitPrice: 22 }] }, admin));
if (quote.body?.id) await must('link quotation', call('PUT', `/api/crm/opportunities/${dealIds['Roofing sheets and cement, 10 houses']}/quotation`, { quotationId: quote.body.id }, admin));
const inv = await must('invoice', call('POST', '/api/trade/invoices', { partyId: customers['Hillside Estates'], documentDate: iso(-20), dueDate: iso(10), currencyCode: 'USD', taxInclusive: false, lines: [{ description: 'Cement trial delivery: 190 bags', quantity: 190, unitPrice: 22.1 }] }, admin));
if (inv.body?.id) await must('post invoice', call('POST', `/api/trade/invoices/${inv.body.id}/post`, null, admin));

// ---- spread the dates into the past (development databases only)
if (flag('spread')) {
  const sql = text => execSync(`"${MYSQL}" -uroot -N ${DB}`, { input: text }).toString();
  const cid = admin.company;
  const lines = [];
  for (const [name, , , , , , , age] of LEADS) lines.push(`update crm_lead set created_at = utc_timestamp(6) - interval ${age} day where id = ${created[name]};`);
  for (const [title, , stage, , , , , age, closedAgo] of DEALS) {
    const id = dealIds[title];
    lines.push(`update crm_opportunity set created_at = utc_timestamp(6) - interval ${age} day${closedAgo ? `, closed_at = utc_timestamp(6) - interval ${closedAgo} day` : ''} where id = ${id};`);
    lines.push(`update crm_stage_history set changed_at = utc_timestamp(6) - interval ${age} day where opportunity_id = ${id} and from_stage is null;`);
    if (closedAgo) lines.push(`update crm_stage_history set changed_at = utc_timestamp(6) - interval ${closedAgo} day where opportunity_id = ${id} and from_stage is not null;`);
  }
  // notes and follow-ups on quiet deals are none; the rest are recent, as they were made today
  sql(lines.join('\n'));
  console.log('Dates spread into the past.');
}

console.log(`\nDemo company: ${COMPANY}`);
console.log(`Administrator: ${EMAIL}\nSales: rudo@${domain}, farai@${domain}\nPassword (all three): ${PASSWORD}`);
console.log(`Leads ${LEADS.length}, deals ${DEALS.length}, customers ${Object.keys(customers).length}`);
if (failures.length) { console.log('\nThings that did not work:'); failures.forEach(f => console.log(' - ' + f)); process.exitCode = 1; }
