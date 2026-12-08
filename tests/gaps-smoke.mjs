// Warehouse selling, work in progress and scheduling, project billing, CRM email and calendar, year end,
// cash flow and recurring journals. Start the backend with MAIL_ALLOW_PRIVATE=true, then: node tests/gaps-smoke.mjs
import { createServer } from 'node:net';
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
const mails = [];
// A very small mail server.
const smtp = createServer(socket => {
  let data = false, text = '';
  socket.write('220 test\r\n');
  socket.on('data', chunk => {
    for (const line of chunk.toString().split('\r\n')) {
      if (data) {
        if (line === '.') { data = false; mails.push(text); socket.write('250 ok\r\n'); } else text += line + '\n';
      } else if (/^data/i.test(line)) { data = true; text = ''; socket.write('354 go\r\n'); }
      else if (/^quit/i.test(line)) socket.end('221 bye\r\n');
      else if (line) socket.write('250 ok\r\n');
    }
  });
});
await new Promise(r => smtp.listen(2525, r));

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text && text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
}
const email = `gaps-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Gaps ${run}`, companyName: 'Gaps Co', baseCurrency: 'USD', fullName: 'G', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2025', startDate: '2025-01-01' });
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, active: true });
await call('POST', '/api/suppliers', { name: 'Maker', paymentTermsDays: 30, active: true });
for (const [code, cost] of [['FLR', 2], ['BRD', 0]]) await call('POST', '/api/products', { code, name: code, productType: 'GOODS', salesPrice: 10, purchasePrice: cost, trackStock: true, active: true });
const options = async () => (await call('GET', '/api/trade-options')).body;
let o = await options();
const id = c => o.products.find(p => p.name.startsWith(c + ' ')).id;
const account = c => o.accounts.find(a => a.name.startsWith(c + ' ')).id;
const customer = o.customers[0].id, supplier = o.suppliers[0].id;
await call('POST', '/api/stock/adjustments', { date: '2026-01-02', reason: 'Opening', opening: true, lines: [{ productId: id('FLR'), quantity: 100, unitCost: 2 }] });
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async c => (await tb()).find(r => r.code === c)?.closing ?? 0;
const stock = async () => (await call('GET', '/api/warehouses')).body;
const total = (w, code) => w.stock.find(s => s.code === code);

// ---- selling from a warehouse
await call('POST', '/api/warehouses', { code: 'SHOP', name: 'Shop' });
const shop = (await call('GET', '/api/warehouses/choices')).body[0].id;
await call('POST', '/api/warehouses/move', { productId: id('FLR'), toId: shop, quantity: 30 });
const sale = async (quantity, warehouseId) => {
  const made = await call('POST', '/api/trade/invoices', { partyId: customer, documentDate: '2026-03-01', currencyCode: 'USD', taxInclusive: false, warehouseId, lines: [{ productId: id('FLR'), description: 'x', quantity, unitPrice: 10 }] });
  return { id: made.body.id, post: await call('POST', `/api/trade/invoices/${made.body.id}/post`) };
};
const fromShop = await sale(10, shop);
let w = await stock();
check('an invoice takes goods from the chosen warehouse', fromShop.post.status === 200 && w.places[0].quantity === 20 && total(w, 'FLR').main === 70, w);
check('not more than the warehouse holds', (await sale(25, shop)).post.status === 400);
check('nor more than the main store holds', (await sale(75, null)).post.status === 400);
await call('POST', `/api/trade/invoices/${fromShop.id}/cancel`, { date: '2026-03-02' });
w = await stock();
check('cancelling puts them back in the same place', w.places[0].quantity === 30 && total(w, 'FLR').main === 70, w);
const received = await call('POST', '/api/purchasing/receipts', { partyId: supplier, date: '2026-03-03', currencyCode: 'USD', warehouseId: shop, lines: [{ productId: id('FLR'), description: 'x', quantity: 5, unitPrice: 2 }] });
w = await stock();
check('goods can be received straight into a warehouse', received.status === 200 && w.places[0].quantity === 35, [received.body, w.places]);
await call('POST', '/api/pos/tills', { name: 'Shop till', cashAccountId: account('1100'), pricesIncludeTax: true, warehouseId: shop });
const till = (await call('GET', '/api/pos/tills')).body.tills[0];
await call('POST', `/api/pos/tills/${till.id}/open`, { openingFloat: 0 });
const pos = await call('POST', '/api/pos/sales', { tillId: till.id, clientRef: run, items: [{ productId: id('FLR'), quantity: 5 }], tenders: [{ method: 'Cash', amount: 50 }] });
w = await stock();
check('the till sells from its warehouse', pos.status === 200 && w.places[0].quantity === 30 && total(w, 'FLR').main === 70, [pos.body, w.places]);

