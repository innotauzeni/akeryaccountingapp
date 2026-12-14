# Akery Accounting: installing on a Windows Server with IIS

Written for: the person who will install and look after the server (a system administrator), who has not seen Akery before.

This guide takes a clean Windows Server to a running, secure Akery Accounting reachable at its own web address, with a nightly backup. Allow half a day the first time, most of it waiting for installers and for the certificate. Every step says why it is done, so a step is never a mystery.

---pagebreak---

## 1. What is in the package

| Folder or file | What it is |
|---|---|
| `docs\` | This guide |
| `app\accounting.jar` | The application (Java) |
| `site\` | The web pages that visitors see, served by IIS |
| `iis\web.config.template` | The IIS rules: pass `/api` to the application, send other addresses to the pages, redirect to https, security headers |
| `config\application.yml` | The settings, already filled in: database account, secret keys, and the platform owner's login. **It holds secrets.** |
| `sql\` | The database scripts (section 5) |
| `prereqs\` | The two Microsoft IIS modules the site needs, signed by Microsoft |
| `install-server.ps1` | The installer. It also has a check mode that changes nothing |

> WARNING: The package contains passwords (the database account, the secret keys and the platform owner's login). Copy it to the server over a secure channel, install, then **delete the package folder and the zip** from the server and from any place it was left. Never e-mail it or put it in a shared folder.

## 2. How it fits together

FLOW: Visitor's browser -> https (port 443) -> IIS: serves the pages, passes /api -> Akery application (Java, this machine only, port 8095) -> MySQL (this machine only, port 3306)

- **IIS** is the only thing the internet can reach. It serves the web pages and passes every address that starts with `/api` to the application.
- The **application** listens on this machine only (127.0.0.1:8095), so nobody can bypass IIS. It runs as a Windows scheduled task that starts with the server and restarts itself if it stops.
- **MySQL** holds all the data. It also listens on this machine only.
- Uploaded documents are kept in `C:\akery\storage` (or in a cloud bucket if the platform owner chooses one later).
- A **nightly backup** of the database is written to `C:\akery\backups` at 23:30 and kept for 30 days.

> WHY: Keeping the application and the database off the network, and letting only IIS answer visitors, means one door to guard: IIS with a certificate and Windows updates.

---pagebreak---

## 3. What you need

### 3.1 The server

| | Minimum for a start | Comfortable for many users |
|---|---|---|
| Operating system | Windows Server 2019 or 2022 (64-bit), fully updated | Windows Server 2022 or 2025 |
| Processor | 2 cores | 4 cores or more |
| Memory | 8 GB | 16 GB or more |
| Disk | 60 GB SSD | 200 GB SSD, and a second disk or share for backup copies |
| Network | A fixed public address, or a router that forwards ports 80 and 443 to the server | the same |

The application is given 1 GB of memory (`-Xmx1g`) and MySQL a few more; the rest is for Windows, IIS and growth. For a large user base ask for 16 GB and raise the application's memory in the scheduled task.

### 3.2 Software

| Software | Version | Where it comes from |
|---|---|---|
| IIS (Web Server role) | any that comes with the Windows version | The installer turns it on |
| IIS URL Rewrite | 2.1 | In `prereqs\`; the installer installs it |
| IIS Application Request Routing | 3.0 | In `prereqs\`; the installer installs it |
| Java (64-bit JDK or JRE) | **25 or newer** | Eclipse Temurin 25 from https://adoptium.net (choose Windows x64, MSI, and tick "Set JAVA_HOME") |
| MySQL Server | **8.4 LTS** (8.0 also works) | https://dev.mysql.com/downloads/mysql/ (MySQL Installer for Windows, Server only) |
| A certificate for the domain | from any authority | Free with win-acme (https://www.win-acme.com), or one you buy (section 6) |

### 3.3 The domain

- The web address is **https://{{DOMAIN}}**.
- Create an **A record** for it at whoever manages the DNS of that domain, pointing at the server's public address. Add the same for `www` if you want it. If the server sits behind a router or firewall, point the record at the public address and forward ports 80 and 443 to the server.
- Allow up to a day for DNS to spread, and test with `nslookup {{DOMAIN}}`: it must show the server's public address.

### 3.4 Ports and outbound access

| Direction | Port | Open? | Why |
|---|---|---|---|
| In | 80 (http) | Yes | Certificate issue and the redirect to https |
| In | 443 (https) | Yes | The site |
| In | 3389 (Remote Desktop) | Only from your own address | Administration; never open it to the world |
| In | 3306 (MySQL), 8095 (application) | **No** | Local use only. Check from outside that they are closed |
| Out | 443 | Yes | E-mail providers, SMS gateways, the tax authority's fiscal service, cloud storage, and the certificate authority |
| Out | 123 (time) | Yes | The clock must be right: two-step sign-in codes depend on it |

### 3.5 Things to have ready before you start

- Administrator access to the server (Remote Desktop).
- Access to the domain's DNS.
- A certificate, or the ability to answer the free certificate authority's check (port 80 reachable from the internet).
- Somewhere away from this server for backup copies (another machine, a cloud drive).
- The package, copied to the server (for example to `C:\AkeryPackage`).

---pagebreak---

## 4. Install the prerequisites

### Step 1. Prepare Windows

1. Run Windows Update until nothing is left, and restart.
2. Set the time zone (Central Africa Time for Zimbabwe) and make sure the clock is correct: `w32tm /query /status`.
3. Give the server a fixed address if it has none.

### Step 2. Install Java 25

Run the Temurin installer. On the feature page choose **Set JAVA_HOME variable** and **Add to PATH**. Open a **new** PowerShell and check:

```
java -version
```

It must say version 25 or higher. If more than one Java is installed, note the path of the right one: the installer accepts `-Java "C:\Program Files\Eclipse Adoptium\jdk-25...\bin\java.exe"`.

### Step 3. Install MySQL 8.4

1. Run the MySQL Installer, choose **Server only**, and accept the defaults (port 3306, run as a Windows service, start with Windows).
2. Choose a strong password for the `root` account and keep it in your password manager. It is used only to run the database script and for your own maintenance, never by the application.
3. In the MySQL configuration file (`C:\ProgramData\MySQL\MySQL Server 8.4\my.ini`), under `[mysqld]`, make sure these are present, then restart the MySQL service:

```
bind-address=127.0.0.1
character-set-server=utf8mb4
max_allowed_packet=64M
```

> WHY: `bind-address` makes MySQL answer only this machine. `utf8mb4` keeps accented and other characters in names intact. `max_allowed_packet` leaves room for large records and backups.

### Step 4. Create the database and its account

The database script makes an empty database called `akery` and an account `akery` that only this machine can use, with rights on that one database only. Its password is the one already written in `config\application.yml`.

```
cd C:\AkeryPackage\sql
cmd /c "mysql -u root -p < 01-create-database-and-user.sql"
```

(PowerShell does not accept `<` on its own, hence `cmd /c`. If `mysql` is not recognised, use its full path, `"C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe"`, inside the quotes.) The last lines of the output show the database and the grant.

You do **not** load any tables. The application builds them itself the first time it starts, and records each step in a table called `flyway_schema_history`. `sql\02-schema-reference.sql` shows what it builds, for your information only: do not run it.

---pagebreak---

## 5. The SQL scripts

| Script | Run it? | What it does |
|---|---|---|
| `01-create-database-and-user.sql` | **Yes, once, before the first start**, as the MySQL administrator | Creates the database `akery` and the account `akery`@`localhost`, and sets its password. Running it again only resets the password to match the settings file |
| `02-schema-reference.sql` | No | The structure of the database after the application has built it, for review by a database administrator |
| `03-verify-installation.sql` | Yes, after the first start | Shows that every migration succeeded and that the platform owner exists and is not locked |
| `04-maintenance.sql` | When needed | Unlock the owner, see database size, and the backup and restore commands. Everything in it is commented out: remove the `--` only from the line you mean to run |

> WHY: The application makes its own tables, so the same code that runs always matches the database. Loading a hand-made schema instead risks a mismatch that appears later as a confusing error.

The account `akery` needs the right to create and change tables **in its own database**, because the application does that at each new version. It has no right on any other database. If your policy needs a narrower account, give `CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE` on `akery.*`, and keep `ALL` available when updating.

---pagebreak---

## 6. Install Akery

### Step 5. Copy the package to the server and prepare PowerShell

Copy the package (for example to `C:\AkeryPackage`). Open **PowerShell as Administrator** ("Run as administrator") and:

```
cd C:\AkeryPackage
Get-ChildItem -Recurse | Unblock-File
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

