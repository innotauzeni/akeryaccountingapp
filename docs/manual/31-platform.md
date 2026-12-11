# Running the system: hosting, backups, restore and growth

This chapter is for the person who looks after the server (usually the system owner or the client's IT person), not for everyday users. It explains how the system is installed, how it is protected, what to do when something goes wrong, and how it grows.

## Where the system runs

The system is two programs and a database.

| Part | What it is |
|---|---|
| **The application** | A Java program (the backend) that holds all the rules and talks to the database |
| **The web pages** | The screens people see in the browser, served with the application |
| **The database** | MySQL, which holds everything |

A small client runs all three on one server. A larger one puts the database on its own machine and runs two or more copies of the application behind a load balancer.

## Installing on a Linux server

The full commands are in the hosting guide (`HOSTING.md`). In outline:

1. An Ubuntu server with 2 CPUs, 4 GB memory and 40 GB of disk is enough to start.
2. A domain name pointing at the server.
3. Install MySQL, Java 25 or newer, the Caddy web server (which gets HTTPS certificates automatically) and rclone (for offsite backups).
4. Create the database and a database user.
5. Fill in the settings file (the database, a **secret key** for encrypting stored passwords, and a **sign-in key**).
6. Publish the application with the provided script; it backs up first, then restarts.
7. Open the address and sign in as the system owner.

> WARNING: Keep a copy of the secret key **away from the server**. Without it, saved fiscal and email tokens cannot be read from a restored backup.

## Installing on Windows

The system also runs on a Windows computer, or on Windows Server with IIS in front. The hosting guide has the steps.

## Backups

**Platform Control → Database Backups** (system owner). A backup is one compressed file holding every organisation's records.

![Database backups](images/s102-backups.png)

- **Back up now** takes one at once. The list shows when, size, whether it was automatic or by hand, and whether it worked (a failure shows its reason in red, and also appears under **System Errors**).
- **Automatic** backups run every night at 23:30 and are kept for 30 days. Change this in the settings (`cron`, `keep-days`, `dir`; `enabled: false` switches it off).
- **Download** saves a copy to your computer. Do this regularly: a backup on the server's own disk is lost with the disk.
- The server needs MySQL's `mysqldump` program.
- Every backup, download and delete is recorded in the audit log.

> WARNING: Backups contain every client's data. Store them safely, never put them in git, and never email them. Encrypt offsite copies.

### Offsite copies

The nightly script (`backup.sh`) can copy each backup offsite with rclone. Add it to the server's schedule. Set retention in the storage itself.

### Why restore is not a button

A restore replaces data, and an accidental click could destroy a day's work. It is done deliberately, outside the application.

## Restoring

A backup that has never been restored is not known to work. **Rehearse a restore before handover, and then monthly.**

```
sudo /opt/akery/bin/restore.sh /var/backups/akery/telaccount-YYYYMMDD-HHMMSS.sql.gz telaccount_test
sudo mysql telaccount_test -e "select count(*) from app_user"
sudo mysql -e "drop database telaccount_test"
```

To recover the live system: stop the service, restore into a new database name, change the database address in the settings to that name, grant the database user on it, and start the service.

### How long a restore takes

Measured on a development computer with default database settings, with a copy of the database grown to 2.9 million ledger lines (714 MB of tables):

| Step | Time |
|---|---|
| Backup (compressed) | 13 seconds, a 44 MB file |
| Restore | 7 minutes 19 seconds |

Plan for roughly **one minute of restore for every 100 MB of database** on a modest machine, and test on your own server. Restoring is faster with fast disks, a bigger buffer pool and `innodb_flush_log_at_trx_commit=2` during the restore.

## More than one server

For more people, or so that one server can be restarted without stopping work, run two or more copies of the application against the same database, behind a load balancer.

FLOW: Browser -> Load balancer -> Application server A or B -> One database

**Every copy must have the same settings:** the sign-in key (so a sign-in on one is accepted by the others), the secret key, the database, and the public address.

**What is shared for you:** sessions and sign-ins (in the database); document numbers, stock and balances (protected by the database so two servers cannot give the same number or sell the same stock twice); scheduled jobs (one server at a time, by a lock in the database); role and menu changes (reach every server within about five seconds); sign-in throttling (counted in the database).

**What you must do:** put the backup folder on storage all servers share; have the load balancer check `/actuator/health`; keep every server's clock correct; update one server at a time.

> WHY: With two servers, the failure of one does not stop work, and an update can be done without a stop. The database remains the single point to protect: back it up and, if the client needs it, replicate it.

## Measured capacity

A load test (`tests/load-test.mjs`) with ten organisations, each person reading reports and lists and posting receipts, run on one 8-core development laptop together with the test program and the database on its default small settings:

| People at once | Median | Slowest 5% | Failures |
|---|---|---|---|
| 50 | 110–190 ms (a receipt 550 ms) | under 1.4 s | 0 of 1,816 |
| 200 | 0.7–2.2 s (a receipt 1 s) | 5–7 s | 0 of 2,631 |

About 60–90 requests a second is where that laptop topped out; beyond that people queue and nothing fails. These figures are a floor: on a real server, give the database its own machine, set `innodb_buffer_pool_size` to most of its memory, and run two or more application servers.

With a ledger of a company holding 4,000 invoices, 3,000 cash entries and 1,500 journals, reports open in 20–150 ms, lists in 60–175 ms, a general ledger account in 750 ms and the VAT return in 1.2 s.

> NOTE: Testing on separate machines at the scale of thousands of users has not been done yet.

## Platform control (system owner)

The system owner, who runs the system for many clients, has extra screens under **Platform Control**:

| Screen | What it does |
|---|---|
| **Organisations** | Suspend or open; switch into one to give support |
| **All Users** | Reset passwords, *Sign in as* a user (recorded; the client's audit trail shows *System support*) |
| **System Errors** | Every error in every organisation, with the stack trace; mark resolved, delete resolved |
| **All Audit Logs** | Changes across all organisations |
| **Currencies, Business Categories, Menu Setup** | Lists shared by all |
| **Email Providers** | The sending service for sign-up codes and password resets |
| **Email Reselling** | Bulk email credits sold to organisations |
| **Database Backups** | Above |
| **Subscriptions & Revenue** | What each organisation pays, invoices and payments, costs, monthly recurring revenue, profit and how many clients cover your costs |

> WHY: Organisations never see the owner's account. This lets the owner support clients without clients having a hidden superuser inside their own data.

## Protection against abuse

- Five wrong passwords lock that account for 15 minutes.
- One computer with 30 failed sign-ins in 15 minutes is paused, whichever accounts it tried.
- One computer can create 5 organisations an hour.
- Behind a web proxy, set `SERVER_FORWARD_HEADERS_STRATEGY=native` or every visitor appears to be the proxy and they share one limit.

## Before a client uses it: the hosting checklist

- [ ] The site opens on https and the application's own port is not reachable from outside.
- [ ] Email is set up and *Forgot password?* delivers a code.
- [ ] Last night's backup exists offsite and one restore has been tested.
- [ ] The client signs in with their own account, never the system owner.
- [ ] You know that anyone who finds the address can register their own organisation; watch **Organisations**.

## Common problems

| Problem | Cause | Fix |
|---|---|---|
| Everyone is signed out after a restart | No sign-in key set | Set the same key on every server |
| Backup says mysqldump not found | The program is not on the path | Set the full path in the settings |
| Download of a backup fails on one server | Backups are on another server's disk | Put the folder on shared storage |
| Slow reports | Database too small a buffer, or everything on one machine | Tune the database; separate machines |
| *Too many organisations from this computer* | Sign-up limit | Wait, or raise the limit in the settings |

---pagebreak---

## Summary

- One application, one database; scale by adding servers behind a balancer.
- Back up nightly, copy offsite, and rehearse a restore monthly.
- The secret key must be kept away from the server.
