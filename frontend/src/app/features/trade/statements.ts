
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { column, downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface TrialRow { code: string; name: string; accountType: string; debit: number; credit: number }
interface Ageing { party: string; current: number; days30: number; days60: number; days90: number; older: number; total: number }
interface Line { label: string; values: number[]; bold?: boolean }

const TITLES: Record<string, string> = {
  'profit-and-loss': 'Profit and loss',
  'customer-ageing': 'Customer ageing', 'supplier-ageing': 'Supplier ageing',
};

@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, HasPermission, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">{{ title }}</h1>
        <p class="text-slate-500">{{ scope() }}</p>
        <p class="font-medium">@if (ageing) { Open today, by days overdue } @else { {{ from | date: 'd MMMM yyyy' }} to {{ to | date: 'd MMMM yyyy' }} } · amounts in {{ currency() }}</p>
      </div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        @if (report === 'profit-and-loss') { <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label> }
        @if (!ageing) { <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label> }
        <button *hasPermission="code + '.EXPORT'" class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button>
        <button *hasPermission="code + '.EXPORT'" class="btn-light" (click)="pdf()"><app-icon name="download" /> PDF</button>
        <button class="btn" (click)="print()"><app-icon name="print" /> Print</button>
      </div>
    </div>
    <div class="card overflow-x-auto !p-0" [class.max-w-3xl]="!ageing">
      <table class="w-full text-left tabular-nums">
        @if (ageing) {
          <thead class="bg-slate-50 text-xs text-slate-500 uppercase dark:bg-slate-800/60">
            <tr><th class="px-4 py-3">Name</th>@for (h of headings; track h) { <th class="px-4 py-3 text-right">{{ h }}</th> }</tr>
          </thead>
        }
        <tbody>
          @for (line of lines(); track $index) {
            <tr class="border-t border-slate-100 dark:border-slate-800" [class.font-bold]="line.bold">
              <td class="px-4 py-2" [class.pl-8]="!line.bold && !ageing">{{ line.label }}</td>
              @for (v of line.values; track $index) { <td class="px-4 py-2 text-right">{{ v | number: '1.2-2' }}</td> }
            </tr>
          } @empty {
            <tr><td class="px-4 py-12 text-center text-slate-400">Nothing to show</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class Statements implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  private readonly data = inject(ActivatedRoute).snapshot.data;

  readonly report: string = this.data['report'];
  readonly code: string = this.data['code'];
  readonly title = TITLES[this.report];
  readonly ageing = this.report.endsWith('ageing');
  readonly headings = ['Not due', '1-30', '31-60', '61-90', 'Over 90', 'Total'];
  readonly lines = signal<Line[]>([]);
  readonly currency = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency);
  readonly scope = computed(() => {
    const me = this.session.me();
    const company = me?.companies.find(c => c.id === me.companyId);
    return `${company?.name ?? ''} · ${company?.branches.find(b => b.id === me?.branchId)?.name ?? 'All branches'}`;
  });
  from = `${today().slice(0, 4)}-01-01`;
  to = today();

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    const url = `/api/reports/${this.report}`;
    try {
      if (this.ageing) {
        const rows = await firstValueFrom(this.http.get<Ageing[]>(url));
        const values = (r: Ageing) => [r.current, r.days30, r.days60, r.days90, r.older, r.total];
        const lines: Line[] = rows.map(r => ({ label: r.party, values: values(r) }));
        if (rows.length) lines.push({ label: 'Total', bold: true, values: values(rows[0]).map((_, i) => this.sum(rows.map(r => values(r)[i]))) });
        this.lines.set(lines);
        return;
      }
      const params = { from: this.from, to: this.to };
      const { rows } = await firstValueFrom(this.http.get<{ rows: TrialRow[] }>(url, { params }));
      this.lines.set(this.profitAndLoss(rows));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private sum(values: number[]): number {
    return values.reduce((t, v) => t + Math.round(v * 10000), 0) / 10000;
  }

  private group(rows: TrialRow[], type: string, title: string, amount: (r: TrialRow) => number) {
    const items: Line[] = rows.filter(r => r.accountType === type)
      .map(r => ({ label: `${r.code} ${r.name}`.trim(), values: [amount(r)] }))
      .filter(l => l.values[0] !== 0);
    const total = this.sum(items.map(l => l.values[0]));
    return { total, lines: [{ label: title, values: [], bold: true }, ...items, { label: `Total ${title.toLowerCase()}`, values: [total], bold: true }] as Line[] };
  }

  /** Movement within the period. */
  private profitAndLoss(rows: TrialRow[]): Line[] {
    const income = this.group(rows, 'INCOME', 'Income', r => this.sum([r.credit, -r.debit]));
    const expense = this.group(rows, 'EXPENSE', 'Expenses', r => this.sum([r.debit, -r.credit]));
    return [...income.lines, ...expense.lines, { label: 'Net profit', values: [this.sum([income.total, -expense.total])], bold: true }];
  }

  /** Totals are formulas, so a changed figure carries through. */
  private sheet(): SheetRow[] {
    const columns = this.ageing ? this.headings.length : 1;
    const out: SheetRow[] = [
      { cells: [this.scope()], style: 'title' },
      { cells: [`${this.title}, ${this.ageing ? 'open today' : this.from + ' to ' + this.to} (${this.currency()})`], style: 'title' },
      { cells: this.ageing ? ['Name', ...this.headings] : ['Account', 'Amount'], style: 'head' },
    ];
    const totals: Record<string, number> = {};
    let first = 0;
    for (const line of this.lines()) {
      const n = out.length + 1;
      const cells: SheetRow['cells'] = [line.label];
      for (let i = 0; i < columns && line.values.length; i++) {
        const v = line.values[i], col = column(i + 1);
        let f = '';
        if (this.ageing) {
          f = line.bold ? `SUM(${col}4:${col}${n - 1})` : i === columns - 1 ? `SUM(B${n}:F${n})` : '';
        } else if (line.label === 'Net profit') {
          f = `B${totals['Total income']}-B${totals['Total expenses']}`;
        } else if (line.bold) {
          f = first < n ? `SUM(B${first}:B${n - 1})` : '';
        }
        cells.push(f ? { f, v } : v);
      }
      if (!line.values.length) first = n + 1;
      else if (line.bold) totals[line.label] = n;
      out.push({ cells, style: line.bold ? 'bold' : undefined });
    }
    return out;
  }

  excel(): void {
    downloadExcel(this.report, this.sheet(), this.ageing ? [36, 15, 15, 15, 15, 15, 15] : [52, 20]);
  }

  pdf(): void {
    downloadPdf(this.report, this.sheet()).catch(e => this.toast.error(message(e)));
  }

  print(): void {
    window.print();
  }
}
