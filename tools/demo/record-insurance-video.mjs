// A captioned demonstration of insurance broking: quotations compared, acceptance, billing, changing cover, renewals, a claim from report to payment,
// paying the insurers and agents, and the reports.
//
// Needs the backend, the screens (ng serve), a freshly seeded broker from tools/demo/insurance-seed.mjs, and Playwright: run from a folder with playwright-core.
//
//   node tools/demo/record-insurance-video.mjs --app http://localhost:4200 --email owner@broker-demo.example --password ... --out ...\Akery-Insurance-Video
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password');
if (!email || !password) { console.error('Give --email and --password of the demonstration broker'); process.exit(1); }
const { page, wait, say, card, click, type, pick, scroll, signIn, chooseBranch, finish, dialogAnswer, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-insurance-video') });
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
const open = async path => { await page.goto(APP + path); await wait(2400); };
const closeModal = async () => { await click('button.modal-close'); await wait(1200); };
const tab = async name => { await click(`[role=tablist] button:text-is("${name}")`); await wait(1800); };
const row = text => page.locator(`tr:has-text("${text}")`).first();

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Insurance</span></h1><p>For brokers and agents: quotations, policies, premiums, renewals, claims, paying insurers and agents, with the accounting done for you</p>', 6000);
await say('Great Dyke Insurance Brokers sells cover from several insurers. Memory runs the office.', 4600);
await signIn({ email, password });
await chooseBranch(1);
await open('/insurance');
await say('Every policy in one list: who it is for, with which insurer, what it costs, when it ends and what the client still owes.', 6000);

await click('button:has-text("New policy")'); await wait(900);
await say('A client asks for cover on a new car. Memory first prepares a quotation from one insurer.', 4800);
await pick('select[name=client]', 'Rudo Sibanda');
await pick('select[name=insurer]', 'Zimnat');
await pick('select[name=class]', 'Motor');
await type('input[name=insured]', 'Toyota Aqua AGB 4411', 30);
await type('input[name=sum]', '9000', 60);
await type('input[name=premium]', '40', 80);
await type('input[name=excess]', '10% of claim', 30);
await type('textarea[name=details]', 'Comprehensive, including windscreen and third party', 20);
await click('input[name=quote]');
await click('button:has-text("Save quotation")'); await wait(2600);
await closeModal();
await say('Then the same risk from a second insurer, with one click.', 3800);
await click(row('AGB 4411').locator('button:text-is("Quote another insurer")')); await wait(1400);
await pick('select[name=insurer]', 'Old Mutual');
await type('input[name=premium]', '46', 80);
await click('button:has-text("Save quotation")'); await wait(2600);
await click('.modal button:has-text("Print quotation comparison")'); await wait(2500);
await say('The client gets both side by side: premium, excess and cover. Print it or send it as a PDF.', 6000);
await closeDoc(); await closeModal();
await click(row('AGB 4411').locator('button:text-is("Open")')); await wait(1600);
await say('The client chooses. One button turns that quotation into a policy and sets the other aside.', 4800);
await click('button:has-text("Client accepts this one")'); await wait(2600);
await closeModal();
await click('button:has-text("Bill premiums due")'); await wait(2600);
await say('Bill premiums due raises every premium that has fallen due, with stamp duty, and posts it. Commission becomes income; the rest is owed to the insurer.', 8500);

await click(row('AGB 4411').locator('button:text-is("Open")')); await wait(1800);
await click('button:has-text("Policy schedule")'); await wait(2200);
await say('The policy schedule for the client.', 3200);
await closeDoc();
await say('Mid term the client adds cover. An endorsement changes the premium and charges only the difference for the days left.', 6400);
await type('input[name=epremium]', '52', 80);
await type('input[name=echange]', 'Added loss of use cover', 30);
await click('button:has-text("Endorse")'); await wait(2800);
await scroll(500); await wait(1800);
await say('Cancellations work the same way, with the unused premium refunded on a credit note. Every change is kept in the history.', 6400);
await closeModal();

await tab('Renewals');
await say('Renewals: what ends in the next weeks. Preview the reminder, send it by SMS, or print a renewal notice.', 6000);
await click('button:has-text("Preview reminders")'); await wait(2600);

await tab('Claims');
await say('A windscreen claim came in five days ago. Each step is recorded: submitted, approved, paid.', 5200);
await click(row('Windscreen').locator('button:text-is("Update")')); await wait(1400);
await pick('select[name=newstatus]', 'approved');
await type('input[name=approved]', '150', 80);
await type('input[name=iref]', 'ZIM-CL-7741', 30);
await type('input[name=cnote]', 'Approved by the assessor, excess deducted', 20);
await click('button:has-text("Save progress")'); await wait(2400);
await say('When the insurer pays through the broker, the money is held for the client, never counted as income, then paid on.', 6400);
await type('input[name=money]', '150', 80);
await pick('select[name=account]', /1110/);
await click('button:has-text("Received from insurer")'); await wait(2400);
await type('input[name=money]', '150', 80);
await click('button:has-text("Paid to client")'); await wait(2600);
await closeModal();

await tab('Money and reports');
await say('At month end: what to pay each insurer, from premiums the clients have actually paid, with refunds taken off.', 6200);
await click(page.locator('button:text-is("Schedule")').first()); await wait(2400);
await say('The premium schedule goes to the insurer with the payment.', 3800);
await closeDoc();
await pick(page.locator('select[name^=from]').first(), /1110/);
await click(page.locator('button:text-is("Record payment")').first()); await wait(2600);
await say('Agents get their share of commission on paid premiums.', 3800);
await scroll(500); await wait(1500);
await say('And the reports: business by insurer, class and agent, premiums still owed, and claims experience for each insurer.', 6400);
await scroll(700); await wait(1500);
await say('Stamp duty, levies, days of grace and the wording on documents are yours to set.', 4800);
await card('<h1>Akery <span>Insurance</span></h1><p>Quotations compared, policies, endorsements, renewals, claims, insurer and agent payments, and accounts that stay right</p>', 6500);
await finish();
