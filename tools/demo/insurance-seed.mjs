// A demonstration insurance broker: insurers, an agent, clients, policies in force (some ending soon), premiums billed and mostly paid, and a claim.
// Everything is invented.   node tools/demo/insurance-seed.mjs --api http://localhost:8195 --email owner@broker-demo.example --password ...
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const BASE = arg('api', 'http://localhost:8195').replace(/\/$/, '');
const EMAIL = arg('email', 'owner@broker-demo.example');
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
  if (res.status >= 300) failures.push(`${method} ${path}: ${res.status} ${String(text).slice(0, 200)}`);
  return parsed;
}
await call('POST', '/api/public/signup', { organisationName: 'Great Dyke Insurance Brokers', companyName: 'Great Dyke Insurance Brokers', baseCurrency: 'USD', fullName: 'Memory Chirwa', email: EMAIL, password: PASSWORD, modules: ['INSURANCE'] });
token = (await call('POST', '/api/public/login', { identifier: EMAIL, password: PASSWORD }))?.accessToken;
if (!token) { console.error('Could not sign in\n' + failures.join('\n')); process.exit(1); }
const me = await call('GET', '/api/me');
company = me.companyId; branch = me.companies[0].branches[0].id;
const clients = [['Farai Moyo', '0772 111 201'], ['Rudo Sibanda', '0773 222 302'], ['Tatenda Dube', '0774 333 403'], ['Kuda Holdings', '0775 444 504']];
for (const [name, phone] of clients) await call('POST', '/api/customers', { name, phone, paymentTermsDays: 7, active: true });
for (const [name, commissionPct] of [['Old Mutual', 15], ['Zimnat', 12.5], ['NicozDiamond', 17.5]]) await call('POST', '/api/insurance/insurers', { name, commissionPct, contact: 'Broker desk' });
await call('PUT', '/api/insurance/settings', { stampDutyPct: 5, levyPct: 0, lapseDays: 30, note: 'Cover is subject to the insurer\'s policy wording.' });
await call('POST', '/api/insurance/agents', { name: 'Tariro Ncube', phone: '0776 555 605', sharePct: 30 });
const o = await call('GET', '/api/insurance/options');
const client = n => o.clients.find(c => c.name === n).id, insurer = n => o.insurers.find(i => i.name === n).id, agent = o.agents[0].id;
const bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const policy = (who, ins, classCode, insured, premium, frequency, start, end, extra = {}) => call('POST', '/api/insurance/policies', { clientId: client(who), insurerId: insurer(ins), classCode, insured, premium, frequency, sumInsured: premium * 150, excess: '5% of claim, minimum 50', startOn: day(start), endOn: day(end), ...extra });
const car = await policy('Farai Moyo', 'Zimnat', 'MOTOR', 'Mazda BT50 AEX 2210', 60, 'MONTHLY', -35, 330, { agentId: agent });
await policy('Rudo Sibanda', 'Old Mutual', 'HOUSEHOLD', 'House at 14 Fife Avenue', 45, 'MONTHLY', -10, 355);
await policy('Tatenda Dube', 'Old Mutual', 'FUNERAL', 'Family funeral plan', 12, 'MONTHLY', -340, 20, { agentId: agent });
await policy('Kuda Holdings', 'NicozDiamond', 'COMMERCIAL', 'Workshop and stock, Seke Road', 900, 'ANNUAL', -350, 12);
await call('POST', '/api/insurance/premiums', {});
const invoices = (await call('GET', '/api/trade/invoices?size=200')).items;
for (const inv of invoices.filter((_, i) => i % 5 !== 0)) await call('POST', '/api/payments/receipts', { partyId: inv.partyId, bankAccountId: bank, paymentDate: day(0), currencyCode: 'USD', amount: inv.total, allocations: [{ documentId: inv.id, amount: inv.total }] });
await call('POST', '/api/insurance/claims', { policyId: car.id, incidentOn: day(-6), reportedOn: day(-5), description: 'Windscreen cracked on the Bulawayo road', claimed: 180 });
if (failures.length) { console.error('Problems:\n' + failures.join('\n')); process.exitCode = 1; }
console.log(`Demonstration company "Great Dyke Insurance Brokers" is ready.\n  sign in with: ${EMAIL}\n  password:     ${PASSWORD}`);
