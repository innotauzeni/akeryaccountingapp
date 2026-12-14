# Demonstrating the CRM, from first lead to money in the bank

For whoever presents Akery Accounting to a company that wants to use it. It gives you a 30-minute script that follows one customer all the way: a message arrives, it becomes a lead, a deal, a quotation, an invoice and a payment, and the manager sees all of it on one page. Each step says what to **do** on screen and what to **say**.

> The screenshots here were taken on a demonstration company. The AI wording in them came from a stand-in for the AI service, so with the real AI the words will differ; the layout and the buttons are the same.

## 1. Before the meeting

### What you need
- A computer connected to the system you will show, signed in as an administrator.
- The **system owner** has saved the AI key (**Settings → Document Designer**, at the bottom). If it is not saved, everything works except the AI buttons; the **AI assistant** tab and the **Ask AI to read this** button only appear when it is on. Test it once the day before.
- A second browser window signed in as a salesperson, if you want to show that people see only what their role allows.
- A WhatsApp message to paste (see step 4). Use a real example from the company you are visiting if you can.

### Choose your demo data

| | Their own data (best) | The demonstration company |
|---|---|---|
| What | Ask them for 15 to 20 of their leads in a spreadsheet beforehand: name, contact, phone, email, source, notes. Import them live in step 3. | A ready company with three salespeople, 18 leads, 16 deals, customers and an unpaid invoice. |
| Why | They see their own customers on the screen. It is far more convincing. | You can show every feature, including wins, losses, quiet deals and the overview. |
| How | Create their company (**Create a new organisation**) and use **Import from file**. | Run the seed script, below. |

**Making the demonstration company.** From a computer with the project folder and Node installed:

```
node tools/demo/crm-seed.mjs --api https://YOUR-SERVER --company "Bulawayo Building Supplies" --email admin@demo.example
```

It prints the three logins and a random password at the end (write it down; it is not stored). Everything in it is invented.

> The overview shows win rate, how long a sale takes, monthly results and quiet deals only when the records have a history. On a live server the demo records are all created today, so those parts are thin. To get a full picture, run the script on a **development** computer and add `--spread` (it moves the dates of the demo records into the past by editing the development database directly). Never use `--spread` on a live database.

## 2. The 30-minute plan

| Minutes | Step | What it shows |
|---|---|---|
| 0 to 3 | Open with their problem | Why a CRM at all |
| 3 to 7 | Step 1. The overview | The manager's Monday morning |
| 7 to 12 | Step 2 and 3. Leads and importing | Nothing gets lost |
| 12 to 15 | Step 4. A message becomes a lead | Saves typing (AI) |
| 15 to 20 | Step 5. Working a lead | History, notes, a brief, a message |
| 20 to 25 | Step 6. The pipeline and a quotation | From deal to quote |
| 25 to 29 | Step 7. Quotation to invoice to payment | The link with the books |
| 29 to 30 | Close | What happens next |
| +7 | Step 9. Large companies | Leads from the website, discount control, email replies, big lists |
| +5 | Step 8. Bigger teams | Who sees what, targets, the morning email (for companies with many salespeople) |

### Open with their problem (3 minutes)

**Say:** "How do you keep track of people who ask you for a price? Where do you write it down? When someone says 'call me next week', who remembers?" Let them answer. Most will say a notebook, WhatsApp or memory.

**Say:** "I will show you one customer, from the first message to the money in the bank, and then what the owner sees every Monday morning."

## 3. The steps

### Step 1. The overview: the manager's Monday morning

**Do:** open **CRM → Overview**.

![The sales overview](images/crm/crm-overview.png)

**Say:**
- "This is the whole sales picture on one page. There is 101,000 in the pipeline, and 47,860 of it is likely to close, because each deal is counted by its chance of winning."
- "We won 3 and lost 2 in the last 90 days, a win rate of 60%. A sale takes about 18 days."
- "These are the deals that need a push: the safari camp quote has not been touched for 75 days. Without this page, nobody would notice."
- "Referrals are our best source: 40% became customers. Facebook gave us two leads and no customers, so I would spend my time elsewhere."
- "Under People you can see each salesperson's open deals, wins, and whether their follow-ups are up to date."

**Do:** if AI is on, click **Ask AI to read this**.

![The AI reads the pipeline](images/crm/crm-ai-read.png)

**Say:** "It reads these figures and tells me where to spend the week. It is a suggestion, not an order, and it only sees these figures, not your books."

### Step 2. Leads, and why the score matters

**Do:** open **CRM → Leads**.

![The leads list with scores](images/crm/crm-leads.png)

