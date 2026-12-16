// Fleet and Logistics in the accounts: costs paid from an account or on a supplier bill, posting later, the carrier's bill, VAT on freight, claim credit notes, vehicle depreciation on its own cost centre,
// the books check and profit by vehicle from the ledger: API=http://localhost:8195 node tests/transport-books-smoke.mjs
const BASE = process.env.API ?? 'http://localhost:8195';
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
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');
const month = new Date().toISOString().slice(0, 7);

const email = `books-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Books ${run}`, companyName: 'Books Haulage', baseCurrency: 'USD', fullName: 'Accountant', email, password });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
await call('POST', '/api/accounts/standard');
await call('POST', '/api/periods', { name: 'FY2026', startDate: '2026-01-01' });
await call('POST', '/api/customers', { name: 'Freight Customer', paymentTermsDays: 14, active: true });
await call('POST', '/api/suppliers', { name: 'Fuel Depot', paymentTermsDays: 14, active: true });
await call('POST', '/api/suppliers', { name: 'Hired Haulier', paymentTermsDays: 14, active: true });
await call('POST', '/api/tax-codes', { code: 'STD', name: 'Standard VAT', rate: 15, active: true });
const fo = (await call('GET', '/api/fleet/options')).body;
const bank = fo.accounts.find(a => a.name.startsWith('1110 ')).id;
const depot = fo.suppliers.find(s => s.name === 'Fuel Depot').id, haulier = fo.suppliers.find(s => s.name === 'Hired Haulier').id;
const lo = (await call('GET', '/api/logistics/options')).body;
const customer = lo.customers[0].id, vat = lo.taxes[0].id;
const tb = async () => (await call('GET', '/api/reports/trial-balance?from=2026-01-01&to=2026-12-31')).body.rows;
const bal = async code => Math.round(((await tb()).find(r => r.code === code)?.closing ?? 0) * 100) / 100;
const check1 = async kind => (await call('GET', '/api/transport/books-check')).body.find(i => i.kind === kind);

await call('POST', '/api/fleet/drivers', { name: 'Driver', licenceExpiry: day(300) });
const driver = (await call('GET', '/api/fleet/drivers')).body.items[0].id;
await call('POST', '/api/fleet/vehicles', { code: 'B01', regNumber: 'BKS 100', vehicleType: 'TRUCK', fuelType: 'DIESEL', capacityKg: 5000, odometer: 1000, status: 'ACTIVE', driverId: driver, purchaseDate: `${month}-01`, purchaseCost: 12000 });
const vehicle = (await call('GET', '/api/fleet/vehicles')).body.items[0];

// ---- fuel: recorded only, then posted later; on a supplier bill; not both
const fill = (extra = {}) => call('POST', '/api/fleet/fuel', { vehicleId: vehicle.id, driverId: driver, fillDate: day(-3), litres: 100, amount: 150, currencyCode: 'USD', odometer: 1100, fullTank: true, ...extra });
check('a fill-up with neither is only recorded', (await fill()).status === 200);
let bc = await check1('FUEL');
check('the books check lists it', bc?.count === 1 && bc.amounts[0].amount === 150, bc);
const f1 = (await call('GET', '/api/fleet/fuel')).body.items[0];
check('it is not in the ledger yet', await bal('6410') === 0);
check('posting it later needs a source', (await call('POST', `/api/fleet/fuel/${f1.id}/post`, {})).status === 400);
check('not both a bank and a supplier', (await call('POST', `/api/fleet/fuel/${f1.id}/post`, { paidFromAccountId: bank, supplierId: depot })).status === 400);
check('posted later from the bank', (await call('POST', `/api/fleet/fuel/${f1.id}/post`, { paidFromAccountId: bank })).status === 200 && await bal('6410') === 150);
check('it cannot be posted twice', (await call('POST', `/api/fleet/fuel/${f1.id}/post`, { paidFromAccountId: bank })).status === 400);
check('and is off the books check', (await check1('FUEL')) === undefined);
check('a fill-up on a supplier bill', (await fill({ fillDate: day(-2), odometer: 1200, supplierId: depot, reference: 'DEPOT-77' })).status === 200);
const f2 = (await call('GET', '/api/fleet/fuel')).body.items.find(f => f.onBill);
check('it is flagged as on a bill, and the draft bill waits to be posted', f2.posted === true && (await check1('DRAFT_COSTS'))?.count === 1, [f2, await check1('DRAFT_COSTS')]);
check('the ledger has nothing from it until the bill is posted', await bal('6410') === 150);
const bills = (await call('GET', '/api/trade/bills')).body.items;
check('the bill is a draft purchase bill for the depot, 150, with its reference', bills.length === 1 && bills[0].total === 150 && bills[0].partyId === depot, bills);
check('a fill-up on a bill is not deleted here', (await call('DELETE', `/api/fleet/fuel/${f2.id}`)).status === 400);
check('posting the bill puts it in the ledger and in the vehicle\'s cost centre', (await call('POST', `/api/trade/bills/${bills[0].id}/post`)).status === 200 && await bal('6410') === 300);

