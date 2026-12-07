// Approval rule builder and email checks. Start the backend with MAIL_ALLOW_PRIVATE=true, then:
// node tests/approval-email-smoke.mjs
import { createServer } from 'node:net';

const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0;
const mails = [];
const smtp = createServer(socket => {
  let data = false, buffer = '', to = [];
  socket.write('220 test\r\n');
  socket.on('data', chunk => {
    buffer += chunk.toString();
    let at;
    while ((at = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      if (data) {
        if (line === '.') { data = false; mails.push({ to }); to = []; socket.write('250 ok\r\n'); }
        else if (line.startsWith('Subject:') ) to.subject = line;
        continue;
      }
      if (/^RCPT TO:/i.test(line)) to.push(line.slice(9, -1));
      if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    }
  });
});
await new Promise(r => smtp.listen(8098, r));

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
function client(token) {
  const c = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (c.company) headers['X-Company-Id'] = c.company;
    if (c.branch) headers['X-Branch-Id'] = c.branch;
    const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return c;
}
const login = async id => client((await client()('POST', '/api/public/login', { identifier: id, password })).body.accessToken);

const email = `rules-${run}@example.test`;
await client()('POST', '/api/public/signup', { organisationName: `Rules ${run}`, companyName: 'Rules Co', baseCurrency: 'USD', fullName: 'Admin', email, password });
const admin = await login(email);
const me = (await admin('GET', '/api/me')).body;
admin.company = me.companyId;
admin.branch = me.companies[0].branches[0].id;
await admin('POST', '/api/accounts/standard');
await admin('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });

const menus = (await admin('GET', '/api/menu-catalogue')).body.flatMap(s => s.modules).map(m => m.id);
const role = (await admin('POST', '/api/roles', { name: 'Checker', menus, permissions: ['APR.INBOX.VIEW', 'FIN.JOURNAL.VIEW', 'FIN.JOURNAL.APPROVE'] })).body.id;
const people = {};
for (const name of ['ann', 'ben']) {
  const mail = `${name}-${run}@example.test`;
  const id = (await admin('POST', '/api/users', { email: mail, fullName: name, password, active: true })).body.id;
  await admin('POST', '/api/access', { userId: id, branchId: null, roleId: role });
  people[name] = { id, mail, api: await login(mail) };
  people[name].api.company = admin.company;
  people[name].api.branch = admin.branch;
}

const mailConfig = { host: 'localhost', port: 8098, security: 'NONE', fromAddress: 'books@example.test', fromName: 'Books', password: 'secret-pw', username: '', notifyApprovals: true, active: true };
check('email configuration saved', (await admin('PUT', '/api/email-config', mailConfig)).status === 200);
const shown = (await admin('GET', '/api/email-config')).body;
check('password is never returned', shown.hasPassword === true && !JSON.stringify(shown).includes('secret-pw'), shown);
check('test email delivered', (await admin('POST', '/api/email-config/test', { to: 'x@example.test' })).status === 200 && mails.length === 1, mails);

const step = (name, type, ids, count = 1) => ({ name, approverType: type, approverIds: ids, requiredCount: count, allowSelf: false });
const rule = (name, extra) => ({ name, documentType: 'JOURNAL', priority: 100, scope: 'COMPANY', minAmount: 0, active: true, defaultRule: false, ...extra });
check('rule needs at least one step', (await admin('POST', '/api/approval-rules', rule('x', { steps: [] }))).status === 400);
check('cannot need more approvals than people chosen', (await admin('POST', '/api/approval-rules', rule('x', { steps: [step('s', 'USER', [people.ann.id], 2)] }))).status === 400);
await admin('POST', '/api/approval-rules', rule('Fallback', { defaultRule: true, priority: 999, steps: [step('Fallback', 'ROLE', [role])] }));
await admin('POST', '/api/approval-rules', rule('Low priority', { priority: 10, steps: [step('Other', 'ROLE', [role])] }));
const made = await admin('POST', '/api/approval-rules', rule('Two named people', { priority: 200, scope: 'ORGANISATION', description: 'd', steps: [step('Ann first', 'USER', [people.ann.id]), step('Then Ben', 'USER', [people.ben.id])] }));
check('organisation-wide rule with named users', made.status === 200, made);
const one = (await admin('GET', `/api/approval-rules/${made.body.id}`)).body;
check('rule reads back with its steps', one.scope === 'ORGANISATION' && one.steps.length === 2 && one.steps[0].approverIds[0] === people.ann.id, one);

const chart = (await admin('GET', '/api/ledger/options')).body.accounts;
const acc = code => chart.find(a => a.name.startsWith(code + ' ')).id;
const journal = (await admin('POST', '/api/journals', { journalDate: '2026-02-01', currencyCode: 'USD', description: 'Needs two', lines: [{ accountId: acc('1110'), debit: 10 }, { accountId: acc('3100'), credit: 10 }] })).body.id;
await admin('POST', `/api/journals/${journal}/submit`);
const wait = () => new Promise(r => setTimeout(r, 1500));
await wait();
check('highest priority rule wins and its first approver is emailed', mails.length === 2 && mails[1].to.join() === people.ann.mail, mails);
const pending = async who => (await who('GET', '/api/approvals')).body.items[0];
check('only the named person can approve step 1', (await pending(people.ben.api)).canDecide === false && (await pending(people.ann.api)).canDecide === true);
await people.ann.api('POST', `/api/approvals/${(await pending(people.ann.api)).id}`, { approve: true });
await wait();
check('next approver is emailed', mails.length === 3 && mails[2].to.join() === people.ben.mail, mails);
await people.ben.api('POST', `/api/approvals/${(await pending(people.ben.api)).id}`, { approve: true });
check('approved after both steps', (await admin('GET', `/api/journals/${journal}`)).body.journal.status === 'APPROVED');
check('role used by a rule cannot be deleted', (await admin('DELETE', `/api/roles/${role}`)).status === 400);

smtp.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
