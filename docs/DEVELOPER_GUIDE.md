# Developer guide: run it, change it, don't break it

For the person who will add features to Akery Accounting alone. Read sections 1 to 3 once. Use section 5 every time you add something, and section 7 before every release.

## 1. How the project is laid out

```
accountingapp/
  backend/     Spring Boot 4.2 (Java 25), MySQL, Flyway migrations
  frontend/    Angular 22 + Tailwind
  tests/       one "smoke" test per area: node tests/<name>-smoke.mjs (they call the real API)
  docs/        guides (this file, USER_GUIDE.md, deployment guides)
  deploy/      Windows Server installer
  tools/       packaging and catalogue scripts
```

Backend code is in `backend/src/main/java/com/telaccount/accounting/`, one folder per area (`trade`, `ledger`, `inventory`, `payroll`, `lending`, `wallet`, `sms`, `integration`, and so on). The shared plumbing is in `platform/` (security, request context, logging, numbering, approval, backup). Database changes are in `backend/src/main/resources/db/migration/` (`V1` to `V74` now).

## 2. Run it on your computer

**You need:** JDK 25 or later, Node 20 or later, and MySQL 8.4 running (Laragon is fine, user `root`, empty password).

### The one trap on this PC
Your **live IIS site** already uses port **8095** for its backend. The default development settings also use 8095, and the frontend's `proxy.conf.json` points there. If you run the defaults you will be testing against your live backend. So always develop on a different port. These notes use **8195**.

### Backend
```bash
cd backend
export JAVA_HOME="/c/Program Files/Java/jdk-27.0.1.1"
SERVER_PORT=8195 ./mvnw spring-boot:run
```
- The development database is `telaccount` (created on first start). The live site uses a different one (`akery_live`). Never point development at the live database.
- The first start applies every migration automatically (Flyway) and creates the owner from `backend/config/application.yml` (this file is git-ignored; keep it that way).
- Ready when `http://localhost:8195/api/public/lookups` answers.
- To see every endpoint, start with `API_DOCS=true`, then open `http://localhost:8195/swagger-ui.html`. Leave it off on a live server.

### Frontend
Create `frontend/proxy.dev.json` (do not edit `proxy.conf.json`):
```json
{ "/api": { "target": "http://localhost:8195", "secure": false } }
```
```bash
cd frontend
npm install
npx ng serve --proxy-config proxy.dev.json
```
Open `http://localhost:4200`, choose **Create a new organisation**, and sign in.

### Testing things that call outside systems
Some tests need the backend started with extra settings that point at fake local servers (SMS, mail, fiscal, webhooks). The full start command is in the README and at the top of each `tests/*-smoke.mjs` file. Start the backend with those settings only for the matching test.

## 3. The rules that keep things from breaking

1. **Work on a branch, not on `main`.** `git switch -c feature-name`. Merge only when section 7 passes.
2. **Never edit a migration that has already run.** Flyway stores a checksum; changing an old file makes the next start fail everywhere it ran. Add a new file, `V75__what_it_does.sql`, with the next number. If a new migration is wrong and has only run on your machine, drop your development database and rerun. If it has reached the live server, write a `V76` that fixes it.
3. **`ddl-auto` is `validate`.** The Java entity must match the table exactly. A mismatch stops the backend at start, which is the safety net, so read the error.
4. **Every query is limited to the current organisation.** Tables hold `tenant_id` (the subscriber) and usually `company_id`. Every `select`, `update` and `delete` must include both, taken from `RequestContext.get()`. Forgetting this shows one customer another customer's data. This is the most serious mistake available to you.
5. **Every endpoint needs `@PreAuthorize("hasAuthority('<SUB_MODULE>.<ACTION>')")`.** Without it, any signed-in user can call it.
6. **Money is `BigDecimal` and `DECIMAL(19,4)`.** Never `double`. Posted ledger entries are never edited; they are reversed.
7. **Keep secrets out of git.** The repository is public. Passwords, keys, client names and client data stay out of code, tests, docs and commit messages.
8. **Never run tests against the live port 8095.** Tests create organisations and users.
9. **Know the traps in this stack:**
   - A request body (a Java `record`) with a missing yes/no field makes the API answer "The request could not be read". Give boolean fields explicit values, or use `Boolean`.
   - Text blocks (`"""`) strip leading whitespace; do not rely on spacing inside SQL.
   - Do not put a real line break inside a normal Java string.

