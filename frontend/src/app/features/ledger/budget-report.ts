import { DecimalPipe } from '@angular/common';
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
import { Budget, monthNames } from './budgets';

interface Row { accountId: number; code: string; name: string; accountType: 'INCOME' | 'EXPENSE'; budget: number[]; actual: number[] }
interface Shown { accountId: number; label: string; budget: number; actual: number }

const sum = (values: number[]) => values.reduce((t, v) => t + Math.round(v * 10000), 0) / 10000;

@Component({
  imports: [FormsModule, DecimalPipe, RouterLink, HasPermission, Icon],
  template: `
    <div class="mx-auto max-w-6xl">
      <div class="page-head">
        <div class="mr-auto"><h1 class="text-2xl font-bold">Budget vs actual</h1><p class="text-slate-500">{{ chosen()?.branch ?? 'All branches' }}@if (chosen()?.costCentre) { · {{ chosen()!.costCentre }} } · {{ currency() }}</p></div>
        <div class="flex flex-wrap items-end gap-2 print:hidden">
          <label><span class="label">Budget</span><select class="input !w-60" name="budget" [(ngModel)]="id" (ngModelChange)="load()">@for (b of budgets(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }</select></label>
          <label><span class="label">From</span><select class="input !w-auto" name="from" [ngModel]="from()" (ngModelChange)="from.set($event)">@for (m of months(); track m; let i = $index) { <option [ngValue]="i">{{ m }}</option> }</select></label>
          <label><span class="label">To</span><select class="input !w-auto" name="to" [ngModel]="to()" (ngModelChange)="to.set($event)">@for (m of months(); track m; let i = $index) { <option [ngValue]="i">{{ m }}</option> }</select></label>
          <button *hasPermission="'RPT.BUDGET.EXPORT'" class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button>
          <button *hasPermission="'RPT.BUDGET.EXPORT'" class="btn-light" (click)="pdf()"><app-icon name="download" /> PDF</button>
        </div>
      </div>

      @if (!budgets().length) { <p class="card py-12 text-center text-slate-400">Write a budget first under Accounting → Budgets</p> }
      @else {
        <div class="mb-4 grid gap-3 sm:grid-cols-3">
          @for (c of cards(); track c.title) {
            <div class="card">
              <div class="text-slate-500">{{ c.title }}</div>
              <div class="text-2xl font-bold tabular-nums">{{ c.actual | number: '1.2-2' }}</div>
              <div class="text-xs text-slate-400">budget {{ c.budget | number: '1.2-2' }}</div>
              <div class="text-sm font-medium" [class.text-emerald-600]="c.good >= 0" [class.text-red-600]="c.good < 0">{{ c.good >= 0 ? 'Better' : 'Worse' }} by {{ abs(c.good) | number: '1.2-2' }}</div>
            </div>
          }
        </div>
        <div class="card overflow-x-auto !p-0">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Account</th><th class="px-3 py-3 text-right">Budget</th><th class="px-3 py-3 text-right">Actual</th><th class="px-3 py-3 text-right">Variance</th><th class="w-48 px-4 py-3">Used</th></tr></thead>
            <tbody class="tabular-nums">
              @for (g of groups(); track g.title) {
                <tr class="bg-slate-100 font-bold dark:bg-slate-800"><td class="px-4 py-1.5" colspan="5">{{ g.title }}</td></tr>
                @for (r of g.rows; track r.accountId) {
                  <tr class="border-t border-slate-100 dark:border-slate-800">
                    <td class="px-4 py-2">
                      @if (session.can('RPT.LEDGER.VIEW')) { <a class="hover:underline" routerLink="/reports/ledger" [queryParams]="{ account: r.accountId, from: period()[0], to: period()[1] }">{{ r.label }}</a> }
                      @else { {{ r.label }} }
                    </td>
                    <td class="px-3 py-2 text-right">{{ r.budget | number: '1.2-2' }}</td><td class="px-3 py-2 text-right font-medium">{{ r.actual | number: '1.2-2' }}</td>
                    <td class="px-3 py-2 text-right" [class.text-emerald-600]="better(g.income, r) > 0" [class.text-red-600]="better(g.income, r) < 0">{{ r.actual - r.budget | number: '1.2-2' }}</td>
                    <td class="px-4 py-2">
                      @if (r.budget) {
                        <div class="flex items-center gap-2"><div class="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div class="h-full" [style.width.%]="used(r) > 100 ? 100 : used(r) < 0 ? 0 : used(r)" [class]="!g.income && used(r) > 100 ? 'bg-red-500' : 'bg-emerald-500'"></div></div>
                          <span class="w-12 text-right text-xs">{{ used(r) | number: '1.0-0' }}%</span></div>
                      } @else { <span class="badge badge-amber">Not budgeted</span> }
                    </td>
                  </tr>
                } @empty { <tr><td class="px-4 py-3 text-slate-400" colspan="5">Nothing budgeted or posted</td></tr> }
                <tr class="border-t-2 border-slate-300 font-semibold dark:border-slate-600"><td class="px-4 py-2">Total {{ g.title.toLowerCase() }}</td><td class="px-3 text-right">{{ g.budget | number: '1.2-2' }}</td><td class="px-3 text-right">{{ g.actual | number: '1.2-2' }}</td><td class="px-3 text-right">{{ g.actual - g.budget | number: '1.2-2' }}</td><td></td></tr>
              }
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-xs text-slate-400">Variance is actual less budget. Green is in your favour: more income, or less spent.</p>
      }
    </div>
  `,
})
export class BudgetReport implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  readonly session = inject(Session);

  readonly budgets = signal<Budget[]>([]);
  readonly chosen = signal<Budget | null>(null);
  readonly rows = signal<Row[]>([]);
  readonly from = signal(0);
  readonly to = signal(11);
  readonly currency = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency);
  readonly months = computed(() => monthNames(this.chosen()?.startDate ?? '2000-01-01'));
  readonly groups = computed(() => (['INCOME', 'EXPENSE'] as const).map(type => {
    const slice = (values: number[]) => sum(values.slice(this.from(), this.to() + 1));
    const rows: Shown[] = this.rows().filter(r => r.accountType === type)
      .map(r => ({ accountId: r.accountId, label: `${r.code} ${r.name}`, budget: slice(r.budget), actual: slice(r.actual) }))
      .filter(r => r.budget || r.actual);
    return { title: type === 'INCOME' ? 'Income' : 'Expenses', income: type === 'INCOME', rows, budget: sum(rows.map(r => r.budget)), actual: sum(rows.map(r => r.actual)) };
  }));
  readonly cards = computed(() => {
    const [income, expense] = this.groups();
    return [
      { title: 'Income', budget: income.budget, actual: income.actual, good: income.actual - income.budget },
      { title: 'Expenses', budget: expense.budget, actual: expense.actual, good: expense.budget - expense.actual },
      { title: 'Surplus', budget: income.budget - expense.budget, actual: income.actual - expense.actual, good: income.actual - expense.actual - (income.budget - expense.budget) },
    ];
  });
  /** First and last day of the months chosen, for the ledger. */
  readonly period = computed(() => {
    const [y, m] = (this.chosen()?.startDate ?? '2000-01-01').split('-').map(Number);
    const day = (offset: number, date: number) => new Date(Date.UTC(y, m - 1 + offset, date)).toISOString().slice(0, 10);
    return [day(this.from(), 1), day(this.to() + 1, 0)];
  });

  id: number | null = Number(this.route.snapshot.queryParamMap.get('id')) || null;

  ngOnInit(): void {
    this.run(async () => {
      this.budgets.set(await firstValueFrom(this.http.get<Budget[]>('/api/budgets')));
      this.id ??= this.budgets()[0]?.id ?? null;
      await this.load();
    });
  }

  async load(): Promise<void> {
    if (!this.id) return;
    await this.run(async () => {
      const found = await firstValueFrom(this.http.get<{ budget: Budget; rows: Row[] }>(`/api/budgets/${this.id}/variance`));
      this.chosen.set(found.budget);
      this.rows.set(found.rows);
      // Year to date by default.
      const [y, m] = found.budget.startDate.split('-').map(Number);
      const now = new Date();
      this.from.set(0);
      this.to.set(Math.min(11, Math.max(0, (now.getFullYear() - y) * 12 + now.getMonth() - (m - 1))));
    });
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  used(r: Shown): number {
    return (r.actual / r.budget) * 100;
  }

  better(income: boolean, r: Shown): number {
    return income ? r.actual - r.budget : r.budget - r.actual;
  }

  /** Variances and totals are formulas. */
  private sheet(): SheetRow[] {
    const out: SheetRow[] = [
      { cells: [this.chosen()?.name ?? ''], style: 'title' },
      { cells: [`Budget vs actual, ${this.months()[this.from()]} to ${this.months()[this.to()]} (${this.currency()})`], style: 'title' },
      { cells: ['Account', 'Budget', 'Actual', 'Variance'], style: 'head' },
    ];
    const totals: number[] = [];
    for (const g of this.groups()) {
      out.push({ cells: [g.title], style: 'bold' });
      const first = out.length + 1;
      for (const r of g.rows) {
        const n = out.length + 1;
        out.push({ cells: [r.label, r.budget, r.actual, { f: `C${n}-B${n}`, v: r.actual - r.budget }] });
      }
      const last = out.length, n = last + 1;
      const add = (col: string, v: number) => g.rows.length ? { f: `SUM(${col}${first}:${col}${last})`, v } : 0;
      out.push({ cells: [`Total ${g.title.toLowerCase()}`, add('B', g.budget), add('C', g.actual), { f: `C${n}-B${n}`, v: g.actual - g.budget }], style: 'bold' });
      totals.push(n);
    }
    const [i, e] = totals, n = out.length + 1, surplus = this.cards()[2];
    out.push({ cells: ['Surplus or deficit', { f: `B${i}-B${e}`, v: surplus.budget }, { f: `C${i}-C${e}`, v: surplus.actual }, { f: `C${n}-B${n}`, v: surplus.good }], style: 'bold' });
    return out;
  }

  excel(): void {
    downloadExcel('budget-vs-actual', this.sheet(), [46, 16, 16, 16]);
  }

  pdf(): void {
    downloadPdf('budget-vs-actual', this.sheet()).catch(e => this.toast.error(message(e)));
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
