
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface TrialRow { code: string; name: string; accountType: string; debit: number; credit: number; closing: number }
interface Ageing { party: string; current: number; days30: number; days60: number; days90: number; older: number; total: number }
interface Line { label: string; values: number[]; bold?: boolean }

const TITLES: Record<string, string> = {
  'profit-and-loss': 'Profit and loss', 'balance-sheet': 'Balance sheet',
  'customer-ageing': 'Customer ageing', 'supplier-ageing': 'Supplier ageing',
};

@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, HasPermission, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">{{ title }}</h1>
        <p class="text-slate-500">{{ scope() }}</p>
        <p class="font-medium">@if (ageing) { Open today, by days overdue } @else if (report === 'balance-sheet') { As at {{ to | date: 'd MMMM yyyy' }} } @else { {{ from | date: 'd MMMM yyyy' }} to {{ to | date: 'd MMMM yyyy' }} } · amounts in {{ currency() }}</p>
      </div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        @if (report === 'profit-and-loss') { <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label> }
        @if (!ageing) { <label><span class="label">{{ report === 'balance-sheet' ? 'As at' : 'To' }}</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label> }
        <button *hasPermission="code + '.EXPORT'" class="btn-light" (click)="exportCsv()"><app-icon name="download" /> Export</button>
        <button class="btn" (click)="print()"><app-icon name="print" /> Print / PDF</button>
      </div>
    </div>
    @if (report === 'balance-sheet' && lines().length) {
      <p class="mb-3 max-w-3xl rounded-lg px-3 py-2 font-medium" [class]="gap() ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950'" role="status">
        @if (gap()) { Assets differ from liabilities and equity by {{ gap() | number: '1.2-2' }} } @else { ✓ Assets equal liabilities and equity }
      </p>
    }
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
  readonly gap = computed(() => {
    const value = (label: string) => this.lines().find(l => l.label === label)?.values[0] ?? 0;
    return Math.round((value('Total assets') - value('Liabilities and equity')) * 100) / 100;
  });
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
      const params: Record<string, string> = this.report === 'balance-sheet' ? { to: this.to } : { from: this.from, to: this.to };
      const { rows } = await firstValueFrom(this.http.get<{ rows: TrialRow[] }>(url, { params }));
      this.lines.set(this.report === 'balance-sheet' ? this.balanceSheet(rows) : this.profitAndLoss(rows));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private sum(values: number[]): number {
    return values.reduce((t, v) => t + Math.round(v * 10000), 0) / 10000;
  }

  private group(rows: TrialRow[], type: string, title: string, amount: (r: TrialRow) => number, extra: Line[] = []) {
    const items: Line[] = rows.filter(r => r.accountType === type)
      .map(r => ({ label: `${r.code} ${r.name}`.trim(), values: [amount(r)] }))
      .filter(l => l.values[0] !== 0);
    items.push(...extra);
    const total = this.sum(items.map(l => l.values[0]));
    return { total, lines: [{ label: title, values: [], bold: true }, ...items, { label: `Total ${title.toLowerCase()}`, values: [total], bold: true }] as Line[] };
  }

  /** Movement within the period. */
  private profitAndLoss(rows: TrialRow[]): Line[] {
    const income = this.group(rows, 'INCOME', 'Income', r => this.sum([r.credit, -r.debit]));
    const expense = this.group(rows, 'EXPENSE', 'Expenses', r => this.sum([r.debit, -r.credit]));
    return [...income.lines, ...expense.lines, { label: 'Net profit', values: [this.sum([income.total, -expense.total])], bold: true }];
  }

  /** Balances at the date; this year's unclosed profit is shown inside equity. */
  private balanceSheet(rows: TrialRow[]): Line[] {
    const profit = this.sum(rows.filter(r => r.accountType === 'INCOME' || r.accountType === 'EXPENSE').map(r => -r.closing));
    const assets = this.group(rows, 'ASSET', 'Assets', r => r.closing);
    const liabilities = this.group(rows, 'LIABILITY', 'Liabilities', r => -r.closing);
    const equity = this.group(rows, 'EQUITY', 'Equity', r => -r.closing, profit ? [{ label: 'Profit for the year', values: [profit] }] : []);
    return [...assets.lines, ...liabilities.lines, ...equity.lines,
      { label: 'Liabilities and equity', values: [this.sum([liabilities.total, equity.total])], bold: true }];
  }

  exportCsv(): void {
    const cell = (v: unknown) =>
      `"${(typeof v === 'string' ? v.replace(/^[=+\-@\t\r]/, "'$&") : String(v ?? '')).replace(/"/g, '""')}"`;
    const rows = [...(this.ageing ? [['Name', ...this.headings]] : []), ...this.lines().map(l => [l.label, ...l.values])];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    link.download = `${this.report}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  print(): void {
    window.print();
  }
}
