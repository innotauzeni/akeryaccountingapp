# TelAccount

SaaS accounting for several companies and branches, starting with Zimbabwe. Plan: [docs/PLAN.md](docs/PLAN.md).

How to use it: [docs/USER_GUIDE.md](docs/USER_GUIDE.md).

## Run (development)

MySQL 8.4 must be running (Laragon). The `telaccount` database is created on first start.

```bash
# backend, http://localhost:8095
cd backend
export JAVA_HOME="/c/Program Files/Java/jdk-27.0.1.1"   # JDK 25 or later
./mvnw spring-boot:run

# frontend, http://localhost:4200
cd frontend
npm install
npm start
```

Open http://localhost:4200, choose "Create a new organisation", and sign in.

API checks (backend running): `node tests/api-smoke.mjs` and `node tests/ledger-smoke.mjs`, `node tests/approval-email-smoke.mjs` (backend started with `MAIL_ALLOW_PRIVATE=true`), `node tests/email-smoke.mjs` (backend started with `MAIL_ALLOW_PRIVATE=true` and `MAIL_API_OVERRIDE=http://localhost:8097`), `node tests/inventory-smoke.mjs`, `node tests/sales-smoke.mjs`, `node tests/costcentre-smoke.mjs`, `node tests/bank-smoke.mjs`, `node tests/loan-smoke.mjs`, `node tests/lending-smoke.mjs`, `node tests/bureau-smoke.mjs`, `node tests/rental-smoke.mjs`, `node tests/rental-plus-smoke.mjs`, `node tests/loan-method-smoke.mjs`, `node tests/fleet-smoke.mjs`, `node tests/logistics-smoke.mjs`, `node tests/logistics-plus-smoke.mjs`, `node tests/school-smoke.mjs`, `node tests/school-extras-smoke.mjs`, `node tests/transport-books-smoke.mjs`, `node tests/licence-smoke.mjs` (needs the system owner login from `backend/config/application.yml`), `node tests/investment-smoke.mjs`, `node tests/payroll-smoke.mjs`, `node tests/template-smoke.mjs` (start the backend with `APP_AI_BASEURL=http://localhost:8098`), `node tests/statement-smoke.mjs`, `node tests/security-smoke.mjs`, `node tests/integration-smoke.mjs` (backend started with `WEBHOOK_ALLOW_PRIVATE=true`), `node tests/trade-smoke.mjs`, `node tests/crm-smoke.mjs` (backend started with `APP_AI_BASEURL=http://localhost:8098`; a stand-in answers for the AI service), `node tests/crm-team-smoke.mjs` (backend started with `MAIL_ALLOW_PRIVATE=true`), `node tests/crm-scale-smoke.mjs` (backend started with `APP_AI_BASEURL=http://localhost:8098`; it fills a throwaway company with 30,000 leads) (and `node tests/modules-smoke.mjs`, which needs the backend started with `FISCAL_BASE_URL=http://localhost:8099`)

## Before production

- Set `JWT_SECRET` (32+ characters), `DB_URL`, `DB_USER`, `DB_PASSWORD`.
- Set `APP_SECRET_KEY` (24+ characters) to encrypt FiscalHub tokens. Changing it later makes saved tokens unreadable.
- Serve over HTTPS.
- Set up a default email provider (sign-up codes and password reset), and behind a proxy set `SERVER_FORWARD_HEADERS_STRATEGY=native` so sign-in limits see real addresses.
- Never set `MAIL_API_OVERRIDE` in production: it is for tests and redirects every provider call.
- If behind a reverse proxy, configure forwarded headers so logs show the real client IP.

## Adding a screen

1. Flyway migration: insert the `sub_module` and its `sub_module_action` rows.
2. Protect each endpoint with `@PreAuthorize("hasAuthority('<SUB_MODULE>.<ACTION>')")`.
3. For a list and form screen, add one entry in `frontend/src/app/features/resource/resources.ts`.

## System owner

Created once, at first start, from `app.system-owner.*` (email, username, full-name, password) in the git-ignored
`backend/config/application.yml`, or the matching environment variables. Start the backend from the `backend` folder
so the file is found. After the account exists the password line can be removed.

The owner can open any organisation, reset any password, sign in as any user, suspend organisations and edit
currencies, business categories and menus. Subscribers never see the owner account; their logs show "System support".

## Setting up a company's books

1. General Ledger > Chart of Accounts > **Load standard chart** (or add your own).
2. General Ledger > Fiscal Periods > **Add** a fiscal year.
3. General Ledger > Exchange Rates, if you use more than one currency.
4. Optional: Approvals > Approval Matrix, and Settings > Document Numbering.
5. Select a branch, then General Ledger > Journals.

## Invoicing

1. General Ledger > Tax Codes: enter your VAT rates.
2. Receivables > Customers, or Payables > Suppliers.
3. Receivables > Invoices: save, then post. Receipts settle posted invoices.

Posting accounts default to the standard chart codes; change them under General Ledger > Posting Accounts.

## Fiscalisation (FiscalHub)

1. In the FiscalHub console (https://fiscal.daraerp.co.zw) create an API token for a **test** device.
2. Fiscalisation > Fiscal Devices: choose the branch, enter the device id and token, save, then press the test button.
3. General Ledger tax codes: use rates (or fiscal tax IDs) the device lists. Products need an HS code if you are VAT registered.
4. Post an invoice, then press **Fiscalise**.

The gateway address is `app.fiscal.base-url` (environment `FISCAL_BASE_URL`).

## API explorer (Swagger)

With the backend running, open <http://localhost:8095/swagger-ui.html>. Sign in with `POST /api/public/login`, press **Authorize** and paste the `accessToken`; give `X-Company-Id` (and `X-Branch-Id` to create things) from `GET /api/me`. It is off unless `API_DOCS=true` (or enabled in the local `config/application.yml`). Leave it off on a public server.