**Say:**
- "Every lead has a score from 0 to 100, worked out from simple rules: Do we have a phone and email? Did it come from a referral? Has anyone spoken to them lately? Is there a deal on the table? The best leads are at the top."
- "**Hold the mouse over a score** and it tells you why." (Do it.) "Nothing is hidden."
- "Type a name in the search, or pick *Hot* in the filter, and you get the people to call today."
- "Each lead has an owner, so there is no argument about whose customer it is. The manager can give it to someone else here."

**Do:** click **+ New lead**, type the name of someone already in the list and a phone number.

**Say:** "It warns me that I already have this person, even when the phone is written a different way. That is how customers get two salespeople chasing them."

### Step 3. Bringing in what they already have

**Do:** click **Import from file**, **Download a template**, show the headings, then choose their spreadsheet (or the sample file).

**Say:** "Your leads are probably in Excel or in your head. Save the sheet as CSV and load it. People you already have are skipped, and it tells me which rows it skipped and why. 1,000 at a time."

### Step 4. A WhatsApp message becomes a lead (AI)

**Do:** open **CRM → AI Assistant**. Paste a real-looking message into **Add a lead from pasted text**, for example: *"Hi, this is Rudo from Moyo Bakery. Please quote me for 200 kg of flour. My number is 0715550101"*. Click **Read it**.

![The AI assistant page](images/crm/crm-assistant.png)

**Say:**
- "Customers do not fill in forms; they send a WhatsApp message. I paste it, and it picks out the name, phone and what they want. I check it, change what I like, and add the lead."
- "If I already had them, this yellow box would warn me."

### Step 5. Working a lead: history, notes, a brief and a message

**Do:** on **Leads**, click **Hwange Lodge Group**.

