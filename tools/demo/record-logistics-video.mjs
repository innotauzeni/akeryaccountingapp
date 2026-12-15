// Records a captioned walkthrough of a freight company's day, as a video: a new rate card and cargo type, a job priced from the rate card, a cross-border job, a job given to
// another carrier, a trip that carries two jobs, a failed delivery, trip expenses and the driver's settlement, the invoice, the customer's tracking link, a claim and the overview.
//
// It needs: the system running (backend, and a way to open the screens, for example `ng serve --proxy-config proxy.dev.json`), the demonstration company made by
// tools/demo/logistics-seed.mjs, and Playwright with Microsoft Edge: run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-logistics-video.mjs --app http://localhost:4200 --api http://localhost:8195 --email manager@zambezi-demo.example --password ... --out C:\Users\Me\Desktop\akery-logistics-video
//
// It makes real records (jobs, a trip, an invoice), so run it once on a freshly seeded demonstration company.
// It writes <out>.webm (the video, with captions burnt in), <out>.srt (the captions as subtitles) and <out>-narration.txt.
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password'), API = arg('api', 'http://localhost:8195').replace(/\/$/, '');
if (!email || !password) { console.error('Give --email and --password of the demonstration company'); process.exit(1); }
const { page, wait, say, quiet, card, click, type, date, pick, menu, scroll, signIn, chooseBranch, finish, dialogAnswer, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-logistics-video') });
const tomorrow = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

/** The tracking code of a job: the customer is sent it as a link, so the video reads it from the system the way the Copy link button would. */
async function trackingCode(cargo) {
  const login = await (await fetch(API + '/api/public/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email, password }) })).json();
  const me = await (await fetch(API + '/api/me', { headers: { Authorization: `Bearer ${login.accessToken}` } })).json();
  const headers = { Authorization: `Bearer ${login.accessToken}`, 'X-Company-Id': me.companyId, 'X-Branch-Id': me.companies[0].branches[0].id };
  const jobs = (await (await fetch(API + '/api/logistics/jobs?size=100', { headers })).json()).items;
  return jobs.find(j => j.cargo.includes(cargo)).trackingToken;
}
const closeModal = async () => { await click('.modal-close'); await wait(700); };
const openJob = async text => { await click(`tr:has-text("${text}") button[aria-label="View"]`); await wait(1400); };

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Logistics</span></h1><p>Quote, book, plan, dispatch, follow, deliver, invoice and claim: a freight company\'s week on one screen</p>', 5600);
await say('Zambezi Freight moves goods around Zimbabwe and across the border. Tariro, the operations manager, will run a morning of work: three jobs, one trip, one failed delivery and the invoice.', 7600);

await signIn({ email, password });
await chooseBranch(1);

// ================= the fleet at a glance
await menu('Fleet', 'Fleet Overview');
await say('Logistics runs on the fleet, so Tariro starts there. The overview already tells her what needs attention: the insurance on truck T01 runs out soon, a driving licence is close to expiry, and T01 is almost due for a service.', 8200);
await scroll(260);
await say('Every vehicle has a maintenance plan, so nothing is remembered by hand. The system works out what is due from the odometer and the dates.', 5600);

// ================= lists
await menu('Logistics', 'Logistics Lists');
await say('Every drop-down box in Logistics comes from a list the company keeps itself. Nothing is fixed in the program. A new kind of cargo is added here.', 6400);
await click('button.btn:has-text("Add")'); await wait(900);
await pick('select[name=listKey]', 'Cargo types');
await type('input[name=name]', 'Building materials', 40);
await click('button:has-text("Save")'); await wait(1800);
await say('"Building materials" is now offered on every job. Service levels, package types, extra charges, trip expenses, failure reasons and border posts work the same way.', 6200);

// ================= rate card
await menu('Logistics', 'Rate Cards');
await say('A rate card says what the company charges for a route. Harare to Bulawayo is 300 dollars a trip, never less than 250.', 5600);
await click('button.btn:has-text("Add")'); await wait(900);
await type('input[name=name]', 'Harare to Bulawayo', 35);
await type('input[name=origin]', 'Harare', 40);
await type('input[name=destination]', 'Bulawayo', 40);
await type('input[name=rate]', '300', 80);
await type('input[name=minCharge]', '250', 80);
await type('input[name=distanceKm]', '440', 80);
await click('button:has-text("Save")'); await wait(1800);
await say('Rate cards can also charge per kilometre, per tonne or per kilogram.', 4200);

// ================= job 1: priced from the rate card, with a stop
await menu('Logistics', 'Transport Jobs');
await say('Hardware World wants 600 kilograms of cement and paint taken from Harare to Bulawayo. Tariro books the job.', 5600);
await click('button:has-text("New job")'); await wait(1200);
await pick('select[name=partyId]', /Hardware/);
await type('input[name=customerReference]', 'PO-4471', 60);
await type('input[name=cargo]', 'Cement and paint', 40);
await pick('select[name=cargoType]', 'Building materials');
await pick('select[name=packageType]', 'Pallet');
await type('input[name=origin]', 'Msasa depot, Harare', 30);
await type('input[name=destination]', 'Bulawayo', 40);
await type('input[name=consigneeName]', 'Site foreman, Hillside', 30);
await type('input[name=weightKg]', '600', 80);
await type('input[name=packages]', '12', 80);
await date('input[name=deliveryDue]', tomorrow(2));
await say('She chooses the rate card, and the price is worked out for her.', 4200);
await pick('select[name=rateId]', /Harare to Bulawayo/);
await click('button:has-text("Price it from the rate card")'); await wait(1500);
await click('button:has-text("Book job")'); await wait(2400);
await say('The job has a number and a tracking code. Because this load is collected and dropped in more than one place, a stop is added.', 6000);
await click('button:has-text("Add a stop")'); await wait(800);
await pick('select[name=stopKind]', 'Deliver');
await type('input[name=place]', 'Gweru: drop 2 pallets at Midlands Hardware', 25);
await click('form button:text-is("Save")'); await wait(2000);
await closeModal();

// ================= job 2: cross-border
await say('The second job is fresh produce for Farm Fresh, going across the border at Beitbridge. Cross-border work needs the border post and the customs reference.', 6800);
await click('button:has-text("New job")'); await wait(1200);
await pick('select[name=partyId]', /Farm Fresh/);
await type('input[name=cargo]', 'Fresh vegetables', 40);
await pick('select[name=cargoType]', 'Perishable (cold chain)');
await pick('select[name=serviceLevel]', 'Express');
await type('input[name=origin]', 'Harare', 40);
await type('input[name=destination]', 'Musina, South Africa', 30);
await type('input[name=weightKg]', '300', 80);
await date('input[name=deliveryDue]', tomorrow(1));
await click('input[name=crossBorder]'); await wait(500);
await pick('select[name=borderPost]', 'Beitbridge');
await type('input[name=customsReference]', 'ZIM-CUS-88213', 30);
await type('input[name=price]', '520', 80);
await click('button:has-text("Book job")'); await wait(2400);
await closeModal();

// ================= job 3: given to another carrier
await say('The third job is a small load for Dube Mining Supplies. Both trucks are busy, so Tariro gives it to a hired-in haulier.', 5800);
await click('button:has-text("New job")'); await wait(1200);
await pick('select[name=partyId]', /Dube/);
await type('input[name=cargo]', 'Mining spares', 40);
await type('input[name=origin]', 'Harare', 40);
await type('input[name=destination]', 'Kwekwe', 40);
await type('input[name=weightKg]', '150', 80);
await type('input[name=price]', '400', 80);
await click('button:has-text("Book job")'); await wait(2400);
await click('button:has-text("Give to another carrier")'); await wait(800);
await pick('select[name=supplierId]', /Kalahari/);
await type('input[name=carrierVehicle]', 'ABD 9921', 40);
await type('input[name=carrierCost]', '280', 80);
await click('form button:text-is("Save")'); await wait(2200);
await say('The job is now on the road with Kalahari Haulage. The company charges 400 and pays the haulier 280, so the margin of 120 is on the job itself.', 6800);
await closeModal();

// ================= the trip
await menu('Logistics', 'Trips');
await say('Cement and vegetables can share a truck. A trip puts several jobs on one vehicle and driver. Tariro plans a trip on truck T01 with Tapiwa, and gives him an advance for the road.', 7600);
await click('button:has-text("New trip")'); await wait(1200);
await pick('select[name=vehicleId]', /T01/);
await pick('select[name=driverId]', /Tapiwa/);
await type('input[name=advanceAmount]', '100', 80);
await click('label:has-text("600 kg") input[type=checkbox]'); await wait(300);
await click('label:has-text("300 kg") input[type=checkbox]'); await wait(300);
await click('button:has-text("Plan trip")'); await wait(2400);
await say('Both jobs are on the trip. When the trip starts, the system checks the truck, the driver\'s licence and the total weight, 900 kilograms, against what the truck can carry. Then every job goes on the road at once.', 8200);
await click('button:has-text("Start the trip")'); await wait(2400);
await closeModal();

await menu('Logistics', 'Logistics Overview');
await say('The planning board shows every vehicle: T01 is on the road with its driver and load, the others are free. Jobs that still wait for a vehicle are listed underneath.', 7000);
await scroll(300);

// ================= delivery
await menu('Logistics', 'Transport Jobs');
await openJob('Cement and paint');
await say('The driver phones in from Kadoma. Tariro adds an update, and it appears on the customer\'s tracking page.', 5400);
await click('button:has-text("Add an update")'); await wait(700);
await type('input[name=location]', 'Kadoma', 40);
await type('input[name=note]', 'Passed Kadoma, on schedule', 25);
await click('form button:text-is("Save")'); await wait(2000);
await say('The truck waited three hours at the Gweru depot. That is chargeable, so a waiting-time charge is added to the job.', 5800);
await click('button:has-text("Add a charge")'); await wait(700);
await pick('select[name=chargeType]', 'Waiting time');
await type('input[name=amount]', '40', 80);
await type('input[name=description]', '3 hours at Midlands Hardware', 25);
await click('form button:text-is("Save")'); await wait(2000);
dialogAnswer.text = 'Midlands Hardware storeman';
await click('button:has-text("Done")'); await wait(2000);
await say('The stop in Gweru is done. Now the final drop in Bulawayo: who received it, and the odometer.', 5000);
await click('button:has-text("Mark delivered")'); await wait(700);
await type('input[name=receivedBy]', 'Mr Ncube, site foreman', 35);
await type('input[name=receiverIdNumber]', '08-123456 K 42', 40);
await type('input[name=distanceKm]', '440', 80);
await type('input[name=note]', 'Signed, goods in good order', 25);
await click('form button:text-is("Save")'); await wait(2200);
await say('The job is delivered. The proof is kept: who signed, their ID, the time and the kilometres.', 5000);
await closeModal();

await say('The vegetables did not get through. At the border the customs papers were not ready.', 4600);
await openJob('Fresh vegetables');
await click('button:has-text("Not delivered")'); await wait(700);
await pick('select[name=reason]', 'Documents missing');
await type('input[name=note]', 'Customs papers not cleared at Beitbridge', 25);
await click('form button:text-is("Save")'); await wait(2200);
await say('The reason comes from the company\'s own list, so failures can be counted and the real causes found.', 5400);
await click('button:has-text("Reschedule")'); await wait(700);
await date('input[name=deliveryDue]', tomorrow(4));
await click('form button:text-is("Save")'); await wait(2200);
await say('The job goes back to booked for a new date.', 3600);
await closeModal();

// ================= settle the trip
await menu('Logistics', 'Trips');
await say('The trip has no job still on the road, so it can be closed. Before that, the driver\'s costs are recorded.', 5400);
await click('tbody tr:nth-child(1) button[aria-label="View"]'); await wait(1400);
await scroll(500);
await pick('select[name=expenseType]', 'Tolls');
await type('input[name=amount]', '12', 80);
await type('form input[name=note]', 'Toll gates Harare to Bulawayo', 25);
await click('button:has-text("Add expense")'); await wait(2000);
await pick('select[name=expenseType]', 'Driver allowance');
await type('input[name=amount]', '30', 80);
await click('button:has-text("Add expense")'); await wait(2000);
await say('Tolls 12 and allowance 30. The settlement works out the rest: of the 100 advance, the driver brings back 58.', 6600);
dialogAnswer.text = '185040';
await scroll(-500);
await click('button:has-text("Complete the trip")'); await wait(2200);
await say('The trip is completed, and the truck\'s odometer is updated, which feeds its maintenance plan.', 5000);
await closeModal();

// ================= invoice
await menu('Logistics', 'Transport Jobs');
await openJob('Cement and paint');
await say('Now the money. One click turns the delivered job into a draft invoice for Hardware World: the freight, plus a line for the waiting time, tagged to truck T01 so its income sits beside its costs.', 8000);
await click('button:has-text("Raise invoice")'); await wait(2400);
await closeModal();

// ================= tracking page
const code = await trackingCode('Cement');
await say('Hardware World never has to phone to ask where the goods are. The tracking link opens on any phone, with no sign-in.', 5400);
await page.goto(`${APP}/track/${code}`); await wait(2500);
await say('They see the route, the stage, who received the goods and the updates Tariro marked for them. They never see prices, charges or other customers\' jobs.', 6800);
await page.goBack(); await wait(1800);

// ================= claim
await menu('Logistics', 'Claims');
await say('Two bags of cement arrived damaged. The customer claims, and the claim is recorded against the job, so it is not lost in someone\'s email.', 6000);
await click('button.btn:has-text("Add")'); await wait(900);
await pick('select[name=jobId]', /Bulawayo/);
await pick('select[name=claimKind]', 'Damaged goods');
await type('input[name=amount]', '80', 80);
await pick('select[name=currencyCode]', 'USD');
await type('input[name=note]', 'Two bags burst in transit', 25);
await click('button:has-text("Save")'); await wait(2000);

// ================= the picture of the week
await menu('Logistics', 'Logistics Overview');
await say('At the end of the day the overview shows what was booked, what is on the road, what is late, and what was delivered but not yet invoiced.', 6200);
await scroll(700);
await say('Performance for any dates shows each vehicle: jobs, kilometres, income including the extra charges, less its fuel, repairs and road expenses. It also shows the hired-in haulier\'s margin, the best customers, and how each driver did.', 8800);
await quiet();
await card('<h1>Akery <span>Logistics</span></h1><p>Rate cards, jobs, trips, hired-in carriers, expenses, claims, tracking and invoices</p><ul><li>Your own drop-down lists</li><li>Planning board</li><li>Trip settlement</li><li>Customer tracking</li><li>Margins</li></ul>', 6400);
await finish();
