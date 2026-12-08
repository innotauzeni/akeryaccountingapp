// Builds one demo organisation with a year of sample data to explore: node tools/demo-data.mjs
// All names and figures are invented. The sign-in is written to backend/config/demo-login.txt (not in git).
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const BASE = process.env.API ?? 'http://localhost:8095';
const stamp = Date.now().toString(36);
const email = `demo-${stamp}@example.com`;
const password = `Demo-${randomBytes(9).toString('base64url')}`;
let token, company, branch;
const problems = [];

async function call(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path}: ${data?.detail ?? res.status}`);
  return data;
}
/** One part failing must not stop the rest. */
async function part(name, work) {
  try {
    await work();
    console.log('done  ', name);
  } catch (e) {
    problems.push(`${name}: ${e.message}`);
    console.log('FAILED', name, '-', e.message);
  }
}
const day = (month, date) => `2026-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`;

await call('POST', '/api/public/signup', { organisationName: 'Akery Demo', companyName: 'Akery Demo Traders (Pvt) Ltd', baseCurrency: 'USD', fullName: 'Demo Manager', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).accessToken;
const me = await call('GET', '/api/me');
company = me.companyId;
branch = me.companies[0].branches[0].id;
writeFileSync(new URL('../backend/config/demo-login.txt', import.meta.url), `Demo organisation: Akery Demo\nSign in: ${email}\nPassword: ${password}\n`);

let accounts, vat, bank, cash, customers = [], suppliers = [], products = [], second, centre;
const account = code => accounts.find(a => a.name.startsWith(code + ' ')).id;

await part('chart of accounts, periods, rates and tax', async () => {
  await call('POST', '/api/accounts/standard');
  await call('POST', '/api/periods', { name: 'FY2025', startDate: '2025-01-01' });
  await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
  await call('POST', '/api/rates', { currencyCode: 'ZWG', rateDate: day(1, 1), rate: 0.04 });
  await call('POST', '/api/rates', { currencyCode: 'ZAR', rateDate: day(1, 1), rate: 0.055 });
  await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard VAT', rate: 15.5, active: true });
});
await part('company details and second branch', async () => {
  const found = await call('GET', `/api/companies/${company}`);
  await call('PUT', `/api/companies/${company}`, { ...found.company, tradingName: 'Akery Mart', address: '12 Samora Machel Avenue, Harare', phone: '+263 242 000 000', email: 'accounts@example.com', website: 'https://example.com', taxNumber: '2000000000', vatNumber: '220000000', bpNumber: '0200000000', taxClearance: 'TC-0001', taxClearanceExpiry: '2027-03-31' });
  second = (await call('POST', '/api/branches', { code: 'BYO', name: 'Bulawayo', headOffice: false, active: true, address: '5 Fife Street, Bulawayo', phone: '+263 292 000 000' })).id;
});
await part('bank accounts', async () => {
  await call('POST', '/api/bank-accounts', { accountType: 'BANK', bankName: 'CBZ', bankBranch: 'Kwame Nkrumah', accountName: 'Akery Demo Traders', accountNumber: '01000000001', currencyCode: 'USD', showOnInvoices: true });
  const o = await call('GET', '/api/trade-options');
  accounts = o.accounts;
  bank = o.moneyAccounts[0].id;
  vat = o.taxes[0].id;
  cash = account('1100');
  await call('POST', '/api/payment-methods', { name: 'EcoCash', accountId: account('1400'), active: true });
});
await part('cost centres', async () => {
  await call('POST', '/api/cost-centres', { code: 'RET', name: 'Retail', active: true });
  await call('POST', '/api/cost-centres', { code: 'SVC', name: 'Services', active: true });
  centre = (await call('GET', '/api/trade-options')).costCentres[0].id;
});
await part('opening capital and running costs', async () => {
  await call('POST', '/api/cash/receive', { accountId: bank, documentDate: day(1, 2), currencyCode: 'USD', description: 'Share capital', lines: [{ accountId: account('3100'), amount: 50000 }] });
  for (const month of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
    await call('POST', '/api/cash/spend', { accountId: bank, documentDate: day(month, 3), currencyCode: 'USD', payee: 'Landlord', description: 'Rent', lines: [{ accountId: account('6200'), amount: 600, costCentreId: centre }] });
  }
});
await part('customers and suppliers', async () => {
  for (const [name, tin] of [['Sunrise Hotels', '2000000101'], ['Moyo Hardware', '2000000102'], ['City Clinic', '2000000103'], ['Dube & Sons', null], ['Greenfields School', '2000000105']]) {
    await call('POST', '/api/customers', { name, tin, paymentTermsDays: 30, creditLimit: 50000, active: true, address: 'Harare', email: 'buyer@example.com', phone: '+263 77 000 0000' });
  }
  for (const name of ['National Foods Supplies', 'Zim Packaging', 'TechSource Africa']) {
    await call('POST', '/api/suppliers', { name, paymentTermsDays: 30, active: true, address: 'Harare' });
  }
  const o = await call('GET', '/api/trade-options');
  customers = o.customers;
  suppliers = o.suppliers;
});
await part('products and opening stock', async () => {
  await call('POST', '/api/product-categories', { name: 'Groceries', active: true });
  await call('POST', '/api/product-categories', { name: 'Services', active: true });
  const items = [['BRD', 'Bread loaf', 1.15, 0.7, '600100', '19059010'], ['MLK', 'Fresh milk 1L', 1.8, 1.1, '600200', '04012000'], ['SGR', 'Sugar 2kg', 3.25, 2.2, '600300', '17019900'], ['OIL', 'Cooking oil 2L', 4.5, 3.1, '600400', '15079000'], ['RCE', 'Rice 5kg', 7.9, 5.4, '600500', '10063000']];
  for (const [code, name, salesPrice, purchasePrice, barcode, hsCode] of items) {
    await call('POST', '/api/products', { code, name, productType: 'GOODS', salesPrice, purchasePrice, barcode, hsCode, taxCodeId: vat, trackStock: true, reorderLevel: 20, active: true });
  }
  await call('POST', '/api/products', { code: 'DEL', name: 'Delivery service', productType: 'SERVICE', salesPrice: 25, purchasePrice: 0, taxCodeId: vat, trackStock: false, active: true }); // no HS code: enter the one ZIMRA gave you
  products = (await call('GET', '/api/trade-options')).products;
  await call('POST', '/api/stock/adjustments', { date: day(1, 5), reason: 'Opening stock', opening: true, lines: products.filter(p => p.purchasePrice > 0).map(p => ({ productId: p.id, quantity: 500, unitCost: p.purchasePrice })) });
});

const goods = () => products.filter(p => p.purchasePrice > 0);
const sale = (p, quantity) => ({ productId: p.id, description: p.description, quantity, unitPrice: p.salesPrice, taxCodeId: vat });

await part('purchase order, goods received, bill and payment', async () => {
  const line = { productId: goods()[0].id, description: goods()[0].description, quantity: 200, unitPrice: 0.7, taxCodeId: vat };
  const po = (await call('POST', '/api/purchasing/orders', { partyId: suppliers[0].id, orderDate: day(9, 1), currencyCode: 'USD', lines: [line] })).id;
  await call('POST', `/api/purchasing/orders/${po}/issue`);
  const view = await call('GET', `/api/purchasing/orders/${po}`);
  const receipt = (await call('POST', `/api/purchasing/orders/${po}/receive`, { date: day(9, 4), lines: [{ lineId: view.lines[0].id, quantity: 200 }] })).id;
  const bill = (await call('POST', `/api/purchasing/receipts/${receipt}/bill`, { date: day(9, 5), reference: 'NF-8841' })).id;
  await call('POST', `/api/trade/bills/${bill}/post`);
  const found = await call('GET', `/api/trade/bills/${bill}`);
  await call('POST', '/api/payments/payments', { partyId: suppliers[0].id, bankAccountId: bank, paymentDate: day(9, 30), currencyCode: 'USD', amount: found.document.total, allocations: [{ documentId: bill, amount: found.document.total }] });
});
await part('sales invoices through the year, most of them paid', async () => {
  for (let month = 1; month <= 11; month++) {
    for (let n = 0; n < 3; n++) {
      const customer = customers[(month + n) % customers.length];
      const lines = [sale(goods()[(month + n) % goods().length], 10 + month * 3 + n), sale(goods()[(month + n + 2) % goods().length], 8 + n)].map(l => ({ ...l, costCentreId: centre }));
      const id = (await call('POST', '/api/trade/invoices', { partyId: customer.id, documentDate: day(month, 6 + n * 7), currencyCode: 'USD', taxInclusive: true, lines })).id;
      await call('POST', `/api/trade/invoices/${id}/post`);
      if (month < 10 || n === 0) {
        const total = (await call('GET', `/api/trade/invoices/${id}`)).document.total;
        await call('POST', '/api/payments/receipts', { partyId: customer.id, bankAccountId: bank, paymentDate: day(month, 25), currencyCode: 'USD', amount: total, allocations: [{ documentId: id, amount: total }] });
      }
    }
  }
});
await part('credit note and customer debit note', async () => {
  const note = async (slug, reason, quantity) => {
    const id = (await call('POST', `/api/trade/${slug}`, { partyId: customers[0].id, documentDate: day(11, 20), currencyCode: 'USD', taxInclusive: true, notes: reason, lines: [{ description: reason, quantity, unitPrice: 12, taxCodeId: vat }] })).id;
    await call('POST', `/api/trade/${slug}/${id}/post`);
  };
  await note('credit-notes', 'Damaged goods returned', 2);
  await note('customer-debit-notes', 'Delivery charge left off the invoice', 1);
});
await part('quotation, proforma, sales order and delivery', async () => {
  const request = { partyId: customers[2].id, orderDate: day(11, 24), currencyCode: 'USD', lines: [{ productId: goods()[3].id, description: goods()[3].description, quantity: 40, unitPrice: 4.5, taxCodeId: vat }] };
  const quote = (await call('POST', '/api/sales/quotations', request)).id;
  await call('POST', `/api/sales/quotations/${quote}/issue`);
  const proforma = (await call('POST', '/api/sales/proformas', { ...request, partyId: customers[4].id })).id;
  await call('POST', `/api/sales/proformas/${proforma}/issue`);
  const order = (await call('POST', `/api/sales/quotations/${quote}/accept`, { date: day(11, 26) })).id;
  await call('POST', `/api/sales/orders/${order}/issue`);
  const view = await call('GET', `/api/sales/orders/${order}`);
  await call('POST', `/api/sales/orders/${order}/deliver`, { date: day(11, 28), lines: [{ lineId: view.lines[0].id, quantity: 25 }] });
});
await part('budget', async () => {
  const months = value => Array.from({ length: 12 }, () => value);
  await call('POST', '/api/budgets', { name: 'Budget 2026', startDate: day(1, 1), lines: [{ accountId: account('4100'), amounts: months(700) }, { accountId: account('5100'), amounts: months(450) }, { accountId: account('6200'), amounts: months(600) }] });
});
await part('point of sale: a closed shift and an open till', async () => {
  await call('POST', '/api/pos/tills', { name: 'Front counter', cashAccountId: cash, pricesIncludeTax: true, otherCash: [{ currencyCode: 'ZWG', accountId: account('1400') }] });
  const till = (await call('GET', '/api/pos/tills')).tills[0].id;
  const sell = (n, items) => {
    const total = Math.round(items.reduce((t, [p, q]) => t + p.salesPrice * q, 0) * 100) / 100;
    return call('POST', '/api/pos/sales', { tillId: till, clientRef: `demo-${stamp}-${n}`, items: items.map(([p, quantity]) => ({ productId: p.id, quantity })), tenders: [{ method: 'Cash', amount: Math.ceil(total) }] });
  };
  await call('POST', `/api/pos/tills/${till}/open`, { openingFloat: 50, otherFloats: { ZWG: 500 } });
  for (let n = 0; n < 6; n++) await sell(n, [[goods()[n % 5], 1 + (n % 3)], [goods()[(n + 1) % 5], 1]]);
  const summary = await call('GET', `/api/pos/tills/${till}/summary`);
  await call('POST', `/api/pos/tills/${till}/close`, { counted: summary.cash[0].expected, otherCounted: { ZWG: 500 }, note: 'Balanced' });
  await call('POST', `/api/pos/tills/${till}/open`, { openingFloat: 50, otherFloats: { ZWG: 500 } });
});
await part('fixed assets', async () => {
  const o = await call('GET', '/api/ledger/options');
  const find = (list, pattern) => list.find(a => pattern.test(a.name))?.id;
  const accumulated = find(o.accounts, /accumulated/i), expense = find(o.accounts, /depreciation/i) ?? account('6900');
  for (const [code, name, cost, life] of [['FA-001', 'Delivery truck', 18000, 60], ['FA-002', 'Cold room', 6500, 96], ['FA-003', 'Office computers', 2400, 36]]) {
    await call('POST', '/api/assets', { code, name, acquiredOn: day(1, 10), cost, residualValue: 0, usefulLifeMonths: life, accumulatedAccountId: accumulated, expenseAccountId: expense, active: true });
  }
});
await part('employees', async () => {
  for (const [fullName, basicSalary] of [['Tendai Moyo', 900], ['Rudo Ncube', 650], ['Farai Dube', 480]]) {
    await call('POST', '/api/payroll/employees', { fullName, currencyCode: 'USD', basicSalary, startDate: day(1, 1), items: [] });
  }
  // A pay run waits until you have checked and confirmed the tax table under Payroll > Tax Tables.
});
await part('rental property, lease and rent billed', async () => {
  await call('POST', '/api/rentals/properties', { code: 'AVN', name: 'Avondale Court', address: '1 King George Road' });
  const id = (await call('GET', '/api/rentals/properties')).properties[0].id;
  await call('POST', `/api/rentals/properties/${id}/units`, { code: 'F1', currencyCode: 'USD', askingRent: 400 });
  const units = (await call('GET', '/api/rentals/properties')).units;
  await call('POST', '/api/rentals/leases', { unitId: units[0].id, customerId: customers[3].id, startDate: day(8, 1), rent: 400, frequency: 'MONTHLY', escalationPercent: 10, depositRequired: 400 });
});
await part('company loan', async () => {
  const loan = (await call('POST', '/api/loans', { direction: 'BORROWED', counterparty: 'Example Bank', currencyCode: 'USD', principal: 12000, annualRate: 12, method: 'REDUCING', months: 24, startDate: day(2, 1), firstDueDate: day(3, 1) })).id;
  await call('POST', `/api/loans/${loan}/start`, { accountId: bank });
});

console.log(problems.length ? `\n${problems.length} part(s) failed:\n- ${problems.join('\n- ')}` : '\nEverything was created.');
console.log('\nSign-in saved to backend/config/demo-login.txt');