// ---- work in progress and scheduling
await call('POST', '/api/manufacturing/work-centres', { name: 'Oven', hoursPerDay: 8, weekends: false });
const centre = (await call('GET', '/api/manufacturing/schedule')).body.centres[0].id;
await call('POST', '/api/manufacturing/boms', { name: 'Bread', productId: id('BRD'), quantity: 10, parts: [{ productId: id('FLR'), quantity: 5 }], workCentreId: centre, hours: 6 });
const bomId = (await call('GET', '/api/manufacturing/boms')).body.boms[0].id;
await call('POST', '/api/manufacturing/orders', { bomId, quantity: 20, date: '2027-03-01' });
await call('POST', '/api/manufacturing/orders', { bomId, quantity: 10, date: '2027-03-01' });
const orders = (await call('GET', '/api/manufacturing/orders')).body;
const [second, first] = orders;
check('orders queue on the work centre', first.scheduledStart === '2027-03-01' && first.scheduledEnd === '2027-03-02' && second.scheduledStart === '2027-03-02', orders);
const inventory = await bal('1300');
await call('POST', `/api/manufacturing/orders/${first.id}/start`, { date: '2026-03-05' });
check('starting moves materials into work in progress', (await bal('1320')) === 20 && (await bal('1300')) === inventory - 20, [await bal('1320'), await bal('1300')]);
const done = await call('POST', `/api/manufacturing/orders/${first.id}/complete`, { date: '2026-03-06', otherCost: 4 });
check('finishing moves it into stock with labour', done.status === 200 && (await bal('1320')) === 0 && (await bal('1300')) === inventory + 4, [done.body, await bal('1300'), inventory]);
await call('POST', `/api/manufacturing/orders/${first.id}/cancel`, { date: '2026-03-07' });
check('undoing puts everything back', (await bal('1320')) === 0 && (await bal('1300')) === inventory);

// ---- billing project time
await call('POST', '/api/projects', { code: 'J1', name: 'Fit out', partyId: customer });
const project = (await call('GET', '/api/projects')).body.projects[0];
await call('POST', `/api/projects/${project.id}/time`, { workDate: '2026-03-02', person: 'Tendai', hours: 5, hourlyCost: 4 });
await call('POST', `/api/projects/${project.id}/time`, { workDate: '2026-03-03', person: 'Rudo', hours: 3, hourlyCost: 4 });
const billed = await call('POST', `/api/projects/${project.id}/bill`, { date: '2026-03-08', hourlyRate: 20 });
const invoice = (await call('GET', `/api/trade/invoices/${billed.body.invoiceId}`)).body;
check('unbilled time becomes a draft invoice', billed.status === 200 && invoice.lines.length === 2 && invoice.netTotal === 160, [billed.body, invoice.netTotal]);
check('and is not billed twice', (await call('POST', `/api/projects/${project.id}/bill`, { date: '2026-03-08', hourlyRate: 20 })).status === 400);

