// Records a captioned walkthrough of document management as a video: the library and folders, search inside files, preview, upload, a new version,
// sending for review and signature, signing as the manager, access restrictions and the audit trail.
//
// It needs: the system running (backend and screens), the demonstration company made by tools/demo/dms-seed.mjs (freshly seeded), and
// Playwright with Microsoft Edge: run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-dms-video.mjs --app http://localhost:4200 --manager manager@kopje-demo.example --password ... --out C:\Users\Me\Desktop\akery-dms-video
import { writeFileSync } from 'node:fs';
import { arg, startKit } from './video-kit.mjs';

const email = arg('manager'), password = arg('password');
if (!email || !password) { console.error('Give --manager and --password of the demonstration company'); process.exit(1); }
const officer = email.replace(/^[^@]+/, 'officer');
const { page, wait, say, card, click, type, date, pick, menu, scroll, signIn, signOut, chooseBranch, finish, dialogAnswer, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-dms-video') });

const file = 'supplier-agreement.txt', file2 = 'supplier-agreement-v2.txt';
writeFileSync(file, 'Supply agreement with Zebra Stationers. Exercise books and toner. Payment within 30 days.');
writeFileSync(file2, 'Supply agreement with Zebra Stationers. Exercise books and toner. Delivery within 14 days. Payment within 30 days.');
const open = async title => { await click(`tr:has-text("${title}")`); await wait(1500); };
const close = async () => { await click('button.modal-close'); await wait(1200); };

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>Document Management</span></h1><p>Every company document in one place: found in seconds, approved and signed, with a full record of who did what</p>', 5600);
await say('Kopje Holdings has contracts, policies and staff files spread across desks and email. Now they live in one library. Tinashe, the records officer, signs in.', 7000);
await signIn({ email: officer, password });
await chooseBranch(1);
await menu('Document', 'Document Library');
await say('Departments have their own folders. Tinashe sees only the folders that role is allowed to see: Human Resources is not even shown.', 7000);

// search
await say('Search looks at titles, tags, names and the words inside the files. Here, anything that mentions rent.', 5600);
await type('input[name=q]', 'rent', 120); await page.keyboard.press('Enter'); await wait(2200);
await open('Office lease agreement');
await click('button:has-text("Preview")'); await wait(2500);
await say('The document opens with a preview, its details, its versions, and the history of everyone who has touched it.', 6000);
await close();
await type('input[name=q]', '', 10); await click('button.btn-light:text-is("Search")'); await wait(1200);

// upload
await say('A new supplier agreement arrives. Tinashe uploads it, chooses the folder and type, and adds words to find it by.', 6000);
await click('button:has-text("+ Upload")'); await wait(900);
await page.locator('input[name=file]').setInputFiles(file); await wait(900);
await type('input[name=title]', 'Stationery supply agreement', 30);
await pick('select[name=folderId]', 'Contracts');
await pick('select[name=docType]', 'Contract');
await type('input[name=tags]', 'supplier stationery', 40);
await date('input[name=expiryDate]', '2027-01-20');
await click('button.btn:text-is("Upload")'); await wait(2500);
await say('It gets a reference number. Its expiry date means the system will warn before it runs out.', 5200);

// version
await open('Stationery supply agreement');
await say('The supplier changes a term. Instead of saving a second copy somewhere, Tinashe uploads a new version. The old one is kept.', 6400);
dialogAnswer.text = 'Added 14 day delivery';
await page.locator('input[aria-label="Upload a new version"]').setInputFiles(file2); await wait(2500);
await say('Then sends it along the contract approval route: first a review by records, then the manager signs.', 5600);
await pick('select[name=routeId]', 'Contract approval');
await click('button.btn:text-is("Send")'); await wait(2500);
await say('The review is Tinashe\'s own step.', 3200);
await type('input[name=comment]', 'Terms checked against the quotation', 30);
await click('button:has-text("Mark reviewed")'); await wait(2500);
await close();
await signOut();

// manager signs
await say('Nyasha, the manager, signs in. A notice says a document is waiting.', 4600);
await signIn({ email, password });
await chooseBranch(1);
await menu('Document', 'Document Library');
await say('Waiting for you lists it at the top. The manager also sees the Human Resources folder.', 5400);
await open('Stationery supply agreement');
await say('To sign, the manager types their name and their password. The signature is recorded against the exact file that was signed, so a later change cannot pass as signed.', 8500);
await type('input[name=signature]', 'Nyasha Dube', 50);
await type('input[name=signpassword]', password, 40);
await click('form button.btn:text-is("Sign")'); await wait(2600);
await say('Approved and signed.', 3000);
await scroll(500); await wait(1800);
await close();

// setup and audit
await menu('Document', 'Folders and Approval Routes');
await say('The administrator decides which roles may see and change each folder, how long documents must be kept, and who reviews, approves and signs.', 7500);
await menu('Document', 'Document Audit Trail');
await say('The audit trail answers who uploaded, opened, downloaded, changed, approved or signed any document, when, and from where.', 7000);
await card('<h1>Akery <span>Document Management</span></h1><p>Folders by department, versions, review and signature, search inside files, expiry reminders and a full audit trail. On your own server or hosted.</p>', 6500);
await finish();
