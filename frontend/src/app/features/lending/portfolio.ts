import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Row { id: number; number: string; client: string; product: string; currencyCode: string; amount: number; disbursed: string; principal: number; interest: number; penalty: number; arrears: number; daysInArrears: number; nextDue: string | null }
const BUCKETS: [string, number, number][] = [['Current', 0, 0], ['1 to 30 days', 1, 30], ['31 to 60', 31, 60], ['61 to 90', 61, 90], ['Over 90', 91, Infinity]];

@Component({
  imports: [FormHead, Icon, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="chart" title="Portfolio &amp; arrears" subtitle="Running loans today. Totals are shown for each currency" />
      @for (g of currencies(); track g.currency) {
        <section class="section">
          <h2>{{ g.currency }}: {{ g.count }} loans, {{ g.principal | number: '1.2-2' }} principal outstanding</h2>
          <div class="grid grid-cols-2 gap-3 md:grid-cols-6">
            @for (b of g.buckets; track b.label) { <div class="card"><div class="text-lg font-bold">{{ b.principal | number: '1.2-2' }}</div><div class="text-xs text-slate-500">{{ b.label }}</div></div> }
            <div class="card"><div class="text-lg font-bold" [class.text-red-600]="g.par30 > 5">{{ g.par30 | number: '1.1-1' }}%</div><div class="text-xs text-slate-500">PAR 30</div></div>
          </div>
        </section>
      }
      <section class="section overflow-x-auto">
        @if (canExport && rows().length) { <button class="btn-light mb-3" (click)="download()"><app-icon name="download" /> CSV</button> }
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Loan</th><th class="p-2">Client</th><th class="p-2">Product</th><th class="p-2 text-right">Principal owed</th><th class="p-2 text-right">Arrears</th><th class="p-2 text-right">Days</th><th class="p-2 text-right">Penalties</th><th class="p-2">Next due</th></tr></thead>
          <tbody>
            @for (r of rows(); track r.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                <td class="p-2 font-medium"><a [routerLink]="['/lending/applications', r.id]" class="text-[var(--primary)]">{{ r.number }}</a></td><td class="p-2">{{ r.client }}</td><td class="p-2">{{ r.product }}</td>
                <td class="p-2 text-right">{{ r.currencyCode }} {{ r.principal | number: '1.2-2' }}</td>
                <td class="p-2 text-right" [class.text-red-600]="r.arrears">{{ r.arrears | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.daysInArrears || '' }}</td>
                <td class="p-2 text-right">{{ r.penalty | number: '1.2-2' }}</td><td class="p-2">{{ r.nextDue }}</td>
              </tr>
            } @empty { <tr><td class="p-3 text-slate-500" colspan="8">No running loans.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>
  `,
})
export class Portfolio implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canExport = inject(Session).can('LON.PORTFOLIO.EXPORT');
  readonly rows = signal<Row[]>([]);
  readonly currencies = computed(() => [...new Set(this.rows().map(r => r.currencyCode))].map(currency => {
    const mine = this.rows().filter(r => r.currencyCode === currency);
    const sum = (list: Row[]) => list.reduce((n, r) => n + r.principal, 0);
    const principal = sum(mine);
    return {
      currency, count: mine.length, principal,
      buckets: BUCKETS.map(([label, from, to]) => ({ label, principal: sum(mine.filter(r => r.daysInArrears >= from && r.daysInArrears <= to)) })),
      // Portfolio at risk: the share of principal on loans more than 30 days behind.
      par30: principal ? (sum(mine.filter(r => r.daysInArrears > 30)) / principal) * 100 : 0,
    };
  }));

  async ngOnInit(): Promise<void> {
    try {
      this.rows.set(await firstValueFrom(this.http.get<Row[]>('/api/lending/portfolio')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  download(): void {
    // A leading apostrophe stops a spreadsheet running text that looks like a formula.
    const cell = (v: unknown) => `"${String(v ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`;
    const lines = [['Loan', 'Client', 'Product', 'Currency', 'Amount', 'Disbursed', 'Principal owed', 'Arrears', 'Days', 'Penalties'],
      ...this.rows().map(r => [r.number, r.client, r.product, r.currencyCode, r.amount, r.disbursed, r.principal, r.arrears, r.daysInArrears, r.penalty])];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.map(l => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    link.download = 'loan-portfolio.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  }
}
