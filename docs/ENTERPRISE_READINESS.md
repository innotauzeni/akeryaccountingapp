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

## Still needed for very large organisations

In rough order of importance:

1. **Try single sign-on against the real provider of the first large customer** (each differs in small ways, such as which claim holds the email address), and add **SAML** if a customer's provider offers only that.
2. **Several application servers.** The system keeps small caches in memory and runs its nightly jobs (backups, webhook delivery) on every server, so a second server needs those made cluster-safe first. It has been tested on one server only.
3. **Large reports and exports in the background**, and paging the general ledger. A year of a very busy company (hundreds of thousands of lines) would be slow and heavy in the browser.
4. **Segregation-of-duties reports** (who can both create and approve), and sign-off of period close.
5. **Consolidation** across several companies of a group.
6. **Archiving** of old years, and a tested restore time for a large database.
7. **Load testing at real scale** (hundreds of simultaneous users, millions of lines), with the database on its own server and tuned.
8. **A security review** by an outside party.
9. For production: ordered stages per recipe, planning what to buy, standard costs and variances, quality checks.

None of these is hard to start; each needs a real customer's requirements to get right.