## 4. Where things live: the pattern to copy

A good small example to read first is `project/ProjectController.java` (about 170 lines) and its test `tests/modules-smoke.mjs` (which needs the backend started with `FISCAL_BASE_URL=http://localhost:8099`). It shows all of these:

| Need | Where | Example |
|---|---|---|
| An API endpoint | A `@RestController` in the area's folder | `ProjectController` |
| The current user, company, branch | `RequestContext.get()` (`tenantId()`, `companyId()`) | same file |
| Database access | `JdbcClient` with SQL, or JPA repositories for entities | same file |
| Permission check | `@PreAuthorize("hasAuthority('PRJ.PROJECT.VIEW')")` | same file |
| Validation | `jakarta.validation` annotations on the request `record` | `Save` record |
| Audit trail | `logs.audit("CREATE", "Project", id, oldValue, newValue)` | same file |
| Errors shown to the user | `throw ApiException.bad("message")` | same file |
| Document numbers | `platform/numbering` | see `trade/application/TradeService.java` |
| Posting to the ledger | `ledger/application/JournalService` | see `trade/application/TradeService.java` |
| Approvals | `platform/approval` | see `trade/application/TradeService.java` |
| A menu entry and its permissions | a migration inserting `sub_module` and `permission` rows | `V70__wallet.sql` |
| A list-and-form screen | one entry in `frontend/.../features/resource/resources.ts` | many |
| A custom screen | a component in `frontend/src/app/features/<area>/` plus a route | `wallet`, `lending` |

## 5. Add a feature: the checklist

Example: a "Warranty claims" screen. Replace the names with yours.

### Step 1. Decide the shape before coding
Write down the table columns, who may see it, who may change it, and whether it posts to the ledger. If it posts money, copy how `TradeService` uses `JournalService`; do not write ledger rows directly.

### Step 2. Migration (new file `V75__warranty_claims.sql`)
```sql
CREATE TABLE warranty_claim (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT NOT NULL, company_id BIGINT NOT NULL,
  number VARCHAR(30) NOT NULL, party_id BIGINT NULL,
  amount DECIMAL(19,4) NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'OPEN',
  created_by VARCHAR(190) NULL, created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_warranty_number (company_id, number),
  KEY ix_warranty_company (tenant_id, company_id, id)
);
```
Then add the menu entry and permissions by copying the `sub_module` / `permission` block from `V70__wallet.sql`. Choose the parent module code (for example `FIN`, `PRD`, `CRM`, `PRJ`, `MFG`; run `select code, name from system_module` to list them), a unique sub-module code such as `SAL.WARRANTY`, and the actions (`VIEW,CREATE,EDIT,DELETE`).

### Step 3. Backend
Create `warranty/WarrantyController.java`, copying the shape of `ProjectController`:
- `GET` list, `GET /{id}`, `POST`, `PUT /{id}`, `DELETE /{id}`.
- Each method has its `@PreAuthorize`, uses `RequestContext` for `tenantId` and `companyId` in **every** query, and calls `logs.audit(...)` on changes.
- Keep the class package-private and the request `record`s inside it, as the others do.

### Step 4. Frontend
- A plain list and form: add one entry to `resources.ts` (the `code` must equal your sub-module code, and `url` your endpoint). The screen, permissions and menu then work without more code.
- A custom screen: add a component under `features/warranty/`, then a route in `app.routes.ts` using `loadComponent`. The `route` value in your migration must equal the path.

