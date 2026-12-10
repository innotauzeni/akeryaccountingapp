# Hosting and backups

How to put Akery Accounting on a server with HTTPS and nightly backups. The files named here are in `deploy/`.

## What you need

- An Ubuntu 24.04 server (2 CPUs, 4 GB memory, 40 GB disk is enough to start).
- A domain name, with an A record such as `accounts.example.co.zw` pointing at the server.
- Somewhere away from the server for a second copy of backups (cloud storage that `rclone` can write to).

## 1. Install

```bash
sudo apt update && sudo apt install -y mysql-server caddy rclone unattended-upgrades
# Java 25 or newer, for example Eclipse Temurin: https://adoptium.net/installation/linux/
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
sudo useradd --system --no-create-home akery
sudo mkdir -p /opt/akery/bin /opt/akery/web /etc/akery /var/backups/akery
```

If the `caddy` package is not found, follow https://caddyserver.com/docs/install.

## 2. Database

Choose a long password and use it where `CHOOSE-A-PASSWORD` appears.

```bash
sudo mysql -e "create database telaccount character set utf8mb4;
  create user akery@localhost identified by 'CHOOSE-A-PASSWORD';
  grant all on telaccount.* to akery@localhost;"
```

Create `/etc/akery/mysql.cnf` for the backup scripts (they run as root, which MySQL on Ubuntu lets in without a password):

```ini
[client]
user=root
```

## 3. Settings and service

Copy `akery.env.example` to `/etc/akery/akery.env` and fill it in. Generate the two keys with `openssl rand -base64 48`.

```bash
sudo chmod 600 /etc/akery/akery.env
sudo cp akery.service /etc/systemd/system/
sudo cp backup.sh restore.sh /opt/akery/bin/ && sudo chmod 755 /opt/akery/bin/*.sh
sudo cp Caddyfile /etc/caddy/Caddyfile      # after putting your own domain in it
sudo systemctl daemon-reload && sudo systemctl enable akery && sudo systemctl reload caddy
```

**Keep a copy of `APP_SECRET_KEY` away from the server.** Without it, saved fiscal and email tokens cannot be read from a restored backup.

## 4. Send the application

On your own computer, with the local backend stopped:

```bash
deploy/publish.sh you@accounts.example.co.zw
```

The same command installs every later update. It backs up first, then restarts. The first start creates the tables and your system owner login.

Open `https://accounts.example.co.zw` and sign in.

## 5. Nightly backups

```bash
sudo rclone config                 # set up the offsite storage, once
sudo crontab -e
```

```cron
30 23 * * * OFFSITE=remote:akery-backups /opt/akery/bin/backup.sh >> /var/log/akery-backup.log 2>&1
```

Each backup holds every company. Local copies are kept for 30 days (`KEEP_DAYS`); set the retention of the offsite copies in the storage itself. Encrypt offsite copies (an `rclone crypt` remote), as they contain all client records.

## 6. Prove a restore (before handover, then monthly)

A backup that has never been restored is not known to work.

```bash
sudo /opt/akery/bin/restore.sh /var/backups/akery/telaccount-YYYYMMDD-HHMMSS.sql.gz telaccount_test
sudo mysql telaccount_test -e "select count(*) from app_user"
sudo mysql -e "drop database telaccount_test"
```

To recover the live system: stop the service, restore into a new name, change `DB_URL` in `akery.env` to that name, grant the `akery` user on it, and start the service.

## Before a client uses it

- [ ] The site opens on `https://` and port 8095 is not reachable from outside.
- [ ] Email is set up, and "Forgot password?" delivers a code.
- [ ] Last night's backup exists offsite, and one restore has been tested.
- [ ] The client signs in with their own account, never the system owner.
- [ ] You know that anyone who finds the address can register their own organisation; watch Platform Control > Organisations.

## Running on a Windows computer instead

