// Insurance broking from quotation to claim: levies, endorsement, cancellation with refund, lapse, documents, claims money, agents, reports. Needs the backend.
import { execFileSync } from 'node:child_process';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail).slice(0, 400)}`);
}
async function call(method, path, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const form = body instanceof FormData;
  if (body && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: form ? body : body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* a file */ }
  return { status: res.status, body: parsed };
}
const email = `broker-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Broker ${run}`, companyName: 'Brokers', baseCurrency: 'USD', fullName: 'Owner', email, password, modules: ['INSURANCE'] });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/customers', { name: 'Chipo', paymentTermsDays: 0, active: true, phone: '0772 000 111' });
await call('POST', '/api/insurance/insurers', { name: 'Zimnat', commissionPct: 20 });
await call('POST', '/api/insurance/insurers', { name: 'Old Mutual', commissionPct: 10 });
check('levies and grace saved', (await call('PUT', '/api/insurance/settings', { stampDutyPct: 5, levyPct: 0, lapseDays: 1, note: 'Subject to the policy wording.' })).status === 200);
check('an agent with a quarter share', (await call('POST', '/api/insurance/agents', { name: 'Tariro', sharePct: 25 })).status === 200);
let o = (await call('GET', '/api/insurance/options')).body;
const chipo = o.clients.find(c => c.name === 'Chipo').id, zim = o.insurers.find(i => i.name === 'Zimnat').id, om = o.insurers.find(i => i.name === 'Old Mutual').id, agent = o.agents[0].id;
const bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const base = { clientId: chipo, classCode: 'MOTOR', insured: 'Honda Fit ABC 1', premium: 100, frequency: 'MONTHLY', startOn: day(0), endOn: day(365), sumInsured: 8000, excess: '10%' };

const q1 = await call('POST', '/api/insurance/policies', { ...base, insurerId: zim, quote: true, agentId: agent });
const q2 = await call('POST', '/api/insurance/policies', { ...base, insurerId: om, premium: 120, quote: true, quoteGroup: q1.body.quoteGroup });
check('two quotations for the same risk', q1.status === 200 && q2.status === 200 && q1.body.quoteGroup === q2.body.quoteGroup, q2);
check('a quotation is not billed', (await call('POST', '/api/insurance/premiums', {})).body.invoices === 0);
let d = (await call('GET', `/api/insurance/policies/${q1.body.id}/detail`)).body;
check('compared side by side', d.quotes.length === 2 && d.quotes[0].insurer === 'Zimnat' && d.levies === 5, d);
check('accepted', (await call('POST', `/api/insurance/policies/${q1.body.id}/accept`, {})).status === 200);
const id = q1.body.id;
let list = (await call('GET', '/api/insurance/policies')).body;
check('the other is set aside', list.find(p => p.id === q2.body.id).status === 'DECLINED', list);
check('first premium billed with duty', (await call('POST', '/api/insurance/premiums', {})).body.invoices === 1);
d = (await call('GET', `/api/insurance/policies/${id}/detail`)).body;
check('client pays premium plus levies', d.premiums[0].total === 105 && d.premiums[0].commission === 20, d.premiums);

const up = await call('POST', `/api/insurance/policies/${id}/endorse`, { effective: day(0), premium: 130, sumInsured: 9000, change: 'Added radio cover' });
check('endorsement charges the difference for the rest of the month', up.status === 200 && up.body.adjustment === 30, up);
const down = await call('POST', `/api/insurance/policies/${id}/endorse`, { effective: day(0), premium: 100, change: 'Radio removed' });
check('and refunds it when cover is reduced', down.body.adjustment === -30, down);

const invoices = async () => (await call('GET', '/api/trade/invoices')).body.items;
const pay = async inv => call('POST', '/api/payments/receipts', { partyId: chipo, bankAccountId: bank, paymentDate: day(0), currencyCode: 'USD', amount: inv.total, allocations: [{ documentId: inv.id, amount: inv.total }] });
for (const inv of await invoices()) await pay(inv);
let owed = (await call('GET', '/api/insurance/owed')).body;
// premium 100 - commission 20 + duty 5 = 85; endorsement +/- 30 cancel out
check('due to the insurer nets the refund off', owed.due[0]?.amount === 85, owed);
const sheet = (await call('GET', `/api/insurance/bordereau?insurerId=${zim}`)).body;
check('the schedule adds up to it', sheet.length === 3 && sheet.reduce((t, l) => t + l.net, 0) === 85, sheet);
check('paid over', (await call('POST', '/api/insurance/remittances', { insurerId: zim, accountId: bank, date: day(0), reference: 'R1' })).body.amount === 85);
let due = (await call('GET', '/api/insurance/agents/due')).body;
check('agent earns a quarter of the net commission', due[0]?.amount === 5, due);
check('agent paid once', (await call('POST', `/api/insurance/agents/${agent}/pay`, { accountId: bank, date: day(0) })).body.amount === 5 && (await call('GET', '/api/insurance/agents/due')).body.length === 0);

check('reminder previewed, not sent', (await call('POST', '/api/insurance/renewals/remind', { policyIds: [id], send: false })).body[0].text.includes('expires on'));
check('renewals listed by days ahead', (await call('GET', '/api/insurance/renewals?days=30')).body.length === 0 && (await call('GET', '/api/insurance/renewals?days=365')).body.length === 1);

const form = new FormData();
form.set('file', new Blob(['Proposal form signed by Chipo']), 'proposal.txt');
check('document attached', (await call('POST', `/api/insurance/policies/${id}/files`, form)).status === 200);
d = (await call('GET', `/api/insurance/policies/${id}/detail`)).body;
check('and opens, but not from the general files', (await call('GET', `/api/insurance/files/${d.files[0].id}/download`)).status === 200 && !(await call('GET', '/api/files')).body.items?.some(x => x.purpose === 'INSURE'));

await call('POST', '/api/insurance/claims', { policyId: id, incidentOn: day(0), reportedOn: day(0), description: 'Windscreen', claimed: 200 });
let claim = (await call('GET', '/api/insurance/claims/board')).body[0];
check('claim opened', claim.status === 'OPEN', claim);
check('approval needs an amount', (await call('POST', `/api/insurance/claims/${claim.id}/status`, { status: 'APPROVED', note: 'ok' })).status === 400);
await call('POST', `/api/insurance/claims/${claim.id}/status`, { status: 'APPROVED', approved: 150, insurerRef: 'Z-1', note: 'Approved by phone' });
check('cannot pay the client what has not arrived', (await call('POST', `/api/insurance/claims/${claim.id}/paid`, { amount: 150, accountId: bank })).status === 400);
await call('POST', `/api/insurance/claims/${claim.id}/received`, { amount: 150, accountId: bank });
check('claim money paid on', (await call('POST', `/api/insurance/claims/${claim.id}/paid`, { amount: 150, accountId: bank })).status === 200);
claim = (await call('GET', '/api/insurance/claims/board')).body[0];
check('claim closed as paid', claim.status === 'PAID' && claim.paidOut === 150, claim);

const gone = await call('POST', `/api/insurance/policies/${id}/cancel`, { effective: day(0), reason: 'Car sold', refund: true });
check('cancelled with the unused premium credited', gone.status === 200 && gone.body.refund === 100, gone);
check('no more billing', (await call('GET', '/api/insurance/policies')).body.find(p => p.id === id).status === 'CANCELLED');

const late = await call('POST', '/api/insurance/policies', { ...base, insurerId: zim, insured: 'House' });
await call('POST', '/api/insurance/premiums', {});
execFileSync('C:/laragon/bin/mysql/mysql-8.4.3-winx64/bin/mysql.exe', ['-uroot', 'telaccount', '-e', `update trade_document d join ins_premium m on m.invoice_id = d.id set d.due_date = curdate() - interval 10 day where m.policy_id = ${late.body.id}`]);
check('unpaid beyond grace lapses', (await call('POST', '/api/insurance/lapse', {})).body.lapsed === 1);
check('and can be reinstated', (await call('POST', `/api/insurance/policies/${late.body.id}/reinstate`, {})).status === 200);

const rep = (await call('GET', `/api/insurance/report?from=${day(-30)}&to=${day(30)}`)).body;
check('reports', rep.byInsurer.length === 1 && rep.byClass[0].name === 'MOTOR' && rep.claims[0].approved === 150 && rep.ageing.length >= 1, rep);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
