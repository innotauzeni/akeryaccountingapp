
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface Entry { journalId: number; date: string; number: string; description: string; reference: string | null; branch: string; debit: number; credit: number; balance: number }
interface Account { accountId: number; code: string; name: string; opening: number; debit: number; credit: number; closing: number; entries: Entry[] }
interface Options { baseCurrency: string; accounts: { id: number; name: string }[] }

const round = (n: number) => Math.round(n * 10000) / 10000;

/** The general ledger. */
@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, RouterLink, HasPermission, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">General ledger</h1>
        <p class="text-slate-500">{{ scope() }}</p>
        <p class="font-medium">{{ from | date: 'd MMMM yyyy' }} to {{ to | date: 'd MMMM yyyy' }} · amounts in {{ options()?.baseCurrency }}</p>
      </div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
          <label><span class="label">Account</span>
            <select class="input !w-72" aria-label="Account" [(ngModel)]="accountId" (ngModelChange)="filtered()">
              <option [ngValue]="null">All accounts</option>
              @for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
            </select></label>
        <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
        @if (!paged()) {
          <button *hasPermission="permission + '.EXPORT'" class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button>
          <button *hasPermission="permission + '.EXPORT'" class="btn-light" (click)="pdf()"><app-icon name="download" /> PDF</button>
        } @else {
          <button *hasPermission="permission + '.EXPORT'" class="btn-light" (click)="background()"><app-icon name="download" /> Download everything (CSV)</button>
        }
        <button class="btn" (click)="print()"><app-icon name="print" /> Print</button>
      </div>
    </div>

      @if (paged()) {
        <p class="card mb-4 text-slate-600 dark:text-slate-300">This period has {{ totalLines() | number }} entries, too many to show at once. Totals are shown for every account; open an account to see its entries a page at a time, or choose <b>Download everything (CSV)</b> to get the whole ledger as a file prepared in the background (find it under <a class="underline" routerLink="/reports/downloads">Report downloads</a>).</p>
      }
      @for (a of shown(); track a.accountId) {
        <section class="card mb-4 overflow-x-auto !p-0">
          <h2 class="px-3 py-2 font-bold">{{ a.code }} {{ a.name }}</h2>
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase">
              <tr><th class="px-3 py-2">Date</th><th class="px-3 py-2">Journal</th><th class="px-3 py-2">Description</th><th class="px-3 py-2">Reference</th>@if (consolidated()) { <th class="px-3 py-2">Branch</th> }
                <th class="px-3 py-2 text-right">Debit</th><th class="px-3 py-2 text-right">Credit</th><th class="px-3 py-2 text-right">Balance</th></tr>
            </thead>
            <tbody class="tabular-nums">
              <tr class="font-medium"><td class="px-3 py-1.5" [attr.colspan]="consolidated() ? 7 : 6">Opening balance</td><td class="px-3 text-right">{{ side(a.opening) }}</td></tr>
              @for (e of rows(a); track $index) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-3 py-1.5 whitespace-nowrap">{{ e.date | date: 'dd MMM yyyy' }}</td>
                  <td class="px-3 py-1.5 whitespace-nowrap"><a class="hover:underline" routerLink="/journals" [queryParams]="{ id: e.journalId }">{{ e.number }}</a></td>
                  <td class="px-3 py-1.5">{{ e.description }}</td><td class="px-3 py-1.5">{{ e.reference }}</td>@if (consolidated()) { <td class="px-3 py-1.5">{{ e.branch }}</td> }
                  <td class="px-3 py-1.5 text-right">{{ e.debit ? (e.debit | number: '1.2-2') : '' }}</td>
                  <td class="px-3 py-1.5 text-right">{{ e.credit ? (e.credit | number: '1.2-2') : '' }}</td>
                  <td class="px-3 py-1.5 text-right whitespace-nowrap">{{ side(e.balance) }}</td>
                </tr>
              }
              @if (paged()) {
                <tr class="print:hidden"><td class="px-3 py-2" [attr.colspan]="consolidated() ? 8 : 7">
                  @if (!pages()[a.accountId]) { <button class="btn-light" (click)="more(a)">Show entries</button> }
                  @else {
                    <span class="text-slate-500">Showing {{ pages()[a.accountId].entries.length | number }} of {{ pages()[a.accountId].total | number }}</span>
                    @if (pages()[a.accountId].more) { <button class="btn-light ml-3" [disabled]="busy()" (click)="more(a)">Show more</button> }
                  }
                </td></tr>
              }
              <tr class="border-t-2 border-slate-400 font-bold">
                <td class="px-3 py-2" [attr.colspan]="consolidated() ? 5 : 4">Closing balance</td>
                <td class="px-3 text-right">{{ a.debit | number: '1.2-2' }}</td><td class="px-3 text-right">{{ a.credit | number: '1.2-2' }}</td><td class="px-3 text-right whitespace-nowrap">{{ side(a.closing) }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      } @empty { <p class="card py-12 text-center text-slate-400">Nothing posted for these dates</p> }
      <p class="text-xs text-slate-400">Dr is a debit balance, Cr a credit balance.</p>
  `,
})
export class Reports implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly permission = 'RPT.LEDGER';
  readonly options = signal<Options | null>(null);
  readonly accounts = signal<Account[]>([]);
  readonly chosen = signal<number | null>(Number(this.route.snapshot.queryParamMap.get('account')) || null);
  readonly paged = signal(false);
  readonly totalLines = signal(0);
  readonly busy = signal(false);
  readonly pages = signal<Record<number, { entries: Entry[]; next: number; more: boolean; total: number }>>({});
  readonly shown = computed(() => this.chosen() ? this.accounts().filter(a => a.accountId === this.chosen()) : this.accounts());
  readonly consolidated = computed(() => !this.session.me()?.branchId);
  readonly scope = computed(() => {
    const me = this.session.me();
    const company = me?.companies.find(c => c.id === me.companyId);
    return `${company?.name ?? ''} · ${company?.branches.find(b => b.id === me?.branchId)?.name ?? 'All branches (consolidated)'}`;
  });
  from = this.route.snapshot.queryParamMap.get('from') ?? `${today().slice(0, 4)}-01-01`;
  to = this.route.snapshot.queryParamMap.get('to') ?? today();
  accountId = this.chosen();

  async ngOnInit(): Promise<void> {
    await this.run(async () => this.options.set(await firstValueFrom(this.http.get<Options>('/api/ledger/options'))));
    await this.load();
  }

  async load(): Promise<void> {
    if (!this.from || !this.to) return;
    const params = { from: this.from, to: this.to };
    await this.run(async () => {
      const book = await firstValueFrom(this.http.get<{ accounts: Account[]; paged: boolean; totalLines: number }>('/api/reports/general-ledger', { params }));
      this.pages.set({});
      this.paged.set(book.paged);
      this.totalLines.set(book.totalLines);
      this.accounts.set(book.accounts);
    });
  }

  rows(a: Account): Entry[] {
    return this.paged() ? this.pages()[a.accountId]?.entries ?? [] : a.entries;
  }

  /** In a big period an account's entries come a page at a time. */
  async more(a: Account): Promise<void> {
    const have = this.pages()[a.accountId];
    this.busy.set(true);
    await this.run(async () => {
      const page = have?.next ?? 0;
      const got = await firstValueFrom(this.http.get<{ entries: Entry[]; truncated: boolean; total: number }>('/api/reports/ledger',
        { params: { accountId: a.accountId, from: this.from, to: this.to, page, size: 500 } }));
      this.pages.update(p => ({ ...p, [a.accountId]: { entries: [...(have?.entries ?? []), ...got.entries], next: page + 1, more: got.truncated, total: got.total } }));
    });
    this.busy.set(false);
  }

  /** The whole ledger as a file, made in the background. */
  async background(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post('/api/report-jobs', { kind: 'general-ledger', from: this.from, to: this.to, accountId: this.chosen() }));
      this.toast.success('Your download is being prepared. You will find it under Report downloads');
    });
  }

  filtered(): void {
    this.chosen.set(this.accountId);
  }

  side(balance: number): string {
    const text = Math.abs(balance).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return round(balance) === 0 ? text : `${text} ${balance > 0 ? 'Dr' : 'Cr'}`;
  }

  /** The running and closing balances are formulas. */
  private sheet(): SheetRow[] {
    const out: SheetRow[] = [
      { cells: [this.scope()], style: 'title' },
      { cells: [`General ledger, ${this.from} to ${this.to} (${this.options()?.baseCurrency})`], style: 'title' },
      { cells: ['Date', 'Journal', 'Description', 'Reference', 'Branch', 'Debit', 'Credit', 'Balance (debit +, credit -)'], style: 'head' },
    ];
    for (const a of this.shown()) {
      out.push({ cells: [`${a.code} ${a.name}`], style: 'bold' });
      out.push({ cells: ['', '', 'Opening balance', '', '', null, null, a.opening] });
      const first = out.length + 1;
      for (const e of a.entries) {
        const n = out.length + 1;
        out.push({ cells: [e.date, e.number, e.description, e.reference ?? '', e.branch, e.debit, e.credit, { f: `H${n - 1}+F${n}-G${n}`, v: e.balance }] });
      }
      const last = out.length;
      const total = (col: string, v: number) => a.entries.length ? { f: `SUM(${col}${first}:${col}${last})`, v } : 0;
      out.push({ cells: ['', '', 'Closing balance', '', '', total('F', a.debit), total('G', a.credit), { f: `H${last}`, v: a.closing }], style: 'bold' });
    }
    return out;
  }

  excel(): void {
    downloadExcel(`general-ledger-${this.to}`, this.sheet(), [12, 18, 46, 16, 16, 15, 15, 24]);
  }

  pdf(): void {
    this.run(() => downloadPdf(`general-ledger-${this.to}`, this.sheet()));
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
