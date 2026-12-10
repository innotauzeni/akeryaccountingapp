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

## Still needed for very large organisations

In rough order of importance:

1. **Try single sign-on against the real provider of the first large customer** (each differs in small ways, such as which claim holds the email address), and add **SAML** if a customer's provider offers only that.
2. **Segregation-of-duties reports** (who can both create and approve), and sign-off of period close.
3. **Consolidation** across several companies of a group.
4. **Archiving** of old years, and a tested restore time for a large database.
5. **Load testing at real scale** (hundreds of simultaneous users, millions of lines), with the database on its own server and tuned.
6. **A security review** by an outside party.
7. For production: ordered stages per recipe, planning what to buy, standard costs and variances, quality checks.

None of these is hard to start; each needs a real customer's requirements to get right.
