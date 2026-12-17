// A captioned car rental demonstration, from a customer's enquiry to the final invoice, fines and what each car earns.
//
// Needs the backend, the screens (ng serve), a freshly seeded firm from tools/demo/hire-seed.mjs, and Playwright: run from a folder with playwright-core.
//
//   node tools/demo/record-carhire-video.mjs --app http://localhost:4200 --email owner@hire-demo.example --password ... --out ...\Akery-CarHire-Video
import { writeFileSync } from 'node:fs';
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password');
if (!email || !password) { console.error('Give --email and --password of the demonstration firm'); process.exit(1); }
const { page, wait, say, card, click, type, date, pick, scroll, signIn, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-carhire-video') });

// The agreement opens in a new window, which the recording would not show: show it over the page instead.
await page.addInitScript(() => {
  window.open = () => {
    const frame = document.createElement('iframe');
    frame.id = '__doc';
    frame.style.cssText = 'position:fixed;inset:30px 18% 30px 18%;width:64%;height:calc(100% - 60px);background:#fff;border:1px solid #888;box-shadow:0 20px 60px rgba(0,0,0,.4);z-index:2147480000';
    document.body.appendChild(frame);
    return frame.contentWindow;
  };
});
const closeDoc = () => page.evaluate(() => document.getElementById('__doc')?.remove());
const scrollDoc = dy => page.evaluate(y => document.getElementById('__doc')?.contentWindow.scrollBy({ top: y, behavior: 'smooth' }), dy);
const local = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const day = n => local(new Date(Date.now() + n * 86400000));
const open = async path => { await page.goto(APP + path); await wait(2200); };
const row = text => page.locator(`tr:has-text("${text}")`).first();
const save = async () => { await click('.modal button.btn:not([type=button])'); await wait(2400); };
const openBooking = async number => { await click(row(number).locator('button.underline')); await wait(1800); };
const closeModal = async () => { await click('button.modal-close'); await wait(1200); };
const photo = 'damage-photo.png';
writeFileSync(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Car Rental</span></h1><p>From the first phone call to the final invoice: quotations, agreements, signatures, deposits, returns, fines and profit per car</p>', 6000);
await say('Matopos Car Hire rents cars in Bulawayo. Sipho runs the desk. Each car already has its daily and weekly price and its deposit.', 6000);
await signIn({ email, password });
await chooseBranch(1);

await open('/m/car-price-rules');
await say('Prices change with the season, and companies get their own rates. Here Sipho adds a festive season price for economy cars.', 5600);
await click('button.btn:has-text("Add")'); await wait(900);
await type('input[name=name]', 'Festive season', 40);
await pick('select[name=category]', 'Economy');
await date('input[name=startsOn]', day(0).slice(0, 10));
await date('input[name=endsOn]', day(25).slice(0, 10));
await type('input[name=daily]', '38', 90);
await click('button:has-text("Save")'); await wait(2000);

await open('/car-hire');
await say('A customer phones: is there a small car for the weekend? Find a free car answers in seconds, with the price for those dates.', 6200);
await click('button:has-text("Find a free car")'); await wait(900);
await date('input[name=sfrom]', day(0.05));
await date('input[name=sto]', day(2.05));
await click('.modal button.btn:has-text("Search")'); await wait(2200);
await say('Only cars that are free are listed, at the season or company price where one applies.', 4800);
await click(page.locator('.modal div.border-t:has-text("AEK 9087") button'));
await wait(1200);
await say('The customer wants a price first. Sipho fills in the driver and ticks quotation only, so the car is not held yet.', 5800);
await pick('select[name=customer]', 'Tatenda Dube');
await type('input[name=idnumber]', '08-2045111 K 53', 30);
await type('input[name=dphone]', '0772 118 900', 30);
await type('input[name=driver]', 'Tatenda Dube', 30);
await type('input[name=licence]', 'DL-90214', 30);
await date('input[name=expiry]', '2029-06-30');
await type('input[name=pplace]', 'Bulawayo airport', 30);
await click('input[name=isquote]');
await save();

await openBooking('CH-00003');
await click('button:has-text("Print quotation")'); await wait(2500);
await say('The quotation, ready to print or send as a PDF: the car, the price, the deposit, the excess and your terms.', 6000);
await closeDoc(); await closeModal();

await say('The customer says yes. One button turns the quotation into a booking, which now holds the car.', 4600);
await click(row('CH-00003').locator('button:text-is("Confirm")')); await wait(2400);
await click(row('CH-00003').locator('button:text-is("Deposit")')); await wait(1200);
await say('The deposit is taken before the car leaves. It is money owed back to the customer, never counted as income.', 5400);
await pick('select[name=account]', /1100/);
await save();
await click(row('CH-00003').locator('button:text-is("Hand over")')); await wait(1200);
await type('input[name=odo]', '45000', 60);
await say('At hand-over the odometer and the fuel are written down.', 3600);
await save();

await openBooking('CH-00003');
await say('Damage already on the car is photographed and attached, and so are the driver\'s ID and licence.', 5000);
await pick('select[name=kind]', 'Photo at hand-over');
await type('input[name=filenote]', 'Small scratch on the left rear door', 30);
await page.locator('input[aria-label="Add file or photo"]').setInputFiles(photo); await wait(2000);
await say('The customer signs on the screen with a finger.', 3800);
const pad = page.locator('canvas'); await pad.scrollIntoViewIfNeeded(); await wait(500);
const box = await pad.boundingBox();
await page.mouse.move(box.x + 60, box.y + 90); await page.mouse.down();
for (let i = 1; i <= 34; i++) { await page.mouse.move(box.x + 60 + i * 9, box.y + 75 + Math.sin(i / 2.2) * 30 - i * 0.6, { steps: 2 }); await wait(25); }
await page.mouse.up(); await wait(400);
await click('button:has-text("Save signature")'); await wait(2200);
await click('button:has-text("Print agreement")'); await wait(2500);
await say('The rental agreement carries the hirer, the driver, the car, every charge, the terms and the signature.', 6000);
await scrollDoc(500); await wait(2800);
await closeDoc(); await closeModal();

await click('button:text-is("Calendar")'); await wait(2200);
await say('The calendar shows which car is out, which is booked, and where there is room.', 5200);
await click('button:text-is("Bookings")'); await wait(1200);

await openBooking('CH-00003');
await say('The customer phones to keep the car a day longer. The system checks nobody else has booked it first.', 5200);
await date('input[name=newdue]', day(3.05));
await click('button:has-text("Extend or shorten")'); await wait(2200);
await closeModal();

await click(row('CH-00003').locator('button:text-is("Take back")')); await wait(1200);
await say('The car comes back. Sipho enters the odometer, the fuel and any new damage. The system does the arithmetic: days, extra kilometres, missing fuel, extras and damage.', 8000);
await type('input[name=odo]', '45600', 60);
await click('input[name=fuel]'); await page.keyboard.press('Control+A'); await page.keyboard.type('6'); await wait(400);
await date('input[name=returned]', day(3));
await type('input[name=damage]', '25', 80);
await type('input[name=damagenotes]', 'New dent on the front bumper', 30);
await save();

await open('/trade/invoices');
await say('A draft invoice is waiting. Sipho checks it and posts it, and the books are up to date.', 5000);
await click(page.locator('tbody tr:has-text("Tatenda")').first()); await wait(1800);
await scroll(300); await wait(1500);
await click('button:text-is("Post")'); await wait(2500);
await open('/car-hire');
await say('The deposit now pays the invoice, and anything left over is refunded.', 4200);
await click(row('CH-00003').locator('button:text-is("Use deposit")')); await wait(2600);

await click('button:text-is("Fines and tolls")'); await wait(1600);
await say('A week later a speeding ticket arrives. Sipho records it, and the system finds who had the car at that moment.', 5600);
await pick('select[name=car]', /AEK 9087/);
await pick('select[name=kind]', 'Speeding fine');
await date('input[name=when]', day(1));
await type('input[name=ref]', 'T-44821', 40);
await type('input[name=amount]', '30', 80);
await type('input[name=fee]', '5', 80);
await click('button.btn:text-is("Record")'); await wait(2400);
await click('button:has-text("Invoice the hirer")'); await wait(2400);
await say('One button invoices the hirer for the fine and the administration fee.', 4400);

await click('button:text-is("Earnings and terms")'); await wait(2200);
await say('And the question every owner asks: which cars earn? Days on hire, how busy each car is, its income, fuel, repairs and profit.', 6800);
await scroll(600); await wait(1200);
await say('The agreement terms, the excess and the minimum age are yours to set.', 4400);
await card('<h1>Akery <span>Car Rental</span></h1><p>Quotations, availability, agreements and signatures, photos, deposits, extensions, returns, fines and profit per car, with the accounting done for you</p>', 6500);
await finish();