// ---- a repair on a supplier bill, a trip expense posted later
check('a repair on the bill of a garage', (await call('POST', '/api/fleet/services', { vehicleId: vehicle.id, serviceDate: day(-1), kind: 'REPAIR', description: 'Clutch', labourCost: 40, partsCost: 160, currencyCode: 'USD', odometer: 1250, supplierId: depot })).status === 200);
const job0 = (await call('POST', '/api/logistics/jobs', { partyId: customer, origin: 'A', destination: 'B', cargo: 'Goods', weightKg: 100, price: 100, currencyCode: 'USD', taxCodeId: vat })).body;
check('a trip expense recorded only', (await call('POST', '/api/logistics/expenses', { jobId: job0.id, vehicleId: vehicle.id, expenseType: 'TOLL', amount: 20, currencyCode: 'USD', spentOn: day(0) })).status === 200 && (await check1('EXPENSE'))?.count === 1);
const exp = (await call('GET', '/api/logistics/expenses')).body.items[0];
check('and posted later against the vehicle', (await call('POST', `/api/logistics/expenses/${exp.id}/post`, { paidFromAccountId: bank })).status === 200 && await bal('6430') === 20 && (await check1('EXPENSE')) === undefined);

// ---- freight with VAT, the carrier's bill, a claim credit note
await call('POST', '/api/fleet/drivers', { name: 'Second', licenceExpiry: day(300) });
const job1 = await call('POST', '/api/logistics/jobs', { partyId: customer, origin: 'Harare', destination: 'Bulawayo', cargo: 'Cement', weightKg: 400, price: 100, currencyCode: 'USD', taxCodeId: vat, vehicleId: vehicle.id, driverId: driver });
await call('POST', `/api/logistics/jobs/${job1.body.id}/dispatch`, {});
await call('POST', `/api/logistics/jobs/${job1.body.id}/deliver`, { receivedBy: 'Foreman' });
const inv = await call('POST', `/api/logistics/jobs/${job1.body.id}/invoice`);
const invoices = (await call('GET', '/api/trade/invoices')).body.items;
check('freight carries VAT: 100 + 15 = 115', inv.status === 200 && invoices[0].total === 115, invoices);
check('the draft freight invoice is on the books check', (await check1('DRAFT_INVOICE'))?.count === 1);
check('posted, the freight is income and the VAT is owed', (await call('POST', `/api/trade/invoices/${inv.body.invoiceId}/post`)).status === 200 && await bal('4120') === -100);
check('a claim needs an invoiced job to credit', (await call('POST', '/api/logistics/claims', { jobId: job0.id, claimKind: 'DAMAGE', amount: 30, currencyCode: 'USD' })).status === 200
  && (await call('POST', `/api/logistics/claims/${(await call('GET', '/api/logistics/claims')).body.items[0].id}/credit-note`)).status === 400);
