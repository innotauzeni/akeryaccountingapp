
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface TrialRow { accountId: number | null; code: string; name: string; accountType: string; opening: number; debit: number; credit: number; closing: number }
interface Entry { journalId: number; date: string; number: string; description: string; reference: string | null; branch: string; debit: number; credit: number; balance: number }
interface Account { accountId: number; code: string; name: string; opening: number; debit: number; credit: number; closing: number; entries: Entry[] }
interface Options { baseCurrency: string; accounts: { id: number; name: string }[] }

const GROUPS: [string, string][] = [['ASSET', 'Assets'], ['LIABILITY', 'Liabilities'], ['EQUITY', 'Equity'], ['INCOME', 'Income'], ['EXPENSE', 'Expenses']];
const round = (n: number) => Math.round(n * 10000) / 10000;

/** Trial balance and general ledger. */
@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, RouterLink, HasPermission, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">{{ trial ? 'Trial balance' : 'General ledger' }}</h1>
        <p class="text-slate-500">{{ scope() }}</p>
        <p class="font-medium">{{ from | date: 'd MMMM yyyy' }} to {{ to | date: 'd MMMM yyyy' }} · amounts in {{ options()?.baseCurrency }}</p>
      </div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        @if (!trial) {
          <label><span class="label">Account</span>
            <select class="input !w-72" aria-label="Account" [(ngModel)]="accountId" (ngModelChange)="filtered()">
              <option [ngValue]="null">All accounts</option>
              @for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
            </select></label>
        }
        <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
        <button *hasPermission="permission + '.EXPORT'" class="btn-light" (click)="exportCsv()"><app-icon name="download" /> Export</button>
        <button class="btn" (click)="print()"><app-icon name="print" /> Print / PDF</button>
      </div>
    </div>

    @if (trial) {
      @if (rows().length) {
        <p class="mb-3 rounded-lg px-3 py-2 font-medium" [class]="difference() ? 'bg-red-50 text-red-700 dark:bg-red-950' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950'" role="status">
          @if (difference()) { Out of balance by {{ difference() | number: '1.2-2' }} } @else { ✓ The trial balance balances: debits equal credits }
        </p>
      }
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase">
            <tr><th class="px-3 py-2" rowspan="2">Code</th><th class="px-3 py-2" rowspan="2">Account</th><th class="px-3 py-1 text-center" colspan="2">Opening balance</th><th class="px-3 py-1 text-center" colspan="2">Movement</th><th class="px-3 py-1 text-center" colspan="2">Closing balance</th></tr>
            <tr>@for (n of [1, 2, 3]; track n) { <th class="px-3 py-1 text-right">Debit</th><th class="px-3 py-1 text-right">Credit</th> }</tr>
          </thead>
          <tbody class="tabular-nums">
            @for (g of groups(); track g.title) {
              <tr class="bg-slate-100 font-bold dark:bg-slate-800"><td class="px-3 py-1.5" colspan="8">{{ g.title }}</td></tr>
              @for (r of g.rows; track r.accountId ?? r.name) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-3 py-1.5">{{ r.code }}</td>
                  <td class="px-3 py-1.5">
                    @if (r.accountId && session.can('RPT.LEDGER.VIEW')) { <button class="cursor-pointer text-left hover:underline" (click)="drill(r)">{{ r.name }}</button> }
                    @else { {{ r.name }} }
                  </td>
                  @for (v of columns(r); track $index) { <td class="px-3 py-1.5 text-right">{{ v ? (v | number: '1.2-2') : '' }}</td> }
                </tr>
              }
              <tr class="border-t border-slate-300 font-semibold dark:border-slate-700">
                <td class="px-3 py-1.5" colspan="2">Total {{ g.title.toLowerCase() }}</td>
                @for (v of g.totals; track $index) { <td class="px-3 py-1.5 text-right">{{ v | number: '1.2-2' }}</td> }
              </tr>
            } @empty { <tr><td colspan="8" class="px-4 py-12 text-center text-slate-400">Nothing posted for these dates</td></tr> }
          </tbody>
          @if (rows().length) {
            <tfoot class="border-t-4 border-double border-slate-500 text-base font-bold tabular-nums">
              <tr><td class="px-3 py-2" colspan="2">Grand total</td>@for (v of totals(); track $index) { <td class="px-3 py-2 text-right">{{ v | number: '1.2-2' }}</td> }</tr>
            </tfoot>
          }
        </table>
      </div>
    } @else {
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
              @for (e of a.entries; track $index) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-3 py-1.5 whitespace-nowrap">{{ e.date | date: 'dd MMM yyyy' }}</td>
                  <td class="px-3 py-1.5 whitespace-nowrap"><a class="hover:underline" routerLink="/journals" [queryParams]="{ id: e.journalId }">{{ e.number }}</a></td>
                  <td class="px-3 py-1.5">{{ e.description }}</td><td class="px-3 py-1.5">{{ e.reference }}</td>@if (consolidated()) { <td class="px-3 py-1.5">{{ e.branch }}</td> }
                  <td class="px-3 py-1.5 text-right">{{ e.debit ? (e.debit | number: '1.2-2') : '' }}</td>
                  <td class="px-3 py-1.5 text-right">{{ e.credit ? (e.credit | number: '1.2-2') : '' }}</td>
                  <td class="px-3 py-1.5 text-right whitespace-nowrap">{{ side(e.balance) }}</td>
                </tr>
              }
              <tr class="border-t-2 border-slate-400 font-bold">
                <td class="px-3 py-2" [attr.colspan]="consolidated() ? 5 : 4">Closing balance</td>
                <td class="px-3 text-right">{{ a.debit | number: '1.2-2' }}</td><td class="px-3 text-right">{{ a.credit | number: '1.2-2' }}</td><td class="px-3 text-right whitespace-nowrap">{{ side(a.closing) }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      } @empty { <p class="card py-12 text-center text-slate-400">Nothing posted for these dates</p> }
      @if (truncated()) { <p class="p-3 text-red-600">Only the first 20,000 entries are shown. Narrow the dates for a complete ledger.</p> }
      <p class="text-xs text-slate-400">Dr is a debit balance, Cr a credit balance.</p>
    }
  `,
})
export class Reports implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly trial = this.route.snapshot.data['report'] === 'trial';
  readonly permission = this.trial ? 'RPT.TRIAL' : 'RPT.LEDGER';
  readonly options = signal<Options | null>(null);
  readonly rows = signal<TrialRow[]>([]);
  readonly accounts = signal<Account[]>([]);
  readonly chosen = signal<number | null>(Number(this.route.snapshot.queryParamMap.get('account')) || null);
  readonly truncated = signal(false);
  readonly shown = computed(() => this.chosen() ? this.accounts().filter(a => a.accountId === this.chosen()) : this.accounts());
  readonly consolidated = computed(() => !this.session.me()?.branchId);
  readonly scope = computed(() => {
    const me = this.session.me();
    const company = me?.companies.find(c => c.id === me.companyId);
    return `${company?.name ?? ''} · ${company?.branches.find(b => b.id === me?.branchId)?.name ?? 'All branches (consolidated)'}`;
  });
  readonly groups = computed(() => GROUPS.map(([type, title]) => {
    const rows = this.rows().filter(r => r.accountType === type);
    return { title, rows, totals: this.add(rows) };
  }).filter(g => g.rows.length));
  readonly totals = computed(() => this.add(this.rows()));
  /** Closing debits less closing credits: zero in a healthy ledger. */
  readonly difference = computed(() => round(this.totals()[4] - this.totals()[5]));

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
      if (this.trial) {
        this.rows.set((await firstValueFrom(this.http.get<{ rows: TrialRow[] }>('/api/reports/trial-balance', { params }))).rows);
      } else {
        const book = await firstValueFrom(this.http.get<{ accounts: Account[]; truncated: boolean }>('/api/reports/general-ledger', { params }));
        this.accounts.set(book.accounts);
        this.truncated.set(book.truncated);
      }
    });
  }

  filtered(): void {
    this.chosen.set(this.accountId);
  }

  /** Opening, movement and closing, each as a debit and a credit column. */
  columns(r: TrialRow): number[] {
    return [Math.max(r.opening, 0), Math.max(-r.opening, 0), r.debit, r.credit, Math.max(r.closing, 0), Math.max(-r.closing, 0)];
  }

  side(balance: number): string {
    const text = Math.abs(balance).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return round(balance) === 0 ? text : `${text} ${balance > 0 ? 'Dr' : 'Cr'}`;
  }

  drill(r: TrialRow): void {
    this.router.navigate(['/reports/ledger'], { queryParams: { account: r.accountId, from: this.from, to: this.to } });
  }

  exportCsv(): void {
    const table: unknown[][] = this.trial
      ? [['Code', 'Account', 'Opening debit', 'Opening credit', 'Debit', 'Credit', 'Closing debit', 'Closing credit'],
        ...this.rows().map(r => [r.code, r.name, ...this.columns(r)]), ['', 'Total', ...this.totals()]]
      : [['Account', 'Date', 'Journal', 'Description', 'Reference', 'Branch', 'Debit', 'Credit', 'Balance'],
        ...this.shown().flatMap(a => [[`${a.code} ${a.name}`, '', '', 'Opening balance', '', '', '', '', a.opening],
          ...a.entries.map(e => [`${a.code} ${a.name}`, e.date, e.number, e.description, e.reference, e.branch, e.debit, e.credit, e.balance])])];
    // A leading apostrophe stops spreadsheets running text as a formula; negative numbers stay numbers.
    const cell = (v: unknown) =>
      `"${(typeof v === 'string' ? v.replace(/^[=+\-@\t\r]/, "'$&") : String(v ?? '')).replace(/"/g, '""')}"`;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['﻿' + table.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    link.download = this.trial ? 'trial-balance.csv' : 'general-ledger.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  print(): void {
    window.print();
  }

  private add(rows: TrialRow[]): number[] {
    return rows.reduce((sum, r) => this.columns(r).map((v, i) => round(sum[i] + v)), [0, 0, 0, 0, 0, 0]);
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
