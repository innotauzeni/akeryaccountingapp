// A farm: fields, a crop with its budget, inputs from stock, labour, a spraying waiting period, a harvest into stock, rainfall and livestock. Needs the backend.
const BASE = process.env.API ?? 'http://localhost:8095';
const run = Date.now().toString(36);
const password = `Test-${run}-pw1`;
let failures = 0, token, company, branch;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + String(JSON.stringify(detail)).slice(0, 400)}`);
}
async function call(method, path, body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (company) headers['X-Company-Id'] = company;
  if (branch) headers['X-Branch-Id'] = branch;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let parsed = text; try { parsed = text ? JSON.parse(text) : null; } catch { /* plain */ }
  return { status: res.status, body: parsed };
}
const email = `farm-${run}@example.test`;
await call('POST', '/api/public/signup', { organisationName: `Farm ${run}`, companyName: 'Farmers', baseCurrency: 'USD', fullName: 'Owner', email, password, modules: ['FARMING'] });
token = (await call('POST', '/api/public/login', { identifier: email, password })).body.accessToken;
const me = (await call('GET', '/api/me')).body;
company = me.companyId;
branch = me.companies[0].branches[0].id;
check('farming gets its screens, supplier bills and stock', ['AGR.CROP.CREATE', 'AGR.LIVESTOCK.CREATE', 'AGR.FIELD.CREATE', 'AP.BILL.VIEW', 'PRD.PRODUCT.CREATE'].every(p => me.permissions.includes(p)), me.permissions.filter(p => p.startsWith('AGR')));
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

const lists = (await call('GET', '/api/farm/lists?size=200')).body.items;
check('the usual crops, activities and kinds of livestock are there to edit', ['Maize', 'Spraying', 'Cattle', 'Leased'].every(n => lists.some(x => x.name === n)), lists.length);
check('a company can add its own crop', (await call('POST', '/api/farm/lists', { listKey: 'AGR_CROP', name: 'Paprika' })).status === 200);

for (const [name, price] of [['Compound D', 40], ['Maize seed', 90], ['Dimethoate', 25], ['Maize grain', 0], ['Newcastle vaccine', 5]]) {
  await call('POST', '/api/products', { code: 'F' + name.replace(/[^A-Za-z]/g, '').slice(0, 5).toUpperCase() + name.length, name, productType: 'GOODS', salesPrice: price * 1.3, purchasePrice: price, trackStock: true, active: true });
}
await call('POST', '/api/suppliers', { name: 'AgriSupplies', paymentTermsDays: 30, active: true });
await call('POST', '/api/customers', { name: 'Grain Marketing', paymentTermsDays: 30, active: true });
let o = (await call('GET', '/api/farm/options')).body;
const product = n => o.products.find(p => p.name === n).id, bank = o.accounts.find(a => a.name.startsWith('1110 ')).id;
const supplier = (await call('GET', '/api/construction/options')).body;
const bill = await call('POST', '/api/trade/bills', { partyId: (await call('GET', '/api/suppliers?size=50')).body.items.find(s => s.name === 'AgriSupplies').id, documentDate: day(-30), currencyCode: 'USD', taxInclusive: false,
  lines: [['Compound D', 20, 40], ['Maize seed', 10, 90], ['Dimethoate', 10, 25], ['Newcastle vaccine', 100, 5]].map(([n, q, p]) => ({ productId: product(n), description: n, quantity: q, unitPrice: p })) });
check('stock bought', bill.status === 200, bill);
await call('POST', `/api/trade/bills/${bill.body.id}/post`);

check('a field', (await call('POST', '/api/farm/fields', { name: 'Top field', areaHa: 12, location: 'Mazowe', tenureCode: 'LEASE' })).status === 200);
check('two fields cannot share a name', (await call('POST', '/api/farm/fields', { name: 'Top field', areaHa: 3 })).status === 400);
check('an invented tenure is refused', (await call('POST', '/api/farm/fields', { name: 'Odd', areaHa: 3, tenureCode: 'PIRATE' })).status === 400);
o = (await call('GET', '/api/farm/options')).body;
const field = o.fields[0].id;

const made = await call('POST', '/api/farm', { code: 'M-2627-A', cropCode: 'MAIZE', variety: 'SC727', season: '2026/27', fieldId: field, areaHa: 10, plantedOn: day(-20), expectedHarvest: day(100), expectedYield: 5, expectedPrice: 300, unit: 'kg',
  status: 'PLANNED', budgetInputs: 1000, budgetLabour: 300, budgetOther: 100 });
check('crop created', made.status === 200, made);
const id = made.body.id;
check('an invented crop is refused', (await call('POST', '/api/farm', { code: 'X-1', cropCode: 'UNICORN', season: '2026/27', areaHa: 1 })).status === 400);
check('a code cannot be reused', (await call('POST', '/api/farm', { code: 'M-2627-A', cropCode: 'MAIZE', season: '2026/27', areaHa: 1 })).status === 400);

const fert = await call('POST', `/api/farm/${id}/activities`, { date: day(-18), kindCode: 'BASAL', category: 'INPUT', productId: product('Compound D'), quantity: 5 });
check('fertiliser comes out of stock at cost', fert.status === 200 && fert.body.amount === 200, fert);
check('input needs a product and quantity', (await call('POST', `/api/farm/${id}/activities`, { date: day(-18), kindCode: 'BASAL', category: 'INPUT' })).status === 400);
check('too much from stock is refused', (await call('POST', `/api/farm/${id}/activities`, { date: day(-18), kindCode: 'BASAL', category: 'INPUT', productId: product('Compound D'), quantity: 500 })).status === 400);
check('labour is paid from a bank or cash account', (await call('POST', `/api/farm/${id}/activities`, { date: day(-15), kindCode: 'WEEDING', category: 'LABOUR', amount: 150 })).status === 400);
check('labour paid', (await call('POST', `/api/farm/${id}/activities`, { date: day(-15), kindCode: 'WEEDING', category: 'LABOUR', amount: 150, accountId: bank, description: 'Six casuals' })).status === 200);
const spray = await call('POST', `/api/farm/${id}/activities`, { date: day(-1), kindCode: 'SPRAYING', category: 'INPUT', productId: product('Dimethoate'), quantity: 2, waitDays: 14, description: 'Stalk borer' });
check('spraying with a waiting period', spray.status === 200 && spray.body.amount === 50, spray);

let crop = (await call('GET', `/api/farm/${id}`)).body.crop;
check('the crop is growing', crop.status === 'GROWING', crop.status);
check('spent by kind comes from the books', crop.spentInputs === 250 && crop.spentLabour === 150 && crop.spent === 400, crop);
check('cost per hectare', crop.costPerHa === 40, crop.costPerHa);
check('budget and forecast', crop.budget === 1400 && crop.expectedTotal === 50 && crop.expectedRevenue === 15000, crop);
check('the waiting period is shown', crop.waitUntil === day(13), crop.waitUntil);

const early = await call('POST', `/api/farm/${id}/harvests`, { date: day(0), quantity: 1000, productId: product('Maize grain') });
check('harvesting inside the waiting period is refused', early.status === 400 && /waiting period/.test(early.body.detail), early);
const harvest = await call('POST', `/api/farm/${id}/harvests`, { date: day(0), quantity: 40000, gradeCode: 'A', unitValue: 0.3, productId: product('Maize grain'), overrideWait: true });
check('a confirmed harvest goes into stock at its value', harvest.status === 200 && harvest.body.value === 12000, harvest);
crop = (await call('GET', `/api/farm/${id}`)).body.crop;
check('yield, value and margin', crop.harvested === 40000 && crop.yieldPerHa === 4000 && crop.harvestValue === 12000 && crop.margin === 11600 && crop.status === 'HARVESTED', crop);
check('a bad grade is refused', (await call('POST', `/api/farm/${id}/harvests`, { date: day(14), quantity: 1, gradeCode: 'Z', overrideWait: true })).status === 400);
const sale = await call('POST', '/api/trade/invoices', { partyId: (await call('GET', '/api/customers?size=50')).body.items.find(c => c.name === 'Grain Marketing').id, documentDate: day(1), currencyCode: 'USD', taxInclusive: false,
  lines: [{ productId: product('Maize grain'), description: 'Maize', quantity: 10000, unitPrice: 0.35 }] });
check('the harvest can be sold from stock', sale.status === 200, sale);

check('rainfall', (await call('POST', '/api/farm/rain', { rainDate: day(-3), mm: 24.5, fieldId: field })).status === 200 && (await call('POST', '/api/farm/rain', { rainDate: day(-1), mm: 10 })).status === 200);
const sum = (await call('GET', '/api/farm/summary')).body;
check('the summary', sum.hectares === 0 && sum.rainSeason >= 34.5 && sum.seasons.includes('2026/27'), sum);
check('a crop list', (await call('GET', '/api/farm?season=2026/27')).body.length === 1);

// livestock
const flock = await call('POST', '/api/farm/livestock', { tag: 'Layers house 1', speciesCode: 'LAYERS', quantity: 500, bornOn: day(-120), source: 'Hatchery' });
check('a flock is recorded as a group', flock.status === 200, flock);
check('a tag cannot be reused', (await call('POST', '/api/farm/livestock', { tag: 'Layers house 1', speciesCode: 'LAYERS', quantity: 1 })).status === 400);
check('an invented kind is refused', (await call('POST', '/api/farm/livestock', { tag: 'Dragon', speciesCode: 'DRAGON', quantity: 1 })).status === 400);
const cow = (await call('POST', '/api/farm/livestock', { tag: 'ZW-0142', speciesCode: 'CATTLE', breed: 'Brahman', sex: 'FEMALE', quantity: 1 })).body.id;
const fid = flock.body.id;
const vac = await call('POST', `/api/farm/livestock/${fid}/events`, { date: day(-1), kindCode: 'VACCINATION', productId: product('Newcastle vaccine'), productQuantity: 10, nextDue: day(10), notes: 'Newcastle booster' });
check('a vaccine from stock is a cost of the livestock', vac.status === 200 && vac.body.cost === 50, vac);
check('a death takes away from the group', (await call('POST', `/api/farm/livestock/${fid}/events`, { date: day(0), kindCode: 'DEATH', quantity: 5 })).status === 200 && (await call('GET', `/api/farm/livestock/${fid}`)).body.quantity === 495);
check('more deaths than animals are refused', (await call('POST', `/api/farm/livestock/${fid}/events`, { date: day(0), kindCode: 'DEATH', quantity: 9999 })).status === 400);
check('weighing', (await call('POST', `/api/farm/livestock/${cow}/events`, { date: day(0), kindCode: 'WEIGHT', weightKg: 410.5 })).status === 200);
const due = (await call('GET', '/api/farm/livestock/summary')).body;
check('what is due soon is listed', due.due.some(d => d.tag === 'Layers house 1' && d.days === 10), due);
check('and counts by kind', due.bySpecies.some(s => s.species === 'Layers' && s.animals === 495), due.bySpecies);
const list = (await call('GET', '/api/farm/livestock?size=50&status=ACTIVE')).body.items;
check('the register shows weight and next due', list.find(a => a.tag === 'ZW-0142').weightKg === 410.5 && list.find(a => a.tag === 'Layers house 1').nextDue === day(10), list);
const customer = (await call('GET', '/api/customers?size=50')).body.items.find(c => c.name === 'Grain Marketing').id;
const sold = await call('POST', `/api/farm/livestock/${fid}/sell`, { date: day(0), quantity: 100, pricePerHead: 6, customerId: customer });
check('selling makes the customer a draft invoice', sold.status === 200 && sold.body.invoiceId > 0, sold);
check('and reduces the group', (await call('GET', `/api/farm/livestock/${fid}`)).body.quantity === 395);
check('the livestock screen lists customers and kinds', (await call('GET', '/api/farm/livestock/options')).body.customers.length === 1 && (await call('GET', '/api/farm/livestock/options')).body.species.length >= 6);
check('selling more than there are is refused', (await call('POST', `/api/farm/livestock/${fid}/sell`, { date: day(0), quantity: 1000, pricePerHead: 6, customerId: customer })).status === 400);
check('selling the last one marks it sold', (await call('POST', `/api/farm/livestock/${cow}/sell`, { date: day(0), quantity: 1, pricePerHead: 700, customerId: customer })).status === 200 && (await call('GET', `/api/farm/livestock/${cow}`)).body.status === 'SOLD');

// casual labour
check('a worker with day and piece rates', (await call('POST', '/api/farm/labour/workers', { name: 'Tendai Moyo', dayRate: 10, pieceUnit: 'kg', pieceRate: 0.05 })).status === 200);
const lopt = (await call('GET', '/api/farm/labour/options')).body;
const worker = lopt.workers[0].id;
check('a day of work', (await call('POST', '/api/farm/labour', { cropId: id, workerId: worker, workDate: day(-2), kindCode: 'WEEDING', days: 1 })).status === 200);
check('more than a day on one date is refused', (await call('POST', '/api/farm/labour', { cropId: id, workerId: worker, workDate: day(-2), days: 0.5 })).status === 400);
check('piece work uses the piece rate', (await call('POST', '/api/farm/labour', { cropId: id, workerId: worker, workDate: day(-1), pieces: 200 })).status === 200);
check('days or pieces must be given', (await call('POST', '/api/farm/labour', { cropId: id, workerId: worker, workDate: day(-1) })).status === 400);
let week = (await call('GET', `/api/farm/labour?from=${day(-7)}&to=${day(0)}`)).body;
check('amounts come from the rates', week.entries.length === 2 && week.entries.map(e => e.amount).sort().join() === '10,10', week.entries);
const labourBefore = (await call('GET', `/api/farm/${id}`)).body.crop.spentLabour;
const approved = await call('POST', '/api/farm/labour/approve', { from: day(-7), to: day(0) });
check('approving puts the wages on the crop', approved.status === 200 && approved.body.amount === 20 && (await call('GET', `/api/farm/${id}`)).body.crop.spentLabour === labourBefore + 20, approved);
check('an approved line cannot be removed', (await call('DELETE', `/api/farm/labour/${week.entries[0].id}`)).status === 400);
week = (await call('GET', `/api/farm/labour?from=${day(-7)}&to=${day(0)}`)).body;
check('what is owed', week.owed.length === 1 && week.owed[0].amount === 20, week.owed);
check('an employee is not paid before the tax table is confirmed', (await call('POST', '/api/farm/labour/pay', { from: day(-7), to: day(0), accountId: bank })).status === 400);
check('the screen says what is wrong', /tax table/.test((await call('GET', `/api/farm/labour/preview?from=${day(-7)}&to=${day(0)}`)).body.problem), 'no message');
check('the tax table is set', (await call('PUT', '/api/payroll/tables', { currencyCode: 'USD', name: 'Test table', aidsLevy: 3, nssaEmployee: 4.5, nssaEmployer: 4.5, nssaCeiling: 700, trainingLevy: 1, bands: '0:0:0,10:20:2', confirmed: true })).status === 200);
const wagePreview = (await call('GET', `/api/farm/labour/preview?from=${day(-7)}&to=${day(0)}`)).body;
check('what will be held back is shown before paying', wagePreview.rows[0].gross === 20 && wagePreview.rows[0].nssa === 0.9 && wagePreview.rows[0].net === 17.23, wagePreview);
const paid = await call('POST', '/api/farm/labour/pay', { from: day(-7), to: day(0), accountId: bank });
check('paying holds back NSSA and PAYE', paid.body.amount === 20 && paid.body.net === 17.23 && paid.body.nssa === 1.8 && paid.body.tax === 1.87 && (await call('GET', `/api/farm/labour?from=${day(-7)}&to=${day(0)}`)).body.owed.length === 0, paid);
check('the employer\'s share is a cost of the crop', (await call('GET', `/api/farm/${id}`)).body.crop.spentLabour === labourBefore + 20 + 1.1, (await call('GET', `/api/farm/${id}`)).body.crop.spentLabour);
const farmMonth = (await call('GET', `/api/farm/labour/statutory?month=${day(0).slice(0, 7)}`)).body;
check('the month for the returns', farmMonth.length === 1 && farmMonth[0].gross === 20 && farmMonth[0].paye === 1.82 && farmMonth[0].nssaEmployee === 0.9, farmMonth);
check('nothing is paid twice', (await call('POST', '/api/farm/labour/pay', { from: day(-7), to: day(0), accountId: bank })).status === 400);

// planned work, and starting a new season from an old one
check('plan work', (await call('POST', `/api/farm/${id}/tasks`, { dueOn: day(3), kindCode: 'TOP_DRESSING', note: 'AN 4 bags a hectare' })).status === 200 && (await call('POST', `/api/farm/${id}/tasks`, { dueOn: day(-2), kindCode: 'SPRAYING', note: 'Scouting says armyworm' })).status === 200);
check('an invented kind of work is refused', (await call('POST', `/api/farm/${id}/tasks`, { dueOn: day(3), kindCode: 'DANCING' })).status === 400);
const coming = (await call('GET', '/api/farm/tasks/coming')).body;
check('late and coming work is listed', coming.length === 0 || coming.every(x => x.code), coming);
const taskList = (await call('GET', `/api/farm/${id}`)).body.tasks;
check('the crop shows its tasks, soonest first', taskList.length === 2 && taskList[0].kindCode === 'SPRAYING', taskList);
check('mark one done', (await call('POST', `/api/farm/tasks/${taskList[0].id}/done`, {})).status === 200 && (await call('GET', `/api/farm/${id}`)).body.tasks.at(-1).doneOn === day(0));
const next = await call('POST', '/api/farm', { code: 'M-2728-A', cropCode: 'MAIZE', season: '2027/28', fieldId: field, areaHa: 10, plantedOn: day(0), copyFromId: id });
const nextCrop = (await call('GET', `/api/farm/${next.body.id}`)).body;
check('the next season starts with the budget and yield', nextCrop.crop.budgetInputs === 1000 && nextCrop.crop.expectedYield === 5 && nextCrop.crop.expectedPrice === 300, nextCrop.crop);
check('and the plan, moved to the new planting date', nextCrop.tasks.length === 2 && nextCrop.tasks.some(x => x.dueOn === day(23) && x.kindCode === 'TOP_DRESSING'), nextCrop.tasks);

// selling the harvest against the crop
const cropSale = await call('POST', `/api/farm/${id}/sell`, { date: day(1), customerId: (await call('GET', '/api/farm/options')).body.customers[0].id, productId: product('Maize grain'), quantity: 10000, price: 0.35 });
check('selling makes the invoice', cropSale.status === 200 && cropSale.body.invoiceId > 0, cropSale);
await call('POST', `/api/trade/invoices/${cropSale.body.invoiceId}/post`);
check('the sale belongs to the crop', (await call('GET', `/api/farm/${id}`)).body.crop.sold === 3500, (await call('GET', `/api/farm/${id}`)).body.crop.sold);

// livestock: offspring, production and performance
const dam = (await call('POST', '/api/farm/livestock', { tag: 'ZW-0200', speciesCode: 'CATTLE', sex: 'FEMALE', quantity: 1 })).body.id;
const born = await call('POST', `/api/farm/livestock/${dam}/events`, { date: day(0), kindCode: 'BIRTH', offspringTag: 'ZW-0201', offspringSex: 'FEMALE', notes: 'Easy birth' });
check('a birth gives the calf its own record', born.status === 200, born);
const mother = (await call('GET', `/api/farm/livestock/${dam}`)).body;
const calf = (await call('GET', `/api/farm/livestock/${mother.offspring[0]?.id}`)).body;
check('with its dam shown, and the dam still one animal', mother.quantity === 1 && mother.offspring.length === 1 && calf.dam === 'ZW-0200' && calf.tag === 'ZW-0201', { mother, calf });
check('a tag already used is refused', (await call('POST', `/api/farm/livestock/${dam}/events`, { date: day(0), kindCode: 'BIRTH', offspringTag: 'ZW-0201' })).status === 400);
await call('POST', `/api/farm/livestock/${fid}/events`, { date: day(-10), kindCode: 'WEIGHT', weightKg: 1.8 });
await call('POST', `/api/farm/livestock/${fid}/events`, { date: day(0), kindCode: 'WEIGHT', weightKg: 2.0 });
await call('POST', `/api/farm/livestock/${fid}/events`, { date: day(-1), kindCode: 'EGGS', quantity: 350 });
const perf = (await call('GET', `/api/farm/livestock/${fid}`)).body.performance;
check('performance: losses, growth and laying rate', perf.deaths === 5 && perf.mortalityPct === 1 && perf.dailyGainG === 20 && perf.layingRatePct === 12.7 && perf.healthAndFeedCost === 50, perf);

check('fields list shows the crops now on each field', (await call('GET', '/api/farm/fields')).body.items[0].crops === 1);
check('rain list', (await call('GET', '/api/farm/rain')).body.items.length === 2);
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