await call('POST', '/api/logistics/claims', { jobId: job1.body.id, claimKind: 'DAMAGE', amount: 20, currencyCode: 'USD', note: 'Burst bags' });
const claim = (await call('GET', '/api/logistics/claims')).body.items.find(k => k.job === (job1.body.number));
const cn = await call('POST', `/api/logistics/claims/${claim.id}/credit-note`);
check('a settled claim becomes a draft credit note against the invoice', cn.status === 200 && (await call('GET', '/api/trade/credit-notes')).body.items.some(n => n.total === 23), cn);
check('only once', (await call('POST', `/api/logistics/claims/${claim.id}/credit-note`)).status === 400);

const job2 = (await call('POST', '/api/logistics/jobs', { partyId: customer, origin: 'Harare', destination: 'Mutare', cargo: 'Furniture', weightKg: 50, price: 300, currencyCode: 'USD' })).body;
await call('POST', `/api/logistics/jobs/${job2.id}/subcontract`, { supplierId: haulier, vehicle: 'XYZ 1', cost: 200 });
check('the hired-in carrier\'s charge is on the books check', (await check1('CARRIER'))?.count === 1);
const cb = await call('POST', `/api/logistics/jobs/${job2.id}/carrier-bill`);
check('it becomes a draft supplier bill of 200', cb.status === 200 && (await call('GET', '/api/trade/bills')).body.items.some(b => b.partyId === haulier && b.total === 200), cb);
check('once only, and it is off the check', (await call('POST', `/api/logistics/jobs/${job2.id}/carrier-bill`)).status === 400 && (await check1('CARRIER')) === undefined);
check('posted, subcontracted haulage is an expense', (await call('POST', `/api/trade/bills/${cb.body.billId}/post`)).status === 200 && await bal('6440') === 200);
check('a job that was not given out has no carrier bill', (await call('POST', `/api/logistics/jobs/${job1.body.id}/carrier-bill`)).status === 400);

// ---- the vehicle as a fixed asset, depreciating on its own cost centre
check('a vehicle bought is on the books check until it is an asset', (await check1('ASSET'))?.count === 1);
const accumulated = fo.assetAccounts.find(a => a.name.startsWith('1590')).id, expense = fo.expenseAccounts.find(a => a.name.startsWith('6600')).id;
check('registered as a fixed asset: 12000 over 60 months', (await call('POST', `/api/fleet/vehicles/${vehicle.id}/asset`, { accumulatedAccountId: accumulated, expenseAccountId: expense, usefulLifeMonths: 60, residualValue: 0 })).status === 200);
check('not twice', (await call('POST', `/api/fleet/vehicles/${vehicle.id}/asset`, { accumulatedAccountId: accumulated, expenseAccountId: expense, usefulLifeMonths: 60 })).status === 400 && (await check1('ASSET')) === undefined);
check('depreciation is posted for the month: 200', (await call('POST', '/api/depreciation', { month })).status === 200 && await bal('6600') === 200);

// ---- profit by vehicle from the ledger
const monthEnd = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).toLocaleDateString('en-CA');
const prof = (await call('GET', `/api/transport/profitability?from=${month}-01&to=${monthEnd}`)).body.find(p => p.vehicle.startsWith('B01'));
const names = prof.costs.map(c => c.account.slice(0, 4));
check('profit by vehicle comes from the ledger: freight income, fuel, repairs, road costs and depreciation', prof.income === 100 && names.includes('6410') && names.includes('6430') && names.includes('6600'), prof);
check('the figures add up: income less the costs', Math.round(prof.profit * 100) === Math.round((prof.income - prof.expenses) * 100) && prof.expenses >= 300 + 20 + 200, prof);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exitCode = failures ? 1 : 0;
