// CRM for bigger teams: who sees whose leads and deals (own, my team's, everyone's), teams and their leaders, monthly targets, and the daily
// email. Start the backend with MAIL_ALLOW_PRIVATE=true (a stand-in mail server on port 8094 takes the emails), then:
//   API=http://localhost:8195 node tests/crm-team-smoke.mjs
import { createServer } from 'node:net';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36), password = `Test-${run}-pw1`;
let failures = 0;
const check = (n, ok, d) => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : '  -> ' + JSON.stringify(d)?.slice(0, 400)}`); };
const call = async (method, path, body, who) => {
  const headers = {};
  if (who?.token) headers.Authorization = `Bearer ${who.token}`;
  if (who?.company) headers['X-Company-Id'] = who.company;
  if (who?.branch) headers['X-Branch-Id'] = who.branch;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let b = null; try { b = t ? JSON.parse(t) : null; } catch { b = t; }
  return { status: res.status, body: b };
};

// ---- a stand-in mail server
const mails = [];
const smtp = createServer(socket => {
  let data = false, buffer = '', to = [], subject = '', text = '';
  socket.write('220 test\r\n');
  socket.on('data', chunk => {
    buffer += chunk.toString();
    let at;
    while ((at = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      if (data) {
        if (line === '.') { data = false; mails.push({ to, subject, text }); to = []; subject = ''; text = ''; socket.write('250 ok\r\n'); }
        else if (line.startsWith('Subject:')) subject = line;
        else text += line + '\n';
        continue;
      }
      if (/^RCPT TO:/i.test(line)) to.push(line.slice(9, -1));
      if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    }
  });
});
await new Promise(r => smtp.listen(8094, r));

async function org(label) {
  const email = `team-${label}-${run}@example.test`;
  await call('POST', '/api/public/signup', { organisationName: `Team ${label} ${run}`, companyName: `Team Co ${label} ${run}`, baseCurrency: 'USD', fullName: `Admin ${label}`, email, password });
  const token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
  const me = (await call('GET', '/api/me', null, { token })).body;
  return { token, email, company: me.companyId, branch: me.companies[0].branches[0].id };
}

try {
  const A = await org('a'), B = await org('b');
  const menus = (await call('GET', '/api/menu-catalogue', null, A)).body.flatMap(s => s.modules.map(m => m.id));
  const base = ['CRM.OVERVIEW.VIEW', 'CRM.PIPELINE.VIEW', 'CRM.PIPELINE.CREATE', 'CRM.PIPELINE.EDIT', 'CRM.LEAD.VIEW', 'CRM.LEAD.CREATE', 'CRM.LEAD.EDIT',
    'CRM.ACTIVITY.VIEW', 'CRM.ACTIVITY.CREATE', 'CRM.ACTIVITY.EDIT', 'CRM.TEAM.VIEW', 'AR.CUSTOMER.VIEW'];
  const roleOwn = (await call('POST', '/api/roles', { name: 'Rep', menus, permissions: base }, A)).body.id;
  const roleLead = (await call('POST', '/api/roles', { name: 'Team leader', menus, permissions: [...base, 'CRM.PIPELINE.VIEW_TEAM', 'CRM.TEAM.EDIT'] }, A)).body.id;
  const person = async (label, role) => {
    const email = `${label}-${run}@example.test`;
    const id = (await call('POST', '/api/users', { email, fullName: `${label[0].toUpperCase()}${label.slice(1)} Person`, password, active: true }, A)).body.id;
    await call('POST', '/api/access', { userId: id, branchId: null, roleId: role }, A);
    return { id, email, token: (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken, company: A.company, branch: A.branch };
  };
  const repA = await person('repa', roleOwn), repB = await person('repb', roleOwn), lead = await person('boss', roleLead);

  const me = (await call('GET', '/api/me', null, A)).body;
  check('administrators can see everyone\'s and set up teams', ['CRM.PIPELINE.VIEW_ALL', 'CRM.TEAM.EDIT'].every(p => me.permissions.includes(p)), me.permissions.filter(p => p.startsWith('CRM')));

  // ---- teams
  const team = (await call('POST', '/api/crm/teams', { name: 'North' }, A)).body.id;
  check('a team is made', team > 0);
  check('two teams cannot share a name', (await call('POST', '/api/crm/teams', { name: 'North' }, A)).status === 400);
  check('a person without the right cannot make one', (await call('POST', '/api/crm/teams', { name: 'Rogue' }, repA)).status === 403);
  check('people are put in the team, with a leader', (await call('PUT', `/api/crm/teams/${team}/members`, { members: [{ email: lead.email, lead: true }, { email: repA.email, lead: false }] }, A)).status === 200);
  check('only your own users can be added', (await call('PUT', `/api/crm/teams/${team}/members`, { members: [{ email: B.email, lead: false }] }, A)).status === 400);
  const shown = (await call('GET', '/api/crm/teams', null, A)).body;
  check('the team shows its people and who leads', shown.teams[0].members.length === 2 && shown.teams[0].members.find(m => m.email === lead.email).isLead === true, shown.teams);
  check('another organisation cannot touch the team', (await call('PUT', `/api/crm/teams/${team}/members`, { members: [] }, B)).status === 404);

  // ---- who sees whose work
  const add = async (who, name, phone) => {
    await call('POST', '/api/crm/leads', { name, phone, email: `${name.replace(/\W/g, '').toLowerCase()}@example.test` }, who);
    const l = (await call('GET', '/api/crm/leads', null, who)).body.find(x => x.name === name);
    await call('POST', '/api/crm/opportunities', { title: `${name} deal`, leadId: l.id, stage: 'PROSPECT', amount: 1500, probability: 50 }, who);
    await call('POST', '/api/crm/activities', { kind: 'CALL', subject: `Call ${name}`, dueDate: '2020-01-01', leadId: l.id }, who);
    return l.id;
  };
  const la = await add(repA, `Alpha ${run}`, '0771110001'), lb = await add(repB, `Bravo ${run}`, '0772220002'), lc = await add(A, `Charlie ${run}`, '0773330003');
  const names = async who => (await call('GET', '/api/crm/leads', null, who)).body.filter(l => l.name.endsWith(run)).map(l => l.name.split(' ')[0]).sort().join();
  check('a salesperson sees only their own leads', await names(repA) === 'Alpha' && await names(repB) === 'Bravo', [await names(repA), await names(repB)]);
  check('a team leader sees their own and their team\'s', await names(lead) === 'Alpha', await names(lead));
  check('an administrator sees everyone\'s', await names(A) === 'Alpha,Bravo,Charlie', await names(A));
  const deals = async who => (await call('GET', '/api/crm/opportunities', null, who)).body.opportunities.filter(d => d.title.endsWith(`${run} deal`)).length;
  check('deals follow the same rule', await deals(repA) === 1 && await deals(lead) === 1 && await deals(A) === 3, [await deals(repA), await deals(lead), await deals(A)]);
  const todo = async who => (await call('GET', '/api/crm/activities', null, who)).body.filter(a => a.subject.endsWith(run)).length;
  check('and so do follow-ups', await todo(repA) === 1 && await todo(repB) === 1 && await todo(lead) === 1 && await todo(A) === 3, [await todo(repA), await todo(repB), await todo(lead), await todo(A)]);
  check('opening someone else\'s lead is refused as if it were not there', (await call('GET', `/api/crm/timeline/lead/${lb}`, null, repA)).status === 404);
  check('so is changing it', (await call('POST', '/api/crm/notes', { leadId: lb, body: 'x' }, repA)).status === 404);
  check('a team leader works on their team\'s lead', (await call('POST', '/api/crm/notes', { leadId: la, body: 'Well done' }, lead)).status === 200);
  check('but not on another team\'s', (await call('GET', `/api/crm/timeline/lead/${lb}`, null, lead)).status === 404);
  const dup = (await call('GET', '/api/crm/duplicates?phone=0772220002', null, repA)).body;
  check('a duplicate warning still shows a colleague\'s lead, but only its name', dup.length === 1 && dup[0].mine === false && dup[0].id === null && dup[0].phone === null && dup[0].name.startsWith('Bravo'), dup);

  const ov = async who => (await call('GET', '/api/crm/overview', null, who)).body;
  const oa = await ov(repA), ol = await ov(lead), oall = await ov(A);
  check('the overview counts only what the person may see', oa.kpis.openDeals === 1 && oa.scope === 'OWN' && ol.scope === 'TEAM' && oall.scope === 'ALL' && oall.kpis.openDeals >= 3, [oa.scope, oa.kpis.openDeals, ol.scope, oall.kpis.openDeals]);
  check('leads in the overview too', oa.leads.total === 1 && oall.leads.total >= 3, [oa.leads.total, oall.leads.total]);
  check('and the people table', oa.people.every(p => p.owner === repA.email) && oall.people.length >= 3, oa.people.map(p => p.owner));

  const customer = (await call('POST', `/api/crm/leads/${lb}/convert`, {}, A)).body.customerId;
  check('a customer is seen by those with a lead or deal for them', (await call('GET', `/api/crm/customers/${customer}/overview`, null, repB)).status === 200 && (await call('GET', `/api/crm/customers/${customer}/overview`, null, A)).status === 200);
  check('and not by others', (await call('GET', `/api/crm/customers/${customer}/overview`, null, repA)).status === 404 && (await call('GET', `/api/crm/timeline/customer/${customer}`, null, lead)).status === 404);

  // ---- targets
  const month = new Date().toISOString().slice(0, 7), next = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).toISOString().slice(0, 7);
  check('an administrator sets a target for a month and the next two', (await call('PUT', '/api/crm/targets', { month, owner: repA.email, amount: 5000, months: 3 }, A)).status === 200);
  check('and for the whole company', (await call('PUT', '/api/crm/targets', { month, amount: 20000 }, A)).status === 200);
  const t1 = (await call('GET', `/api/crm/targets?month=${month}`, null, A)).body;
  check('targets are listed with what each person has won', t1.people.find(p => p.email === repA.email).target === 5000 && t1.companyTarget === 20000 && t1.canEdit === true, t1);
  check('the next months were set too', (await call('GET', `/api/crm/targets?month=${next}`, null, A)).body.people.find(p => p.email === repA.email).target === 5000);
  check('a bad month is refused', (await call('PUT', '/api/crm/targets', { month: '2026-13', amount: 1 }, A)).status === 400);
  const t2 = (await call('GET', `/api/crm/targets?month=${month}`, null, repA)).body;
  check('a salesperson sees only their own target and cannot change it', t2.people.length === 1 && t2.people[0].email === repA.email && t2.canEdit === false && (await call('PUT', '/api/crm/targets', { month, owner: repA.email, amount: 1 }, repA)).status === 403, t2);
  check('a team leader sets targets for their team', (await call('PUT', '/api/crm/targets', { month, owner: repA.email, amount: 6000 }, lead)).status === 200);
  check('but not for another team, or for the company', (await call('PUT', '/api/crm/targets', { month, owner: repB.email, amount: 1 }, lead)).status === 403 && (await call('PUT', '/api/crm/targets', { month, amount: 1 }, lead)).status === 403);
  const d = (await call('GET', '/api/crm/opportunities', null, repA)).body.opportunities.find(x => x.title.endsWith('deal'));
  await call('PUT', `/api/crm/opportunities/${d.id}`, { title: d.title, leadId: d.leadId, partyId: d.partyId, stage: 'WON', amount: 1500, probability: 100, expectedClose: null }, repA);
  const t3 = (await call('GET', `/api/crm/targets?month=${month}`, null, A)).body;
  check('what a person wins counts against their target', t3.people.find(p => p.email === repA.email).won === 1500, t3.people.find(p => p.email === repA.email));
  const o2 = await ov(repA);
  check('the overview shows the target and what is won', o2.target.target === 6000 && o2.target.won === 1500 && o2.target.people[0].owner === repA.email, o2.target);
  check('a salesperson\'s overview has no one else\'s target', o2.target.people.every(p => p.owner === repA.email));

  // ---- the daily email
  check('the company\'s mail server is set up', (await call('PUT', '/api/email-config', { host: 'localhost', port: 8094, security: 'NONE', fromAddress: 'sales@example.test', fromName: 'Sales', password: 'x', username: '', notifyApprovals: false, active: true }, A)).status === 200);
  check('sending is off until switched on', (await call('GET', '/api/crm/settings', null, A)).body.digestEnabled === false);
  check('an administrator switches it on', (await call('PUT', '/api/crm/settings', { digestEnabled: true }, A)).status === 200 && (await call('GET', '/api/crm/settings', null, A)).body.digestEnabled === true);
  check('a salesperson cannot switch it', (await call('PUT', '/api/crm/settings', { digestEnabled: false }, repA)).status === 403);
  const pre = (await call('GET', '/api/crm/digest/preview', null, repA)).body;
  check('a person can preview their own email', pre.text.includes('OVERDUE FOLLOW-UPS (1)') && pre.text.includes(`Call Alpha ${run}`) && !pre.text.includes('Bravo'), pre.text);
  check('someone with nothing due has nothing to preview', (await call('GET', '/api/crm/digest/preview', null, lead)).body.text === null);
  const sent = (await call('POST', '/api/crm/digest/send', null, A)).body;
  const got = mails.flatMap(m => m.to);
  check('the email goes to those with something due, and only them', sent.sent >= 3 && got.includes(repA.email) && got.includes(repB.email) && got.includes(A.email) && !got.includes(lead.email), [sent, got]);
  const mineMail = mails.find(m => m.to.includes(repA.email));
  check('each email is about that person\'s own work', mineMail.text.includes(`Call Alpha ${run}`) && !mineMail.text.includes('Bravo') && mineMail.subject.includes(`Team Co a ${run}`), mineMail);
  const bell = (await call('GET', '/api/notifications', null, repA)).body;
  check('the bell tells a salesperson how many follow-ups are overdue', bell.some(n => n.title.includes('sales follow-ups') && n.count === 1), bell);
  await call('POST', '/api/crm/leads', { name: 'B lead' }, B);
  const bl = (await call('GET', '/api/crm/leads', null, B)).body[0].id;
  await call('POST', '/api/crm/activities', { kind: 'CALL', subject: 'Call B', dueDate: '2020-01-01', leadId: bl }, B);
  check('a company with something due but no mail set up is told so', (await call('POST', '/api/crm/digest/send', null, B)).status === 400);
} finally {
  smtp.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
