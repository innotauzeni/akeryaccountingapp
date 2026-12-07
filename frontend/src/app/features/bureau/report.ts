import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from '../inventory/stock-documents';
import { Deal } from './common';

interface Position { currencyCode: string; quantity: number; cost: number; market: number | null }

@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="chart" title="Dealing report" subtitle="What was bought and sold, what it earned, and what is held now" />
      <section class="section flex flex-wrap items-end gap-3 print:hidden">
        <label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (change)="load()" /></label>
        <label class="mr-auto"><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (change)="load()" /></label>
        @if (canExport) { <button class="btn-light" (click)="download()"><app-icon name="download" /> CSV</button> }
        <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
      </section>
      <section class="section overflow-x-auto">
        <h2>By currency</h2>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Currency</th><th class="p-2 text-right">Bought</th><th class="p-2 text-right">Sold</th><th class="p-2 text-right">Exchange profit</th><th class="p-2 text-right">Commission</th><th class="p-2 text-right">Deals</th></tr></thead>
          <tbody>
            @for (s of summary(); track s.currency) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-bold">{{ s.currency }}</td><td class="p-2 text-right">{{ s.bought | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.sold | number: '1.2-2' }}</td>
                <td class="p-2 text-right" [class.text-red-600]="s.profit < 0">{{ s.profit | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.commission | number: '1.2-2' }}</td><td class="p-2 text-right">{{ s.count }}</td></tr>
            } @empty { <tr><td colspan="6" class="p-3 text-slate-500">No deals in this period.</td></tr> }
          </tbody>
        </table>
      </section>
      <section class="section overflow-x-auto">
        <h2>Held now</h2>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Currency</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Cost</th><th class="p-2 text-right">At today's buying rate</th><th class="p-2 text-right">Not yet realised</th></tr></thead>
          <tbody>
            @for (p of position(); track p.currencyCode) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-bold">{{ p.currencyCode }}</td><td class="p-2 text-right">{{ p.quantity | number: '1.2-2' }}</td><td class="p-2 text-right">{{ p.cost | number: '1.2-2' }}</td>
                <td class="p-2 text-right">{{ p.market === null ? '—' : (p.market | number: '1.2-2') }}</td><td class="p-2 text-right">{{ p.market === null ? '—' : (p.market - p.cost | number: '1.2-2') }}</td></tr>
            } @empty { <tr><td colspan="5" class="p-3 text-slate-500">No foreign tills.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>
  `,
})
export class DealingReport implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canExport = inject(Session).can('BDC.REPORT.EXPORT');
  readonly deals = signal<Deal[]>([]);
  readonly position = signal<Position[]>([]);
  readonly summary = computed(() => {
    const done = this.deals().filter(d => d.status === 'POSTED');
    return [...new Set(done.map(d => d.currencyCode))].map(currency => {
      const mine = done.filter(d => d.currencyCode === currency);
      const sum = (list: Deal[], key: 'quantity' | 'profit' | 'commission') => list.reduce((n, d) => n + d[key], 0);
      return { currency, bought: sum(mine.filter(d => d.direction === 'BUY'), 'quantity'), sold: sum(mine.filter(d => d.direction === 'SELL'), 'quantity'),
        profit: sum(mine, 'profit'), commission: sum(mine, 'commission'), count: mine.length };
    });
  });
  from = today();
  to = today();

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.position.set(await firstValueFrom(this.http.get<Position[]>('/api/bureau/position')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('from', this.from).set('to', this.to);
      this.deals.set(await firstValueFrom(this.http.get<Deal[]>('/api/bureau/deals', { params })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  download(): void {
    // A leading apostrophe stops a spreadsheet running text that looks like a formula.
    const cell = (v: unknown) => `"${String(v ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`;
    const lines = [['Receipt', 'Date', 'Branch', 'Type', 'Currency', 'Amount', 'Rate', 'Value', 'Commission', 'Profit', 'Customer', 'ID', 'Cashier', 'Status'],
      ...this.deals().map(d => [d.number, d.date, d.branch, d.direction, d.currencyCode, d.quantity, d.rate, d.value, d.commission, d.profit, d.customerName, d.customerIdNumber, d.dealer, d.status])];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.map(l => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    link.download = `dealing-${this.from}-to-${this.to}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  print(): void {
    window.print();
  }
}
