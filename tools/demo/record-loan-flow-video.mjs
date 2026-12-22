// A captioned (and, with --voice, spoken) demonstration of the whole life of a loan: the client is registered, the loan officer visits and appraises with the 5 Cs and
// photographs, sends it to credit, the credit officer reviews it, it is approved, the agreement goes out and is signed, and finance pays it out; then the pipeline,
// the loan officer's tasks and the activities.
//
// Needs the backend, the screens (ng serve), a lender made by tools/demo/loan-seed.mjs (its owner is the loan officer, and credit@<same domain> the credit officer),
// and Playwright with Microsoft Edge: run it from a folder where playwright-core is installed. It makes a real client and a real loan, so use demonstration data.
//
//   node tools/demo/record-loan-flow-video.mjs --app http://localhost:4200 --api http://localhost:8195 --email owner@lender-demo.example --password ... --out C:\Users\Me\Desktop\Akery-Loan-Process-Video --voice
import { writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password'), API = arg('api', 'http://localhost:8195').replace(/\/$/, '');
if (!email || !password) { console.error('Give --email and --password of the demonstration lender'); process.exit(1); }
const domain = email.split('@')[1];
const OFFICER = { email, password }, CREDIT = { email: `credit@${domain}`, password };
const { page, wait, say, quiet, card, click, type, date, pick, menu, scroll, signIn, signOut, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-loan-process-video') });
page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400 && r.request().method() !== 'GET') console.log('HTTP', r.status(), r.request().method(), r.url(), (await r.text().catch(() => '')).slice(0, 160)); });
await page.addInitScript(() => {
  window.open = () => {
    const frame = document.createElement('iframe');
    frame.id = '__doc';
    frame.style.cssText = 'position:fixed;top:30px;left:16%;width:68%;height:calc(100% - 60px);background:#fff;border:1px solid #888;box-shadow:0 20px 60px rgba(0,0,0,.4);z-index:2147480000';
    document.body.appendChild(frame);
    return frame.contentWindow;
  };
});
const closeDoc = () => page.evaluate(() => document.getElementById('__doc')?.remove());
const top = () => page.evaluate(() => { scrollTo(0, 0); document.querySelectorAll('*').forEach(e => { if (e.scrollTop > 0 && !e.closest('aside, nav')) e.scrollTop = 0; }); });
const tab = async name => { await top(); await click(`button:text-is("${name}")`); await wait(1800); };
const day = n => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA');

