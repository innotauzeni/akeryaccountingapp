import { DecimalPipe } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import { column, downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Screen } from '../operations/base';

interface Year { name: string; startDate: string; endDate: string }
interface Figure { code: string; name: string; accountType: string; year: number; amount: number }
interface Line { label: string; values: number[]; kind?: 'head' | 'total' }

@Component({
  imports: [DecimalPipe, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Profit by year</h1>
        <p class="text-slate-500">How the business is growing · amounts in {{ currency() }}</p>
      </div>
      @if (can('RPT.YEARS.EXPORT')) {
        <button class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button>
        <button class="btn-light" (click)="pdf()"><app-icon name="download" /> PDF</button>
      }
    </div>

    @if (years().length) {
      <div class="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        @for (y of years(); track y.name; let i = $index) {
          <div class="card">
            <p class="font-semibold">{{ y.name }}@if (unfinished(y)) { <span class="text-slate-400"> (so far)</span> }</p>
            <p class="text-2xl font-bold tabular-nums" [class.text-red-600]="profit()[i] < 0">{{ profit()[i] | number: '1.2-2' }}</p>
            <p class="text-slate-500">{{ profit()[i] < 0 ? 'loss' : 'profit' }} on income of {{ income()[i] | number: '1.2-2' }}</p>
            @if (growth(i); as g) { <p class="font-medium" [class.text-red-600]="g.value < 0" [class.text-emerald-600]="g.value > 0">Income {{ g.value | number: '1.0-1' }}% on the year before</p> }
            <div class="mt-2 h-2 rounded bg-slate-100 dark:bg-slate-800"><div class="h-2 rounded bg-blue-600" [style.width.%]="share(i)"></div></div>
          </div>
        }
      </div>
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Account</th>@for (y of years(); track y.name) { <th class="px-4 py-3 text-right">{{ y.name }}</th> }</tr></thead>
          <tbody>
            @for (l of lines(); track $index) {
              <tr class="border-t border-slate-100 dark:border-slate-800" [class.font-bold]="l.kind">
                <td class="px-4 py-2" [class.pl-8]="!l.kind">{{ l.label }}</td>
                @for (y of years(); track y.name; let i = $index) { <td class="px-4 py-2 text-right">@if (l.kind !== 'head') { {{ l.values[i] | number: '1.2-2' }} }</td> }
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <div class="card text-slate-500">No fiscal year has started yet. Create one under Accounting.</div>
    }
  `,
})
export class YearComparison extends Screen implements OnInit {
  readonly currency = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency);
  readonly years = signal<Year[]>([]);
  private readonly figures = signal<Figure[]>([]);
  readonly income = computed(() => this.total('INCOME'));
  readonly expenses = computed(() => this.total('EXPENSE'));
  readonly profit = computed(() => this.income().map((v, i) => v - this.expenses()[i]));
  readonly lines = computed<Line[]>(() => {
    const section = (type: string, title: string, totals: number[]): Line[] => {
      const accounts = new Map<string, Line>();
      for (const f of this.figures().filter(f => f.accountType === type)) {
        const line = accounts.get(f.code) ?? { label: `${f.code} ${f.name}`, values: this.years().map(() => 0) };
        line.values[f.year] = f.amount;
        accounts.set(f.code, line);
      }
      return [{ label: title, values: [], kind: 'head' }, ...[...accounts.keys()].sort().map(k => accounts.get(k)!),
        { label: `Total ${title.toLowerCase()}`, values: totals, kind: 'total' }];
    };
    return [...section('INCOME', 'Income', this.income()), ...section('EXPENSE', 'Expenses', this.expenses()),
      { label: 'Profit (loss)', values: this.profit(), kind: 'total' }];
  });

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    const r = await this.get<{ years: Year[]; figures: Figure[] }>('/api/reports/years');
    this.figures.set(r.figures);
    this.years.set(r.years);
  }

  unfinished(y: Year): boolean {
    return y.endDate > this.today;
  }

  growth(i: number): { value: number } | null {
    const before = this.income()[i - 1];
    // An unfinished year against a whole one would look like a fall.
    return before > 0 && !this.unfinished(this.years()[i]) ? { value: (this.income()[i] - before) / before * 100 } : null;
  }

  share(i: number): number {
    return Math.max(0, this.income()[i]) / Math.max(1, ...this.income()) * 100;
  }

  excel(): void {
    downloadExcel('profit-by-year', this.sheet(true), [44, ...this.years().map(() => 16)]);
  }

  pdf(): void {
    void downloadPdf('profit-by-year', this.sheet(false));
  }

  private total(type: string): number[] {
    return this.years().map((_, i) => this.figures().filter(f => f.year === i && f.accountType === type).reduce((t, f) => t + f.amount, 0));
  }

  private sheet(formulas: boolean): SheetRow[] {
    const rows: SheetRow[] = [
      { cells: ['Profit by year'], style: 'title' },
      { cells: [`Amounts in ${this.currency()}`] },
      { cells: ['Account', ...this.years().map(y => y.name)], style: 'head' },
    ];
    const totals: number[] = [];
    let first = 0;
    for (const l of this.lines()) {
      const row = rows.length + 1;
      const cells = this.years().map((_, i) => {
        if (l.kind === 'head') return null;
        if (!formulas || !l.kind) return l.values[i];
        const col = column(i + 1);
        if (l.label === 'Profit (loss)') return { f: `${col}${totals[0]}-${col}${totals[1]}`, v: l.values[i] };
        return row - 1 >= first ? { f: `SUM(${col}${first}:${col}${row - 1})`, v: l.values[i] } : 0;
      });
      if (l.kind === 'head') first = row + 1;
      if (l.kind === 'total') totals.push(row);
      rows.push({ cells: [l.label, ...cells], style: l.kind ? 'bold' : undefined });
    }
    return rows;
  }
}
