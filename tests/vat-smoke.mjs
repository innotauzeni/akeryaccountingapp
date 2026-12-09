// VAT return, changes in equity and failed-backup alerts: node tests/vat-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(detail)}`);
}
async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) { headers['X-Company-Id'] = company; headers['X-Branch-Id'] = branch; }
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const email = `vat-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Vat ${run}`, companyName: 'Vat Co', baseCurrency: 'USD', fullName: 'Vee', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId; branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard', rate: 15, active: true });
await call('POST', '/api/tax-codes', { code: 'ZERO', name: 'Zero rated', rate: 0, active: true });
await call('POST', '/api/customers', { name: 'Buyer', paymentTermsDays: 30, vatNumber: '10012345', active: true });
await call('POST', '/api/suppliers', { name: 'Seller', paymentTermsDays: 30, active: true });
const o = (await call('GET', '/api/trade-options')).body;
const std = o.taxes.find(t => t.rate === 15).id, zero = o.taxes.find(t => t.rate === 0).id;
const acc = code => o.accounts.find(a => a.name.startsWith(code + ' ')).id;
const customer = o.customers[0].id, supplier = o.suppliers[0].id;
const doc = (party, price, tax, date, extra = {}) => ({ partyId: party, documentDate: date, currencyCode: 'USD', taxInclusive: false,
  lines: [{ description: 'Goods', accountId: acc('6900'), quantity: 1, unitPrice: price, taxCodeId: tax }], ...extra });
const issue = async (slug, body) => { const r = await call('POST', `/api/trade/${slug}`, body); await call('POST', `/api/trade/${slug}/${r.body.id}/post`); return r.body.id; };

await issue('invoices', doc(customer, 100, std, '2026-03-05'));
await issue('invoices', doc(customer, 50, zero, '2026-03-06'));
await issue('invoices', doc(customer, 999, std, '2026-04-02'));           // outside the period
const credit = await issue('credit-notes', doc(customer, 20, std, '2026-03-10'));
await issue('bills', doc(supplier, 40, std, '2026-03-12'));
await call('POST', '/api/cash/receive', { accountId: acc('1100'), documentDate: '2026-03-15', currencyCode: 'USD', description: 'Cash sale', lines: [{ accountId: acc('4100'), amount: 115, taxCodeId: std }] });
await call('POST', '/api/cash/spend', { accountId: acc('1100'), documentDate: '2026-03-16', currencyCode: 'USD', description: 'Fuel', lines: [{ accountId: acc('6400'), amount: 23, taxCodeId: std }] });
await call('POST', '/api/cash/receive', { accountId: acc('1110'), documentDate: '2026-03-01', currencyCode: 'USD', description: 'Capital', lines: [{ accountId: acc('3100'), amount: 1000 }] });

const vat = (await call('GET', '/api/reports/vat?from=2026-03-01&to=2026-03-31')).body;
const sum = (side, field) => Math.round(vat.summary.filter(s => s.side === side).reduce((t, s) => t + s[field], 0) * 100) / 100;
check('output VAT: invoice 15, cash sale 15, less credit note 3', sum('OUTPUT', 'tax') === 27, vat.summary);
check('sales value: 100 + 50 + 100 - 20', sum('OUTPUT', 'net') === 230, vat.summary);
check('input VAT: bill 6 and fuel 3', sum('INPUT', 'tax') === 9 && sum('INPUT', 'net') === 60, vat.summary);
check('zero rated sales are shown with no VAT', vat.summary.some(s => s.code === 'ZERO' && s.net === 50 && s.tax === 0), vat.summary);
check('the invoice of April is left out', !vat.documents.some(d => d.net === 999));
check('listing carries the customer VAT number', vat.documents.some(d => d.vatNumber === '10012345'), vat.documents[0]);
check('ledger agrees with the return', vat.ledgerOutput === 27 && vat.ledgerInput === 9, [vat.ledgerOutput, vat.ledgerInput]);
check('period over two years refused', (await call('GET', '/api/reports/vat?from=2020-01-01&to=2026-03-31')).status === 400);

const cancelled = await call('POST', `/api/trade/credit-notes/${credit}/cancel`, { date: '2026-03-20' });
const again = (await call('GET', '/api/reports/vat?from=2026-03-01&to=2026-03-31')).body;
check('a cancelled credit note drops out', cancelled.status === 200 && Math.round(again.summary.filter(s => s.side === 'OUTPUT').reduce((t, s) => t + s.tax, 0) * 100) / 100 === 30, again.summary);

// Changes in equity must end where the balance sheet does
const eq = (await call('GET', '/api/reports/equity?from=2026-01-01&to=2026-12-31')).body;
const tb = (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const net = Math.round(tb.filter(r => r.accountType === 'ASSET' || r.accountType === 'LIABILITY').reduce((t, r) => t + r.closing, 0) * 100) / 100;
check('share capital shows as a change', eq.movements.some(m => m.name.includes('Share capital') && m.amount === 1000), eq.movements);
check('equity at the end equals assets less liabilities', Math.round(eq.closingTotal * 100) / 100 === net, [eq.closingTotal, net]);
check('start, changes and profit add up', Math.round((eq.openingTotal + eq.movements.reduce((t, m) => t + m.amount, 0) + eq.profit) * 100) / 100 === Math.round(eq.closingTotal * 100) / 100);
const later = (await call('GET', '/api/reports/equity?from=2026-04-01&to=2026-12-31')).body;
const march = (await call('GET', '/api/reports/equity?from=2026-01-01&to=2026-03-31')).body;
check('a later period opens where the earlier one closed', Math.round(later.openingTotal * 100) / 100 === Math.round(march.closingTotal * 100) / 100, [later.openingTotal, march.closingTotal]);

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
