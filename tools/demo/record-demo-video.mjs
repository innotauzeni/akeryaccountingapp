// Records a captioned walkthrough of Akery Accounting (a shop, then the CRM) as a video, by driving a real browser through the real screens.
//
// It needs: the system running (backend and a way to open the screens, for example `ng serve --proxy-config proxy.dev.json`), the two demonstration companies
// made by tools/demo/shop-seed.mjs and tools/demo/crm-seed.mjs, and Playwright with Microsoft Edge: run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-demo-video.mjs --app http://localhost:4200 \
//     --shop-email owner@sunrise-demo.example --shop-password ... --crm-email admin@demo-bbs.example --crm-password ... --out C:\Users\Me\Desktop\akery-demo
//
// It writes <out>.webm (the video, with captions burnt in), <out>.srt (the captions as subtitles) and <out>-narration.txt (what to say, if you would rather record
// your own voice). The first scene makes one real invoice in the shop company, so run it on demonstration data only.
import { arg, startKit } from './video-kit.mjs';

const SHOP = { email: arg('shop-email'), password: arg('shop-password') }, CRM = { email: arg('crm-email'), password: arg('crm-password') };
if (!SHOP.email || !SHOP.password || !CRM.email || !CRM.password) { console.error('Give --shop-email --shop-password --crm-email --crm-password'); process.exit(1); }
const { page, wait, say, quiet, card, click, type, pick, menu, scroll, signIn, signOut, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-demo') });

// ================= the shop: selling, being paid, stock, profit
await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Accounting</span></h1><p>Your sales, stock, accounts and customers in one system</p>', 4800);
await say('Meet Sunrise General Dealers: a small wholesaler that sells groceries to shops, a school and a clinic.');
await signIn(SHOP);

await say("This is the owner's dashboard: what customers owe you, what you sold, what you bought, and how many customers and products you have.", 6500);
await scroll(520);
await say('Below, a chart of sales and purchases for the last six months.', 3500);
await scroll(-600);

await say("Let's make a sale. First, choose the branch you are working in.", 3000);
await chooseBranch(1);
await say("Dube's Tuckshop wants 50 bags of maize meal and 40 bottles of cooking oil.", 4000);
await menu('Sales', 'Invoices');
await click('text=New invoice'); await wait(1200);
await say('Choose the customer.', 2200);
await pick('select[name=partyId]', "Dube's Tuckshop");
await say('Choose what they bought. The price and the description come from your product list.', 4200);
await pick('select[name=product0]', 'MAZ Maize meal 10 kg');
await type('input[name=quantity0]', '50');
await pick('select[name=tax0]', 'STD (15%)');
await click('button:has-text("Add line")');
await pick('select[name=product1]', 'OIL Cooking oil 2 L');
await type('input[name=quantity1]', '40');
await pick('select[name=tax1]', 'STD (15%)');
await say('The total and the VAT are worked out for you.', 3800);
await click('button:has-text("Save draft")'); await wait(1800);
await say('Check it, then press Post. Until you post, nothing is final.', 3600);
await click('button:has-text("Post")'); await wait(2200);
await say("Posted. In that one click the system recorded the sale, the VAT, what Dube's now owes, and took the goods out of stock. Nobody had to write a single accounting entry.", 7500);

await say('So who owes us money now? This report shows every customer, and how late they are.', 4200);
await menu('Customer', 'Customer Ageing');
await say("Dube's has gone up by the invoice we just made. The columns show what is not yet due, and what is 1 to 30 days late, and so on.", 6500);

await say('When a customer pays, you record a receipt against their invoices, and their balance goes down.', 4600);
await menu('Sales', 'Receipts');
await say('Here are the payments received, with the customer, the date and the bank account.', 4400);
await say('And the stock?', 1800);
await menu('Product', 'Stock on Hand');
await say('The stock came down by itself: 50 fewer bags of maize meal, 40 fewer bottles of oil. Maize meal and cooking oil are now below their reorder levels, so the system tells you to buy more.', 8000);

await say('Are we making money? This is the profit and loss report.', 3600);
await menu('Reports & Analytics', 'Profit and Loss');
await say('Sales at the top. Below, what the goods cost us, and the rent, wages and electricity. What is left is the profit.', 7000);
await menu('Reports & Analytics', 'Balance Sheet');
await say('The balance sheet shows what the business owns and what it owes. It always balances: the system checks it for you.', 6200);
await say('Money in the bank, money customers owe us, and stock on the shelf, against the VAT we owe the tax office and the owner’s money in the business.', 7600);
await menu('Reports & Analytics', 'VAT Return');
await say('VAT for the tax return: VAT charged on sales, less VAT paid on purchases, ready any day you need it.', 5600);
await quiet();

// ================= a second business: the CRM
await signOut();
await card('<h1>Selling more: <span>the CRM</span></h1><p>Bulawayo Building Supplies keeps track of leads, deals and its salespeople</p>', 4600);
await signIn(CRM);
await menu('CRM', 'Overview');
await say('The sales overview: how much is in the pipeline, how much is likely to close, the win rate, and how long a sale takes.', 7000);
await scroll(560);
await say('Deals that have gone quiet or are late are listed with the reason, biggest first, so nothing is forgotten.', 6000);
await scroll(760);
await say('Where leads come from, and which sources turn into customers. Each salesperson’s results are here too.', 5600);
await scroll(-1500);

await menu('CRM', 'Leads');
await say('Every lead gets a score from 0 to 100 from clear rules, and hovering shows the reasons. The best leads are at the top.', 6800);
await say('Leads can come from a form on your website by themselves, or be imported from a spreadsheet.', 5000);
await menu('CRM', 'Pipeline');
await say('The sales pipeline: each card is a deal, moved along as it progresses. Late and quiet deals are flagged.', 6200);
await say('A discount above the company’s limit waits for a manager’s approval before the deal can be quoted or won.', 6200);
await menu('CRM', 'Teams and Targets');
await say('Teams, monthly targets, and a morning email that tells each salesperson what needs doing today.', 6200);
await quiet();
await card('<h1>Akery <span>Accounting</span></h1><p>Sales, stock, accounts, payroll, lending and customers: one system, for companies and branches, in more than one currency.</p><ul><li>Invoices and receipts</li><li>Stock and purchasing</li><li>Reports and VAT</li><li>Payroll</li><li>Lending</li><li>CRM</li></ul><p>Ask for a demonstration.</p>', 8000);

await finish();
