# Demonstrating Akery School Fees

Written for you, the person showing the system to a head teacher, a school bursar, the owner of a private school or a college. It is not for the customer. It gives you the video, a way to repeat the demonstration live in about twelve minutes, what to say at each step, and the answers to the questions school people ask.

## 1. What is in the kit

| What | Where |
|---|---|
| The school demonstration video (about 7 minutes) | `Akery-School-Video.webm` on the Desktop, captions burnt in |
| The captions as subtitles | `Akery-School-Video.srt` (for YouTube or a video editor) |
| What to say, line by line | `Akery-School-Video-narration.txt` (read it aloud over the video if you want a voice) |
| A demonstration school | made by `tools/demo/school-seed.mjs`: "Hillside Academy", with ten families, twenty-two students in six classes, a fee structure, sibling discounts and a bursary, and a term billed and part-paid |
| The script that records the video again | `tools/demo/record-school-video.mjs` |
| This guide | `docs/SCHOOL_DEMO.md` |

## 2. Who buys it, and what they are afraid of

| Customer | What they worry about | What to show |
|---|---|---|
| **Primary or secondary school** | Parents who do not pay, a bursar who spends the first weeks of term writing invoices, sibling discounts worked out by hand | Bill a term in one click, arrears, SMS reminders |
| **College or nursery** | Different fees for different courses or groups, part payments | Fee structure by grade, day or boarding, part-payment receipts |
| **School owner or board** | "How much have we collected and who owes us?" without waiting for the bursar | School overview, collected by class |

The sentence to say first: **"At the start of term this bills every family in one click, and every week after that it tells you who has not paid and sends them a reminder."**

## 3. Setting up the demonstration

1. Start the system (backend and screens).
2. Make the demonstration school, once for each showing:

```
node tools/demo/school-seed.mjs --api http://localhost:8195 --email bursar@hillside-demo.example --password <choose one>
```

3. Sign in and choose the branch **Head Office** in the box at the top right.
4. The school has last term billed and part-paid. **Next term does not exist yet**: you add it, set a fee and bill it in front of the customer.

To record the video again: `node tools/demo/record-school-video.mjs --app http://localhost:4200 --email ... --password ... --out C:\path\to\video`, from a folder where Playwright is installed, on a freshly made school.

## 4. The demonstration, step by step

### Step 1. The overview (1 minute)

**School Fees > School Overview**.

![The school overview](images/demo/school-overview.png)

*Say:* "This is the bursar's morning view: how many students, how last term is going, how much has been billed, collected and is still owed, and how many families are past the due date."

### Step 2. Your own lists (1 minute)

**School Lists > Add**: list *Kinds of fee*, name *Computer lab*.

![A new kind of fee](images/demo/school-lists.png)

*Say:* "Every drop-down box in the system comes from a list the school keeps. Grades, kinds of fee, day or boarding, kinds of discount. Nothing is fixed: if your school charges for something nobody thought of, you add it."

### Step 3. The new term and its fees (2 minutes)

**Terms > Add**: *Term 1 2027*, with its dates and the **date fees are due**. Then **Fee Structure** and add *Computer lab, Form 1*, 30.

![The fee structure](images/demo/school-fees.png)

*Say:* "The fee structure says what each student pays. Tuition depends on the grade, boarding is only for boarders, the levy is for everyone. A fee can be for one grade, for boarders only, or for a single term. It is set once and carried from term to term."

### Step 4. A new student and a discount (2 minutes)

**Students > Add**: Kudzai Mutasa, Form 1 Blue, parent *Mutasa Family*, boarder. Then **Discounts & Bursaries > Add**: sibling discount, 10 percent.

![Enrolling a student](images/demo/school-student.png)

*Say:* "The parent is already a customer, so the family is billed together. The student gets an admission number automatically. The second child gets the sibling discount. A bursary or a scholarship is the same screen: fifty percent, or a hundred."

### Step 5. Billing the term (2 minutes). This is the selling point.

**Bill a Term**: choose *Term 1 2027*. Read the preview aloud, then **Bill 23 students**.

![Bill a term: who is billed and how much](images/demo/school-billing.png)

*Say:* "Before anything is billed, the system shows exactly who will be billed and how much: each student's fees, the discount, and what is to pay. If a student had no fee that applied, it warns me here. One click raises one invoice for each family, with a line for every fee of every child. A student can never be billed twice for the same term. This used to take the bursar days."

