# Large organisations: what was measured and what is left

## Measured

A test company was filled with the same requests the screens make, 8 at a time: 300 customers, 100 suppliers, **4,000 posted invoices**, **3,000 cash entries** and **1,500 posted journals** (about 20,000 ledger lines). Then each screen was timed (best of three, one server, one database, a laptop).

| Screen or report | Time |
|---|---|
| Trial balance, profit and loss, balance sheet, profit by year | 20 to 30 ms |
| Customer and supplier ageing | 25 to 150 ms |
| Invoice, journal, customer and receipt lists (first page, last page, search) | 60 to 175 ms |
| Audit trail, first page | 125 ms |
| General ledger of one account (4,500 lines) | 750 ms |
| General ledger of all accounts (20,000 lines) | 1.2 s |
| VAT return for the year | 1.2 s |
| Creating and posting an invoice | about 40 to 50 ms each |

The core reports are fast because balances are kept per account per day as documents are posted, so a report adds up days, not documents.

Run it again at any time (it takes a few minutes and fills a throwaway company): `node tests/volume-test.mjs [invoices] [cashEntries] [journals]`.

## The CRM with 30,000 leads (measured)

A throwaway company with 30,000 leads (several statuses and sources) on this development computer, through the API:

| What | Time |
|---|---|
| Scoring all 30,000 leads, once (the first "best first" page, or in the background shortly after the update is installed) | 17 to 20 s |
| A page of 50 leads, "best first", afterwards | about 0.4 s |
| Page 400 of the list, newest first | about 0.3 s |
| Searching the 30,000 by name | about 0.4 s |
| Filtering them to "hot" | about 0.4 s |
| The sales overview (counts, forecast, sources, people, risks) | about 0.7 s |
| The pipeline board | under 0.1 s |

Scores are kept on each lead, refreshed whenever a lead, a deal or a follow-up on it changes, and again every night (and unscored leads are picked up in the background within an hour). The test is `tests/crm-scale-smoke.mjs`. **Not measured:** more than 30,000 leads, hundreds of thousands of follow-ups, and many people using the lists at the same moment; and the pick lists on the Pipeline, Follow-ups and AI Assistant screens show only the 200 newest leads.

## Found and fixed by that test

- **First use of a document type by several people at once failed** (customers, invoices, cash entries in a new company). Numbering is now created with the company, and for existing companies by a one-off migration.
- **A request that loses a database lock fight is run again** (up to three times) instead of showing an error.
- A test now covers it: `tests/concurrency-smoke.mjs`.

## Added for security

- **Two-step sign-in** with an authenticator app and recovery codes, and an administrator reset (guide section 65).
- **Compulsory two-step sign-in** for a whole organisation, enforced by the server, with a list of who has not yet set it up (section 67).
- **Single sign-on** with OpenID Connect (Microsoft Entra ID, Google Workspace, Okta): checks of the signature, issuer, audience, expiry and a one-time value; nobody is created by signing in; and an optional compulsory mode that cannot be switched on before a first success (section 68). Tested against a stand-in identity provider, including forged, expired, mismatched and replayed answers. **It has not yet been tried against a real Entra, Google or Okta tenant.**

## Several application servers

Two copies of the application on one database now work together (hosting guide, "More than one server"):

- Scheduled jobs (nightly backup, webhook delivery, clearing old rows) run on one server at a time, using a lock kept in the database. Webhooks went out exactly once across two servers in the test, and a backup set to fire on both every ten seconds ran once.
- A change to what a role may do reaches the other server in a second or two, instead of when its memory expires (ten minutes).
- A sign-in or refresh made on one server is accepted by the other, and twelve invoices created and posted on alternating servers got twelve consecutive numbers.
- Found and fixed on the way: times written in UTC were read back as if they were local (the Database Backups page was two hours out on a server not on UTC), and my first version of the job lock let the holder take it again, which would have repeated a nightly job.
- The tests are `tests/cluster-smoke.mjs` (two servers needed) and, for the time fix, `tests/backup-smoke.mjs`.

**Not covered:** more than two servers (nothing suggests a limit), a database that is replicated (the application writes and reads one database), and a server that dies halfway through a request (that request fails and is retried by the person).

## Large reports

