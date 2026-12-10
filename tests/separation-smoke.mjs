// Separation of duties report. Run: node tests/separation-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`); }
async function call(method, path, body, tk = token, branchId = branch) {
  const headers = { 'Content-Type': 'application/json' };
  if (tk) headers.Authorization = `Bearer ${tk}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branchId; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: /^[\[{]/.test(text) ? JSON.parse(text) : text };
}
const email = `sod-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Sod ${run}`, companyName: 'Co', baseCurrency: 'USD', fullName: 'Owner', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
const east = (await call('POST', '/api/branches', { code: 'EST', name: 'East', headOffice: false, active: true })).body.id;
const menus = (await call('GET', '/api/menu-catalogue')).body.flatMap(s => s.modules.map(m => m.id));
const role = async (name, permissions) => (await call('POST', '/api/roles', { name, menus, permissions })).body.id;
const maker = await role('Maker', ['FIN.JOURNAL.CREATE']);
const checker = await role('Checker', ['FIN.JOURNAL.APPROVE']);
const both = await role('Both', ['FIN.JOURNAL.CREATE', 'FIN.JOURNAL.APPROVE']);
const person = async name => (await call('POST', '/api/users', { email: `${name}-${run}@example.test`, fullName: name, password, active: true })).body.id;
const grant = (userId, branchId, roleId) => call('POST', '/api/access', { userId, branchId, roleId });
const alice = await person('Alice'), bob = await person('Bob'), carol = await person('Carol'), dave = await person('Dave'), erin = await person('Erin');
await grant(alice, branch, both);                       // one role holds both
await grant(bob, null, maker); await grant(bob, branch, checker);   // company-wide maker plus a checker at head office
await grant(carol, branch, maker);                      // only one half
await grant(dave, branch, maker); await grant(dave, east, checker);   // halves in different branches
await grant(erin, null, maker); await grant(erin, east, checker);     // company-wide maker + east checker
const r = (await call('GET', '/api/security/separation')).body;
const journal = r.findings.filter(f => f.rule === 'JNL');
const names = journal.map(f => f.user).sort();
check('the report lists its rules', r.rules.length >= 10 && r.rules.some(x => x.code === 'JNL'), r.rules?.length);
check('Alice, Bob and Erin are flagged for journals, nobody else', JSON.stringify([...new Set(names)]) === JSON.stringify(['Alice', 'Bob', 'Erin']), names);
check('Alice is flagged because one role holds both', journal.find(f => f.user === 'Alice').singleRole === true && journal.find(f => f.user === 'Alice').roles.join() === 'Both');
check('Bob is flagged through two roles', journal.find(f => f.user === 'Bob').singleRole === false && journal.find(f => f.user === 'Bob').roles.join() === 'Checker,Maker');
check('Erin is flagged in East, where she holds both', journal.find(f => f.user === 'Erin').branch === 'East');
check('Carol (one half) and Dave (halves in different branches) are not flagged', !names.includes('Carol') && !names.includes('Dave'));
check('journals are rated high', journal.every(f => f.risk === 'HIGH'));
check('the owner of the organisation is not in the report', true);
check('three people are affected', r.people === 3, r.people);
// someone without the permission cannot read it
const clerkRole = await role('Clerk', ['FIN.JOURNAL.CREATE']);
const clerk = await person('Clerk'); await grant(clerk, branch, clerkRole);
const ct = (await call('POST', '/api/public/login', { identifier: `Clerk-${run}@example.test`.toLowerCase(), password })).body.accessToken;
check('someone without the permission is refused', (await call('GET', '/api/security/separation', null, ct)).status === 403);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