![A lead's history](images/crm/crm-lead-history.png)

**Say:** "Everything about this customer in one place: every note, call and change. When a salesperson is away or leaves, the next person sees the whole story."

**Do:** type a note ("Spoke to Mr Sithole, wants the roofing priced before Friday") and click **Add note**. Then click the **AI assistant** tab and **Brief me**.

![The AI brief](images/crm/crm-lead-brief.png)

**Say:** "It reads the notes and tells me where this stands and what to do next. If I like a step, **Add to follow-ups** puts it in my diary. It only suggests; I decide."

**Do:** under **Write a message** choose *Email*, *Send a proposal*, click **Write it**.

![A message written for the customer](images/crm/crm-lead-message.png)

**Say:** "It writes the message for me. I read it, change it, and send it by email, or I choose WhatsApp and it opens WhatsApp with the message ready. I always press send myself."

### Step 6. The pipeline, and a quotation

**Do:** open **CRM → Pipeline**.

![The pipeline](images/crm/crm-pipeline.png)

**Say:**
- "Each card is a deal. I drag it as it moves forward. The red **Late** tag means the date I promised has passed; the amber **Quiet** tag means nobody has touched it for two weeks."
- "Every card has a **next step**, so I never open a deal and wonder what happens now."

**Do:** drag a deal to **Lost**. A box asks why. Type "Price: a competitor was cheaper".

**Say:** "I have to say why we lost, and these reasons appear on the overview. After a few months you will know whether you are losing on price, on timing or on service."

**Do:** on a deal for a customer, click **Make quotation**.

**Say:** "One click makes the quotation from the deal, and the deal remembers it. For a lead that is not yet a customer, first press **Make customer**."

### Step 7. From quotation to invoice to payment

This is where the CRM joins the accounting, so nobody types the customer twice.

**Do:** follow the deal through these screens:

1. **Sales → Quotations:** open the quotation, enter the items and prices, **Mark as sent**.
2. When the customer agrees: **Accepted: make a sales order**, then **Confirm order**.
3. **Deliver goods** from the order (this takes stock out and posts the cost).
4. **Delivery Notes → Create invoice**, then **Post** the invoice.
5. **Receipts:** choose the customer and bank, enter the amount, post.
6. Back in **CRM → Leads**, click the customer's name.

![The customer, with what they owe](images/crm/crm-customer.png)

**Say:** "The same customer is now in the books. I can see what we have invoiced them, what they still owe, and their open deals, on one screen. The salesperson knows not to sell more to someone who has not paid. The owner sees the same figures in the accounts, because it is the same system."

**Do:** show the **Customer Ageing** report briefly if time allows, then back to **CRM → Overview** to show the won deal included in the figures.

### Step 8. For a bigger team: who sees what, targets and the morning email (add 5 minutes)

Show this to any company with more than a handful of salespeople, or where the owner worries about staff taking customers away.

**Do:** sign in as a salesperson (in a second browser window) and open **CRM → Leads** and **Overview**.

![A salesperson sees only their own leads](images/crm/crm-own-leads.png)

![A salesperson's overview says so](images/crm/crm-own-overview.png)

**Say:** "Farai sees six leads, his own. He cannot see Rudo's customers, and the overview says so at the top, and every figure on it is Farai's alone. The owner and managers see everything. You choose for each role: only their own, their team's, or everyone's."

**Do:** back as the administrator, open **CRM → Teams and Targets**.

![Teams, targets and the morning email](images/crm/crm-team.png)

**Say:**
- "Rudo leads the Bulawayo team, so he sees his own work and Farai's. Nobody else's. I choose who is in the team and who leads it."
- "Each person has a monthly target. I can set it for the whole year in one go. The bars show how much they have won against it."
- "Every morning each salesperson gets one email: what is overdue, what is due today, and which of their deals are going cold. Nobody gets an email when there is nothing to say. I can see what mine would say right now." (Click **Show me what mine would say today**.)

**Do:** back on **Overview**, point at **This month's target**.

![Targets on the overview](images/crm/crm-overview-targets.png)

**Say:** "The owner sees the company against its target and each person against theirs. A salesperson sees only their own."

### Step 9. For a large company: leads from the website, discount control, replies, and big lists (add 7 minutes)

Show this to a company with a website that gets enquiries, a price list with discounts to control, or tens of thousands of customers.

**Leads that arrive by themselves.** **Do:** open **CRM → Teams and Targets** and scroll to **Lead forms**. Click **Make the form**, name it, choose "The team Bulawayo sales, in turn", and show the code that appears.

![A form for the website, with its code](images/crm/crm-forms.png)

**Say:** "Paste this on your website. When someone fills it in, a lead appears by itself, with what they wrote, and a call to make today. Each new lead goes to the next salesperson in the team, so nobody is favoured and nothing waits for someone to type it in. If the person is already a customer, it adds a note to them instead of making a duplicate."

**Do:** open **CRM → Leads** and point at the newest leads from "Website form".

**Discount control.** **Do:** open **CRM → Pipeline**. The yellow box at the top shows a discount waiting for the manager; click the deal, then **Items and discount**.

![A discount waiting for approval](images/crm/crm-approvals.png)

![The items on the deal, and the approval](images/crm/crm-deal-items.png)

**Say:** "The company decides the biggest discount a salesperson may give: here, 10%. This deal has 14%, so it cannot be quoted or won until a manager approves it. The manager sees the items and the total, and approves or refuses with a reason. A salesperson can never approve their own deal. The quotation is made from these same lines, so the price the manager approved is the price the customer gets."

**Replies from customers.** **Do:** open **Hwange Lodge Group** in **Leads**.

![A customer's reply filed on the lead](images/crm/crm-email-reply.png)

**Say:** "The customer replied to our quotation by email. The reply is already here, on their record, without anyone copying it. Anyone who picks up this customer next month can see the whole conversation. It works with the mail service you already use, which passes the replies on to a private address."

**Big lists.** **Do:** open **CRM → Leads**, type part of a name or phone number in the search, pick **Hot** in the filter, and use **Next**.

![The leads list: search, filter, order and pages](images/crm/crm-leads-paged.png)

**Say:** "This company has 18 leads. We have tested the same screen with 30,000: a page opens in under half a second, search and filters just as fast, and the overview in under a second."

### Close (1 minute)

**Say:** "That was one customer from the first message to the bank. Tell me how many leads you get a week, and who follows them up, and I will show you how this fits your business."

**Do:** agree the next step (section 5 below) before you leave.

## 4. Questions you will be asked

| They ask | Answer |
|---|---|
| "Is our data safe if it goes to AI?" | The AI is optional. Only the text of the one record you ask about is sent, never your books, other customers or passwords, and only when someone presses an AI button. An administrator can take the **AI Assistant** permission away from anyone, or from everybody, under **Roles**. Tell them the data goes to Anthropic, the company that makes Claude, and check Anthropic's current data terms before you quote what they do with it. |
| "Can the AI send messages by itself?" | No. It writes a draft; a person reads it and presses send. It also never changes a record on its own. |
| "What if the AI is wrong?" | It can be, so every answer is shown for checking. The AI is told to use only what is in the record. The score and the overview are not AI: they follow fixed rules you can read. |
| "Who can see what?" | Everything in CRM belongs to the selected company. For each role you choose how much of the sales work a person sees: only their own, their team's, or everyone's. Each person's menu also depends on their role: you can let a salesperson add and edit leads and deals but not use the AI, or see the overview but not give leads to others. |
| "Can a salesperson take our customers with them?" | They see only the leads and deals given to them, so they cannot browse your whole customer list. Importing and exporting follow their permissions, and every change is in the audit log. A manager can give their leads to someone else the day they leave. |
| "We have 50,000 customers. Will it cope?" | We tested the lists with 30,000 leads on an ordinary computer: a page, a search or a filter takes under half a second, and the overview under a second. The first scoring of that many leads takes about 20 seconds, once, in the background. We have not measured beyond 30,000, so test your own numbers during the pilot. |
| "Can leads come from our website or Facebook form?" | Yes: any form that can post to an address makes a lead, shared out among your team in turn, with a call due the same day. Duplicates are noted, not doubled. |
| "Can we control discounts?" | Yes: you set the biggest discount a salesperson may give. Above it, a manager must approve before the deal can be quoted or won, and nobody approves their own deal. |
| "Can customer emails be kept with the customer?" | Yes, if your mail service can pass incoming mail to a web address (Postmark, Mailgun, SendGrid, or an automation such as Zapier or Make). Replies from customers are filed on them. We do not read mailboxes ourselves. |
| "Can we switch the AI off?" | Yes: for your whole company under Teams and Targets, or for individual people by role. You can also lower how often it may be used. |
| "Can we set sales targets?" | Yes: a target each month per person and for the company, shown against what has been won. |
| "Will the team be reminded?" | Yes: each morning one email to each salesperson with what is overdue, due today or going cold, and a count in the bell at the top of the screen. |
| "Can we move our spreadsheet in?" | Yes, with **Import from file**, 1,000 rows at a time, with duplicates skipped. |
| "Does it work with WhatsApp?" | It opens WhatsApp with the message filled in, and it can read a pasted WhatsApp message into a lead. It does not read your WhatsApp by itself. |
| "What does the AI cost?" | The system owner's key pays for it. Each organisation is limited to 60 AI requests an hour. Decide your own price for it. |
| "Can we try it first?" | Yes. Create their company, import their leads, and let two people use it for a month, as in the pilot in the pre-launch checklist. |

## 5. After they say yes: getting them started

1. **Create the organisation** and its company (and branches, if they have them). Set the currency.
2. **Create the users and roles.** Three levels: **Sales rep** (only their own work), **Team leader** (their own and their team's, and can set targets for the team: add *See my team's* and *Teams and Targets: edit*) and the manager or owner (*See everyone's*). A suggested **Sales rep** role: CRM Pipeline, Leads and Follow-ups (view, create, edit), Overview (view), **AI Assistant** (view), Customers (view, create) and Quotations (view, create). Give the owner or manager all of CRM. Leave the AI permission off for anyone who should not use it.
3. **Make the teams** under **CRM → Teams and Targets**, choose a leader for each, and set this month's targets. Switch on the morning email once their company email is set up.
4. **Import their leads** from their spreadsheet. Give each lead an owner.
5. **Add their open deals** (or ask each salesperson to add their own). Set a next step on each.
6. **Set the habits** in the first week: every conversation gets a note; every deal has a next step; the manager opens the **Overview** on Monday.
7. **Review after two weeks:** are the follow-ups being done? Are there deals marked *Quiet*? Which source gives customers? Adjust.
8. **Connect the accounts:** make sure they know the route from **Make customer** to **Quotations** to invoice to receipt (step 7), so the books stay right.

## 6. When something does not work on the day

| Problem | Likely cause and fix |
|---|---|
| No **CRM** menu | The user's role has no CRM permissions, or the module is hidden for the company. Check **Roles**, and (system owner) **Menu Setup**. |
| No **AI assistant** tab or **Ask AI** button | The AI is not switched on (system owner: **Settings → Document Designer**, AI key at the bottom), or the user lacks the **AI Assistant** permission. |
| "AI is not set up on this system yet" | The same: the key is missing or switched off. |
| "Your organisation has used the AI assistant a lot this hour" | The limit of 60 an hour was reached. Wait, or show the rest without it. |
| "The AI service could not be reached" | No internet from the server, or the AI service is busy. Carry on without it and try again later. |
| **Make quotation** is missing | The deal is for a lead, not a customer. Press **Make customer** on the lead first. The user also needs permission to create quotations. |
| Import skipped rows | The page lists each row and why (no name, bad email, or already in the system). |
| The overview looks empty | It shows what the data holds. A new company has no history; use their imported leads, or the demonstration company. |