### Step 5. Write the smoke test
Copy `tests/wallet-smoke.mjs` as a pattern: sign up a fresh organisation, call your endpoints, and `check(...)` each result. Include these three tests, which catch the worst bugs:
- It works for a user who has the permission.
- It is **refused** for a user without it.
- **Organisation B cannot see or change organisation A's record.**

### Step 6. Document it
Add a section to `docs/USER_GUIDE.md` (numbering continues from 109) describing what a user does. Say what the screen is for and what each button does.

### Step 7. Run the checks (section 7), then merge.

## 6. Changing something that already exists

This is where most breakage comes from.
1. **Find who uses it first.** Search the whole repo for the name (the editor's "Find All References", or `grep -rn "name" backend frontend tests`). Invoices, receipts and the ledger are used by many screens, reports, connectors and tests.
2. **Prefer adding to changing.** Add a column with a default, or a new endpoint, rather than renaming or removing. The connector catalogue, saved webhooks and customers' integrations depend on current field names.
3. **Do not change what a posted document means.** Reports read posted entries; a changed rule makes old and new months disagree.
4. **Run the smoke tests for the area you touched, then the full set** before merging.
5. **After changing any API shape, regenerate the connector catalogue** (`node tools/build-catalog.mjs`, with the backend started with `API_DOCS=true`). `tests/catalog-smoke.mjs` fails when the catalogue has drifted.

## 7. Before you merge or release

```bash
# 1. stop the dev backend (it locks the jar), then build
cd backend && ./mvnw -q -B -DskipTests clean package        # must finish with no ERROR
cd ../frontend && npm run build                             # must finish with no error

# 2. start the new jar on port 8195 (command in the README), then run the tests
export API=http://localhost:8195
node tests/<your-area>-smoke.mjs                            # your area first
for f in tests/*-smoke.mjs; do echo $f; node $f | grep ^FAIL; done    # then all of them
```
- Read the result: lines starting `FAIL` are failures. A few suites need special start settings (README); run those with the matching settings.
- `cluster-smoke` needs a second server and fails on a single machine. That is expected.
- Sign-up is rate-limited. If many sign-ups fail, clear it in the development database: `delete from throttle_event`.
- Run on Node's exit: use `process.exitCode`, not `process.exit()`, in new tests.

**Releasing to the live site:** build the jar and the frontend, then use the packaging or update scripts you already have (`deploy/windows-server` for a new server; the update drop for the local IIS site). **Take a database backup first.** A migration cannot be undone by restoring the jar.

## 8. If something goes wrong

| Symptom | Likely cause |
|---|---|
| Backend will not start: "Migration checksum mismatch" | You edited a migration that already ran. Restore the file from git and add a new one instead. |
| Backend will not start: "Schema-validation: missing column" | The entity and the table differ. Fix the migration or the entity. |
| API answers "The request could not be read" | A missing or wrong-type field in the request. The message now names the field. |
| `mvnw clean` fails to delete the jar | The backend is still running. Stop it (by its process, not by guessing). |
| A screen shows no menu entry | The user's role lacks the permission, or the migration did not insert the `sub_module` row. Check the role in Roles. |
| Page loads but all calls fail with 401 or 403 | Wrong proxy target, or an expired sign-in. Sign in again. |
| Tests pass on your machine but fail on the live site | Differences in settings (`backend/config/application.yml` against `C:\akery\config\application.yml`), or an old jar on the live site. |

## 9. A safe working routine

1. `git switch -c my-feature`
2. Make one small change at a time. Build and run after each.
3. Write the smoke test **with** the feature, not after.
4. Commit often (small commits are easy to undo): `git add <files by name>`, then commit.
5. Before merging: section 7, all green.
6. Back up the live database, then release.
7. If the live site misbehaves after a release, put the previous jar back first (keep the last working jar), and investigate afterwards.
