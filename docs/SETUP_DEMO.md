# Setting up accounting, and showing a client how

Written for you, the person onboarding or showing the system to a new client. It goes with the setup video.

## 1. What is in the kit

| What | Where |
|---|---|
| The setup video (about 5 minutes) | `Akery-Setup-Video.webm` in `Desktop\Akery Demo Kit\Videos`, captions burnt in |
| Subtitles and narration | `Akery-Setup-Video.srt` and `Akery-Setup-Video-narration.txt` in `Subtitles and narration` |
| An empty organisation to practise on | `node tools/demo/setup-seed.mjs` |
| Record it again | `node tools/demo/record-setup-video.mjs --app ... --email ... --password ...` |

## 2. The whole process

### Step 1. Create the organisation
From the front page choose **Start free**: organisation name, company, currency, your name, email and password.

### Step 2. The Setup Assistant
The dashboard shows **Set up your accounting** until there is a chart of accounts (also under **Accounting, Setup Assistant**). Describe the business in ordinary words.

![The setup assistant](images/demo/setup-assistant.png)

Check the suggestions, the financial year and VAT, and press **Set it up**. Untick anything that does not fit. **Confirm the VAT rate with ZIMRA or an accountant.**

![Setup done](images/demo/setup-done.png)

### Step 3. Check the chart of accounts
**Accounting, Chart of Accounts.** Rename or add accounts to suit the business.

### Step 4. Module accounts
**Accounting, Module Accounts** shows where Fleet, Logistics, School fees, Rentals, Payroll and the till post. For each purpose you can **Load system accounts**, choose another account, or press **+ Own** to create one. A missing account shows in red.

![Module accounts](images/demo/setup-modules.png)

### Step 5. Customers, suppliers and what the business already has
Add customers and suppliers. Enter opening balances: a journal for the bank and cash (debit the bank, credit retained earnings or capital), and **Import opening balances** on the customers and suppliers screens for who owes and is owed.

### Step 6. Start recording
Invoices, receipts, bills, payments and the module screens post by themselves.

### Step 7. Look at the books
**Trial balance** (debits equal credits), **Profit and loss**, **Balance sheet**.

![Trial balance](images/demo/setup-trial.png)

## 3. Switching on Gemini (system owner)

1. Create an API key at Google AI Studio.
2. Sign in as the system owner, open **Accounting, Setup Assistant**, paste the key in **Gemini key** and save. The model box can be left empty.
3. From then on suggestions come from Gemini and are marked **Suggested by AI: check it**.

Only the description the client types is sent to Google, and the screen says so. Do not promise the suggestions are correct: the client checks them, and nothing is created until they press **Set it up**. Without a key, built-in rules make simpler suggestions.

## 4. What not to promise
The assistant is not an accountant or a tax adviser. It does not choose tax treatment, enter opening balances, or connect a bank.
