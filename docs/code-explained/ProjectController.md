# Explained line by line: ProjectController.java

File: `backend/src/main/java/com/telaccount/accounting/project/ProjectController.java` (169 lines)

> Line numbers in the headings are approximate (up to a few lines off). Follow the names of the methods and fields, which are exact.

**What it does.** It is the API for **Projects** (jobs for customers). A screen calls it to list projects, open one, create or edit one, add tasks and record time. It is the best file to learn first, because every other controller in the system follows the same shape.

**How a call reaches it.**
```
Browser  ->  /api/projects  ->  security checks sign-in  ->  @PreAuthorize checks permission
         ->  a method in this file  ->  SQL on MySQL  ->  JSON back to the browser
```

## Words you need

| Word | Meaning here |
|---|---|
| `class` | A bundle of code. This one is "the controller for projects". |
| `record` | A short way to declare a read-only data holder. `record Task(String title, ...)` creates an object with those fields and a getter for each (`r.title()`). Used for "what the browser sends us". |
| `@Annotation` | A label above code that tells the framework to do something (for example, "this method answers GET requests"). |
| `tenant_id` | Which subscriber (organisation) owns a row. |
| `company_id` | Which company inside that organisation owns a row. |
| `JdbcClient` | Runs SQL. `?` in the SQL is a slot filled by `.params(...)`, which also stops SQL injection. |
| `Map<String, Object>` | A set of named values, turned into JSON when returned. |

## Lines 1 to 15: imports

```java
package com.telaccount.accounting.project;
```
**1.** Which folder (package) this file belongs to. It must match the folder path.

**3 to 14.** `import` lines bring in code from elsewhere so it can be used by its short name:
- `AccessGuard`: checks extra rules, such as "company-wide access only".
- `RequestContext`: tells us who is calling (organisation, company, branch).
- `LogService`: writes the audit log.
- `ApiException`: a way to answer with a clean error message.
- `jakarta.validation...`: check incoming data (not blank, not too long).
- `DuplicateKeyException`: the database error for "this value already exists".
- `JdbcClient`: run SQL.
- `PreAuthorize`: the permission label.
- `Transactional`: "all-or-nothing" database work.
- `org.springframework.web.bind.annotation.*`: `@RestController`, `@GetMapping`, and so on.
- `java.math.BigDecimal`: exact money numbers (never `double`).
- `java.time.LocalDate`: a date without a time.
- `java.util.*`: `Map`, `List`, `Arrays`.

## Lines 17 to 24: the class declaration

```java
/** Jobs for customers. ... */
@RestController
@RequestMapping("/api/projects")
@Transactional
class ProjectController {
```
- **17 to 20.** A comment explaining the idea. A project owns a **cost centre**; money tagged with that cost centre on invoices, bills and journals becomes the project's income and cost. Time recorded here is only a note of effort; it posts nothing to the books.
- **`@RestController`.** This class answers web requests and returns JSON.
- **`@RequestMapping("/api/projects")`.** Every address in this class starts with `/api/projects`.
- **`@Transactional`.** Each method is one database transaction. If any step throws an error, **every change in that method is undone**. This is why creating a project can insert in two tables safely.
- **`class ProjectController`.** No `public`, so only this package sees it. The framework still finds it.

## Lines 25 to 38: what the browser sends (the `record`s)

```java
record Save(@NotBlank @Size(max = 20) String code, @NotBlank @Size(max = 150) String name, Long partyId,
            @Pattern(regexp = "PLANNED|ACTIVE|ON_HOLD|DONE|CANCELLED") String status, LocalDate startDate, LocalDate endDate,
            @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal contractValue,
            @PositiveOrZero @Digits(integer = 14, fraction = 4) BigDecimal costBudget) { }
```
`Save` is the shape of the JSON used to create or edit a project. The labels on each field are the **validation rules**, checked before our method runs:
- `@NotBlank`: required and not just spaces.
- `@Size(max = 20)`: at most 20 characters.
- `Long partyId`: the customer's id. `Long` (capital L) can be empty (null); that means "no customer".
- `@Pattern(...)`: status must be one of the five words.
- `@PositiveOrZero`: no negative amounts.
- `@Digits(integer = 14, fraction = 4)`: at most 14 digits before the point and 4 after, so it always fits the database column.

