import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { Lease } from './leases';

@Component({
  imports: [FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="chart" title="Rent roll" subtitle="Current leases with what has been billed and what is owed" />
      @for (t of totals(); track t.currency) {
        <div class="grid grid-cols-3 gap-3">
          <div class="card"><div class="text-xl font-bold">{{ t.currency }} {{ t.monthly | number: '1.2-2' }}</div><div class="text-slate-500">Rent per month</div></div>
          <div class="card"><div class="text-xl font-bold">{{ t.deposits | number: '1.2-2' }}</div><div class="text-slate-500">Deposits held</div></div>
          <div class="card"><div class="text-xl font-bold" [class.text-red-600]="t.arrears">{{ t.arrears | number: '1.2-2' }}</div><div class="text-slate-500">Owed by tenants</div></div>
        </div>
      }
      <section class="section overflow-x-auto">
        <div class="mb-3 flex gap-2 print:hidden">
          @if (canExport) { <button class="btn-light" (click)="download()"><app-icon name="download" /> CSV</button> }
          <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
        </div>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Unit</th><th class="p-2">Tenant</th><th class="p-2">Since</th><th class="p-2">Until</th><th class="p-2 text-right">Rent</th><th class="p-2 text-right">Deposit</th><th class="p-2 text-right">Billed</th><th class="p-2 text-right">Owing</th></tr></thead>
          <tbody>
            @for (l of rows(); track l.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ l.unit }}</td><td class="p-2">{{ l.customer }} @if (l.status === 'ENDED') { <span class="badge">ended</span> }</td><td class="p-2">{{ l.startDate }}</td><td class="p-2">{{ l.endDate }}</td>
                <td class="p-2 text-right">{{ l.currencyCode }} {{ l.rent | number: '1.2-2' }}</td><td class="p-2 text-right">{{ l.depositHeld | number: '1.2-2' }}</td><td class="p-2 text-right">{{ l.billed | number: '1.2-2' }}</td>
                <td class="p-2 text-right" [class.text-red-600]="l.arrears">{{ l.arrears | number: '1.2-2' }}</td></tr>
            } @empty { <tr><td colspan="8" class="p-3 text-slate-500">No leases.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>
  `,
})
export class RentRoll implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canExport = inject(Session).can('REN.ROLL.EXPORT');
  readonly leases = signal<Lease[]>([]);
  /** Current leases, and ended ones that still owe or hold money. */
  readonly rows = computed(() => this.leases().filter(l => l.status === 'ACTIVE' || l.arrears || l.depositHeld));
  readonly totals = computed(() => [...new Set(this.rows().map(l => l.currencyCode))].map(currency => {
    const mine = this.rows().filter(l => l.currencyCode === currency);
    const months: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUAL: 12 };
    return {
      currency,
      monthly: mine.filter(l => l.status === 'ACTIVE').reduce((n, l) => n + l.rent / months[l.frequency], 0),
      deposits: mine.reduce((n, l) => n + l.depositHeld, 0),
      arrears: mine.reduce((n, l) => n + l.arrears, 0),
    };
  }));

  async ngOnInit(): Promise<void> {
    try {
      this.leases.set(await firstValueFrom(this.http.get<Lease[]>('/api/rentals/leases')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  download(): void {
    // A leading apostrophe stops a spreadsheet running text that looks like a formula.
    const cell = (v: unknown) => `"${String(v ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`;
    const lines = [['Lease', 'Unit', 'Tenant', 'Start', 'End', 'Currency', 'Rent', 'Frequency', 'Deposit held', 'Billed', 'Owing', 'Status'],
      ...this.rows().map(l => [l.number, l.unit, l.customer, l.startDate, l.endDate, l.currencyCode, l.rent, l.frequency, l.depositHeld, l.billed, l.arrears, l.status])];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.map(l => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    link.download = 'rent-roll.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  print(): void {
    window.print();
  }
}
