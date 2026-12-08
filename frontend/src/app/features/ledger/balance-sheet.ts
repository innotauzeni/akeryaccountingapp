import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface Row { accountId: number | null; code: string; name: string; accountType: string; closing: number }
interface Item { key: string; accountId: number | null; code: string; name: string; now: number; before: number }
interface Section { title: string; icon: string; color: string; items: Item[]; now: number; before: number }

const sum = (values: number[]) => values.reduce((t, v) => t + Math.round(v * 10000), 0) / 10000;

/** What the business owns and owes at a date, beside the end of the year before. */
@Component({
  imports: [FormsModule, DatePipe, RouterLink, HasPermission, Icon],
  template: `
    <div class="mx-auto max-w-6xl">
      <div class="page-head">
        <div class="mr-auto">
          <h1 class="text-2xl font-bold">Balance sheet</h1>
          <p class="text-slate-500">{{ scope() }} · as at {{ to | date: 'd MMMM yyyy' }} · {{ currency() }}</p>
        </div>
        <div class="flex flex-wrap items-end gap-2 print:hidden">
          <label><span class="label">As at</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
          <button *hasPermission="'RPT.BS.EXPORT'" class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button>
          <button *hasPermission="'RPT.BS.EXPORT'" class="btn-light" (click)="pdf()"><app-icon name="download" /> PDF</button>
          <button class="btn" (click)="print()"><app-icon name="print" /> Print</button>
        </div>
      </div>

      <div class="mb-4 grid gap-3 sm:grid-cols-3 print:hidden">
        @for (s of sections(); track s.title) {
          <div class="card flex items-center gap-4 border-l-4" [style.border-left-color]="s.color">
            <span class="rounded-xl p-3 text-white" [style.background]="s.color"><app-icon [name]="s.icon" class="!h-6 !w-6" /></span>
            <div class="min-w-0">
              <div class="text-slate-500">{{ s.title }}</div>
              <div class="text-2xl font-bold tabular-nums">{{ money(s.now) }}</div>
              <div class="text-xs text-slate-400">
                {{ s.now >= s.before ? '▲' : '▼' }} {{ money(abs(s.now - s.before)) }} since {{ compare() | date: 'd MMM yyyy' }}
              </div>
            </div>
          </div>
        }
      </div>

      @if (loaded()) {
        <div class="mb-4 flex flex-wrap items-center gap-2 rounded-xl px-4 py-3 font-medium" role="status"
          [class]="gap() ? 'bg-red-50 text-red-700 dark:bg-red-950' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950'">
          @if (gap()) { Assets differ from liabilities and equity by {{ money(gap()) }} }
          @else { ✓ Balanced: assets {{ money(sections()[0].now) }} = liabilities {{ money(sections()[1].now) }} + equity {{ money(sections()[2].now) }} }
        </div>
      }

      <div class="grid gap-4 lg:grid-cols-2 print:grid-cols-1">
        @for (column of [[sections()[0]], [sections()[1], sections()[2]]]; track $index; let right = $last) {
          <div class="flex flex-col gap-4">
            @for (s of column; track s.title) {
              <section class="card overflow-hidden !p-0">
                <header class="flex items-center gap-2 px-4 py-3 text-white print:text-black" [style.background]="s.color">
                  <app-icon [name]="s.icon" /> <h2 class="mr-auto text-base font-bold">{{ s.title }}</h2>
                </header>
                <table class="w-full tabular-nums">
                  <thead class="border-b border-slate-200 text-xs text-slate-400 uppercase dark:border-slate-700">
                    <tr><th class="px-4 py-2 text-left font-semibold">Account</th>
                      <th class="px-3 py-2 text-right font-semibold whitespace-nowrap">{{ to | date: 'd MMM yy' }}</th>
                      <th class="px-4 py-2 text-right font-semibold whitespace-nowrap">{{ compare() | date: 'd MMM yy' }}</th></tr>
                  </thead>
                  <tbody>
                    @for (i of s.items; track i.key) {
                      <tr class="border-b border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40">
                        <td class="px-4 py-2">
                          <span class="mr-2 text-slate-400">{{ i.code }}</span>
                          @if (i.accountId && session.can('RPT.LEDGER.VIEW')) {
                            <a class="hover:text-[var(--primary)] hover:underline" title="Open in general ledger" routerLink="/reports/ledger"
                              [queryParams]="{ account: i.accountId, from: to.slice(0, 4) + '-01-01', to }">{{ i.name }}</a>
                          } @else { {{ i.name }} }
                        </td>
                        <td class="px-3 py-2 text-right font-medium" [class.text-red-600]="i.now < 0">{{ money(i.now) }}</td>
                        <td class="px-4 py-2 text-right text-slate-400">{{ money(i.before) }}</td>
                      </tr>
                    } @empty { <tr><td colspan="3" class="px-4 py-6 text-center text-slate-400">Nothing recorded</td></tr> }
                  </tbody>
                  <tfoot class="bg-slate-50 font-bold dark:bg-slate-800/60" [class.hidden]="!right">
                    <tr><td class="px-4 py-2.5">Total {{ s.title.toLowerCase() }}</td><td class="px-3 text-right">{{ money(s.now) }}</td><td class="px-4 text-right text-slate-500">{{ money(s.before) }}</td></tr>
                  </tfoot>
                </table>
              </section>
            }
            <div class="mt-auto flex items-center gap-3 rounded-xl px-4 py-3 text-base font-bold text-white tabular-nums print:border print:text-black" style="background: var(--sidebar-end)">
              <span class="mr-auto">{{ right ? 'Liabilities and equity' : 'Total assets' }}</span>
              <span>{{ money(right ? owed().now : sections()[0].now) }}</span>
              <span class="w-28 text-right text-sm font-medium opacity-70">{{ money(right ? owed().before : sections()[0].before) }}</span>
            </div>
          </div>
        }
      </div>
      <p class="mt-3 text-xs text-slate-400 print:hidden">Click an account to see its entries. Amounts in brackets are negative.</p>
    </div>
  `,
})
export class BalanceSheet implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  private readonly rows = signal<Row[]>([]);
  private readonly earlier = signal<Row[]>([]);
  readonly loaded = signal(false);
  readonly compare = signal('');
  private readonly company = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId));
  readonly currency = computed(() => this.company()?.baseCurrency);
  readonly scope = computed(() => `${this.company()?.name ?? ''} · ${this.company()?.branches.find(b => b.id === this.session.me()?.branchId)?.name ?? 'All branches'}`);

  readonly sections = computed<Section[]>(() => {
    const section = (type: string, title: string, icon: string, color: string, sign: number): Section => {
      const items = new Map<string, Item>();
      const put = (rows: Row[], when: 'now' | 'before') => {
        for (const r of rows.filter(x => x.accountType === type)) {
          const key = String(r.accountId ?? r.name);
          const item = items.get(key) ?? { key, accountId: r.accountId, code: r.code, name: r.name, now: 0, before: 0 };
          item[when] = sum([item[when], r.closing * sign]);
          items.set(key, item);
        }
        // Profit not yet closed into retained earnings belongs to equity.
        if (type !== 'EQUITY') return;
        const profit = sum(rows.filter(x => x.accountType === 'INCOME' || x.accountType === 'EXPENSE').map(x => -x.closing));
        if (!profit) return;
        const item = items.get('profit') ?? { key: 'profit', accountId: null, code: '', name: 'Profit for the year', now: 0, before: 0 };
        item[when] = profit;
        items.set('profit', item);
      };
      put(this.rows(), 'now');
      put(this.earlier(), 'before');
      const list = [...items.values()].filter(i => i.now || i.before).sort((a, b) => Number(!a.code) - Number(!b.code) || a.code.localeCompare(b.code));
      return { title, icon, color, items: list, now: sum(list.map(i => i.now)), before: sum(list.map(i => i.before)) };
    };
    return [
      section('ASSET', 'Assets', 'briefcase', '#0b2a66', 1),
      section('LIABILITY', 'Liabilities', 'receipt', '#b45309', -1),
      section('EQUITY', 'Equity', 'chart', '#047857', -1),
    ];
  });
  readonly owed = computed(() => ({
    now: sum([this.sections()[1].now, this.sections()[2].now]),
    before: sum([this.sections()[1].before, this.sections()[2].before]),
  }));
  readonly gap = computed(() => Math.round((this.sections()[0].now - this.owed().now) * 100) / 100);

  to = today();

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    if (!this.to) return;
    const get = async (to: string) => (await firstValueFrom(this.http.get<{ rows: Row[] }>('/api/reports/balance-sheet', { params: { to } }))).rows;
    const before = `${Number(this.to.slice(0, 4)) - 1}-12-31`;
    try {
      const [now, earlier] = await Promise.all([get(this.to), get(before)]);
      this.rows.set(now);
      this.earlier.set(earlier);
      this.compare.set(before);
      this.loaded.set(true);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  /** Accountants' style: negatives in brackets. */
  money(n: number): string {
    const text = Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `(${text})` : text;
  }

  /** Every total is a formula. */
  private sheet(): SheetRow[] {
    const out: SheetRow[] = [
      { cells: [this.company()?.name ?? ''], style: 'title' },
      { cells: [`Balance sheet as at ${this.to} (${this.currency()})`], style: 'title' },
      { cells: [this.scope()], style: 'title' },
      { cells: ['Account', this.to, this.compare()], style: 'head' },
    ];
    const totals: number[] = [];
    for (const s of this.sections()) {
      out.push({ cells: [s.title], style: 'bold' });
      const first = out.length + 1;
      for (const i of s.items) out.push({ cells: [`${i.code} ${i.name}`.trim(), i.now, i.before] });
      const last = out.length;
      const total = (col: string, v: number) => s.items.length ? { f: `SUM(${col}${first}:${col}${last})`, v } : 0;
      out.push({ cells: [`Total ${s.title.toLowerCase()}`, total('B', s.now), total('C', s.before)], style: 'bold' });
      totals.push(out.length);
    }
    const [assets, liabilities, equity] = totals;
    out.push({ cells: ['Liabilities and equity', { f: `B${liabilities}+B${equity}`, v: this.owed().now }, { f: `C${liabilities}+C${equity}`, v: this.owed().before }], style: 'bold' });
    const both = out.length;
    out.push({ cells: ['Difference (assets less liabilities and equity)', { f: `ROUND(B${assets}-B${both},2)`, v: this.gap() },
      { f: `ROUND(C${assets}-C${both},2)`, v: Math.round((this.sections()[0].before - this.owed().before) * 100) / 100 }], style: 'bold' });
    return out;
  }

  excel(): void {
    downloadExcel(`balance-sheet-${this.to}`, this.sheet(), [52, 18, 18]);
  }

  pdf(): void {
    downloadPdf(`balance-sheet-${this.to}`, this.sheet()).catch(e => this.toast.error(message(e)));
  }

  print(): void {
    window.print();
  }
}