// a few pictures to take "on the visit" (plain coloured ones: this is a demonstration)
const png = (w, h, [r, g, b]) => {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, k = 1 - (y / h) * 0.35; raw[o] = r * k; raw[o + 1] = g * k; raw[o + 2] = b * k; }
  const chunk = (t, d) => { const a = Buffer.from(t), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(Buffer.concat([a, d]))); return Buffer.concat([l, a, d, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const pics = join(tmpdir(), 'akery-visit-photos'); mkdirSync(pics, { recursive: true });
const photo = (name, colour) => { const f = join(pics, name + '.png'); writeFileSync(f, png(480, 300, colour)); return f; };
const shop = photo('shop', [200, 120, 60]), home = photo('home', [110, 160, 110]), bills = photo('bills', [170, 150, 90]);

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Loan management</span></h1><p>From the first visit to the money paid out: one loan, every step</p>', 5400);
await say('Mutare Micro Finance lends to salaried people with a side business. Today Tariro, a teacher who also runs a small shop, walks into the branch and asks for nine hundred dollars, to repay over four months.', 9000);
await say('She says she has a car as security, a business, and her brother will stand as guarantor. The loan officer, Nyasha, starts by registering her.', 7000);

// ================= the loan officer: registration
await signIn(OFFICER);
await chooseBranch(1);
await menu('Loan', 'Client Onboarding');
await click('text=New loan client'); await wait(1000);
await say('Every borrower is registered first, with first name, middle name, last name and what people call her.', 6000);
await type('input[name=firstName]', 'Tariro', 40);
await type('input[name=middleName]', 'Grace', 40);
await type('input[name=lastName]', 'Mushonga', 40);
await type('input[name=nickname]', 'Mai Tino', 40);
await type('input[name=nationalId]', '75-204118 K 62', 35);
await date('input[name=dateOfBirth]', '1986-03-09');
await type('input[name=phone]', '0772 610 884', 35);
await type('input[name=address]', '18 Chikanga Road', 30);
await type('input[name=city]', 'Mutare', 35);
await type('input[name=country]', 'Zimbabwe', 35);
await type('input[name=employer]', 'Ministry of Education (teacher) and her own shop', 25);
await type('input[name=monthlyIncome]', '1400', 60);
await click('button:has-text("Start onboarding")'); await wait(2400);
await say('The client is saved as Pending. Next, her next of kin: first name, surname, relationship, national ID, phone and address.', 6400);
await scroll(520);
await type('input[name=kFirst]', 'Tinotenda', 35);
await type('input[name=kSurname]', 'Mushonga', 35);
await type('input[name=kRel]', 'Husband', 35);
await type('input[name=kId]', '75-998811 B 41', 30);
await type('input[name=kPhone]', '0773 410 922', 30);
await type('input[name=kAddress]', '18 Chikanga Road, Mutare', 25);
await click('button:has-text("Add next of kin")'); await wait(1500);
await say('Then the guarantor, her brother. The same details, because the lender must be able to find him.', 5600);
await type('input[name=gFirst]', 'Kudzai', 35);
await type('input[name=gSurname]', 'Chirwa', 35);
await type('input[name=gRelationship]', 'Brother', 35);
await type('input[name=gId]', '63-554120 H 18', 30);
await type('input[name=gPhone]', '0774 330 561', 30);
await type('input[name=gAddress]', '4 Murambi Close, Mutare', 25);
await click('button:has-text("Add guarantor")'); await wait(1600);
await say('A guarantor is not trusted on paper alone. The officer phones him, and types what he says: if the name, address or phone do not match the file, the check is refused.', 8200);
await click('button:has-text("Check")'); await wait(1000);
await type('input[name=vFirst]', 'Kudzai', 35);
await type('input[name=vSurname]', 'Chirwa', 35);
await type('input[name=vAddress]', '4 Murambi Close, Mutare', 25);
await type('input[name=vPhone]', '0774 330 561', 30);
await type('input[name=vMethod]', 'Phoned', 40);
await click('button:has-text("Confirm the check")'); await wait(1800);
await scroll(420);
await say('Collateral. She offers her car. The system takes a discount off the market value, because a forced sale never fetches the full price. The discount for each kind of asset is the lender’s own list.', 9000);
await pick('select[name=cType]', /Motor vehicle/);
await type('input[name=cDescription]', 'Toyota Runx, white, 2012', 30);
await type('input[name=cRef]', 'AEW 3344', 40);
await type('input[name=cValue]', '2500', 60);
await type('input[name=cOwner]', 'Tariro Mushonga', 30);
await type('input[name=cCond]', 'Good, serviced, blue book seen', 25);
await click('button:has-text("Add collateral")'); await wait(1800);
await say('A car worth twenty five hundred dollars, less thirty percent, is worth seventeen fifty to the lender. That is what counts as cover.', 7200);
await top();
await click('button:has-text("Approve client")'); await wait(2200);
await say('The client is approved, and can now borrow.', 3600);

// ================= the application
await menu('Loan', 'Applications');
await click('text=New application'); await wait(1200);
await say('The loan application: the client, the product and the amount. The interest, the fee and the schedule come from the product, and can be changed for this client.', 7400);
await type('input[name=clientSearch]', 'Tariro', 70); await wait(1200);
await click('button:has-text("Tariro")');
await pick('select[name=productId]', /Micro business/);
await type('input[name=amount]', '900', 70);
await type('input[name=purpose]', 'Stock for her shop', 35);
await type('input[name=instalments]', '4', 70);
await wait(1400);
await scroll(700);
await say('The repayment schedule appears as the terms are typed. Four monthly instalments.', 5000);
await click('button:has-text("Save application")'); await wait(2800);
const loanId = page.url().split('/').pop();
await say('The application is saved. At the top the loan shows the seven steps it must pass. It is at Assessment: the loan officer must go and see the person.', 8000);

// ================= pledge the car, then the visit
await scroll(260);
await say('First, what is pledged. The car is ticked, and the screen works out what the lender would get back if it had to be sold.', 6800);
await top();
const pledged = page.locator('table input[type=checkbox]').first();
if (!(await pledged.isChecked())) await click('table input[type=checkbox] >> nth=0');
await click('button:text-is("Save what is pledged")'); await wait(1800);
await say('Seventeen fifty recovered against more than twelve hundred to be repaid: the security covers the loan.', 6200);

await tab('5 Cs appraisal');
await say('Now the loan officer takes the five Cs form and goes to Tariro’s business and her home. Capacity, character, conditions, capital and collateral. On a phone, this is the form she fills in standing in the shop.', 9600);
await date('input[name=bvo]', day(-1));
await date('input[name=hvo]', day(-1));
await type('input[name=biz]', 'Grocery shop', 30);
await type('input[name=yrs]', '3', 60);
await type('input[name=sales]', '2800', 60);
await type('input[name=purch]', '1500', 60);
await type('input[name=opc]', '300', 60);
await type('input[name=oth]', '1400', 60);
await type('input[name=hh]', '700', 60);
await say('What she sells, what she buys, what it costs to run, her teacher’s salary and what the household spends in a month.', 6200);
await scroll(520);
await type('input[name=b1]', '200', 60);
await type('input[name=b5]', '1500', 60);
await type('input[name=b6]', '900', 60);
await type('input[name=b7]', '3000', 60);
await type('input[name=gi]', '1300', 60);
await type('input[name=adv]', 'Only shop within a kilometre', 25);
await say('The balance sheet, and the guarantor’s income. From these figures the system works out the ratios by itself, with the same formulas lenders use on paper.', 7400);
await click('button:text-is("Save the appraisal")'); await wait(2600);
await say('The instalment against her surplus, the return on the loan, the loan against her capital, and the cover from the security are rated automatically. The officer rates the rest from what she sees and hears.', 9000);
// the officer's ratings for the criteria she judges herself
const login = await (await fetch(API + '/api/public/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: email, password }) })).json();
const me = await (await fetch(API + '/api/me', { headers: { Authorization: 'Bearer ' + login.accessToken } })).json();
const headers = { Authorization: 'Bearer ' + login.accessToken, 'X-Company-Id': me.companyId, 'X-Branch-Id': me.companies[0].branches[0].id, 'Content-Type': 'application/json' };
const sheet = await (await fetch(`${API}/api/lending/applications/${loanId}/appraisal`, { headers })).json();
const ratings = {}; sheet.criteria.forEach((k, i) => { if (k.auto === null) ratings[k.id] = [4, 3, 4, 5, 3, 4, 4][i % 7]; });
await fetch(`${API}/api/lending/applications/${loanId}/appraisal`, { method: 'PUT', headers, body: JSON.stringify({ ratings }) });
await page.reload(); await wait(2500); await tab('5 Cs appraisal');
await scroll(1500);
await say('Each criterion is rated one to five, against three written descriptions: strong, meets requirements, weak. Each has a weight inside its C.', 7600);
await scroll(1500);
await scroll(1500);
await say('Each C becomes a percentage, the five are weighted thirty, twenty five, fifteen, twenty and ten, and the result is a grade. Below the lowest grade the lender considers, the system will not let the loan go forward.', 9400);
await top();
await say('Tariro scores about eighty percent: grade B, low risk. Now the evidence. The officer photographs the business, the stock, the home, and the receipts that show she pays her bills.', 8200);
await tab('Field photos');
await pick('select[name=cat]', /Business premises/);
await type('input[name=cap]', 'Her shop on Chikanga Road', 25);
await page.setInputFiles('input[name=file]', shop); await wait(500);
await click('button:text-is("Add the photo")'); await wait(2200);
await pick('select[name=cat]', /Home/);
await type('input[name=cap]', 'Home, with her husband and children', 25);
await page.setInputFiles('input[name=file]', home); await wait(500);
await click('button:text-is("Add the photo")'); await wait(2200);
await pick('select[name=cat]', /Paying bills/);
await type('input[name=cap]', 'ZESA and council receipts, paid up', 25);
await page.setInputFiles('input[name=file]', bills); await wait(500);
await click('button:text-is("Add the photo")'); await wait(2200);
await say('The pictures stay with the loan, with who took them and when.', 4400);
await top();
await say('The officer is satisfied. She sends the loan to credit.', 4400);
await click('button:text-is("Send to credit")'); await wait(2600);
await say('The loan moves to Credit review. From now the loan officer cannot approve it herself.', 5600);

await menu('Loan', 'Loan Pipeline');
await say('This is the loan officer’s pipeline, as lenders keep it on paper. Every loan by stage: pending assessment, credit review, approval, offer letter, signature, and disbursement, with the amount applied, the security, the guarantor and how many days each has waited.', 10400);
await scroll(520);

// ================= the credit officer
await signOut();
await card('<h1>The <span>credit officer</span> reviews</h1><p>Previous loans, open applications, documents, the 5 Cs, the security</p>', 4600);
await signIn(CREDIT);
await chooseBranch(1);
await say('Rufaro is a credit officer. She has a queue of loans the loan officers have sent to her. The bell tells her one is waiting.', 6000);
await click('button[aria-label=Notifications]').catch(() => {}); await wait(1500);
await page.keyboard.press('Escape'); await wait(500);
await menu('Loan', 'Credit Review Queue');
await say('Pending credit review. She opens Tariro’s loan.', 3800);
await click('a:has-text("Tariro")'); await wait(2400);
await tab('Credit review');
await say('Everything she needs on one page: the score and grade, when it was sent, how many photographs, and what stands out.', 6600);
await say('Is she a good debtor? Her record shows here: loans she has had before, whether they are in arrears, how many days late, and penalties she was charged. Tariro is a first-time borrower. Any other open application would show here too.', 10400);
await scroll(380);
await say('One thing blocks her: the documents are not ticked. The list of documents the lender wants is its own, and she ticks each one she has seen.', 7400);
const boxes = page.locator('div.space-y-1 input[type=checkbox]');
for (let i = 0; i < await boxes.count(); i++) { await click(`div.space-y-1 input[type=checkbox] >> nth=${i}`); await wait(250); }
await click('button:text-is("Save the checklist")'); await wait(1800);
await say('With the documents in, nothing stands in the way. She writes her recommendation. It has to be someone other than the officer who prepared the loan: the same person cannot prepare and review.', 9000);
await type('input[name=note]', 'Teacher with a steady salary, shop trading well, car and guarantor cover the loan. Recommend.', 18);
await click('button:text-is("Recommend for approval")'); await wait(2600);
await say('Recommended. If something was missing she could instead send it back to the loan officer, with the reason, and it would return to assessment.', 7400);

// ================= approval, the agreement, payout
await signOut();
await card('<h1><span>Approval</span>, agreement and pay out</h1><p>The approver decides; the client signs before any money moves</p>', 4400);
await signIn(OFFICER);
await chooseBranch(1);
await menu('Loan', 'Loan Pipeline');
await click('a:has-text("Tariro")'); await wait(2400);
await say('Back with the approver. The loan can only be approved because credit recommended it.', 5000);
await click('button:text-is("Approve")'); await wait(2400);
await say('Approved. But the money does not move. The loan is now pending: it is waiting for the offer letter and the client’s signature.', 7200);
await tab('Agreement and payout');
await say('First, how Tariro wants her money. EcoCash, Mukuru, a bank account or cash: the lender’s own list of payment methods.', 6200);
await pick('select[name=pm]', /EcoCash/);
await type('input[name=pd]', 'EcoCash 0772 610 884, Tariro Mushonga', 25);
await click('button:text-is("Save the channel")'); await wait(1800);
await say('The agreement is made from the lender’s own wording, with her name, the amount, the schedule, the security and the guarantor filled in.', 7000);
await click('button:text-is("Print the agreement")'); await wait(2600);
await say('This is what the client signs.', 3600);
await closeDoc();
await type('input[name=via]', 'WhatsApp', 40);
await click('button:text-is("Send to the client")'); await wait(2400);
await say('Sent, with a text message telling her. The loan stays pending until she signs.', 5600);
await top();
await say('Tariro signs at the branch. The officer records the date, who signed, a witness, and attaches the scanned copy.', 6800);
await tab('Agreement and payout');
await type('input[name=sb]', 'Tariro Mushonga', 35);
await type('input[name=sw]', 'Nyasha Chari, loan officer', 30);
await click('button:text-is("Record the signing")'); await wait(2400);
await say('Signed. Only now can finance release the money.', 4600);
await top();
await click('button:text-is("Disburse")'); await wait(1400);
await say('Finance pays out through the channel she asked for, EcoCash. The fee is kept from the money paid out.', 6400);
await click('button.btn:text-is("Post")'); await wait(3000);
await say('Paid out. The loan is now running, the books are updated, and the system starts tracking the loan from the day the money went out.', 7000);

// ================= following the loan
await menu('Loan', 'My Work and Activities');
await say('Now the loan officer follows the money. Her page lists what to collect and what to do. The system makes a task for every instalment that falls due on her loans, and closes it when the client pays.', 8600);
await say('She also records what she does with each client: a call, a visit, a message, what the client said, and when she promised to pay. Each promise and each follow-up date becomes a task.', 8200);
await pick('select[name=al]', /Tariro/);
await type('input[name=ao]', 'Visited the shop. Stock is good and sales are up. Salary arrives on the 25th.', 22);
await date('input[name=ap]', day(25));
await type('input[name=aa]', '315', 60);
await date('input[name=af]', day(20));
await click('button:text-is("Record it")'); await wait(2200);
await say('Managers see how each officer is doing: loans held, money out, loans in arrears, and arrears that nobody has called about in seven days. That is how the lender tracks the money it has given out.', 9400);
await top();
await say('And Tariro gets a text message before every instalment, on the day, and if she is late.', 6000);
await quiet();
await card('<h1>Akery <span>Loan management</span></h1><p>Registration, field visit, 5 Cs, credit review, approval, agreement and payout, followed to the last instalment, with the accounts kept for you.</p><ul><li>5 Cs from the lender’s own sheet</li><li>Photos from the visit</li><li>Credit review</li><li>Signed before paid</li><li>Pipeline and officer tracking</li><li>Client reminders</li></ul>', 7200);
await finish();
