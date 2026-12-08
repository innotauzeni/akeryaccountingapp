import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { column, downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface Row { accountId: number | null; code: string; name: string; accountType: string; opening: number; debit: number; credit: number; closing: number }
interface Entry { journalId: number; date: string; number: string; description: string; debit: number; credit: number; balance: number }
interface Drill { opening: number; closing: number; entries: Entry[]; truncated: boolean }

const GROUPS: [string, string][] = [['ASSET', 'Assets'], ['LIABILITY', 'Liabilities'], ['EQUITY', 'Equity'], ['INCOME', 'Income'], ['EXPENSE', 'Expenses']];
const round = (n: number) => Math.round(n * 10000) / 10000;
/** Opening, movement and closing, each as a debit and a credit. */
const sides = (r: Row) => [Math.max(r.opening, 0), Math.max(-r.opening, 0), r.debit, r.credit, Math.max(r.closing, 0), Math.max(-r.closing, 0)];
const add = (rows: Row[]) => rows.reduce((sum, r) => sides(r).map((v, i) => round(sum[i] + v)), [0, 0, 0, 0, 0, 0]);

@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, RouterLink, HasPermission, Icon],
  template: `
    <div class="page-head">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Trial balance</h1>
        <p class="text-slate-500">{{ scope() }} · {{ from | date: 'd MMM yyyy' }} to {{ to | date: 'd MMM yyyy' }} · {{ currency() }}</p>
      </div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
        <button *hasPermission="'RPT.TRIAL.EXPORT'" class="btn-light" [disabled]="!rows().length" (click)="excel()"><app-icon name="download" /> Excel</button>
        <button *hasPermission="'RPT.TRIAL.EXPORT'" class="btn-light" [disabled]="!rows().length" (click)="pdf()"><app-icon name="download" /> PDF</button>
        <button class="btn" (click)="print()"><app-icon name="print" /> Print</button>
      </div>
    </div>

    @if (rows().length) {
      <div class="mb-4 grid gap-3 sm:grid-cols-3 print:hidden">
        <div class="card"><div class="text-slate-500">Closing debits</div><div class="text-2xl font-bold tabular-nums">{{ totals()[4] | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Closing credits</div><div class="text-2xl font-bold tabular-nums">{{ totals()[5] | number: '1.2-2' }}</div></div>
        <div class="card" [class.!border-emerald-500]="!difference()" [class.!border-red-500]="difference()" role="status">
          <div class="text-slate-500">Difference</div>
          <div class="text-2xl font-bold" [class.text-emerald-600]="!difference()" [class.text-red-600]="difference()">
            @if (difference()) { {{ difference() | number: '1.2-2' }} } @else { ✓ Balanced }
          </div>
        </div>
      </div>
      <div class="mb-3 flex flex-wrap gap-2 print:hidden">
        <input class="input !w-72" placeholder="Find an account by code or name" aria-label="Find account" [ngModel]="query()" (ngModelChange)="query.set($event)" />
        <button class="btn-light" (click)="closed.set(closed().size ? none() : allTypes())">{{ closed().size ? 'Show all accounts' : 'Totals only' }}</button>
        <span class="ml-auto self-center text-xs text-slate-400">Click an account to see what makes up its balance</span>
      </div>
    }

    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left">
        <thead class="grid-head text-xs uppercase">
          <tr><th class="px-3 py-2" rowspan="2">Account</th><th class="px-3 py-1 text-center" colspan="2">Opening</th><th class="px-3 py-1 text-center" colspan="2">Movement</th><th class="px-3 py-1 text-center" colspan="2">Closing</th></tr>
          <tr>@for (n of [1, 2, 3]; track n) { <th class="px-3 py-1 text-right">Debit</th><th class="px-3 py-1 text-right">Credit</th> }</tr>
        </thead>
        <tbody class="tabular-nums">
          @for (g of groups(); track g.type) {
            <tr class="cursor-pointer border-t border-slate-200 bg-slate-100 font-bold dark:border-slate-700 dark:bg-slate-800" (click)="fold(g.type)">
              <td class="px-3 py-2"><button class="flex cursor-pointer items-center gap-2 font-bold" [attr.aria-expanded]="!closed().has(g.type)">
                <app-icon [name]="closed().has(g.type) ? 'right' : 'down'" /> {{ g.title }} <span class="badge">{{ g.rows.length }}</span></button></td>
              @for (v of g.totals; track $index) { <td class="px-3 py-2 text-right">{{ v | number: '1.2-2' }}</td> }
            </tr>
            @if (!closed().has(g.type) || query()) {
              @for (r of g.rows; track r.accountId ?? r.name) {
                <tr class="border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40" [class.cursor-pointer]="drillable(r)" [class.!bg-amber-50]="open() === r.accountId && r.accountId" [class.dark:!bg-slate-800]="open() === r.accountId && r.accountId" (click)="drill(r)">
                  <td class="py-1.5 pr-3 pl-8">
                    <button class="flex items-center gap-2 text-left" [class.cursor-pointer]="drillable(r)" [attr.aria-expanded]="open() === r.accountId">
                      @if (drillable(r)) { <app-icon [name]="open() === r.accountId ? 'down' : 'right'" class="text-slate-400" /> }
                      <span class="text-slate-400">{{ r.code }}</span> <span class="font-medium">{{ r.name }}</span>
                    </button>
                  </td>
                  @for (v of sides(r); track $index) { <td class="px-3 py-1.5 text-right">{{ v ? (v | number: '1.2-2') : '' }}</td> }
                </tr>
                @if (r.accountId && open() === r.accountId) {
                  <tr class="print:hidden"><td colspan="7" class="bg-slate-50 p-3 dark:bg-slate-950">
                    @if (detail(); as d) {
                      <div class="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                        <div class="flex flex-wrap items-center gap-3 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
                          <span class="mr-auto font-semibold">{{ r.code }} {{ r.name }} · {{ d.entries.length }} entries@if (d.truncated) { (first 5,000)}</span>
                          <a class="font-medium text-[var(--primary)] hover:underline" routerLink="/reports/ledger" [queryParams]="{ account: r.accountId, from, to }">Open in general ledger →</a>
                        </div>
                        <div class="max-h-96 overflow-auto">
                          <table class="w-full">
                            <thead class="sticky top-0 bg-slate-100 text-xs uppercase dark:bg-slate-800"><tr>
                              <th class="px-3 py-1.5 text-left">Date</th><th class="px-3 py-1.5 text-left">Journal</th><th class="px-3 py-1.5 text-left">Description</th>
                              <th class="px-3 py-1.5 text-right">Debit</th><th class="px-3 py-1.5 text-right">Credit</th><th class="px-3 py-1.5 text-right">Balance</th></tr></thead>
                            <tbody>
                              <tr class="font-medium"><td class="px-3 py-1" colspan="5">Opening balance</td><td class="px-3 text-right">{{ balance(d.opening) }}</td></tr>
                              @for (e of d.entries; track $index) {
                                <tr class="border-t border-slate-100 dark:border-slate-800">
                                  <td class="px-3 py-1 whitespace-nowrap">{{ e.date | date: 'dd MMM yyyy' }}</td>
                                  <td class="px-3 py-1 whitespace-nowrap">
                                    @if (session.can('FIN.JOURNAL.VIEW')) { <a class="text-[var(--primary)] hover:underline" routerLink="/journals" [queryParams]="{ id: e.journalId }">{{ e.number }}</a> }
                                    @else { {{ e.number }} }
                                  </td>
                                  <td class="px-3 py-1">{{ e.description }}</td>
                                  <td class="px-3 py-1 text-right">{{ e.debit ? (e.debit | number: '1.2-2') : '' }}</td>
                                  <td class="px-3 py-1 text-right">{{ e.credit ? (e.credit | number: '1.2-2') : '' }}</td>
                                  <td class="px-3 py-1 text-right whitespace-nowrap">{{ balance(e.balance) }}</td>
                                </tr>
                              }
                              <tr class="border-t-2 border-slate-300 font-bold"><td class="px-3 py-1" colspan="5">Closing balance</td><td class="px-3 text-right">{{ balance(d.closing) }}</td></tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    } @else { <p class="py-4 text-center text-slate-400">Loading…</p> }
                  </td></tr>
                }
              }
            }
          } @empty { <tr><td colspan="7" class="px-4 py-12 text-center text-slate-400">{{ query() ? 'No account matches' : 'Nothing posted for these dates' }}</td></tr> }
        </tbody>
        @if (rows().length && !query()) {
          <tfoot class="border-t-4 border-double border-slate-500 text-base font-bold tabular-nums">
            <tr><td class="px-3 py-2">Grand total</td>@for (v of totals(); track $index) { <td class="px-3 py-2 text-right">{{ v | number: '1.2-2' }}</td> }</tr>
          </tfoot>
        }
      </table>
    </div>
  `,
})
export class TrialBalance implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly sides = sides;
  readonly rows = signal<Row[]>([]);
  readonly query = signal('');
  readonly closed = signal(new Set<string>());
  readonly open = signal<number | null>(null);
  readonly detail = signal<Drill | null>(null);
  private readonly company = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId));
  readonly currency = computed(() => this.company()?.baseCurrency);
  readonly scope = computed(() => `${this.company()?.name ?? ''} · ${this.company()?.branches.find(b => b.id === this.session.me()?.branchId)?.name ?? 'All branches'}`);
  readonly groups = computed(() => {
    const q = this.query().trim().toLowerCase();
    const found = this.rows().filter(r => !q || `${r.code} ${r.name}`.toLowerCase().includes(q));
    return GROUPS.map(([type, title]) => {
      const rows = found.filter(r => r.accountType === type);
      return { type, title, rows, totals: add(rows) };
    }).filter(g => g.rows.length);
  });
  readonly totals = computed(() => add(this.rows()));
  readonly difference = computed(() => round(this.totals()[4] - this.totals()[5]));

  from = `${today().slice(0, 4)}-01-01`;
  to = today();

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    if (!this.from || !this.to) return;
    this.open.set(null);
    await this.run(async () => this.rows.set((await firstValueFrom(
      this.http.get<{ rows: Row[] }>('/api/reports/trial-balance', { params: { from: this.from, to: this.to } }))).rows));
  }

  drillable(r: Row): boolean {
    return !!r.accountId && this.session.can('RPT.LEDGER.VIEW');
  }

  async drill(r: Row): Promise<void> {
    if (!this.drillable(r)) return;
    const next = this.open() === r.accountId ? null : r.accountId;
    this.open.set(next);
    this.detail.set(null);
    if (!next) return;
    await this.run(async () => {
      const found = await firstValueFrom(this.http.get<Drill>('/api/reports/ledger', { params: { accountId: next, from: this.from, to: this.to } }));
      if (this.open() === next) this.detail.set(found);
    });
  }

  fold(type: string): void {
    const next = new Set(this.closed());
    if (!next.delete(type)) next.add(type);
    this.closed.set(next);
  }

  none(): Set<string> {
    return new Set();
  }

  allTypes(): Set<string> {
    return new Set(GROUPS.map(g => g[0]));
  }

  balance(value: number): string {
    const text = Math.abs(value).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return round(value) === 0 ? text : `${text} ${value > 0 ? 'Dr' : 'Cr'}`;
  }

  /** Closing balances, subtotals, grand total and the difference are all formulas. */
  private sheet(): SheetRow[] {
    const out: SheetRow[] = [
      { cells: [this.company()?.name ?? ''], style: 'title' },
      { cells: [`Trial balance, ${this.from} to ${this.to} (${this.currency()})`], style: 'title' },
      { cells: [this.scope()], style: 'title' },
      { cells: ['Code', 'Account', 'Opening debit', 'Opening credit', 'Debit', 'Credit', 'Closing debit', 'Closing credit'], style: 'head' },
    ];
    const subtotals: number[] = [];
    for (const [type, title] of GROUPS) {
      const rows = this.rows().filter(r => r.accountType === type);
      if (!rows.length) continue;
      out.push({ cells: ['', title], style: 'bold' });
      const first = out.length + 1;
      for (const r of rows) {
        const n = out.length + 1, v = sides(r);
        out.push({ cells: [r.code, r.name, v[0], v[1], v[2], v[3],
          { f: `MAX(C${n}+E${n}-D${n}-F${n},0)`, v: v[4] }, { f: `MAX(D${n}+F${n}-C${n}-E${n},0)`, v: v[5] }] });
      }
      const last = out.length, sums = add(rows);
      out.push({ cells: ['', `Total ${title.toLowerCase()}`, ...sums.map((v, i) => ({ f: `SUM(${column(i + 2)}${first}:${column(i + 2)}${last})`, v }))], style: 'bold' });
      subtotals.push(out.length);
    }
    out.push({ cells: ['', 'Grand total', ...this.totals().map((v, i) => ({ f: subtotals.map(n => `${column(i + 2)}${n}`).join('+'), v }))], style: 'bold' });
    const total = out.length;
    out.push({ cells: ['', 'Difference (closing debits less credits)', null, null, null, null, { f: `ROUND(G${total}-H${total},2)`, v: this.difference() }], style: 'bold' });
    return out;
  }

  excel(): void {
    downloadExcel(`trial-balance-${this.to}`, this.sheet(), [10, 42, 16, 16, 16, 16, 16, 16]);
  }

  pdf(): Promise<void> {
    return this.run(() => downloadPdf(`trial-balance-${this.to}`, this.sheet()));
  }

  print(): void {
    window.print();
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