### Step 6. Arrears and reminders (2 minutes)

**School Reports > Arrears**: choose *Term 3 2026*, tick *Only those past the due date*. Press **Preview the messages**.

![The arrears list with the reminder messages](images/demo/school-arrears.png)

*Say:* "Every family that owes, with their children, phone number and how many days late. Instead of phoning forty parents, preview the reminders: each names the parent, the amount and the children. When SMS is on, one press sends them all. No family gets the same message twice in one day, and families without a phone number are counted so you can phone them."

### Step 7. Collection and enrolment (1 minute)

**Collected by class**, then **Enrolment**.

![Collected by class](images/demo/school-collection.png)

*Say:* "Collected by class shows who is paying and who is not, so the class teachers can follow up. Enrolment counts students by grade, day or boarding, and gender, ready for the returns schools have to make."

### Step 8. Examination fees, trips and boarding (3 minutes)

These three are what Zimbabwean schools collect besides the term fees, and each has its own information and its own account. They are not in the recorded video, so show them live.

**Exam Entries**: choose *November 2026 O-Level*, **Enter students**, the class, the subjects. Type a candidate number. **Bill**.

*Say:* "ZIMSEC fees are charged for each subject. Choose the class and the subjects, and every candidate's fee is worked out, with a late fee if the deadline has passed. You record the candidate number the board gives, and print the candidate list for the board. The money is not your income: it is collected for ZIMSEC, so it sits in its own account until you pay it over, and the screen tells you how much to pay."

**Trip Bookings**: choose a trip, **Book students**, tick *the parents have consented* and type who gave the consent. **Bill**.

*Say:* "Only children whose parents have consented are billed. The teacher prints this list and has each child's emergency contact and medical notes in her hand on the bus. And each trip is its own account: the fees come in, the bus and meals go out, and you see the surplus or loss."

**Accommodation**: place a boarder, then try to place a girl in the boys' hostel, and to fill a full hostel. Then **School Reports > Hostels**.

*Say:* "The system will not put a girl in the boys' hostel, or a fifth child in a hostel with four beds. At term start you see which boarders still have no bed."

**Fee Accounts**: show the table.

*Say:* "Your accountant asked where the boarding money, the trip money and the ZIMSEC money go. Each has its own account, and you can change them."

## 5. Words you will need

| Word | What it means here |
|---|---|
| **Guardian** | The parent or other person who pays. They are a customer, and are billed. |
| **Term** | A part of the school year that is billed on its own. |
| **Fee structure** | The list of what is charged, to whom, each term. |
| **Concession** | A percentage taken off a student's fees: sibling discount, staff child, bursary, scholarship. |
| **Arrears** | Fees that were due and are not paid. |
| **Flexi boarder** | A student who boards some nights; billed as the school sets up for that group. |

## 6. Questions school people ask

**Can we have different fees for day scholars and boarders?** Yes. A fee can be set for boarders only, for day scholars only, or for everyone.

**Can we charge in US dollars and ZiG?** Yes. A fee has a currency. A family with fees in two currencies is billed on one invoice for each.

**What about a student who joins in the middle of the term?** Give that student a discount for that term, or raise a one-off invoice. The system bills a whole term.

**Can a family pay in instalments?** Yes. Receipts can be part payments. The arrears show what is left and how late it is.

**Does it send the invoices to parents?** The invoices are ordinary sales invoices and can be emailed or printed like any other. Parents can also be reminded by SMS when the school has SMS switched on.

**Can we see what one student owes?** The student list shows what is owing for each student, and the parent's statement under Customers shows every invoice and payment.

**Can we import our students?** Not as a bulk upload yet: students are added one at a time, which is quick for a school of a few hundred. A bulk import can be added when a larger school needs it.

**Do we need other software for the accounts?** No. The fees post straight to the school's books, with income, receivables, bank and VAT where it applies.

## 7. What to offer, and what not to promise

- Offer: terms, classes, students (with ID, emergency contact and medical notes), ZIMSEC and other examination entries, trips with consent, hostels and beds,  fee structure by grade and by day or boarding, discounts and bursaries, billing a term to families, arrears, SMS reminders, collection and enrolment reports, and lists to fit it to the school.
- Do not promise yet: a parent portal or app, exam results and report cards, timetables, staff attendance, or automatic bank reconciliation of parents' payments by student.
- Everything shown is in the user guide: sections 112 (Lists) and 113 (School fees).
