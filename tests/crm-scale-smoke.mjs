// CRM for big companies: a company's own AI switch and limit, paged lists (and a 30,000-lead speed check), products and discounts on deals with manager
// approval, forms that make leads by themselves, and replies filed on the customer. Start the backend with APP_AI_BASEURL=http://localhost:8098, then:
//   API=http://localhost:8195 node tests/crm-scale-smoke.mjs
// Needs the system owner login from backend/config/application.yml (to give the AI a key; any saved key is put back).
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const BASE = process.env.API ?? 'http://localhost:8095';
const MYSQL = process.env.MYSQL ?? 'C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)?.slice(0, 400)}`); };
const sql = text => execSync(`"${MYSQL}" -uroot -N telaccount`, { input: text }).toString();
const call = async (method, path, body, who, raw) => {
  const headers = {};
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.company) headers['X-Company-Id'] = who.company;
  if (who?.branch) headers['X-Branch-Id'] = who.branch;
  let payload;
  if (body && raw === 'form') { headers['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(body).toString(); }
  else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(BASE + path, { method, headers, body: payload, redirect: 'manual' });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; }
  return { status: res.status, body: b, location: res.headers.get('location') };
};
const config = readFileSync(new URL('../backend/config/application.yml', import.meta.url), 'utf8');
const value = key => config.match(new RegExp(`^\\s+${key}:\\s*"?([^"\\r\\n]+)"?`, 'm'))[1];
const owner = { token: (await call('POST', '/api/public/login', { identifier: value('username'), password: value('password') })).body.accessToken };

// a stand-in for the AI service
const stub = createServer((req, res) => {
  let raw = ''; req.on('data', d => raw += d);
  req.on('end', () => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
    content: [{ type: 'text', text: JSON.stringify({ summary: 'Fine.', mood: 'NEUTRAL', risks: [], nextActions: [] }) }], usage: { input_tokens: 1, output_tokens: 1 } })));
});
await new Promise(r => stub.listen(8098, r));
const savedAi = sql('select * from ai_config').trim();
if (savedAi) sql('create table ai_config_keep as select * from ai_config; delete from ai_config;');

async function org(label) {
  const email = `scale-${label}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Scale ${label} ${run}`, companyName: `Scale Co ${label}`, baseCurrency: 'USD', fullName: `Admin ${label}`, email, password });
  const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token })).body;
  return { token, email, company: me.companyId, branch: me.companies[0].branches[0].id };
}

