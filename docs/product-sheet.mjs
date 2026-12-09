// Makes docs/Akery-Accounting-product-sheet.pdf. Run from a folder where playwright-core is installed: node docs/product-sheet.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(process.cwd() + '/')('playwright-core');
const here = fileURLToPath(new URL('.', import.meta.url));
const logo = 'data:image/png;base64,' + readFileSync(here + '../frontend/public/logo-full.png').toString('base64');
const list = items => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`;

const html = `<!doctype html><meta charset="utf-8"><style>
 body{font:9.4pt/1.38 Segoe UI,Arial,sans-serif;color:#1e293b;margin:0}
 header{display:flex;justify-content:space-between;align-items:center;border-bottom:4px solid #0b2a66;padding-bottom:8px}
 header img{height:60px} h1{color:#0b2a66;font-size:19pt;margin:0} h2{color:#0b2a66;font-size:12.5pt;margin:9px 0 2px;break-after:avoid}
 p{margin:3px 0} ul{margin:3px 0;padding-left:18px} li{margin:1px 0}
 .cols{display:grid;grid-template-columns:1fr 1fr;gap:0 22px} .box{border:1px solid #cbd5e1;border-radius:6px;padding:2px 12px;break-inside:avoid}
 .limits{border-left:4px solid #d4a017;background:#fffbeb;padding:4px 12px;margin-top:8px}
</style>
<header><div><h1>Akery Accounting</h1><p>Accounting, point of sale and stock for growing businesses in Zimbabwe</p></div><img src="${logo}"></header>

<h2>What it is for</h2>
<p>Businesses that outgrow Excel: shops, wholesalers, service companies and small groups with several branches, that need to see profit, stock, who owes them and what they owe, and file VAT with confidence. It runs in the browser, so owners can look at the numbers from anywhere.</p>

<div class="cols">
<div class="box"><h2>Books and reports</h2>${list([
  'Double-entry ledger; posted entries are locked and corrected by reversal', 'Trial balance with drill-down to each entry',
  'Profit and loss, balance sheet, cash flow, changes in equity', 'Profit by year, to see growth', 'Budgets and budget against actual',
  'VAT return with document listing and a ledger check', 'Excel (with live formulas) and PDF for the main reports',
  'Fiscal years, year-end lock, recurring journals'])}</div>
<div class="box"><h2>Selling and the till</h2>${list([
  'Quotations, proforma and tax invoices, credit and debit notes, delivery notes', 'Point of sale in USD and ZWG, cash, EcoCash and swipe, cash-up',
  'ZIMRA fiscal device integration with QR code on the receipt', 'Your own invoice designs, shared across companies, with a designer and logo tools',
  'Customer ageing and bulk email to customers', 'CRM: leads, follow-ups, calendar'])}</div>
<div class="box"><h2>Buying and stock</h2>${list([
  'Purchase orders, goods received, supplier invoices, payments', 'Stock on hand, adjustments, transfers between branches and warehouses',
  'Product import from Excel with opening stock', 'Reorder levels', 'Supplier ageing'])}</div>
<div class="box"><h2>Money and people</h2>${list([
  'Bank, cash and EcoCash accounts', 'Bank statement import (CSV, OFX, QIF, MT940) with automatic matching and reconciliation',
  'Payroll with PAYE tables', 'Fixed assets and depreciation', 'Multiple currencies with exchange rates'])}</div>
<div class="box"><h2>Control and safety</h2>${list([
  'Companies, branches and roles; each person sees only what they need', 'Approval rules for journals and documents',
  'Full audit trail of who changed what', 'Sign-in limits, password reset by email', 'Nightly database backups and a user acceptance test report for sign-off'])}</div>
<div class="box"><h2>Also included</h2>${list([
  'Manufacturing with bills of materials and work in progress', 'Projects with time billing', 'Rentals, investments, loans and bureau de change',
  'Warehouses', 'Webhooks for connecting other systems'])}</div>
</div>

<div class="limits"><h2 style="margin-top:2px">What to know before you buy</h2>${list([
  '<b>Not certified.</b> It follows normal double-entry practice, but it has not been audited against IFRS or ZIMRA rules. Have your accountant review the reports for your business.',
  '<b>Payroll.</b> PAYE follows the 2025 ZIMRA tables. NSSA and ZIMDEF amounts must be confirmed against current rates before you rely on them.',
  '<b>Fiscal devices.</b> Tested against a fiscal gateway and one device. Check each device type at your site before going live.',
  '<b>Year end</b> locks the year and carries the result forward in equity; it does not post a separate closing journal. No IAS 29 (hyperinflation) reporting.',
  '<b>Specialist needs</b> such as construction contracts, large-scale manufacturing, banking or grant accounting are outside what it does today.',
  '<b>Restores</b> from backup are done by your supplier, on request, into a separate database first.'])}</div>
<p style="margin-top:8px;font-size:9pt;color:#64748b">Features are described as they are today and may change. This sheet is not a warranty.</p>`;

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.pdf({ path: here + 'Akery-Accounting-product-sheet.pdf', format: 'A4', printBackground: true, margin: { top: '9mm', bottom: '8mm', left: '13mm', right: '13mm' } });
await browser.close();
