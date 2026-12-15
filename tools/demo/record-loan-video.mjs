// Records a captioned walkthrough of a loan, from the first visit of the client to the first repayment and the portfolio, as a video.
//
// It needs: the system running (backend, and a way to open the screens, for example `ng serve --proxy-config proxy.dev.json`), the demonstration lender made by
// tools/demo/microfinance-seed.mjs (its loan officer nomsa@ and credit manager rudo@ at the same address as the administrator), and Playwright with Microsoft Edge:
// run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-loan-video.mjs --app http://localhost:4200 --domain kwayedza.example --password ... --out C:\Users\Me\Desktop\akery-loan-video
//
// It makes one real client and one real loan, so run it on demonstration data, and on a company that has not been filmed before (the client's name would clash).
// It writes <out>.webm (the video, with captions burnt in), <out>.srt (the captions as subtitles) and <out>-narration.txt.
import { arg, startKit } from './video-kit.mjs';

const domain = arg('domain'), password = arg('password');
if (!domain || !password) { console.error('Give --domain (the part after @ of the seeded logins) and --password'); process.exit(1); }
const NOMSA = { email: `nomsa@${domain}`, password }, RUDO = { email: `rudo@${domain}`, password };
const { page, wait, say, quiet, card, click, type, date, pick, menu, scroll, signIn, signOut, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-loan-video') });

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Loan management</span></h1><p>From the first visit to the first repayment: one client, one loan</p>', 5200);
await say('Kwayedza Microfinance lends to small businesses. Today Thandiwe, who runs a tuckshop in Bulawayo, comes to the branch to ask for a loan.', 6000);

// ================= the loan officer: the client, and what the loan will cost
await signIn(NOMSA);
await say('Nomsa is a loan officer. She sees the loan menus and only the Bulawayo branch.', 4200);
await menu('Loan', 'Client Onboarding');
await say('Every borrower is registered first. Nomsa chooses New loan client and fills in who Thandiwe is.', 4800);
await click('text=New loan client'); await wait(1000);
await type('input[name=fullName]', 'Thandiwe Ncube', 35);
await type('input[name=nationalId]', '08-512390 K 42', 35);
await date('input[name=dateOfBirth]', '1990-05-14');
await type('input[name=phone]', '0772 555 014', 35);
await type('input[name=address]', '14 Mzilikazi Street', 30);
await type('input[name=city]', 'Bulawayo', 35);
await type('input[name=country]', 'Zimbabwe', 35);
await type('input[name=nextOfKin]', 'Sipho Ncube', 35);
await type('input[name=employer]', "Thandi's Tuckshop", 30);
await type('input[name=monthlyIncome]', '650', 60);
await click('button:has-text("Start onboarding")'); await wait(2200);
await say('The client now exists, but is Pending: nobody can lend to her yet. Next come her papers: a copy of her ID and proof of where she lives are uploaded here.', 7200);
await scroll(520);
await say('A guarantor, someone who promises to repay if she cannot…', 3800);
await type('input[name=gName]', 'Sipho Ncube', 35);
await type('input[name=gId]', '08-331244 B 21', 35);
await type('input[name=gPhone]', '0773 444 120', 35);
await type('input[name=gRelationship]', 'Husband', 40);
await click('button:has-text("Add guarantor")'); await wait(1400);
await say('…and collateral, something of value the lender can claim.', 3400);
await type('input[name=cType]', 'Household goods', 35);
await type('input[name=cDescription]', 'Fridge, sofa set and television', 30);
await type('input[name=cValue]', '900', 60);
await click('button:has-text("Add collateral")'); await wait(1600);
await say('Nomsa cannot approve a client herself. In this company that is the credit manager’s job: one person prepares, another approves.', 6200);

await menu('Loan', 'Loan Calculator');
await say('Before promising anything, Nomsa shows Thandiwe what the loan will really cost. She starts from the Agricultural loan product.', 5600);
await pick('select[name=product]', /Agricultural/);
await type('input[name=amount]', '1500', 70);
await click('button:has-text("Calculate")'); await wait(1500);
await say('The calculator shows the instalment, the total interest, the total to repay, and the true cost over a year, so the client is not surprised later.', 7000);
await scroll(560);
await say('Below are the schedule and every formula, for flat interest and for reducing balance, so anyone can check the arithmetic. Nothing here is saved.', 6800);
await scroll(700);
await wait(1500);
await quiet();

// ================= the credit manager: approve, pay out, first repayment
await signOut();
await card('<h1>The <span>credit manager</span> decides</h1><p>Rudo approves the client, approves the loan, pays it out and records the first repayment</p>', 4800);
await signIn(RUDO);
await say('Rudo is the credit manager. He can work in any branch, so he chooses Bulawayo.', 4200);
await chooseBranch('Bulawayo Branch');
await menu('Loan', 'Client Onboarding');
await type('input[name=q]', 'Thandiwe', 70); await wait(1500);
await click('button[aria-label=View]'); await wait(1800);
await say('Thandiwe is waiting for approval. Rudo checks her details, her papers, her guarantor and her collateral, then approves the client.', 6400);
await click('button:has-text("Approve client")'); await wait(2200);
await say('Now she can borrow. A client without a national ID number cannot be approved at all.', 4400);

await menu('Loan', 'Applications');
await say('The loan application. Choose the client and the product, and enter the amount.', 4200);
await click('text=New application'); await wait(1200);
await type('input[name=clientSearch]', 'Thandiwe', 60); await wait(1200);
await click('button:has-text("Thandiwe Ncube")');
await pick('select[name=productId]', /Agricultural/);
await type('input[name=amount]', '1500', 70);
await type('input[name=purpose]', 'Buy stock for the tuckshop', 35);
await wait(1500);
await say('The interest rate, the fee and the number of instalments come from the product, and can be changed for this client. The repayment schedule appears as you type.', 6800);
await scroll(760);
await say('Each due date that falls on a weekend or a public holiday moves to the next working day.', 5000);
await click('button:has-text("Save application")'); await wait(2500);
await say('The application is saved and Pending. Rudo can Approve it or Reject it. If the loan is bigger than the branch is allowed to approve alone, he refers it to head office instead.', 7600);
await click('button:text-is("Approve")'); await wait(2400);
await say('Approved. Now it can be paid out.', 3000);
await click('button:text-is("Disburse")'); await wait(1200);
await pick('select[name=accountId]', /1110 Bank/);
await say('Rudo chooses the bank account. The processing fee is kept from the money paid out, so the client receives 1,455 of the 1,500.', 6200);
await click('button:text-is("Post")'); await wait(2800);
await say('Paid out. The loan is running, and the accounts have been updated: the money has left the bank and the loan is an asset of the company.', 6400);

await say('Thandiwe pays her first instalment. Rudo records it against the loan.', 3800);
await click('button:text-is("Record repayment")'); await wait(1200);
await pick('select[name=accountId]', /1110 Bank/);
await say('Each payment settles the oldest instalment first: penalty, then interest, then principal. Part payments and payments in advance are fine.', 6200);
await click('button:text-is("Post")'); await wait(2800);
await scroll(520);
await say('The first instalment is now marked as paid, and the principal still owed has come down. The client gets a printed receipt.', 6000);

// ================= the whole book
await menu('Loan', 'Portfolio & Arrears');
await say('Portfolio and arrears: every running loan, the principal still owed, and how late each one is. PAR 30 is the share of the book that is more than 30 days late.', 7400);
await menu('Loan', 'Portfolio Risk');
await say('Portfolio risk shows where every loan stands across the branches, and how much to set aside for loans that may not be repaid, by how late they are.', 7400);
await click('a:text-is("Dashboard")'); await wait(2800);
await say('And each morning the manager’s dashboard shows loans running, arrears, what was collected this month, what is due this week, and which branches have the most loans late.', 7600);
await scroll(520);
await quiet();
await card('<h1>Akery <span>Loan management</span></h1><p>Client onboarding, approvals, payouts, repayments, arrears and provisioning, with the accounts kept for you.</p><ul><li>KYC, guarantors and collateral</li><li>Flat and reducing balance</li><li>Loan calculator with every formula</li><li>Branch limits and head office approval</li><li>Borrower groups</li><li>Rescheduling and write-offs</li></ul><p>Ask for a demonstration.</p>', 8500);

await finish();