(The last line lasts only for this window.)

### Step 6. Run the check

```
.\install-server.ps1 -Check
```

It changes nothing. It reports each requirement as OK, MISSING or NOTE: Windows, Java 25, MySQL running, the package files, whether the domain already points here, and the certificate. Fix every MISSING before going on.

### Step 7. Install without a certificate first

```
.\install-server.ps1
```

This is safe to run again at any time. It:

1. turns on IIS and installs the two IIS modules (checking they are signed by Microsoft);
2. writes `C:\akery\config\application.yml` from the package, with the domain filled in, and locks it to Administrators and the system;
3. starts the application as the scheduled task **Akery Accounting**;
4. publishes the pages in IIS as the site **Akery** for your domain, and opens ports 80 and 443 in the Windows firewall;
5. waits for the application (the first start builds the database and takes one to three minutes) and tests that IIS reaches it. **401 is the right answer**: it means "sign in needed".

If another IIS site such as *Default Web Site* answers on port 80 for every name, stop it: `Stop-Website "Default Web Site"`.

### Step 8. Add https

A site that handles accounts must use https. Pick one way.

**A. A free certificate with win-acme (recommended).** Port 80 must be reachable from the internet and the domain must already point here.

1. Download win-acme (the "trimmed" x64 zip) from https://www.win-acme.com and unzip it to `C:\win-acme`.
2. Run `C:\win-acme\wacs.exe`. Choose **N** (create certificate, default settings), choose the site **Akery**, accept, and give an e-mail address for expiry notices.
3. win-acme gets the certificate, adds the https binding to the site and makes a daily task that renews it.
4. Turn on the redirect and the security header: `.\install-server.ps1 -RequireHttps`.