A shop computer can run it for a trial, but it is not hosting: no one can reach it from elsewhere, and a theft or a dead disk takes the books with it. If you do, schedule `deploy/backup-windows.ps1` daily with Task Scheduler and keep copies off that computer:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\backup-windows.ps1 -Folder D:\AkeryBackups
```

## Windows Server with IIS

IIS serves the web pages and hands every `/api` request to the Java application, which runs on the same computer and listens only on `127.0.0.1:8095`. Files are in `deploy/iis/`.

**Install first (once):**
- IIS (Windows features > Internet Information Services).
- IIS **URL Rewrite** and **Application Request Routing**: https://www.iis.net/downloads/microsoft/url-rewrite and https://www.iis.net/downloads/microsoft/application-request-routing
- Java 25 or newer (Eclipse Temurin) and MySQL 8 with its client tools (for `mysqldump`).
- An empty MySQL database `telaccount` and a user for it.

**Check the computer** (needs no administrator rights, changes nothing):

```powershell
cd deploy\iis
.\install-iis.ps1 -Check
```

**Build on your own computer**, then copy `backend\target\accounting-0.0.1-SNAPSHOT.jar`, `frontend\dist\...\browser` and the `deploy\iis` folder to the server:

```powershell
# in an ADMINISTRATOR PowerShell on the server
.\install-iis.ps1 -Jar C:\drop\accounting-0.0.1-SNAPSHOT.jar -Web C:\drop\browser -HostName accounts.example.co.zw
```

The first run creates `C:\akery\config\application.yml` from a template and stops. Fill in every `CHANGE-ME` (database, two secrets, your owner login), then run the same command again. It then:

1. copies the application to `C:\akery` and runs it as a scheduled task named **Akery Accounting**, which starts with Windows and restarts if it stops (its log is `C:\akery\logs\app.log`);
2. turns on the IIS proxy, creates the **Akery** site and application pool, and installs `web.config`;
3. asks for `/api/me` and expects 401, which proves IIS reached the application.

**Updating:** run the same command with the new files. Your settings and database are untouched. Take a backup first (Database Backups > Back up now).

**HTTPS:** add a certificate (the free win-acme tool, https://www.win-acme.com) and an https binding to the site. Once https works, also allow only https and add the `Strict-Transport-Security` header.

**After installing, check:**
- [ ] The site opens, you can sign in, and Platform Control > Login History shows the visitor's real address (not 127.0.0.1). If it shows 127.0.0.1, sign-in limits cannot tell visitors apart; check that ARR passes `X-Forwarded-For`.
- [ ] Port 8095 cannot be reached from another computer (Windows Firewall: do not open it).
- [ ] Database Backups > Back up now works, and a restore into a test database has been tried.
- [ ] `C:\akery\logs\app.log` is cleaned now and then; it grows without limit.

This was prepared and syntax-checked on a computer without the IIS modules and without administrator rights, so the install itself has **not** been run. Expect to adjust once on the real server.

## More than one server

For more people, or so that one server can be restarted without stopping work, run two or more copies of the application against the same MySQL database, behind a load balancer (IIS with ARR, Caddy, nginx, or a cloud one). It has been tested with two copies.

**Every copy must have the same settings:**

| Setting | Why |
|---|---|
| `JWT_SECRET` (32+ characters) | A sign-in made on one server is accepted by the others. If it is empty, each server makes its own key at start, and people are signed out at every restart. The application warns about this in its log. |
| `APP_SECRET_KEY` | Saved passwords and keys (email, fiscal devices, single sign-on secrets, two-step secrets) are encrypted with it. |
| the same database | `DB_URL`, `DB_USER`, `DB_PASSWORD` |
| `APP_PUBLIC_URL` | The address people use, so single sign-on returns to the right place |

**What is shared for you:**

- **Sessions and sign-ins** are in the database, so no sticky sessions are needed in the load balancer.
- **Document numbers, stock and balances** are protected by the database, so two servers cannot give out the same number or sell the same stock twice.
- **Scheduled jobs** (nightly backup, sending webhooks, clearing old rows) run on one server at a time: the first to take a lock in the database does the job. If that server dies, the lock runs out and another takes over. Webhooks go out once.
- **Role and menu changes** reach every server within about five seconds. Each server watches a counter in the database and forgets what it remembered when the counter moves.
- **Sign-in throttling** is counted in the database, so a person cannot get more attempts by being sent to another server.
- **Database changes at upgrade** are done once: the servers that start together wait for the first to finish.

**What you must do:**

- **Backups:** the nightly backup file is written on the server that wins the lock. Point `app.backup.dir` (`APP_BACKUP_DIR`) of every server at storage they all share (a network share or cloud file system), or downloads from the Database Backups page will fail on the other servers.
- **Health check:** have the load balancer ask `/actuator/health` and stop sending people to a server that does not answer UP.
- **Clocks:** keep every server's clock correct (time synchronisation). Locks use the database's clock, but two-step codes and sign-in checks use each server's own.
- **Updates:** update one server at a time, so work continues on the others. The first to start applies any database changes; the application still running keeps working while that happens unless a change is large, so do large releases at a quiet time.
- **A few seconds of delay:** after a change to what a role may do, a person on another server may still be allowed or refused the old way for up to about five seconds.

**Try it on one computer:** start two copies on different ports with the same `JWT_SECRET`, then run `SINCE=<start time in milliseconds> API_B=http://localhost:8091 node tests/cluster-smoke.mjs`. The comments at the top of that file say how.
