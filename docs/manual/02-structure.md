# How the system is organised

Before setting anything up, you need to know the boxes the system puts things in. Setting up a client wrongly at this level is the hardest mistake to repair later.

## Organisation, company and branch

FLOW: Organisation -> Company -> Branch -> Transaction

**An organisation** is the client: the account that owns everything. Users, roles, the audit trail and settings that apply to everyone sit here. One organisation never sees another.

**A company** is a legal entity with its own books: its own chart of accounts, fiscal years, tax numbers, customers, suppliers, products and balances. An organisation has one company or several. A group such as *Zambezi Foods Group* might have *Zambezi Foods (Pvt) Ltd*, *Zambezi Transport (Pvt) Ltd* and *Zambezi Properties (Pvt) Ltd* as three companies in one organisation.

**A branch** is a place where the company trades: a head office, a shop, a depot, a mine, a farm. Each branch has its own stock, its own cash, its own document numbers, and sees its own transactions. The company is the sum of its branches.

![The companies of an organisation](images/s03-companies.png)

![The branches of a company](images/s04-branches.png)

> WHY: Branches exist because a manager of a shop needs to see his shop, not the whole company, while the owner needs to see everything together. Companies exist because the law, the tax authority and the bank treat each legal entity separately, and their books must be separate. If you put two legal entities in one company, you cannot produce a trial balance, VAT return or balance sheet for each.

### Choosing where you work

At the top right of every screen is a button showing the company and branch you are working in. Click it to change.

- **A single branch.** You are working inside that branch. You can enter transactions. Lists and reports show that branch only.
- **Company-wide (all branches).** You are looking at the whole company. This is for viewing and for reports. You cannot enter a transaction here, because a document must belong to one branch.

> TIP: When a button seems to do nothing, or a screen says *Select a branch to add*, you are in the company-wide view. Choose a branch.

### When to make a second company

Make a second company when the two parts of the business have different owners, different tax registrations, or must produce separate financial statements. Make a branch when it is one legal entity trading from another place.

| Situation | Use |
|---|---|
| One company with a shop in Harare and a shop in Bulawayo | One company, two branches |
| A holding company and its subsidiaries | One organisation, several companies |
| A business that wants a separate profit and loss for a project or department | One company, with **cost centres** (Chapter 19), not branches |
| A person who runs a food factory and a rental property business, separate companies in law | Two companies in one organisation |

A company's **base currency**, the currency its books are kept in, is fixed when the company is created. Choose it carefully (Chapter 7).

## People: users, roles, permissions and access

FLOW: User -> has a Role -> in a Branch (or all branches) -> Role is a list of Permissions

**A user** is a person who signs in. A user belongs to an organisation.

**A permission** is one thing a person may do: *view invoices*, *create invoices*, *post journals*, *approve pay runs*. There are several hundred, listed in the reference chapter.

**A role** is a named bundle of permissions that fits a job: *Cashier*, *Accountant*, *Branch manager*. You build roles to match the jobs in the client's business.

**Access** joins the three: it says *this user holds this role in this branch*. If the branch is left empty the role applies in all branches. One person can hold different roles in different branches: for example the manager of the East branch may be a *Branch manager* in East and only a *Viewer* in head office.

![A role is a list of permissions, set area by area](images/s16-roles.png)

![Users of an organisation](images/s17-users.png)

![Branch access: who holds which role where](images/s18-access.png)

> WHY: The three-part design (user, role, access) means that when a person changes job you change one line of access, not hundreds of individual settings. It also means you can answer the auditor's question "who could approve a journal in Bulawayo last March?" by looking at one screen.

### Rules that protect the system

- A person can only give permissions they hold themselves.
- The **Super Admin** role created with the organisation cannot be edited, so there is always someone who can do everything.
- People never see menus or buttons their role does not allow, and the server refuses the action even if someone finds the address.
- Passwords are stored as one-way hashes; five wrong passwords lock the account for 15 minutes.
- The system owner (the company that runs the system for many clients) is hidden from clients: in their audit trail the owner appears as *System support*.

Security and sign-in are covered in Chapter 10.

## Where things live

| Thing | Belongs to |
|---|---|
| Users, roles, access, sign-in policy, audit trail | The organisation |
| Chart of accounts, fiscal years, tax codes, exchange rates, posting accounts, customers, suppliers, products, loan products, numbering | The company |
| Stock, cash, tills, documents and their numbers | The branch |
| Approval rules | The company, with an optional branch |
| Document designs, settings such as colours and names | The organisation, a company or a branch; the most specific wins |

A setting can be made at the level of the whole organisation, one company or one branch. A value at branch level beats the company's, which beats the organisation's. For example, a branch may print its own trading name and phone number on invoices instead of the company's.

---pagebreak---

## Why the structure matters when you set up

Every set-up decision in Part 2 is about putting something in the right box.

- Chart of accounts, tax codes, fiscal years: **per company**. If you have three companies you set up three charts (they can be the same).
- Customers, suppliers, products: **per company**, shared by all its branches. A customer served by two branches is one customer.
- Stock, cash and tills: **per branch**. Moving stock from Harare to Bulawayo is a transfer, with a record on both sides.
- Roles and users: **per organisation**, so one person can work in several companies.

> WARNING: Do not make a separate organisation for each company of a group if the owner wants a consolidated view. The group report (Chapter 21) works across the companies of one organisation.
