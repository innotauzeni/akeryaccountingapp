import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

interface Guide { file: string; title: string; about: string; size: string }

/** The documentation anyone can open without signing in: guides to download, and how to connect another system. */
@Component({
  imports: [RouterLink],
  template: `
    <div class="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header class="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div class="mx-auto flex max-w-4xl items-center gap-4 p-4">
          <img src="logo-full.png" alt="Akery Accounting" class="max-h-12 w-auto" />
          <h1 class="mr-auto text-xl font-bold">Documentation</h1>
          <a routerLink="/login" class="btn">Sign in</a>
        </div>
      </header>
      <main class="mx-auto max-w-4xl space-y-6 p-4 pb-16">
        <section class="section">
          <h2>Guides to download</h2>
          <div class="grid gap-3 sm:grid-cols-2">
            @for (g of guides; track g.file) {
              <a [href]="'guides/' + g.file" target="_blank" rel="noopener" class="card block transition hover:-translate-y-0.5 hover:shadow-md">
                <div class="font-semibold">{{ g.title }}</div>
                <p class="mt-1 text-sm text-slate-500">{{ g.about }}</p>
                <div class="mt-2 text-xs font-medium text-[var(--primary)]">PDF · {{ g.size }}</div>
              </a>
            }
          </div>
        </section>

        <section class="section space-y-3">
          <h2>Connecting another system</h2>
          <p>Akery connects to other systems in three ways, and none of them needs a programmer on our side. Each is set up by someone signed in to your organisation, with the right permission.</p>

          <h3 class="font-bold">1. System keys: let another program use Akery</h3>
          <p>In <b>Settings → System Keys</b> make a key. It acts as the person who made it, so it can do only what that person may, and a read-only key can only read. The other program sends it as <code>Authorization: Bearer &lt;key&gt;</code> to the same API the screens use, for example <code>GET /api/customers</code> or <code>POST /api/trade/invoices</code>. A key can never reach users and roles, settings, logs or platform screens.</p>

          <h3 class="font-bold">2. Connectors: receive another system's data, mapped without code</h3>
          <p>In <b>Settings → Connectors</b> choose which field of the other system fills each of ours (a field mapper writes the definition, so no JSON is needed), and the records are created one item at a time: customers, suppliers, products, invoices, journals, receipts and payments, stock, loan clients, employees and about ninety other kinds. The other system posts to <code>/api/inbound/&lt;connector number&gt;</code> with a system key, or the connector can <b>fetch</b> its data from an address, such as another system's API. Fields are mapped with <code>{{ '{{name}}' }}</code>, filters such as <code>number</code>, <code>date</code>, <code>default</code> and <code>map</code>, and <code>$each</code> for lines. <b>Try it on the sample</b> shows what would be created without creating anything. An item with a key is never processed twice, so the other system may safely send it again, and each item is answered as done, skipped or failed with its reason.</p>

          <h3 class="font-bold">3. Webhooks: tell another system when something happens</h3>
          <p>In <b>Settings → Webhooks</b> choose the events (invoice posted, receipt recorded, loan repaid and more). Akery sends a signed message to the other system's address, retrying after 1, 5, 30 and 120 minutes if it cannot be reached. A webhook can also <b>fetch the record and reshape it with a template</b>, and add the headers the other system asks for, so a system with its own web service, such as an accounting package that takes invoices at an address, receives exactly the fields it expects.</p>

          <div class="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <b>Worked example: sending posted invoices to another system's web service.</b>
            <ol class="mt-2 list-decimal space-y-1 pl-5">
              <li>Make a <b>read-only system key</b>. The webhook uses it to read the invoice it is about to send.</li>
              <li>Save the other system once under <b>Connections</b>: its base address, such as <code>https://other-system.example</code>, and its headers, such as <code>Authorization: Bearer their-key</code> (stored encrypted, never shown again). <b>Test</b> checks it can be reached.</li>
              <li>New webhook, event <i>Sales invoice posted</i>. In <b>Send to</b> pick the connection from the list and give only the path, <code>/api/invoices</code>.</li>
              <li>Fetch the record from <code>/api/trade/invoices/{{ '{recordId}' }}</code>, with that key.</li>
                            <li>Template: <code>{{ example }}</code></li>
              <li>Use <b>Try it</b> with a sample, save, post an invoice, and watch <b>Recent messages</b>: <i>SENT</i> means the other system accepted it.</li>
            </ol>
            <p class="mt-2 text-slate-500">The invoice data offered to a template includes <code>data.document.number</code>, <code>.date</code>, <code>.total</code>, <code>data.partyCode</code> (the customer's code), <code>data.netTotal</code>, <code>data.taxTotal</code> and <code>data.lines</code>, each with its <code>productCode</code>, <code>quantity</code>, <code>unitPrice</code>, <code>taxCode</code>, <code>net</code> and <code>tax</code>.</p>
          </div>

          <h3 class="font-bold">Good to know</h3>
          <ul class="list-disc space-y-1 pl-5">
            <li>A webhook address must start with <code>https://</code>. An organisation whose other system offers only <code>http://</code> can ask its provider to allow plain http to public addresses; the invoice and the key then travel unencrypted, so https or a VPN is better.</li>
            <li>Both systems must hold the same codes: the customer and product codes in Akery are what the other system is sent.</li>
            <li>A message the other system refuses is retried and then marked failed with the reason; nothing is lost silently.</li>
            <li>A connector or webhook calls only Akery's own API, so everything it does passes the same permissions, numbering and audit trail as a person at a screen.</li>
          </ul>
        </section>

        <p class="text-center text-sm text-slate-500">Need help? Ask the person who set up your organisation, or your provider.</p>
      </main>
    </div>
  `,
})
export class Documentation {
  readonly example = '{"InvoiceNo": "{{data.document.number}}", "Customer": "{{data.partyCode}}", "Total": "{{data.document.total|number}}", "Lines": {"$each": "data.lines", "as": {"Item": "{{productCode}}", "Qty": "{{quantity|number}}"}}}';
  readonly guides: Guide[] = [
    { file: 'Akery-Accounting-Manual.pdf', title: 'The user manual', about: 'Every module from set-up to month end, with screens, the reasons for each step, and worked scenarios for a lender and a food producer.', size: '25 MB' },
    { file: 'Akery-Accounting-product-sheet.pdf', title: 'Product sheet', about: 'What Akery does, in two pages.', size: '0.2 MB' },
    { file: 'Akery-Production-and-Accounting-Demonstration.pdf', title: 'Production and accounting', about: 'How a bakery and a butchery are set up, how each production step reaches the ledger, and how to read the cost reports.', size: '2.8 MB' },
    { file: 'Akery-Mine-Production-Setup.pdf', title: 'Setting up a mine or quarry', about: 'The production log, grades and stockpile costs for a small mine.', size: '0.2 MB' },
  ];
}