// ---- CRM email and calendar
await call('POST', '/api/crm/leads', { name: 'Hotel', email: 'chef@example.com' });
const lead = (await call('GET', '/api/crm/leads')).body[0];
check('email needs the company mail set up', (await call('POST', `/api/crm/leads/${lead.id}/email`, { subject: 'Hi', text: 'Hello' })).status === 400);
await call('PUT', '/api/email-config', { host: 'localhost', port: 2525, security: 'NONE', fromAddress: 'sales@example.com', fromName: 'Gaps', active: true, notifyApprovals: false });
const sent = await call('POST', `/api/crm/leads/${lead.id}/email`, { subject: 'Samples', text: 'Hello chef' });
check('email goes to the lead and is recorded', sent.status === 200 && mails.some(m => m.includes('chef@example.com') && m.includes('Hello chef')), [sent.body, mails.length]);
await call('POST', '/api/crm/activities', { kind: 'CALL', subject: 'Ring; the chef', dueDate: '2026-04-01', leadId: lead.id });
const ics = await call('GET', '/api/crm/calendar.ics');
check('follow-ups as a calendar file', ics.body.includes('DTSTART;VALUE=DATE:20260401') && ics.body.includes('Ring\\; the chef'), ics.body);
const link = (await call('POST', '/api/crm/calendar-link')).body.path;
const feed = await (await fetch(BASE + link)).text();
check('a private address serves it without signing in', feed.includes('BEGIN:VCALENDAR') && feed.includes('Ring'), feed);
await call('POST', '/api/crm/calendar-link');
check('a new address retires the old one', (await fetch(BASE + link)).status === 404);

// ---- cash flow
await call('POST', '/api/cash/receive', { accountId: account('1110'), documentDate: '2026-02-01', currencyCode: 'USD', description: 'Capital', lines: [{ accountId: account('3100'), amount: 1000 }] });
await call('POST', '/api/cash/spend', { accountId: account('1110'), documentDate: '2026-02-02', currencyCode: 'USD', description: 'Truck', lines: [{ accountId: account('1500'), amount: 300 }] });
const flow = (await call('GET', '/api/reports/cash-flow?from=2026-01-01&to=2026-12-31')).body;
const activity = a => flow.rows.filter(r => r.activity === a).reduce((t, r) => t + r.amount, 0);
const cash = (await tb()).filter(r => r.code.startsWith('11')).reduce((t, r) => t + r.closing, 0);
check('cash flow by activity, ending at the cash in the books', activity('Financing') === 1000 && activity('Investing') === -300 && Math.abs(flow.closing - cash) < 0.001, [flow, cash]);

// ---- recurring journals
const journal = await call('POST', '/api/journals', { journalDate: '2026-01-31', currencyCode: 'USD', description: 'Rent accrual', lines: [{ accountId: account('6200'), debit: 100, credit: 0 }, { accountId: account('2100') === undefined ? account('3100') : account('3100'), debit: 0, credit: 100 }] });
await call('POST', `/api/journals/${journal.body.id}/post`);
const made = await call('POST', '/api/recurring-journals', { name: 'Rent', journalId: journal.body.id, frequency: 'MONTHLY', nextDate: '2026-02-28', endDate: '2026-04-30', autoPost: true });
check('recurring journal saved', made.status === 200, [journal.body, made.body]);
const ran = await call('POST', '/api/recurring-journals/run');
check('missed months are made and posted, month ends kept', ran.body.made === 3 && ran.body.posted === 3 && (await bal('6200')) === 400, [ran.body, await bal('6200')]);
check('nothing twice', (await call('POST', '/api/recurring-journals/run')).body.made === 0);

// ---- year end
const years = async () => (await call('GET', '/api/year-end')).body;
let y = await years();
check('a year still running cannot be closed', (await call('POST', `/api/year-end/${y[1].id}/close`)).status === 400);
check('last year closes', (await call('POST', `/api/year-end/${y[0].id}/close`)).status === 200);
y = await years();
const period = (await call('GET', '/api/periods?size=50')).body.items.find(p => p.startDate === '2025-06-01');
check('its periods are locked', y[0].closed && !period.active && (await call('PUT', `/api/periods/${period.id}`, { active: true })).status === 400, [y[0], period]);
check('and it can be reopened', (await call('POST', `/api/year-end/${y[0].id}/reopen`)).status === 200);

smtp.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
