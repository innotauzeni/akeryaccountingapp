import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** The public front page: what the system does and how money flows into the books. Every figure on it is an example. */
@Component({
  imports: [RouterLink],
  styles: `
    :host { display: block; --navy: #0b1f4d; --navy2: #12367f; --amber: #e8a317; background: #f7f9fd; color: #0f172a; }
    .hero { background: radial-gradient(1200px 600px at 80% -10%, #2b56b8 0, transparent 60%), linear-gradient(135deg, var(--navy), var(--navy2)); }
    .amber { color: var(--amber); }
    .cta { background: var(--amber); color: #1b1200; }
    .cta:hover { filter: brightness(1.08); }
    .glass { background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.18); }
    .bar { transform-origin: bottom; animation: grow 1.4s ease-out both; }
    @keyframes grow { from { transform: scaleY(0); } }
    .draw { stroke-dasharray: 600; animation: draw 2.4s ease-out both; }
    @keyframes draw { from { stroke-dashoffset: 600; } }
    .float { animation: float 6s ease-in-out infinite; }
    @keyframes float { 50% { transform: translateY(-10px); } }
    .dash { stroke-dasharray: 8 8; animation: march 1s linear infinite; }
    @keyframes march { to { stroke-dashoffset: -16; } }
    @media (prefers-reduced-motion: reduce) { .bar, .draw, .float, .dash { animation: none; } }
  `,
  template: `
    <header class="hero text-white">
      <nav class="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-4">
        <img src="logo-full-light.png" alt="Akery Accounting" class="mr-auto h-10 w-auto max-w-[55%] object-contain sm:h-12" />
        <a href="#how" class="hidden text-white/80 hover:text-white md:inline">How it works</a>
        <a href="#modules" class="hidden text-white/80 hover:text-white md:inline">Modules</a>
        <a routerLink="/documentation" class="hidden text-white/80 hover:text-white md:inline">Guides</a>
        <a routerLink="/login" class="glass rounded-lg px-4 py-2 font-medium">Sign in</a>
        <a routerLink="/login" [queryParams]="{ signup: 1 }" class="cta rounded-lg px-4 py-2 font-semibold">Start free</a>
      </nav>

      <div class="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-8 pb-16 lg:grid-cols-2 lg:pt-14 lg:pb-24">
        <div>
          <h1 class="text-4xl leading-tight font-bold sm:text-5xl">Run the business.<br /><span class="amber">The books write themselves.</span></h1>
          <p class="mt-5 max-w-xl text-lg text-white/80">Invoices, till sales, school fees, rent, vehicles and payroll all post to one set of accounts, in US dollars, ZWG and more. You see how you are doing today, not at month end.</p>
          <div class="mt-7 flex flex-wrap gap-3">
            <a routerLink="/login" [queryParams]="{ signup: 1 }" class="cta rounded-xl px-6 py-3 text-lg font-bold">Create your organisation</a>
            <a href="#how" class="glass rounded-xl px-6 py-3 text-lg">See how it works</a>
          </div>
          <p class="mt-4 text-sm text-white/60">A setup assistant prepares your chart of accounts, financial year and tax.</p>
        </div>

        <!-- dashboard illustration -->
        <div class="float">
          <svg viewBox="0 0 560 400" class="w-full drop-shadow-2xl" role="img" aria-label="Example dashboard showing income, expenses and profit">
            <rect width="560" height="400" rx="18" fill="#fff" />
            <rect width="560" height="42" rx="18" fill="#eef2fb" /><rect y="24" width="560" height="18" fill="#eef2fb" />
            <circle cx="22" cy="21" r="6" fill="#f87171" /><circle cx="42" cy="21" r="6" fill="#fbbf24" /><circle cx="62" cy="21" r="6" fill="#34d399" />
            <text x="96" y="26" font-size="13" fill="#64748b">Dashboard · example figures</text>
            @for (k of kpis; track k.label) {
              <g [attr.transform]="'translate(' + k.x + ',58)'">
                <rect width="166" height="74" rx="12" [attr.fill]="k.bg" />
                <text x="14" y="28" font-size="13" fill="#475569">{{ k.label }}</text>
                <text x="14" y="58" font-size="24" font-weight="700" fill="#0b1f4d">{{ k.value }}</text>
              </g>
            }
            <text x="20" y="164" font-size="13" font-weight="600" fill="#0b1f4d">Income and expenses</text>
            @for (b of bars; track b.x) {
              <rect class="bar" [style.transform-box]="'fill-box'" [attr.x]="b.x" [attr.y]="300 - b.in" width="16" [attr.height]="b.in" rx="3" fill="#12367f" />
              <rect class="bar" [style.transform-box]="'fill-box'" [attr.x]="b.x + 19" [attr.y]="300 - b.out" width="16" [attr.height]="b.out" rx="3" fill="#e8a317" />
              <text [attr.x]="b.x + 17" y="318" font-size="11" text-anchor="middle" fill="#94a3b8">{{ b.m }}</text>
            }
            <line x1="20" y1="300" x2="340" y2="300" stroke="#e2e8f0" />
            <text x="366" y="164" font-size="13" font-weight="600" fill="#0b1f4d">Where money goes</text>
            <g transform="translate(450,240) rotate(-90)" fill="none" stroke-width="28">
              <circle r="56" stroke="#12367f" stroke-dasharray="158 352" />
              <circle r="56" stroke="#e8a317" stroke-dasharray="88 352" stroke-dashoffset="-158" />
              <circle r="56" stroke="#10b981" stroke-dasharray="64 352" stroke-dashoffset="-246" />
              <circle r="56" stroke="#cbd5e1" stroke-dasharray="42 352" stroke-dashoffset="-310" />
            </g>
            <g font-size="11" fill="#475569">
              <circle cx="372" cy="326" r="5" fill="#12367f" /><text x="382" y="330">Stock</text>
              <circle cx="430" cy="326" r="5" fill="#e8a317" /><text x="440" y="330">Wages</text>
              <circle cx="490" cy="326" r="5" fill="#10b981" /><text x="500" y="330">Rent</text>
            </g>
            <polyline class="draw" points="20,388 80,381 140,384 200,372 260,375 320,364 380,368 440,356 540,348" fill="none" stroke="#10b981" stroke-width="3" />
            <text x="20" y="346" font-size="13" font-weight="600" fill="#0b1f4d">Cash at bank</text>
          </svg>
        </div>
      </div>
    </header>

    <main>
      <section id="how" class="mx-auto max-w-6xl px-4 py-16">
        <h2 class="text-center text-3xl font-bold">One entry. The whole set of books.</h2>
        <p class="mx-auto mt-3 max-w-2xl text-center text-slate-600">You record what happened in everyday words. The double entry behind it is made for you, and it always balances.</p>

        <!-- the flow: stacked on phones, across on wider screens -->
        <ol class="mt-10 grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] md:items-center">
          @for (f of flow; track f.title; let last = $last) {
            <li class="rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm">
              <svg viewBox="0 0 64 64" class="mx-auto h-16 w-16" aria-hidden="true"><circle cx="32" cy="32" r="31" [attr.fill]="f.bg" /><path [attr.d]="f.icon" fill="none" [attr.stroke]="f.ink" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>
              <h3 class="mt-3 font-bold">{{ f.title }}</h3><p class="mt-1 text-sm text-slate-600">{{ f.text }}</p>
            </li>
            @if (!last) {
              <li aria-hidden="true" class="flex justify-center">
                <svg viewBox="0 0 44 20" class="h-5 w-11 rotate-90 md:rotate-0"><line class="dash" x1="0" y1="10" x2="34" y2="10" stroke="#e8a317" stroke-width="3" /><path d="M32 3l10 7-10 7z" fill="#e8a317" /></svg>
              </li>
            }
          }
        </ol>

        <!-- double entry picture -->
        <div class="mt-12 grid items-center gap-8 rounded-3xl bg-white p-6 shadow-sm md:grid-cols-2 md:p-10">
          <div>
            <h3 class="text-2xl font-bold">A $115 sale, explained</h3>
            <p class="mt-2 text-slate-600">You press <strong>Complete sale</strong>. The system writes this for you:</p>
            <div class="mt-4 overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead class="text-slate-500"><tr><th class="py-1">Account</th><th class="py-1 text-right">Debit</th><th class="py-1 text-right">Credit</th></tr></thead>
                <tbody class="tabular-nums">
                  <tr class="border-t border-slate-100"><td class="py-2">Cash on hand <span class="block text-xs text-slate-400">money came in</span></td><td class="text-right">115.00</td><td></td></tr>
                  <tr class="border-t border-slate-100"><td class="py-2">Sales <span class="block text-xs text-slate-400">what you earned</span></td><td></td><td class="text-right">100.00</td></tr>
                  <tr class="border-t border-slate-100"><td class="py-2">VAT on sales <span class="block text-xs text-slate-400">held for ZIMRA</span></td><td></td><td class="text-right">15.00</td></tr>
                  <tr class="border-t-2 border-slate-300 font-bold"><td class="py-2">Total</td><td class="text-right">115.00</td><td class="text-right">115.00</td></tr>
                </tbody>
              </table>
            </div>
          </div>
          <svg viewBox="0 0 320 240" class="mx-auto w-full max-w-sm" role="img" aria-label="A balance scale showing debits equal to credits">
            <rect x="154" y="40" width="12" height="170" rx="6" fill="#0b1f4d" /><rect x="100" y="206" width="120" height="14" rx="7" fill="#0b1f4d" />
            <rect x="40" y="46" width="240" height="10" rx="5" fill="#e8a317" /><circle cx="160" cy="45" r="14" fill="#e8a317" />
            <g stroke="#94a3b8" stroke-width="2" fill="none"><path d="M60 56L28 130M60 56l32 74M260 56l-32 74M260 56l32 74" /></g>
            <path d="M20 130h80a40 22 0 0 1-80 0z" fill="#12367f" /><path d="M220 130h80a40 22 0 0 1-80 0z" fill="#10b981" />
            <text x="60" y="180" text-anchor="middle" font-size="15" font-weight="700" fill="#12367f">Debit 115</text>
            <text x="260" y="180" text-anchor="middle" font-size="15" font-weight="700" fill="#059669">Credit 115</text>
          </svg>
        </div>
      </section>

      <section class="bg-white py-16">
        <div class="mx-auto max-w-6xl px-4">
          <h2 class="text-center text-3xl font-bold">Know how you are doing</h2>
          <p class="mx-auto mt-3 max-w-2xl text-center text-slate-600">Profit and loss, balance sheet, cash flow, who owes you and whom you owe, any day you ask. (The pictures show example figures.)</p>
          <div class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <figure class="rounded-2xl border border-slate-200 p-5">
              <figcaption class="font-bold">Profit this year</figcaption>
              <svg viewBox="0 0 280 130" class="mt-3 w-full" aria-hidden="true">
                <path d="M0 110 L40 95 L80 100 L120 70 L160 78 L200 45 L240 52 L280 18 L280 130 L0 130Z" fill="#e0e7ff" />
                <polyline class="draw" points="0,110 40,95 80,100 120,70 160,78 200,45 240,52 280,18" fill="none" stroke="#12367f" stroke-width="3" />
              </svg>
            </figure>
            <figure class="rounded-2xl border border-slate-200 p-5">
              <figcaption class="font-bold">Who owes you, and for how long</figcaption>
              <div class="mt-4 space-y-3 text-sm">
                @for (a of ageing; track a.label) {
                  <div><div class="flex justify-between"><span>{{ a.label }}</span><span class="tabular-nums">{{ a.value }}</span></div>
                    <div class="mt-1 h-3 rounded-full bg-slate-100"><div class="h-3 rounded-full" [style.width.%]="a.pct" [style.background]="a.colour"></div></div></div>
                }
              </div>
            </figure>
            <figure class="rounded-2xl border border-slate-200 p-5 sm:col-span-2 lg:col-span-1">
              <figcaption class="font-bold">Balance sheet at a glance</figcaption>
              <svg viewBox="0 0 280 150" class="mt-3 w-full" aria-label="Assets equal liabilities plus equity" role="img">
                <rect x="40" y="10" width="80" height="120" rx="6" fill="#12367f" /><text x="80" y="75" text-anchor="middle" fill="#fff" font-size="13">Assets</text>
                <rect x="160" y="10" width="80" height="48" rx="6" fill="#e8a317" /><text x="200" y="39" text-anchor="middle" fill="#1b1200" font-size="13">Owed</text>
                <rect x="160" y="62" width="80" height="68" rx="6" fill="#10b981" /><text x="200" y="101" text-anchor="middle" fill="#fff" font-size="13">Yours</text>
                <text x="140" y="76" text-anchor="middle" font-size="22" font-weight="700" fill="#0f172a">=</text>
              </svg>
            </figure>
          </div>
        </div>
      </section>

      <section id="modules" class="mx-auto max-w-6xl px-4 py-16">
        <h2 class="text-center text-3xl font-bold">Take the parts your business needs</h2>
        <div class="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          @for (m of modules; track m.title) {
            <article class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-md">
              <svg viewBox="0 0 48 48" class="h-12 w-12" aria-hidden="true"><rect width="48" height="48" rx="12" fill="#eef2ff" /><path [attr.d]="m.icon" fill="none" stroke="#12367f" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
              <h3 class="mt-3 font-bold">{{ m.title }}</h3><p class="mt-1 text-sm text-slate-600">{{ m.text }}</p>
            </article>
          }
        </div>
      </section>

      <section class="hero py-16 text-white">
        <div class="mx-auto grid max-w-6xl items-center gap-10 px-4 md:grid-cols-[1fr_16rem]">
          <div>
            <h2 class="text-3xl font-bold">Set up in an afternoon</h2>
            <ol class="mt-6 space-y-4">
              @for (s of steps; track s.title; let i = $index) {
                <li class="flex gap-4"><span class="cta flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold">{{ i + 1 }}</span>
                  <div><h3 class="font-bold">{{ s.title }}</h3><p class="text-white/75">{{ s.text }}</p></div></li>
              }
            </ol>
            <a routerLink="/login" [queryParams]="{ signup: 1 }" class="cta mt-8 inline-block rounded-xl px-6 py-3 text-lg font-bold">Start now</a>
          </div>
          <!-- phone illustration: the same system in a phone browser -->
          <svg viewBox="0 0 200 400" class="float mx-auto w-48 md:w-full" role="img" aria-label="The system on a phone">
            <rect width="200" height="400" rx="32" fill="#020617" /><rect x="9" y="9" width="182" height="382" rx="24" fill="#f8fafc" />
            <rect x="72" y="16" width="56" height="12" rx="6" fill="#020617" />
            <text x="24" y="58" font-size="13" font-weight="700" fill="#0b1f4d">Today</text>
            <rect x="24" y="70" width="152" height="62" rx="12" fill="#12367f" /><text x="36" y="94" font-size="11" fill="#c7d2fe">Sales (example)</text><text x="36" y="119" font-size="22" font-weight="700" fill="#fff">$1,240</text>
            @for (y of [146, 196, 246]; track y) {
              <rect x="24" [attr.y]="y" width="152" height="40" rx="10" fill="#fff" stroke="#e2e8f0" />
              <circle cx="44" [attr.cy]="y + 20" r="9" fill="#fde68a" /><rect x="60" [attr.y]="y + 12" width="70" height="6" rx="3" fill="#334155" /><rect x="60" [attr.y]="y + 24" width="44" height="5" rx="2.5" fill="#cbd5e1" />
              <rect x="142" [attr.y]="y + 16" width="24" height="7" rx="3.5" fill="#10b981" />
            }
            <rect x="24" y="310" width="152" height="38" rx="12" fill="#e8a317" /><text x="100" y="334" text-anchor="middle" font-size="13" font-weight="700" fill="#1b1200">New sale</text>
          </svg>
        </div>
      </section>
    </main>

    <footer class="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-8 text-sm text-slate-500">
      <span class="mr-auto">Akery Accounting</span>
      <a routerLink="/documentation" class="hover:underline">Guides</a>
      <a routerLink="/login" class="hover:underline">Sign in</a>
    </footer>
  `,
})
export class Landing {
  readonly kpis = [
    { label: 'Income this month', value: '$18,450', x: 16, bg: '#eef2ff' },
    { label: 'Expenses', value: '$11,020', x: 197, bg: '#fef6e0' },
    { label: 'Profit', value: '$7,430', x: 378, bg: '#e7f8f0' },
  ];
  readonly bars = [['Jul', 66, 48], ['Aug', 78, 55], ['Sep', 72, 60], ['Oct', 96, 63], ['Nov', 104, 70], ['Dec', 120, 74]]
    .map(([m, i, o], n) => ({ m: m as string, in: i as number, out: o as number, x: 26 + n * 52 }));
  readonly ageing = [
    { label: 'Not due yet', value: '$6,200', pct: 78, colour: '#10b981' },
    { label: '1 to 30 days late', value: '$2,100', pct: 34, colour: '#e8a317' },
    { label: 'Over 30 days late', value: '$800', pct: 14, colour: '#ef4444' },
  ];
  readonly flow = [
    { title: 'Something happens', text: 'A sale, a bill, fuel, rent or a school fee.', bg: '#eef2ff', ink: '#12367f', icon: 'M18 24h28l-3 18H21zM26 24v-4a6 6 0 0 1 12 0v4' },
    { title: 'You record it', text: 'On the till, the phone or an office screen.', bg: '#fef6e0', ink: '#a16207', icon: 'M20 16h24v32H20zM26 26h12M26 33h12M26 40h7' },
    { title: 'The books update', text: 'Double entry, tax and stock in one step.', bg: '#e7f8f0', ink: '#047857', icon: 'M32 18v30M18 24h28M22 24l-6 12h12zM42 24l-6 12h12z' },
    { title: 'You see the picture', text: 'Profit, cash and who owes you, today.', bg: '#fde8e8', ink: '#b91c1c', icon: 'M18 46h30M22 46V34M32 46V22M42 46V28' },
  ];
  readonly modules = [
    { title: 'Sales and purchases', text: 'Quotations to invoices, receipts, bills and statements.', icon: 'M15 14h18v20l-3-2-3 2-3-2-3 2-3-2-3 2zM19 20h10M19 25h10' },
    { title: 'Point of sale', text: 'Scan and sell, returns, cash-up, and offline selling.', icon: 'M13 18h22v14H13zM17 32v4M31 32v4M19 18v-5h10v5' },
    { title: 'Stock', text: 'Warehouses, stock takes and cost of sales.', icon: 'M24 12l12 6v12l-12 6-12-6V18zM12 18l12 6 12-6M24 24v12' },
    { title: 'School fees', text: 'Term billing, exam fees, trips, hostels and arrears.', icon: 'M10 20l14-7 14 7-14 7zM16 24v8c5 4 11 4 16 0v-8' },
    { title: 'Fleet and logistics', text: 'Vehicles, trips, jobs, freight invoices and cost per vehicle.', icon: 'M10 30V18h18v12M28 22h6l4 5v3h-10M16 34a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM32 34a3 3 0 1 0 0-6 3 3 0 0 0 0 6z' },
    { title: 'Rentals', text: 'Leases, deposits, rent runs and landlord statements.', icon: 'M12 24l12-11 12 11M16 21v15h16V21M22 36v-8h4v8' },
    { title: 'Payroll', text: 'Payslips with PAYE, NSSA and the levies.', icon: 'M24 22a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM13 38c0-7 5-11 11-11s11 4 11 11' },
    { title: 'CRM', text: 'Leads, deals and follow-ups that reach the invoice.', icon: 'M12 14h24v18H22l-8 6v-6h-2zM18 21h12M18 26h8' },
  ];
  readonly steps = [
    { title: 'Create your organisation', text: 'Name, company, currency and your sign-in.' },
    { title: 'Describe your business', text: 'The setup assistant suggests the accounts, financial year and tax. You check before anything is made.' },
    { title: 'Bring your balances and start', text: 'Enter what you have and owe, then raise your first invoice.' },
  ];
}