**B. A certificate you bought, as a .pfx file.**

```
.\install-server.ps1 -PfxPath C:\certs\site.pfx
```

It asks for the file's password, imports the certificate, binds it, redirects http to https and adds the Strict-Transport-Security header. Put a reminder in your calendar for the certificate's expiry: it is not renewed automatically.

**C. A certificate already in the server's store.** Use `-CertThumbprint` with its thumbprint (from `certlm.msc`).

Browse to https://{{DOMAIN}}: a padlock and the sign-in page mean it works.

---pagebreak---

## 7. First sign-in and what to do at once

1. Open the site and sign in as the **platform owner**. The username, e-mail address and password are in `C:\akery\config\application.yml`, under `app: system-owner:`. The username is used in the box "Email or username".
2. **Change the owner's password** (profile menu → change password), and keep it in a password manager. The password in the settings file only creates the account the first time; changing it in the application is what protects the platform.
3. **Turn on two-step sign-in** for the owner (profile → two-step sign-in), and save the recovery codes somewhere away from the server.
4. Open **Platform Control** and, in this order: *Email Providers* (so the system can send mail), *SMS Gateways*, *Wallet Top-ups → Where they pay* (your bank and mobile money numbers), *File Storage* (a folder such as `C:\akery\storage`, or a cloud bucket), *Subscriptions & Revenue → Plans and add-ons* (your prices), and your own organisation.
5. Make a test organisation, sign in as its administrator in a private window, create a customer and an invoice, and download a PDF. Delete the test organisation when satisfied.
6. Run the database check: `cmd /c "mysql -u akery -p akery < sql\03-verify-installation.sql"` (the password is in the settings file). `migrations_failed` must be 0.
7. Take a first manual backup (section 9) and keep a copy of the secret keys (section 10).

---pagebreak---

## 8. Checking it works from outside

| Check | How | Right answer |
|---|---|---|
| The site opens with a padlock | Browse to the domain from a phone on mobile data | The sign-in page, no warning |
| http goes to https | Browse to `http://` + the domain | It changes to https |
| The application is not exposed | From another computer: `Test-NetConnection <server address> -Port 8095` and `-Port 3306` | Both fail (TcpTestSucceeded False) |
| The certificate is sound | https://www.ssllabs.com/ssltest/ | Grade A or better |
| The application answers | `https://domain/api/public/lookups` | A short JSON answer |
| Visitors' addresses are recorded | Sign in, then open Platform Control → Login History | Your real address, not 127.0.0.1 |
| Mail and SMS work | Send a test from the Email Providers and SMS Gateways screens | Delivered |

## 9. Backups and restoring

**What is backed up.** The application writes a full copy of the database to `C:\akery\backups` every night at 23:30 and keeps 30 days. Each is a compressed file named like `telaccount-20261212-233000.sql.gz`. You can also run one by hand in Platform Control → Database Backups → *Back up now*.

**What you must still do.**

1. **Copy the backups off the server every day.** A backup on the same disk is lost with the disk. For example, a scheduled task running `robocopy C:\akery\backups \\other-machine\akery-backups /MIR` or a copy to cloud storage.
2. **Back up `C:\akery\storage`** (uploaded documents) the same way. It is not part of the database backup.
3. **Keep a copy of `C:\akery\config\application.yml` away from the server.** Without the `secret-key` in it, saved e-mail, SMS and fiscal tokens in a restored backup cannot be read.
4. **Test a restore** at least once, on another machine, before you need it.

**Restoring**

