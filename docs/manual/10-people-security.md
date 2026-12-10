# Step 4: People, roles, approvals and security

The system is only as safe as the way people are set up. This step decides who can do what, who must approve what, and how people prove who they are.

## Designing roles first

Resist creating users first. Start by listing the *jobs* in the client's business, and what each job does in the system. Then build one role per job.

### A typical set of roles

| Role | Does | Must not |
|---|---|---|
| **Administrator** | Everything, set up users and roles | |
| **Accountant** | Journals, reports, reconciliation, period close, approve | |
| **Accounts clerk** | Enter invoices, bills, receipts, payments | Approve their own entries |
| **Cashier** | Receive and spend money, till | Journals, set-up |
| **Store keeper** | Receive goods, deliveries, stock counts and transfers | Prices, bank |
| **Sales** | Quotations, orders, customers | Post to the ledger |
| **Branch manager** | View everything in the branch, approve | Set-up |
| **Approver** | Approve only | Enter |
| **Auditor, owner (view)** | View all reports | Change anything |
| **Payroll officer** | Employees, pay runs (prepare) | Approve pay runs |
| **Loan officer** | Clients, applications, repayments | Approve large loans, write off |
| **Production supervisor** | Production orders and log | Prices and cost rates |

> WHY: The principle behind this list is **separation of duties**: the person who starts something should not be the person who approves or pays it. It is the most effective protection against both honest mistakes and fraud, and it is what auditors look for. The system includes a report that checks it (below).

### Building a role

Go to **Users & Security → Roles & Permissions** and choose **New role**.

![A role is a list of permissions, set area by area](images/s16-roles.png)

1. Give it a job name such as *Accounts clerk*, and say whether it is for all your companies or this one only.
2. For each area press **No access**, **View only** or **Everything**; or open the area and tick single permissions such as *Approve or reject journals*.
3. Save.

Each permission has a name like `AR.INVOICE.CREATE`: the area (AR), the screen (INVOICE) and the action (CREATE). The actions are View, Create, Edit, Delete, Approve, Submit, Post, Reverse, Receive, Export, Print, Fiscalise, Reset password. The reference chapter lists them all.

> TIP: Start roles from *View only* and add what the job needs. It is safer to add a permission when someone finds they cannot do something than to remove one after they have.

## Users

Go to **Users & Security → Users** and **Add**: name, email, a first password, and whether the user is active.

![Users of an organisation](images/s17-users.png)

- The **key** button sets a new password and signs that person out everywhere.
- The **shield** button removes a person's two-step sign-in, if they lose their phone.
- A user is never deleted, only made inactive, so the audit trail keeps its meaning.

## Access: giving a role in a branch

Go to **Users & Security → Branch Access** and **Add**: choose the user, a branch (leave empty for all branches) and a role.

![Branch access](images/s18-access.png)

- A person has **one role per branch**, or one role for all branches. To give someone two roles in the same branch, make a combined role.
- A person can hold different roles in different branches.
- Access is per company: a user working in two companies needs access in each.

> WHY: Branch access is what keeps a shop's staff inside their shop. A cashier in Bulawayo with access only there cannot even see Harare's invoices.

## Approvals

Go to **Approvals → Approval Matrix** and **Add** a rule.

![The approval matrix](images/s24-approval-rules.png)

A rule says: for this **document type** (journal, sales invoice, supplier bill, purchase order, pay run, loan application, budget and others), in this **amount range**, in this **scope** (a branch or the whole company), the document must pass these **steps**. Each step is approved by **roles** or by **named users**. The rule with the highest priority wins; a *default* rule applies only when no other does. By default nobody approves their own document.

Approvers act under **My Approvals** and are emailed if email is set up. The bell shows how many documents wait.

![My approvals](images/s25-approvals.png)

### Examples

| Document | Rule |
|---|---|
| Purchase order up to 1,000 | No rule: the store manager issues it |
| Purchase order over 1,000 | Step 1: Finance manager. Step 2 (over 10,000): Director |
| Journal over 5,000 | Accountant |
| Pay run | Director |
| Loan application over 2,000 | Credit committee role |

> WHY: Approval rules turn a policy ("we do not spend over 10,000 without the director") into something the system enforces. A document that needs approval cannot be posted without it, however determined the person entering it is.

Lending has two further layers on top: **branch lending limits** and **referral to head office**. Chapter 27 explains how they combine with the matrix.

## Separation of duties report

Go to **Users & Security → Separation of Duties**. It lists everyone who, through the roles they hold in one branch (including company-wide roles), can both start and approve the same thing.

![Separation of duties: people whose access lets them start and approve the same thing](images/s20-separation.png)

It checks 17 pairs: for example enter and approve a journal, raise and approve an invoice, enter and approve a supplier bill, create a supplier and pay one, add an employee and approve the pay run, capture and approve a loan, approve and pay out a loan, manage users and post journals. Each finding has a risk (high, medium or low) and says whether one role holds both, or two roles combine.

To fix a finding: take one permission from that person, or give it to someone else. If the client is small enough that one person must do both, record the risk as accepted.

> TIP: Run the report at the end of set-up, and again every quarter. It takes a minute and is one of the best things you can show an auditor.

## Sign-in policy: two-step and single sign-on

Go to **Users & Security → Sign-in Policy**.

![Sign-in policy](images/s19-signin-policy.png)

### Two-step sign-in

Each person turns it on for their own account in **My profile → Two-step sign-in**. They scan a picture with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy), type the six-digit code and keep their **ten recovery codes** somewhere safe. After that, signing in asks for the password and then a code.

The administrator can make it **compulsory** for everyone. The screen first lists who has already set it up, so people can be asked beforehand. Once switched on, anyone who has not set it up can open only their profile page until they do. It is enforced by the server.

> WHY: A password can be guessed, reused or stolen. A second step defeats the common attacks. For a client who handles other people's money, make it compulsory for everyone.

### Single sign-on

For organisations that manage people in Microsoft Entra ID, Google Workspace, Okta or another OpenID Connect provider.

1. In the identity provider, register a new web application. Give it the **redirect address** shown on the screen. It gives you a **client id**, **client secret** and **issuer address**.
2. Enter them, with the **email domains** your people use, and save. The issuer is checked at once.
3. Add each person under Users with their company email. Single sign-on matches by email; **nobody is created by signing in**.
4. People type their email on the sign-in page and choose **Sign in with your company account**.

After one person has signed in successfully, **Compulsory** can be ticked, and passwords stop working for everyone. It cannot be ticked before the first success, so a wrong setting cannot lock everyone out.

> NOTE: Single sign-on has been tested against a test provider. Confirm it against the client's real tenant during set-up, and allow time for their IT department to register the application. SAML is not offered.

## Sessions, login history and audit

- **Active Sessions** shows who is signed in, from where, and lets an administrator end a session.
- **Login History** lists every sign-in and failed attempt with device, address and duration. Tick **Only unusual** to see new devices and places.
- **Audit Trail** shows each change as *field: before → after*, with the user, address and device.

![The audit trail](images/s22-audit.png)

Users are warned and then signed out after 30 minutes without activity (changeable under General Settings).

## What you have after this step

- Roles for every job, agreed with the client.
- Users, each with access in the right branches.
- Approval rules for the client's spending policy.
- A separation of duties report with no unexplained findings.
- Two-step sign-in set up and, if agreed, compulsory; single sign-on if wanted.

---pagebreak---

## Why this comes before master data

You could load customers and products first, but a person must be able to enter and check that data. Roles and users give the client's own staff the means to take over the entering from you, and approvals protect the opening balances from the first day.