- The **general ledger** no longer stops at 20,000 entries. When a period holds more lines than `app.reports.inline-lines` (default 2,000; environment `APP_REPORTS_INLINE_LINES`), the screen shows the totals of every account and each account's entries are fetched a page at a time (`/api/reports/ledger?page=&size=`, up to 5,000 a page). The running balance is worked out in the database over all entries, so every page carries the right balance.
- **Report downloads** (`/api/report-jobs`): the whole general ledger, or a list of any kind of trade document, is prepared in the background as a compressed CSV (up to 5,000,000 rows, a period of up to 5 years), kept in the database in 1 MB pieces for 7 days, and streamed to the person who asked for it. Two at a time per user; stuck jobs are marked failed after 3 hours. It works with several servers because the file is in the database.

## Backup and restore time (measured)

A copy of the database grown to 2.9 million ledger lines (714 MB of tables) on this development computer, default MySQL settings:

- **Backup** (what the nightly backup does, compressed): 13 seconds, a 44 MB file.
- **Restore** from that file: 7 minutes 19 seconds (about 100 MB of table data a minute). Restoring is slow because every row and index is rebuilt; it is not proportional to the size of the file.

So plan for roughly **one minute of restore per 100 MB of database** on a modest machine, and test it on your own server before relying on it. Restore is faster with the database on fast disks and with `innodb_flush_log_at_trx_commit=2` and a bigger `innodb_buffer_pool_size` for the duration of the restore.

## People at once (measured)

`node tests/load-test.mjs [people] [seconds]`: ten organisations, each person reading reports and lists and posting receipts, with a pause of up to a second between actions. Everything ran on one 8-core development laptop together with the test program and MySQL on its default small settings, so these figures are a floor, not a ceiling.

| People at once | Median | Slowest 5% | Failed |
|---|---|---|---|
| 50 | 110–190 ms (a receipt 550 ms) | under 1.4 s | 0 of 1,816 |
| 200 | 0.7–2.2 s (a receipt 1 s) | 5–7 s | 0 of 2,631 |

About 60–90 requests a second is where this laptop tops out; beyond that people simply queue, and nothing fails. A bigger database connection pool did not help here (the computer's processor was the limit), so the default was kept. On a real server, give the database its own machine, raise `innodb_buffer_pool_size` to most of its memory, and run two or more application servers (see HOSTING.md).

## Lending with many branches

Loan officer on every loan; a snapshot of where each loan stands (refreshed nightly by one server, or on demand); portfolio at risk by branch, officer and product; a paged collections list with follow-up notes and promises; provisioning by days-late group, posted per branch; write-off against the allowance; recoveries; and repayments from a branch's collections sheet. Measured on 15,003 running loans (45,000 instalments): refresh 13 s, summary 0.4 s, arrears list pages 0.4–0.5 s. The refresh holds a company's loans and instalments in memory, so a book of several hundred thousand loans would need the refresh done in batches. Branch authority and the life of a loan: limits for each branch (a loan, the branch's book, a client's total debt and count of loans), referral to head office with approval that lets the branch lend a loan beyond its limits, rescheduling with carried interest and penalties (undoable, capped per loan), penalty waivers, moving a loan between branches with inter-branch clearing, and borrower groups with their own portfolio at risk. A rescheduled loan keeps a higher risk grade for a set period; part write-offs; top-up (a new loan settling an earlier one); credit insurance with premiums, remittance and claims; and a group rule that stops new lending while a member is late. Not built: collecting a late member's debt from the rest of the group, and restructuring with new fees.

## Still needed for very large organisations

In rough order of importance:

1. **Try single sign-on against the real provider of the first large customer** (each differs in small ways, such as which claim holds the email address), and add **SAML** if a customer's provider offers only that.
2. **Sign-off of period close** (the segregation-of-duties report is built: Security → Separation of duties).
3. **Consolidation eliminations**: the group trial balance is built (Reports → Group consolidation); automatic removal of dealings between group companies, and averaging rates for profit and loss, are not.
4. **Archiving** of old years (not built: today every year stays in the live tables; the daily balances keep reports fast, but the tables only grow).
5. **Load testing at real scale** on separate machines (the test below shares one laptop between the test program, the application and the database): hundreds of simultaneous users, millions of lines, the database on its own server and tuned.
6. **A security review** by an outside party.
7. For production: **built**: planning what to buy (Manufacturing → Material planning) and standard costs with variances. **Not built**: ordered stages per recipe (each with its own work centre and time), and quality checks with hold and release of batches.

None of these is hard to start; each needs a real customer's requirements to get right.
