import { DecimalPipe } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { downloadExcel, downloadPdf, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Screen } from './base';

interface Done { number: string; date: string; product: string; planned: number; made: number; materials: number; labour: number; extra: number; total: number; unitCost: number }
interface Wip { number: string; started: string; product: string; planned: number; materials: number }
interface Out { number: string; product: string; role: string; quantity: number; cost: number; unitCost: number }
interface Report { orders: Done[]; wip: Wip[]; outputs: Out[] }

/** What each finished order cost, how much came out against the plan, and what is still in work in progress. */
@Component({
  imports: [FormsModule, DecimalPipe, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto"><h1 class="text-2xl font-bold">Production report</h1><p class="text-slate-500">Cost, output and yield of finished orders · amounts in {{ currency() }}</p></div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
        @if (can('MFG.REPORT.EXPORT')) {
          <button class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button>
          <button class="btn-light" (click)="pdf()"><app-icon name="download" /> PDF</button>
        }
      </div>
    </div>
    @if (data(); as r) {
      <div class="mb-4 grid gap-3 sm:grid-cols-4">
        <div class="card"><p class="text-slate-500">Orders finished</p><p class="text-2xl font-bold">{{ r.orders.length }}</p></div>
        <div class="card"><p class="text-slate-500">Total cost</p><p class="text-2xl font-bold tabular-nums">{{ total('total') | number: '1.2-2' }}</p></div>
        <div class="card"><p class="text-slate-500">Output against plan</p><p class="text-2xl font-bold tabular-nums">{{ yieldPercent() | number: '1.0-1' }}%</p></div>
        <div class="card"><p class="text-slate-500">In work in progress</p><p class="text-2xl font-bold tabular-nums">{{ wipValue() | number: '1.2-2' }}</p></div>
      </div>
      <div class="card mb-4 overflow-x-auto !p-0">
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Order</th><th class="px-3 py-2">Finished</th><th class="px-3 py-2">Product</th><th class="px-3 py-2 text-right">Planned</th><th class="px-3 py-2 text-right">Made</th>
            <th class="px-3 py-2 text-right">Output</th><th class="px-3 py-2 text-right">Materials</th><th class="px-3 py-2 text-right">Labour</th><th class="px-3 py-2 text-right">Other</th><th class="px-3 py-2 text-right">Total</th><th class="px-3 py-2 text-right">Cost each</th></tr></thead>
          <tbody>
            @for (o of r.orders; track o.number) {
              <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ o.number }}</td><td class="px-3 py-2">{{ o.date }}</td><td class="px-3 py-2">{{ o.product }}</td>
                <td class="px-3 py-2 text-right">{{ o.planned | number }}</td><td class="px-3 py-2 text-right">{{ o.made | number }}</td>
                <td class="px-3 py-2 text-right" [class.text-red-600]="o.made < o.planned">{{ o.made / o.planned * 100 | number: '1.0-1' }}%</td>
                <td class="px-3 py-2 text-right">{{ o.materials | number: '1.2-2' }}</td><td class="px-3 py-2 text-right">{{ o.labour | number: '1.2-2' }}</td><td class="px-3 py-2 text-right">{{ o.extra | number: '1.2-2' }}</td>
                <td class="px-3 py-2 text-right font-semibold">{{ o.total | number: '1.2-2' }}</td><td class="px-3 py-2 text-right">{{ o.unitCost | number: '1.2-4' }}</td></tr>
            } @empty { <tr><td colspan="11" class="px-3 py-10 text-center text-slate-400">No orders finished in this period</td></tr> }
          </tbody>
        </table>
      </div>
      @if (r.outputs.length) {
        <div class="card mb-4 overflow-x-auto !p-0">
          <h2 class="px-4 pt-3 font-bold">What each order produced (orders with several products)</h2>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Order</th><th class="px-3 py-2">Product</th><th class="px-3 py-2">Kind</th><th class="px-3 py-2 text-right">Quantity</th><th class="px-3 py-2 text-right">Cost</th><th class="px-3 py-2 text-right">Cost each</th></tr></thead>
            <tbody>@for (x of r.outputs; track $index) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ x.number }}</td><td class="px-3 py-2">{{ x.product }}</td>
              <td class="px-3 py-2">{{ x.role === 'MAIN' ? 'Main product' : x.role === 'CO' ? 'Co-product' : 'By-product' }}</td><td class="px-3 py-2 text-right">{{ x.quantity | number }}</td><td class="px-3 py-2 text-right">{{ x.cost | number: '1.2-2' }}</td><td class="px-3 py-2 text-right">{{ x.unitCost | number: '1.2-4' }}</td></tr> }</tbody>
          </table>
        </div>
      }
      @if (r.wip.length) {
        <div class="card overflow-x-auto !p-0">
          <h2 class="px-4 pt-3 font-bold">Started but not finished</h2>
          <table class="w-full text-left tabular-nums">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Order</th><th class="px-3 py-2">Started</th><th class="px-3 py-2">Product</th><th class="px-3 py-2 text-right">Planned</th><th class="px-3 py-2 text-right">Materials in</th></tr></thead>
            <tbody>@for (w of r.wip; track w.number) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ w.number }}</td><td class="px-3 py-2">{{ w.started }}</td><td class="px-3 py-2">{{ w.product }}</td><td class="px-3 py-2 text-right">{{ w.planned | number }}</td><td class="px-3 py-2 text-right">{{ w.materials | number: '1.2-2' }}</td></tr> }</tbody>
          </table>
        </div>
      }
    }
  `,
})
export class ProductionReport extends Screen implements OnInit {
  readonly data = signal<Report | null>(null);
  readonly currency = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency);
  from = `${new Date().getFullYear()}-01-01`;
  to = this.today;

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    if (this.from && this.to) this.data.set(await this.get<Report>(`/api/manufacturing/report?from=${this.from}&to=${this.to}`));
  }

  total(field: 'total'): number {
    return (this.data()?.orders ?? []).reduce((t, o) => t + o[field], 0);
  }

  yieldPercent(): number {
    const orders = this.data()?.orders ?? [];
    const planned = orders.reduce((t, o) => t + o.planned, 0);
    return planned ? orders.reduce((t, o) => t + Math.min(o.made, o.planned * 10), 0) / planned * 100 : 0;
  }

  wipValue(): number {
    return (this.data()?.wip ?? []).reduce((t, w) => t + w.materials, 0);
  }

  excel(): void {
    downloadExcel(`production-report-${this.from}-to-${this.to}`, this.sheet(true), [14, 12, 28, 10, 10, 10, 14, 14, 12, 14, 12]);
  }

  pdf(): void {
    void downloadPdf(`production-report-${this.from}-to-${this.to}`, this.sheet(false));
  }

  private sheet(formulas: boolean): SheetRow[] {
    const rows: SheetRow[] = [{ cells: [`Production report, ${this.from} to ${this.to} (${this.currency()})`], style: 'title' }, { cells: [] },
      { cells: ['Order', 'Finished', 'Product', 'Planned', 'Made', 'Output %', 'Materials', 'Labour', 'Other', 'Total', 'Cost each'], style: 'head' }];
    const first = rows.length + 1;
    for (const o of this.data()?.orders ?? []) {
      const at = rows.length + 1;
      rows.push({ cells: [o.number, o.date, o.product, o.planned, o.made, formulas ? { f: `IF(D${at}=0,0,E${at}/D${at}*100)`, v: o.made / o.planned * 100 } : o.made / o.planned * 100,
        o.materials, o.labour, o.extra, formulas ? { f: `G${at}+H${at}+I${at}`, v: o.total } : o.total,
        formulas ? { f: `IF(E${at}=0,0,J${at}/E${at})`, v: o.unitCost } : o.unitCost] });
    }
    const last = rows.length;
    if (last >= first) {
      const sum = (col: string, v: number) => formulas ? { f: `SUM(${col}${first}:${col}${last})`, v } : v;
      const add = (k: 'materials' | 'labour' | 'extra' | 'total') => (this.data()?.orders ?? []).reduce((t, o) => t + o[k], 0);
      rows.push({ cells: ['Total', null, null, null, null, null, sum('G', add('materials')), sum('H', add('labour')), sum('I', add('extra')), sum('J', add('total'))], style: 'bold' });
    }
    return rows;
  }
}
