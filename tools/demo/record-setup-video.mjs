// Records a captioned walkthrough of setting up accounting from nothing: the front page, the setup assistant, the chart of accounts,
// module accounts, a customer, opening balances, a first invoice and the reports.
//
// It needs: the system running (backend, and the screens, for example `ng serve --proxy-config proxy.dev.json`), an empty organisation
// made by tools/demo/setup-seed.mjs, and Playwright with Microsoft Edge: run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-setup-video.mjs --app http://localhost:4200 --email owner@sunshine-demo.example --password ... --out C:\Users\Me\Desktop\akery-setup-video
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password');
if (!email || !password) { console.error('Give --email and --password of the empty organisation'); process.exit(1); }
const { page, wait, say, card, click, type, pick, scroll, signIn, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-setup-video') });
const open = async path => { await page.goto(APP + path); await wait(2200); };

await page.goto(APP + '/'); await wait(800);
await card('<h1>Akery <span>Setting up your accounting</span></h1><p>From an empty system to your first invoice and reports, step by step</p>', 5200);
await say('This is the front page. It shows what the system does and how every sale reaches the books. New businesses create their organisation from here.', 6500);
await scroll(700); await wait(900); await scroll(700); await wait(900);
await say('Sunshine Academy, a private school, has just signed up. Tariro, the bursar, will set up its accounting. She has never done accounting before.', 6500);

await signIn({ email, password });
await chooseBranch(1);
await say('A new organisation has nothing set up yet, so the dashboard offers to help.', 4500);
await click('a:has-text("Set up your accounting")'); await wait(2000);

// ================= the assistant
await say('Step one: she describes the school in her own words. No accounting terms are needed, and no names or bank details.', 5800);
await type('textarea[name=description]', 'We are a private school in Harare with 300 pupils, two buses and a tuck shop. We pay 25 staff and are registered for VAT.', 28);
await click('button:has-text("Suggest my setup")'); await wait(2600);
await say('The assistant suggests which parts of the system to set up, and why. The system owner can switch on Google Gemini to write these suggestions; here they come from the built-in rules. Either way, nothing is created until she agrees.', 10000);
await scroll(500); await wait(1500);
await say('The financial year, and VAT with its rate. She should confirm the VAT rate with ZIMRA or her accountant.', 5600);
await click('button:has-text("Set it up")'); await wait(5000);
await say('Done. The chart of accounts is loaded, the accounts for school fees, the till, the buses and payroll are ready, the year is open and VAT is set.', 7500);

// ================= the chart
await open('/m/accounts');
await say('This is the chart of accounts: the list of pigeon holes every amount goes into. Assets are what you have, liabilities what you owe, then what you earn and what you spend.', 8500);
await scroll(600); await wait(1500); await scroll(600); await wait(1200);

// ================= module accounts
await open('/module-accounts');
await say('Module accounts shows where each part of the system posts. School fees, boarding, trips and exam money each have their own account. Exam fees are held for the examining board, so they are not counted as the school\'s income.', 10500);
await say('She can load the system accounts, pick another account from the list, or create her own. Here she creates one for boarding.', 6000);
await page.locator('section:has(h2:text-is("School fees")) button:text-is("+ Own")').nth(1).scrollIntoViewIfNeeded(); await wait(600);
await click(page.locator('section:has(h2:text-is("School fees")) button:text-is("+ Own")').nth(1));
await type('input[name=code]', '4135', 90);
await type('input[name=name]', 'Hostel fees', 50);
await click('button:has-text("Create and use")'); await wait(2500);
await say('Boarding money now goes to her own account. Old entries stay where they are.', 4800);

// ================= a customer
await open('/m/customers');
await say('Next, who pays the school. A parent is added as a customer.', 4200);
await click('button.btn:has-text("Add")'); await wait(900);
await type('input[name=name]', 'Mr Farai Moyo', 50);
await click('button:has-text("Save")'); await wait(2000);

// ================= opening balances
await open('/journals');
await say('Opening balances: what the school already has on the first day. It has ten thousand dollars in the bank. In a journal, money arriving in the bank is a debit, and the other side records that it belonged to the school already.', 10500);
await click('button:has-text("New journal")'); await wait(1200);
await type('input[name=description]', 'Opening balance at bank', 35);
await pick('select[name=account0]', /^\s*1110 /);
await type('input[name=debit0]', '10000', 80);
await pick('select[name=account1]', /^\s*3200 /);
await type('input[name=credit1]', '10000', 80);
await say('Debits equal credits, so it can be saved. The system refuses any entry that does not balance.', 5200);
await click('button:has-text("Save draft")'); await wait(2500);
await click('button:text-is("Post")'); await wait(2500);
await say('Posted. It is now part of the books.', 3500);

// ================= first invoice
await open('/trade/invoices');
await say('Now the first fee invoice.', 3000);
await click('button:has-text("New invoice")'); await wait(1500);
await pick('select[name=partyId]', /Farai/);
await type('input[name=description0]', 'Term 1 tuition: Tanaka Moyo', 35);
await pick('select[name=account0]', /^\s*4130 /);
await type('input[name=quantity0]', '1', 80);
await type('input[name=price0]', '450', 80);
await click('button:has-text("Save")'); await wait(2500);
await click('button:text-is("Post")'); await wait(2800);
await say('Posting does the double entry: the parent now owes the money, and the school has earned fee income. She typed it once.', 6500);

// ================= reports
await open('/reports/trial-balance');
await say('The trial balance lists every account with entries. Total debits and total credits are equal, which is the proof the books are in order.', 7500);
await scroll(500); await wait(1500);
await open('/reports/profit-and-loss');
await say('Profit and loss: what was earned less what was spent. The first fee is already there.', 5600);
await open('/reports/balance-sheet');
await say('The balance sheet: what the school has, what it owes, and what is its own. From here on, every invoice, receipt, bill and payment keeps these up to date by itself.', 8500);
await card('<h1>Akery <span>Accounting</span></h1><p>Describe the business, check the suggestions, bring your balances, and start recording. The books keep themselves.</p>', 6000);
await finish();
