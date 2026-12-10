# Step 1: The organisation, the company and the branches

## Create the organisation

On the sign-in page choose **Create a new organisation**. It is a short wizard.

![Step 1: the organisation and its first company](../images/onboarding/02-create-organisation.png)

1. **Organisation.** Give the name of the organisation (the group, or the business if it is one company), the name of the first company (leave empty to use the same name), the type of business, and the **base currency**.
2. **About you.** Your name and email address. You become the administrator.

![Step 2: the administrator](../images/onboarding/03-your-details.png)

3. **Verify.** Only when the platform has an email provider: a six-digit code is emailed to you. It lasts ten minutes and allows five tries.
4. **Secure.** Choose a password of ten characters or more. The strength bar tells you if it is weak. Check the summary and press **Create account**.

![Step 3: a password, with a strength meter](../images/onboarding/04-password.png)

You get a company, a branch called *Head Office*, and the **Super Admin** role.

> WARNING: The base currency chosen here is permanent for that company. A company that trades in USD but keeps books in ZWG, or the reverse, must decide now. If in doubt, ask the client's accountant which currency their statutory statements are in.

> TIP: Create the organisation using the client's administrator's own email address, not yours. The administrator owns the data. You can be added afterwards as a user.

> WHY: A person should own their own account. If you create it with your email, the client cannot reset their own password and you become a permanent dependency.

The system limits sign-ups to five organisations an hour from one computer, to stop abuse. When setting up several clients in a row from one office, allow for it.

## The company profile

Go to **Organisation → Companies**, open the company and choose **Edit company**. Complete everything.

![The companies of an organisation](images/s03-companies.png)

| Field | Where it shows |
|---|---|
| Trading name | Heading of printed documents, with the registered name beneath |
| Address, phone, email, website | Printed heading |
| TIN, VAT number, BP number | Printed heading; sent to the tax authority on fiscal invoices |
| Tax clearance number and expiry | Marked **Expired** on the profile when past |
| Trade licence | Profile |
| Logo | Menu and printed documents (needs permission for General Settings) |

> WHY: The TIN and VAT number are legal requirements on a tax invoice. A client who forgets them finds out when a customer rejects an invoice.

## Branches

Go to **Organisation → Branches** and add every place the company trades. Head Office exists already. For each branch give a code (short, used in document numbers, for example HRE, BYO), a name, and, if the branch should print its own details instead of the company's, its trading name, address, two phones and two emails.

![Branches of a company](images/s04-branches.png)

Only one branch is the head office; ticking it on another moves it.

> WHY: Branches matter at the start because documents carry the branch code, stock and cash are kept per branch, and the numbering can be separate per branch. Adding a branch later is easy; moving an existing document to another branch is not.

### Branch or cost centre?

Use a **branch** when something has its own stock and cash. Use a **cost centre** (Chapter 19) when you only want to see the profit and loss of a department or project that shares a branch's stock and cash. If the client says "we want to see how the canteen does", that is a cost centre.

## More than one company

If the client has several legal entities, create each company from **Organisation → Companies → Add company**. Each company gets its own base currency, chart of accounts, fiscal years, tax codes and so on. Switch between them with the company button at the top right.

> NOTE: A new company starts with no branches. Add its head office branch under **Branches** after switching into it, and give people access to it (Chapter 10).

> TIP: To save time, set up the first company completely, and for the others repeat the same steps. The chart of accounts can be loaded from the standard chart each time.

## What you have after this step

- An organisation with an administrator.
- A company with its legal details and a base currency.
- One or more branches.

Nothing can be posted yet. Next comes the money set-up.