```
Stop-ScheduledTask "Akery Accounting"
# unpack the backup (7-Zip: 7z e file.sql.gz -oC:\restore), or with PowerShell alone:
New-Item -ItemType Directory -Force C:\restore | Out-Null
$in = [IO.File]::OpenRead('C:\akery\backups\telaccount-20261212-233000.sql.gz')
$gz = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
$out = [IO.File]::Create('C:\restore\backup.sql'); $gz.CopyTo($out); $out.Close(); $gz.Close(); $in.Close()
# empty the database and load the backup
cmd /c "mysql -u root -p -e ""DROP DATABASE akery; CREATE DATABASE akery CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"""
cmd /c "mysql -u root -p akery < C:\restore\backup.sql"
Start-ScheduledTask "Akery Accounting"
```

The database account `akery` keeps its rights, because the database has the same name. Delete `C:\restore` afterwards: it holds all the data unencrypted.

---pagebreak---

## 10. Looking after the server

| Task | How often | How |
|---|---|---|
| Windows updates | Monthly, in a quiet hour | Restart afterwards; the application starts by itself |
| Look at the application log | When something is wrong | `C:\akery\logs\app.log` |
| Check disk space | Monthly | Backups and uploaded documents grow |
| Renew the certificate | Automatic with win-acme; a bought one before it expires | |
| Copy backups off the server | Daily, automated | Section 9 |
| Keep the secret keys safe | Once | A copy of `application.yml` in a password manager or safe |

### Updating to a new version

1. Copy the new package to the server.
2. Back up the database first (Platform Control → *Back up now*).
3. In an Administrator PowerShell, in the new package folder: `.\install-server.ps1` (add `-RequireHttps` if you use win-acme). Your settings are kept, and the new version builds any new tables when it starts.
4. Sign in and check. To go back, restore the backup and install the earlier package.

### The settings file in plain words

| Setting | Meaning |
|---|---|
| `server.address / port` | Where the application listens: this machine only |
| `spring.datasource.*` | The database address, and the account made by the SQL script |
| `app.jwt-secret` | Signs sign-in tokens. Changing it signs everyone out |
| `app.secret-key` | Encrypts saved tokens. **Never change it** once tokens are saved |
| `app.public-url` | The web address, used in links and for single sign-on |
| `app.system-owner.*` | The platform owner's login, made at the first start |
| `app.backup.*` | Where backups go, the `mysqldump` path, the time, and how many days to keep |
| `app.storage.local-path` | Where uploaded documents are kept |

After editing, restart the application: `Stop-ScheduledTask "Akery Accounting"; Start-ScheduledTask "Akery Accounting"`.

---pagebreak---

## 11. When something is wrong

| Sign | Likely cause | What to do |
|---|---|---|
| The installer says Java must be 25 or newer | An older Java is first on the path | Install Temurin 25, open a new PowerShell, or pass `-Java` with the full path |
| The installer says MySQL is not running | MySQL not installed or not started | Start the MySQL service; check port 3306 |
| The page opens but sign-in says it cannot reach the server, or IIS shows **502** | The application is still starting, or has stopped | Wait two minutes after a start. Then read the last lines of `C:\akery\logs\app.log` |
| `app.log` says "Access denied for user 'akery'" | The password in the settings differs from the database | Run `01-create-database-and-user.sql` again (it resets the password to match) and restart the task |
| `app.log` says "Unknown database" | Step 4 was not done | Run the database script |
| `app.log` says a migration failed | A partly built database from an earlier attempt | Show the last 30 lines of the log to support; do not edit the database by hand |
| The site shows the IIS welcome page | The *Default Web Site* answers first | `Stop-Website "Default Web Site"` |
| **HTTP Error 500.19** | URL Rewrite is not installed | Run the installer again, then restart IIS (`iisreset`) |
| Certificate warning in the browser | The domain on the certificate differs from the address typed, or it has expired | Issue a certificate for the exact domain |
| win-acme cannot validate | Port 80 is blocked, or the domain does not point here yet | Open port 80 in the firewall and the router; check DNS |
| The owner is locked out | Five wrong passwords lock the account for 15 minutes | Wait, or run the unlock statement in `04-maintenance.sql` |
| Login history shows 127.0.0.1 | IIS is not passing the visitor's address | Make sure `forward-headers-strategy: native` is in the settings and that ARR's proxy is enabled (the installer does both) |
| A scheduled task does not start after a restart | The task was removed | Run the installer again |

**Useful commands**

```
Get-ScheduledTask "Akery Accounting" | Get-ScheduledTaskInfo      # is it running
Get-Content C:\akery\logs\app.log -Tail 50 -Wait                  # watch the log
netstat -ano | findstr ":8095"                                      # is the application listening
iisreset                                                            # restart IIS
```

## 12. Limits you should know

- This is a **single server** set-up: one application and one database on one machine. Running several application servers on one database is possible but is described separately.
- Single sign-on has been tested against a test provider only, not against Microsoft, Google or Okta.
- The first start after an update can take a minute or two while new tables are built; visitors see a 502 until it finishes.
