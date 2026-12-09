import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Screen } from '../operations/base';

interface Line { code: string; name: string; amount: number }
interface Result { from: string; to: string; opening: Line[]; movements: Line[]; profit: number; openingTotal: number; closingTotal: number }

@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Changes in equity</h1>
        <p class="text-slate-500">What the owners' stake was, what changed it, and what it is now · amounts in {{ currency() }}</p>
        <p class="font-medium">{{ from | date: 'd MMMM yyyy' }} to {{ to | date: 'd MMMM yyyy' }}</p>
      </div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
        @if (can('RPT.EQUITY.EXPORT')) {
          <button class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button>
          <button class="btn-light" (click)="pdf()"><app-icon name="download" /> PDF</button>
        }
      </div>
    </div>
    @if (data(); as r) {
      <div class="card max-w-3xl overflow-x-auto !p-0">
        <table class="w-full text-left tabular-nums">
          <tbody>
            <tr class="font-bold"><td class="px-4 py-2" colspan="2">Equity at the start</td></tr>
            @for (l of r.opening; track $index) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-4 py-2 pl-8">{{ l.code }} {{ l.name }}</td><td class="px-4 py-2 text-right">{{ l.amount | number: '1.2-2' }}</td></tr> }
            <tr class="border-t border-slate-200 font-bold dark:border-slate-700"><td class="px-4 py-2">Total at the start</td><td class="px-4 py-2 text-right">{{ r.openingTotal | number: '1.2-2' }}</td></tr>
            <tr class="font-bold"><td class="px-4 py-2 pt-5" colspan="2">Changes during the period</td></tr>
            @for (l of r.movements; track $index) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-4 py-2 pl-8">{{ l.code }} {{ l.name }}</td><td class="px-4 py-2 text-right">{{ l.amount | number: '1.2-2' }}</td></tr> }
            <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-4 py-2 pl-8">{{ r.profit >= 0 ? 'Profit' : 'Loss' }} for the period</td><td class="px-4 py-2 text-right">{{ r.profit | number: '1.2-2' }}</td></tr>
            <tr class="border-t-2 border-slate-300 text-lg font-bold dark:border-slate-600"><td class="px-4 py-3">Equity at the end</td><td class="px-4 py-3 text-right">{{ r.closingTotal | number: '1.2-2' }}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="mt-2 text-sm text-slate-500">Share capital added, owners' drawings and dividends appear as changes when they are posted to equity accounts. The end figure equals the equity on the Balance Sheet for the same date.</p>
    }
  `,
})
export class EquityStatement extends Screen implements OnInit {
  readonly data = signal<Result | null>(null);
  readonly currency = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency);
  from = `${new Date().getFullYear()}-01-01`;
  to = this.today;

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    if (!this.from || !this.to) return;
    this.data.set(await this.get<Result>(`/api/reports/equity?from=${this.from}&to=${this.to}`));
  }

  excel(): void {
    downloadExcel(`changes-in-equity-${this.to}`, this.sheet(true), [60, 18]);
  }

  pdf(): void {
    void downloadPdf(`changes-in-equity-${this.to}`, this.sheet(false));
  }

  private sheet(formulas: boolean): SheetRow[] {
    const r = this.data()!;
    const rows: SheetRow[] = [{ cells: [`Changes in equity, ${this.from} to ${this.to} (${this.currency()})`], style: 'title' }, { cells: [] }, { cells: ['', 'Amount'], style: 'head' },
      { cells: ['Equity at the start'], style: 'bold' }];
    const line = (l: Line): SheetRow => ({ cells: [`${l.code} ${l.name}`.trim(), l.amount] });
    const a = rows.length + 1;
    r.opening.forEach(l => rows.push(line(l)));
    const startAt = rows.length + 1;
    rows.push({ cells: ['Total at the start', formulas && r.opening.length ? { f: `SUM(B${a}:B${startAt - 1})`, v: r.openingTotal } : r.openingTotal], style: 'bold' });
    rows.push({ cells: ['Changes during the period'], style: 'bold' });
    const b = rows.length + 1;
    r.movements.forEach(l => rows.push(line(l)));
    rows.push({ cells: [`${r.profit >= 0 ? 'Profit' : 'Loss'} for the period`, r.profit] });
    const endAt = rows.length;
    rows.push({ cells: ['Equity at the end', formulas ? { f: `B${startAt}+SUM(B${b}:B${endAt})`, v: r.closingTotal } : r.closingTotal], style: 'bold' });
    return rows;
  }
}
