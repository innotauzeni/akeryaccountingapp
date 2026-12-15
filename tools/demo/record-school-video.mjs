// Records a captioned walkthrough of a school bursar's term, as a video: the overview, a new kind of fee from the school's own list, the new term, its fee structure, a new student
// with a sibling discount, billing the whole school for the term (one invoice for each family), the arrears with the reminder messages to parents, and the collection by class.
//
// It needs: the system running (backend, and a way to open the screens, for example `ng serve --proxy-config proxy.dev.json`), the demonstration school made by
// tools/demo/school-seed.mjs, and Playwright with Microsoft Edge: run it from a folder where playwright-core is installed.
//
//   node tools/demo/record-school-video.mjs --app http://localhost:4200 --email bursar@hillside-demo.example --password ... --out C:\Users\Me\Desktop\akery-school-video
//
// It makes real records (a term, a fee, a student, invoices), so run it once on a freshly seeded demonstration school.
// It writes <out>.webm (the video, with captions burnt in), <out>.srt (the captions as subtitles) and <out>-narration.txt.
import { arg, startKit } from './video-kit.mjs';

const email = arg('email'), password = arg('password');
if (!email || !password) { console.error('Give --email and --password of the demonstration school'); process.exit(1); }
const { page, wait, say, quiet, card, click, type, date, pick, menu, scroll, signIn, chooseBranch, finish, app: APP } = await startKit({ app: arg('app', 'http://localhost:4200').replace(/\/$/, ''), out: arg('out', 'akery-school-video') });
const future = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

await page.goto(APP + '/login'); await wait(800);
await card('<h1>Akery <span>School fees</span></h1><p>From enrolment to the term\'s invoices, and the parents who are behind: one bursar, one afternoon</p>', 5600);
await say('Hillside Academy has twenty-two students from ten families. Grace, the bursar, will set up next term, enrol a new student and bill the whole school before the end of the afternoon.', 7600);

await signIn({ email, password });
await chooseBranch(1);

await menu('School', 'School Overview');
await say('The overview is Grace\'s morning view. Last term has been billed. Some families paid in full, some part, and some have not paid at all.', 6000);
await scroll(260);

// ================= lists
await menu('School', 'School Lists');
await say('Every drop-down box comes from a list the school keeps. The school charges for the computer lab, so it adds a new kind of fee.', 6000);
await click('button.btn:has-text("Add")'); await wait(900);
await pick('select[name=listKey]', 'Kinds of fee');
await type('input[name=name]', 'Computer lab', 40);
await click('button:has-text("Save")'); await wait(1800);

// ================= the new term and its fees
await menu('School', 'Terms');
await say('Next term. Grace adds it with its dates, and the day the fees fall due.', 4800);
await click('button.btn:has-text("Add")'); await wait(900);
await type('input[name=name]', 'Term 1 2027', 35);
await type('input[name=termYear]', '2027', 80);
await date('input[name=startDate]', '2027-01-12');
await date('input[name=endDate]', '2027-04-09');
await date('input[name=dueDate]', '2027-01-25');
await click('button:has-text("Save")'); await wait(1800);

await menu('School', 'Fee Structure');
await say('The fee structure says what each student pays. Tuition depends on the grade, boarding is only for boarders, and the levy is for everyone. These carry over from term to term.', 7400);
await scroll(300);
await say('Form 1 students will now also pay for the computer lab. A fee can be for one grade, for boarders only, or for a single term.', 6000);
await scroll(-300);
await click('button.btn:has-text("Add")'); await wait(900);
await type('input[name=name]', 'Computer lab, Form 1', 30);
await pick('select[name=feeType]', 'Computer lab');
await pick('select[name=grade]', 'Form 1');
await type('input[name=amount]', '30', 80);
await click('button:has-text("Save")'); await wait(1800);

// ================= a new student with a discount
await menu('School', 'Students');
await say('A new student joins. Kudzai Mutasa is the brother of Shamiso, who is already here. His parents are already a customer, so the family is billed together.', 7000);
await click('button.btn:has-text("Add")'); await wait(900);
await type('input[name=firstName]', 'Kudzai', 40);
await type('input[name=lastName]', 'Mutasa', 40);
await pick('select[name=gender]', 'M');
await pick('select[name=classId]', 'Form 1 Blue');
await pick('select[name=guardianId]', /Mutasa/);
await pick('select[name=boarding]', 'Boarder');
await click('button:has-text("Save")'); await wait(2200);
await say('He gets an admission number automatically. Because he is the second child, he is given the sibling discount of ten percent.', 6200);

await menu('School', 'Discounts & Bursaries');
await click('button.btn:has-text("Add")'); await wait(900);
await pick('select[name=studentId]', /Kudzai/);
await pick('select[name=kind]', 'Sibling discount');
await type('input[name=percent]', '10', 80);
await type('input[name=note]', 'Brother of Shamiso', 30);
await click('button:has-text("Save")'); await wait(2000);

// ================= billing
await menu('School', 'Bill a Term');
await say('Now the part that used to take days. Grace chooses the term, and the system shows exactly who will be billed and how much.', 6200);
await pick('select[name=termId]', 'Term 1 2027');
await wait(2200);
await say('Each student has the fees that apply to their grade, boarders pay boarding, and the discounts are taken off. Twenty-three students from ten families.', 7000);
await scroll(500);
await say('If a student had no fee that applied, a warning would appear here, so a missing fee is not discovered months later.', 5400);
await scroll(-500);
await click('button:has-text("Bill ")'); await wait(3500);
await say('Done. One invoice for each family, with a line for every fee of every child. The invoices are posted and the fees are in the books. Nobody can be billed twice for the same term.', 7600);

// ================= arrears and reminders
await menu('School', 'School Reports');
await say('Last term\'s money is not all in. The arrears report lists every family that owes, with their children, their phone number and how many days late.', 7000);
await click('button:has-text("Arrears")'); await wait(1500);
await pick('select[name=termId]', 'Term 3 2026');
await click('input[name=overdue]'); await wait(1800);
await scroll(500);
await say('Instead of phoning forty parents, Grace previews the reminder. Each message names the parent, the amount and the children.', 6400);
await click('button:has-text("Preview the messages")'); await wait(2500);
await scroll(500);
await say('When SMS is switched on, one press sends them all, and no family gets the same message twice in a day.', 5600);
await scroll(-1000);
await click('button:has-text("Collected by class")'); await wait(2000);
await say('Collected by class shows who is paying and who is not, so the class teachers can follow up where the fees are slow.', 6200);
await click('button:has-text("Enrolment")'); await wait(2000);
await say('And enrolment counts the students by grade, by day or boarding, and by gender, ready for the ministry return.', 5600);

await menu('School', 'School Overview');
await say('At the end of the year, one form moves a whole class up, or marks the last year as having completed school. Next term starts clean.', 6400);
await quiet();
await card('<h1>Akery <span>School fees</span></h1><p>Students, fee structure, discounts, term billing, arrears and SMS reminders</p><ul><li>One invoice for each family</li><li>Sibling discounts and bursaries</li><li>Your own lists</li><li>SMS reminders</li><li>Enrolment</li></ul>', 6000);
await finish();