try {
  const A = await org('a'), B = await org('b');
  const tenantA = Number(sql(`select tenant_id from company where id = ${A.company}`).trim());
  const menus = (await call('GET', '/api/menu-catalogue', null, A)).body.flatMap(s => s.modules.map(m => m.id));
  const base = ['CRM.OVERVIEW.VIEW', 'CRM.AI.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.PIPELINE.CREATE', 'CRM.PIPELINE.EDIT', 'CRM.LEAD.VIEW', 'CRM.LEAD.CREATE', 'CRM.LEAD.EDIT', 'CRM.ACTIVITY.VIEW', 'CRM.ACTIVITY.CREATE', 'CRM.ACTIVITY.EDIT', 'CRM.TEAM.VIEW'];
  const roleRep = (await call('POST', '/api/roles', { name: 'Rep', menus, permissions: base }, A)).body.id;
  const person = async label => {
    const email = `${label}-${run}@example.test`;
    const id = (await call('POST', '/api/users', { email, fullName: `${label} Person`, password, active: true }, A)).body.id;
    await call('POST', '/api/access', { userId: id, branchId: null, roleId: roleRep }, A);
    return { id, email, token: (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken, company: A.company, branch: A.branch };
  };
  const rep1 = await person('rep1'), rep2 = await person('rep2');
  check('administrators hold the approval right', (await call('GET', '/api/me', null, A)).body.permissions.includes('CRM.PIPELINE.APPROVE'));

  // ---- the company's own AI controls
  await call('PUT', '/api/document-templates/ai', { apiKey: 'sk-ant-test-not-real', model: 'claude-opus-5-5', enabled: true }, owner);
  const lead0 = async () => { await call('POST', '/api/crm/leads', { name: `AI lead ${run}` }, rep1); return (await call('GET', '/api/crm/leads', null, rep1)).body.find(l => l.name === `AI lead ${run}`).id; };
  const aiLead = await lead0();
  check('AI works by default', (await call('POST', '/api/crm/ai/brief', { kind: 'lead', id: aiLead }, rep1)).status === 200);
  check('a company switches its AI off', (await call('PUT', '/api/crm/settings', { aiEnabled: false }, A)).status === 200);
  check('and then it is not offered, and refuses', (await call('GET', '/api/crm/ai', null, rep1)).body.available === false && (await call('POST', '/api/crm/ai/brief', { kind: 'lead', id: aiLead }, rep1)).status === 400);
  check('only someone who sets up teams can change it', (await call('PUT', '/api/crm/settings', { aiEnabled: true }, rep1)).status === 403);
  await call('PUT', '/api/crm/settings', { aiEnabled: true, aiPerHour: 2 }, A);
  sql(`delete from ai_usage where tenant_id = ${tenantA}`);
  const calls = [];
  for (let i = 0; i < 3; i++) calls.push((await call('POST', '/api/crm/ai/brief', { kind: 'lead', id: aiLead }, rep1)).status);
  check('a company lowers how often its people may use AI', calls.join() === '200,200,429', calls);
  check('a limit that makes no sense is refused', (await call('PUT', '/api/crm/settings', { aiPerHour: 0 }, A)).status === 400);
  await call('PUT', '/api/crm/settings', { aiEnabled: true }, A);   // the limit is taken away by leaving it out

  // ---- paged lists
  const rows = Array.from({ length: 120 }, (_, i) => ({ name: `Lead ${String(i).padStart(3, '0')} ${run}`, phone: `07${String(10000000 + i)}`, email: `lead${i}-${run}@example.test`, source: i % 3 === 0 ? 'Referral' : i % 3 === 1 ? 'Website' : 'Facebook' }));
  check('120 leads are imported', (await call('POST', '/api/crm/leads/import', { rows }, A)).body.added === 120);
  const page = async (who, q = '') => (await call('GET', `/api/crm/leads/page?${q}`, null, who)).body;
  let p = await page(A, `q=${run}&size=50`);
  check('a page holds the number asked for, and says how many there are', p.items.length === 50 && p.total >= 120 && p.size === 50 && p.page === 0, [p.items.length, p.total]);
  p = await page(A, `q=${run}&size=50&page=2`);
  check('the last page holds the rest', p.items.length === p.total - 100 && p.items.length > 0, [p.items.length, p.total]);
  check('a page cannot be larger than 200', (await page(A, 'size=5000')).size === 200);
  p = await page(A, `q=lead0${run.slice(0, 2)}`);
  check('search finds by name, phone and email', (await page(A, 'q=Lead 007')).items.some(l => l.name.startsWith('Lead 007')) && (await page(A, 'q=07100000')).total >= 1 && (await page(A, `q=lead9-${run}`)).items.length === 1);
  check('search treats % and _ as plain text', (await page(A, 'q=%25')).total === 0 && (await page(A, 'q=_')).total === 0);
  p = await page(A, `q=${run}&sort=score&size=200`);
  const scores = p.items.map(l => l.score);
  check('best first puts the highest scores first', scores.every((s, i) => i === 0 || scores[i - 1] >= s) && p.items[0].score !== null, scores.slice(0, 6));
  const target = p.items.filter(l => l.source === 'Referral').at(-1);
  await call('POST', '/api/crm/opportunities', { title: `Big ${run}`, leadId: target.id, stage: 'NEGOTIATION', amount: 5000, probability: 60 }, A);
  check('a deal on a lead raises its score at once, with no waiting for a nightly job', (await page(A, `q=${target.name}`)).items[0].score > target.score, [target.score, (await page(A, `q=${target.name}`)).items[0].score]);
  const hot = await page(A, `q=${run}&grade=HOT&size=200`);
  check('filtering by grade uses the kept scores', hot.items.length >= 1 && hot.items.every(l => l.grade === 'HOT') && hot.items.some(l => l.id === target.id) , [hot.total, hot.items.map(l => l.grade)]);
  check('and by status and owner', (await page(A, `q=${run}&status=NEW&owner=${A.email}`)).total >= 120 && (await page(A, `q=${run}&owner=nobody@example.test`)).total === 0);
  check('a salesperson\'s pages hold only their own', (await page(rep1, 'size=200')).items.every(l => l.owner === rep1.email) && (await page(rep2, `q=${run}`)).total === 0);
  check('another organisation sees none of it', (await page(B, `q=${run}`)).total === 0);

  // ---- a 30,000-lead company
  sql(`insert into crm_lead (tenant_id, company_id, name, phone, email, source, owner, status, notes, created_at)
       select ${tenantA}, ${A.company}, concat('Bulk ', n.i, ' ${run}'), concat('0', 700000000 + n.i), concat('bulk', n.i, '-${run}@example.test'), elt(1 + n.i % 4, 'Referral', 'Website', 'Facebook', 'Event'), '${A.email}',
              elt(1 + n.i % 5, 'NEW', 'CONTACTED', 'QUALIFIED', 'NEW', 'LOST'), null, utc_timestamp(6) - interval (n.i % 200) day
       from (select a.i + b.i * 10 + c.i * 100 + d.i * 1000 + e.i * 10000 i from
             (select 0 i union select 1 union select 2 union select 3 union select 4 union select 5 union select 6 union select 7 union select 8 union select 9) a,
             (select 0 i union select 1 union select 2 union select 3 union select 4 union select 5 union select 6 union select 7 union select 8 union select 9) b,
             (select 0 i union select 1 union select 2 union select 3 union select 4 union select 5 union select 6 union select 7 union select 8 union select 9) c,
             (select 0 i union select 1 union select 2 union select 3 union select 4 union select 5 union select 6 union select 7 union select 8 union select 9) d,
             (select 0 i union select 1 union select 2) e) n where n.i < 30000;`);
  const timed = async (name, f, limit) => { const t0 = Date.now(); const r = await f(); const ms = Date.now() - t0; check(`${name} (${ms} ms)`, ms < limit, ms); return r; };
  await timed('the first "best first" page scores 30,000 leads once', () => page(A, 'size=50'), 60000);
  await timed('the next time is quick', () => page(A, 'size=50'), 1500);
  p = await timed('page 400 of the list', () => page(A, 'size=50&page=400&sort=new'), 1500);
  check('the page is the right one', p.items.length === 50 && p.total >= 30000, [p.items.length, p.total]);
  await timed('searching 30,000 leads by name', () => page(A, `q=Bulk 29999 ${run}`), 2000);
  await timed('filtering them by grade', () => page(A, 'grade=HOT&size=50'), 2000);
  const ov = await timed('the overview for 30,000 leads', async () => (await call('GET', '/api/crm/overview', null, A)).body, 4000);
  check('and it counts all of them', ov.leads.total >= 30000 && ov.leads.hot + ov.leads.warm + ov.leads.cold > 0, ov.leads);
  await timed('the pipeline board', () => call('GET', '/api/crm/opportunities', null, A), 2000);

  // ---- products and discounts on deals
  const prod = await call('POST', '/api/products', { name: `Cement ${run}`, productType: 'GOODS', salesPrice: 20, purchasePrice: 12, trackStock: true, active: true }, A);
  check('a product exists', prod.status === 200, prod.body);
  const found = (await call('GET', `/api/crm/product-search?q=cement`, null, rep1)).body;
  check('products are found by name for a deal', found.some(x => x.name === `Cement ${run}` && Number(x.price) === 20), found);
  check('another organisation does not see them', (await call('GET', `/api/crm/product-search?q=cement ${run}`, null, B)).body.length === 0);
  const productId = found.find(x => x.name === `Cement ${run}`).id;
  const lead = (await page(rep1, `q=AI lead`)).items[0];
  const makeDeal = async (who, title, leadId) => { await call('POST', '/api/crm/opportunities', { title: `${title} ${run}`, leadId, stage: 'PROPOSAL', amount: 1, probability: 50 }, who); return (await call('GET', '/api/crm/opportunities', null, who)).body.opportunities.find(d => d.title === `${title} ${run}`); };
  let deal = await makeDeal(rep1, 'Items deal', lead.id);
  const set = (who, d, lines) => call('PUT', `/api/crm/opportunities/${d.id}/lines`, { lines }, who);
  let l = await set(rep1, deal, [{ productId, description: 'Cement 50 kg', quantity: 100, unitPrice: 20, discountPercent: 5 }, { description: 'Delivery', quantity: 1, unitPrice: 100 }]);
  check('a deal takes its value from its items', l.status === 200 && l.body.amount === 2000 && l.body.lines.length === 2 && l.body.approvalStatus === null, l.body);
  check('the board shows the items, and an editor keeps the value from the items', (await call('PUT', `/api/crm/opportunities/${deal.id}`, { title: deal.title, leadId: deal.leadId, stage: 'NEGOTIATION', amount: 5, probability: 60 }, rep1)).status === 200
    && (await call('GET', '/api/crm/opportunities', null, rep1)).body.opportunities.find(d => d.id === deal.id).amount === 2000);
  check('products must be the company\'s own', (await set(rep1, deal, [{ productId: 99999999, description: 'x', quantity: 1, unitPrice: 1 }])).status === 400);
  check('a bad quantity or discount is refused', (await set(rep1, deal, [{ description: 'x', quantity: 0, unitPrice: 1 }])).status === 400 && (await set(rep1, deal, [{ description: 'x', quantity: 1, unitPrice: 1, discountPercent: 150 }])).status === 400);
  check('the company sets the largest discount a salesperson may give', (await call('PUT', '/api/crm/settings', { maxDiscount: 10 }, A)).status === 200 && (await call('GET', '/api/crm/settings', null, A)).body.maxDiscount === 10);
  l = await set(rep1, deal, [{ description: 'Cement', quantity: 100, unitPrice: 20, discountPercent: 15 }]);
  check('a discount over the limit waits for approval', l.body.approvalStatus === 'PENDING' && l.body.amount === 1700 && l.body.discountPercent === 15, l.body);
  const move = (who, d, stage) => call('PUT', `/api/crm/opportunities/${d.id}`, { title: d.title, leadId: d.leadId, stage, amount: 1, probability: 50 }, who);
  check('it cannot be won until approved', (await move(rep1, deal, 'WON')).status === 400);
  check('and cannot be quoted', (await call('PUT', `/api/crm/opportunities/${deal.id}/quotation`, { quotationId: 1 }, rep1)).status === 400);
  check('the board says it is waiting', (await call('GET', '/api/crm/opportunities', null, rep1)).body.opportunities.find(d => d.id === deal.id).approvalStatus === 'PENDING');
  check('a salesperson cannot approve', (await call('POST', `/api/crm/opportunities/${deal.id}/approve`, {}, rep1)).status === 403 && (await call('GET', '/api/crm/approvals', null, rep1)).status === 403);
  check('a manager sees what is waiting, and the bell says so', (await call('GET', '/api/crm/approvals', null, A)).body.some(x => x.id === deal.id && x.discountPercent === 15)
    && (await call('GET', '/api/notifications', null, A)).body.some(n => n.title.includes('discounts waiting')));
  check('refusing needs a reason', (await call('POST', `/api/crm/opportunities/${deal.id}/reject`, {}, A)).status === 400);
  check('a manager refuses with a reason', (await call('POST', `/api/crm/opportunities/${deal.id}/reject`, { note: 'Too deep for this customer' }, A)).status === 200);
  check('a refused deal still cannot be won, and says why', (await move(rep1, deal, 'WON')).status === 400 && (await call('GET', `/api/crm/opportunities/${deal.id}/lines`, null, rep1)).body.approvalNote === 'Too deep for this customer');
  check('changing the items asks again', (await set(rep1, deal, [{ description: 'Cement', quantity: 100, unitPrice: 20, discountPercent: 12 }])).body.approvalStatus === 'PENDING');
  check('the manager approves', (await call('POST', `/api/crm/opportunities/${deal.id}/approve`, { note: 'Fine, big order' }, A)).status === 200);
  check('an approved deal can be won', (await move(rep1, deal, 'WON')).status === 200);
  check('a decided deal cannot be decided again', (await call('POST', `/api/crm/opportunities/${deal.id}/approve`, {}, A)).status === 400);
  check('and a won deal\'s items are fixed', (await set(rep1, deal, [])).status === 400);
  const mine = await makeDeal(A, 'Own deal', (await call('GET', '/api/crm/leads', null, A)).body[0].id);
  await set(A, mine, [{ description: 'x', quantity: 1, unitPrice: 100, discountPercent: 30 }]);
  check('nobody approves their own deal', (await call('POST', `/api/crm/opportunities/${mine.id}/approve`, {}, A)).status === 400);
  check('a deal inside the limit needs no approval, and removing the items clears it', (await set(A, mine, [{ description: 'x', quantity: 1, unitPrice: 100, discountPercent: 4 }])).body.approvalStatus === null && (await set(A, mine, [])).body.approvalStatus === null);
  await call('PUT', '/api/crm/settings', { aiEnabled: true }, A);

  // ---- forms that make leads
  const mkTeam = (await call('POST', '/api/crm/teams', { name: 'Web team' }, A)).body.id;
  await call('PUT', `/api/crm/teams/${mkTeam}/members`, { members: [{ email: rep1.email, lead: false }, { email: rep2.email, lead: false }] }, A);
  const form = await call('POST', '/api/crm/captures', { name: 'Website contact', source: 'Website form', teamId: mkTeam, thankYouUrl: 'https://example.test/thanks' }, A);
  check('a form is made and its secret shown once', form.status === 200 && form.body.token.length >= 30, form.body);
  const token = form.body.token;
  const listed = (await call('GET', '/api/crm/captures', null, A)).body;
  check('the list never shows the secret', listed.length === 1 && !JSON.stringify(listed).includes(token) && listed[0].tokenPrefix === token.slice(0, 6));
  check('only people who set up teams can make forms', (await call('POST', '/api/crm/captures', { name: 'Rogue', source: 'x' }, rep1)).status === 403);
  check('a bad thank-you address is refused', (await call('POST', '/api/crm/captures', { name: 'Bad', source: 'x', thankYouUrl: 'javascript:alert(1)' }, A)).status === 400);
  const send = (fields, t = token, how) => call('POST', `/api/public/crm-capture/${t}`, fields, null, how);
  const owners = [];
  for (const [i, who] of ['Tendai', 'Rudo', 'Farai', 'Nomsa'].entries()) {
    check(`enquiry ${i + 1} is accepted`, (await send({ name: `${who} Visitor ${run}`, phone: `0771100${i}0${i}`, email: `${who.toLowerCase()}-${run}@example.test`, message: 'I need 50 bags of cement' })).status === 200);
    owners.push((await page(A, `q=${who} Visitor ${run}`)).items[0]);
  }
  check('leads arrive from the form, with its source and the visitor\'s message', owners.every(o => o.source === 'Website form' && o.notes === 'I need 50 bags of cement' && o.status === 'NEW'), owners.map(o => [o.source, o.notes]));
  check('they are shared out in turn among the team', owners.map(o => o.owner).join() === [rep1.email, rep2.email, rep1.email, rep2.email].join() || owners.map(o => o.owner).join() === [rep2.email, rep1.email, rep2.email, rep1.email].join(), owners.map(o => o.owner));
  check('each has a follow-up due today for whoever got it', (await call('GET', '/api/crm/activities', null, rep1)).body.filter(a => a.subject.includes('web enquiry')).length === 2);
  const before = (await page(A, `q=Tendai Visitor ${run}`)).total;
  await send({ name: 'Tendai again', phone: '+263 77 110 0000', email: `other-${run}@example.test`, message: 'Second enquiry' });
  const afterPage = await page(A, `q=tendai-${run}`);
  check('the same phone, written differently, is not added twice, but noted', (await page(A, `q=Tendai Visitor ${run}`)).total === before && afterPage.total === 1
    && (await call('GET', `/api/crm/timeline/lead/${owners[0].id}`, null, A)).body.some(e => e.type === 'NOTE' && e.detail.includes('Second enquiry')));
  check('a hidden field that only robots fill in is dropped quietly', (await send({ name: 'Robot', email: `robot-${run}@example.test`, website: 'http://spam.example' })).status === 200 && (await page(A, `q=Robot`)).total === 0);
  check('a name and a way to reach them are needed', (await send({ name: 'No way' })).status === 400 && (await send({ phone: '0771234567' })).status === 400 && (await send({ name: 'X', email: 'not-an-email' })).status === 400);
  const browser = await send({ name: `Browser ${run}`, email: `browser-${run}@example.test` }, token, 'form');
  check('a plain web page form works and sends the visitor on to the thank-you page', browser.status === 303 && browser.location === 'https://example.test/thanks', [browser.status, browser.location]);
  check('a wrong secret is not found', (await send({ name: 'x', email: 'x@example.test' }, 'wrong-token-wrong-token-wrong-token')).status === 404);
  const customer = (await call('POST', `/api/crm/leads/${owners[3].id}/convert`, {}, A)).body.customerId;
  await send({ name: 'Nomsa back', email: `nomsa-${run}@example.test`, message: 'More cement please' });
  check('someone who is already a customer is noted on them', (await call('GET', `/api/crm/timeline/customer/${customer}`, null, A)).body.some(e => e.type === 'NOTE' && e.detail.includes('More cement please')));
  const fixed = (await call('POST', '/api/crm/captures', { name: 'Fixed owner', source: 'Landing page', owner: rep2.email }, A)).body;
  await send({ name: `Fixed ${run}`, phone: '0779998888' }, fixed.token);
  check('a form can give every lead to one person', (await page(A, `q=Fixed ${run}`)).items[0].owner === rep2.email);
  const rotated = (await call('POST', `/api/crm/captures/${(await call('GET', '/api/crm/captures', null, A)).body.find(f => f.name === 'Website contact').id}/new-secret`, null, A)).body.token;
  check('a new secret stops the old address and starts a new one', (await send({ name: 'Old', email: 'old@example.test' })).status === 404 && (await send({ name: `New ${run}`, email: `new-${run}@example.test` }, rotated)).status === 200);
  const formId = (await call('GET', '/api/crm/captures', null, A)).body.find(f => f.name === 'Fixed owner').id;
  await call('PUT', `/api/crm/captures/${formId}`, { name: 'Fixed owner', source: 'Landing page', owner: rep2.email, active: false }, A);
  check('a form that is switched off is not found', (await send({ name: 'Off', email: 'off@example.test' }, fixed.token)).status === 404);
  check('another organisation cannot change the form', (await call('DELETE', `/api/crm/captures/${formId}`, null, B)).status === 404);
  sql('delete from throttle_event');
  const codes = [];
  for (let i = 0; i < 34; i++) codes.push((await send({ name: `Flood ${i}`, email: `flood${i}-${run}@example.test` }, rotated)).status);
  check('one computer sending too fast is slowed down', codes.includes(429) && codes.filter(c => c === 200).length <= 30, codes.join());
  sql('delete from throttle_event');

  // ---- replies filed on the customer
  const inbox = await call('POST', '/api/crm/inbound/new-secret', null, A);
  check('the address for incoming mail is made', inbox.status === 200 && inbox.body.token.length >= 30);
  const mailTo = (body, t = inbox.body.token, how) => call('POST', `/api/public/crm-email/${t}`, body, null, how);
  const target2 = owners[1];
  const scoreBefore = (await page(A, `q=${target2.name}`)).items[0].score;
  const r1 = await mailTo({ From: `Rudo <rudo-${run}@example.test>`, Subject: 'Re: Your quote', TextBody: 'Yes please go ahead with the order.\n\nOn Mon, 3 Dec 2026 at 10:00, Sales <sales@example.test> wrote:\n> Here is our quote\n> for 50 bags', MessageID: `m1-${run}` });
  check('a reply from a lead is filed on them', r1.status === 200 && r1.body.filed === true, r1.body);
  const tl = (await call('GET', `/api/crm/timeline/lead/${target2.id}`, null, A)).body;
  check('only the new words are kept, not the quoted history', tl.some(e => e.type === 'NOTE' && e.detail.includes('Yes please go ahead') && !e.detail.includes('Here is our quote') && e.detail.includes(`rudo-${run}@example.test`)), tl.map(e => e.detail));
  check('it counts as a conversation, so the lead warms', tl.some(e => e.type === 'DONE' && e.title.includes('Reply received')) && (await page(A, `q=${target2.name}`)).items[0].score > scoreBefore, [scoreBefore, (await page(A, `q=${target2.name}`)).items[0].score]);
  check('the same message twice is filed once', (await mailTo({ From: `rudo-${run}@example.test`, Subject: 'Re: Your quote', TextBody: 'Yes please go ahead with the order.', MessageID: `m1-${run}` })).body.reason === 'already filed');
  check('mail from a stranger is ignored', (await mailTo({ From: 'stranger@example.test', Subject: 'Hello', TextBody: 'Buy now', MessageID: `m2-${run}` })).body.filed === false);
  check('nested sender fields and plain forms are understood', (await mailTo({ FromFull: { Email: `tendai-${run}@example.test` }, Subject: 'Question', TextBody: 'What is the delivery fee?', MessageID: `m3-${run}` })).body.filed === true
    && (await mailTo({ sender: `farai-${run}@example.test`, subject: 'Hi', 'stripped-text': 'Call me please', 'Message-Id': `m4-${run}` }, inbox.body.token, 'form')).body.filed === true);
  check('a reply from a customer is filed on the customer', (await mailTo({ From: `nomsa-${run}@example.test`, Subject: 'Invoice', TextBody: 'Please resend the invoice.', MessageID: `m5-${run}` })).body.filed === true
    && (await call('GET', `/api/crm/timeline/customer/${customer}`, null, A)).body.some(e => e.type === 'NOTE' && e.detail.includes('Please resend the invoice')));
  check('a wrong address is not found', (await mailTo({ From: 'a@b.test', TextBody: 'x' }, 'wrong-wrong-wrong-wrong-wrong-wrong')).status === 404);
  const status = (await call('GET', '/api/crm/inbound', null, A)).body;
  check('the company can see how many arrived and how many were filed', status.configured && status.received >= 6 && status.filed >= 4, status);
  const newer = (await call('POST', '/api/crm/inbound/new-secret', null, A)).body.token;
  check('a new secret stops the old address', (await mailTo({ From: `rudo-${run}@example.test`, TextBody: 'x' })).status === 404 && (await mailTo({ From: `rudo-${run}@example.test`, TextBody: 'y', MessageID: 'z' }, newer)).status === 200);
  check('another organisation has no address of its own until it makes one', (await call('GET', '/api/crm/inbound', null, B)).body.configured === false);
} finally {
  sql('delete from ai_config;');
  if (savedAi) sql('insert into ai_config select * from ai_config_keep; drop table ai_config_keep;');
  stub.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