`Task` (lines 33 to 34) is a task: a title (required), an assignee, a due date.
`Time` (lines 36 to 38) is a time entry: date, person, hours (must be greater than zero, at most 5 digits and 2 decimals), hourly cost and a note.

If validation fails, the framework answers **400** before any of our code runs.

## Lines 40 to 48: the tools this class uses

```java
private final JdbcClient jdbc;
private final AccessGuard guard;
private final LogService logs;

ProjectController(JdbcClient jdbc, AccessGuard guard, LogService logs) { ... }
```
- Three fields the class needs: SQL runner, rules checker, audit logger.
- `private final`: only used inside this class, and set once.
- The **constructor** (the method with the class's name) receives them. You never call it; Spring creates them and passes them in ("dependency injection"). To use another service, add it as a constructor parameter and a field.

## Lines 50 to 62: the shared SELECT

```java
private static final String SELECT = """ select x.id, x.code, ... from project x left join party p on p.id = x.party_id
        where x.company_id = ? and x.tenant_id = ?""";
```
One SQL text reused by the list and by the single-project view.
- `"""..."""` is a **text block**: a multi-line string.
- It selects the project plus the **customer name** (`left join party`).
- `cast(x.start_date as char) startDate` turns dates into text so they reach the browser unchanged.
- `income`: adds up `base_credit - base_debit` for journal lines tagged with this project's cost centre, on accounts of type INCOME, from journals that are `POSTED` or `REVERSED` (drafts do not count).
- `cost`: the same for EXPENSE accounts, in the opposite direction (`debit - credit`).
- `hours` and `timeCost`: totals from the `project_time` table. `coalesce(..., 0)` turns "no rows" into 0.
- `openTasks`: counts tasks not done.
- The last line, `where x.company_id = ? and x.tenant_id = ?`: **this is the fence between customers.** The two `?` are filled later with the caller's company and tenant. Every query in this file has it, or checks ownership first.

## Lines 64 to 71: list all projects (`GET /api/projects`)

```java
@GetMapping
@PreAuthorize("hasAuthority('PRJ.PROJECT.VIEW')")
Map<String, Object> all() {
    RequestContext c = RequestContext.get();
    return Map.of("projects", ..., "customers", ...);
}
```
- `@GetMapping`: answers GET on `/api/projects`.
- `@PreAuthorize(...)`: only users whose role has the permission `PRJ.PROJECT.VIEW` get in. Anyone else receives 403. (The permission comes from the `permission` table, created by a migration.)
- `RequestContext.get()`: who is calling. `c.companyId()` and `c.tenantId()` come from the sign-in, never from the request body, so a caller cannot ask for someone else's data.
- First result: the projects, using `SELECT` plus an order (`by status, code`), with the company and tenant as the two `?`.
- Second result: the list of this company's active customers (`kind = 'CUSTOMER' and active and not is_deleted`), so the screen can fill its "customer" drop-down.
- `Map.of(...)` becomes JSON: `{"projects": [...], "customers": [...]}`.

## Lines 73 to 90: open one project (`GET /api/projects/{id}`)

- `@GetMapping("/{id}")` and `@PathVariable long id`: the number in the address (`/api/projects/7`) arrives as `id`.
- **Line 77 to 78.** Runs `SELECT` with an extra `and x.id = ?`, so the project must belong to the caller's company and tenant. `.stream().findFirst().orElseThrow(ApiException::notFound)` means "take the first row, or answer 404 if there is none." A project from another company therefore looks as if it does not exist.
- **Lines 79 to 89.** Returns four things for the detail screen:
  - `project`: the row above.
  - `tasks`: its tasks, undone first, then by due date (`due_date is null` sorts empty dates last).
  - `time`: the latest 200 time entries.
  - `entries`: the latest 300 income and expense **ledger lines** tagged with this project. `if(a.account_type = 'INCOME', credit - debit, debit - credit)` gives each line a positive amount in the natural direction for its type.
- The tasks, time and entries queries use only `id`, because the project's ownership was already proven in line 77.

## Lines 92 to 111: create a project (`POST /api/projects`)

```java
@PostMapping
@PreAuthorize("hasAuthority('PRJ.PROJECT.CREATE')")
void create(@Valid @RequestBody Save r) {
```
- `@PostMapping`: answers POST. `@RequestBody Save r`: turn the JSON into a `Save`. `@Valid`: run the validation labels from `Save` first.
- `void`: returns nothing; success is an empty 200 answer.
- **Line 95.** `check(r)`: our extra rules (see line 146).
- **Line 97.** `centre`: the code with spaces trimmed. A project **is** a cost centre, so we create one first.
- **Lines 98 to 103.** Insert into `cost_centre`. The name is cut to 100 characters (`substring(0, Math.min(length, 100))`) because that table's column is shorter. If the code already exists, MySQL raises `DuplicateKeyException`, which we catch and turn into a friendly message instead of a crash.
- **Lines 104 to 105.** Read back the new cost centre's id. `.query(Long.class).single()` means "exactly one number."
- **Lines 106 to 109.** Insert into `project`, including the cost centre id, a default status of `ACTIVE` if none was sent, and `zero(...)` so empty money fields become 0.
- **Line 110.** Write to the audit log: "CREATE, Project, <code>, nothing before, the new values after". This is why you can later see who created what.
- If any line throws, `@Transactional` undoes both inserts.

## Lines 113 to 121: edit a project (`PUT /api/projects/{id}`)

- Needs `PRJ.PROJECT.EDIT`.
- **Line 116.** `own(id)`: confirm the project belongs to the caller; otherwise 404. **Never skip this** in an endpoint that takes an id.
- **Line 117.** `check(r)`: the extra rules.
- **Lines 118 to 119.** Update the editable fields. The code is not updated (it is the cost centre link). `status = coalesce(?, status)` means "keep the old status if none was sent."
- **Line 120.** Audit log: UPDATE.

## Lines 123 to 144: tasks and time

- `addTask` (123 to 129): proves ownership, inserts a task. `Arrays.asList(...)` is used here because some values can be null, and a plain list builder refuses nulls.
- `toggle` (131 to 136): flips `done` with `set done = not done`. The `where ... and project_id = ?` prevents flipping a task that belongs to a different project.
- `addTime` (138 to 144): proves ownership, inserts a time entry.

These do not write the audit log; compare with `create` and `update` if you want to add that.

## Lines 146 to 156: the extra rules (`check`)

- **Line 147.** `guard.requireCompanyWide()`: refuses with "This needs access to all branches of the company" unless the user works across the whole company (not locked to one branch).
- **Lines 149 to 152.** If a customer was chosen, count customers with that id in **this** company and tenant. If none, answer: "Choose a customer of this company." This stops someone linking another company's customer by guessing an id.
- **Lines 153 to 155.** The end date cannot be before the start date.

## Lines 158 to 164: the ownership check (`own`)

Counts projects with this `id` in the caller's company and tenant. If zero, throws `notFound` (404). It is a separate method so each endpoint can say `own(id)` in one line.

## Lines 166 to 168: a small helper (`zero`)

`return value == null ? BigDecimal.ZERO : value;`: the "if empty use 0" shortcut. `condition ? a : b` means "if condition then a, else b."

## The pattern, in six lines

Every controller in the system does this. Learn it once:
1. `@PreAuthorize` on every method.
2. `RequestContext.get()` gives the tenant and company.
3. **Every** SQL has `tenant_id` and `company_id`, or `own(id)` runs first.
4. The `record` with validation labels receives the data.
5. `ApiException.bad("...")` for a message the user should read.
6. `logs.audit(...)` after a change.

## Exercises (do these to be sure you understand)

1. Add the audit log to `addTask`. Which line shows how?
2. Remove the `and tenant_id = ?` from `own()` and write the test that should fail. (Then put it back.) See `docs/DEVELOPER_GUIDE.md`, section 5, step 5.
3. Add a `DELETE /{id}/tasks/{task}` endpoint. What permission should it need? What must it check first?
4. What happens if two users toggle the same task at the same moment?
