import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Group {
  currency: string; collected: number; vat: number; fee: number; maintenance: number; net: number;
  properties: { property: string; collected: number; invoiced: number; owing: number }[];
  repairs: { title?: string; property?: string; date?: string; cost?: number }[];
}
interface Statement {
  owner: { id: number; name: string; feePercent: number; bankDetails?: string };
  from: string; to: string; groups: Group[];
  payouts: { periodFrom?: string; periodTo?: string; paidOn?: string; currencyCode?: string; amount?: number; reference?: string }[];
}

/** What a landlord is owed for a period: rent collected, the management fee kept, repairs paid, and the amount to send them. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="chart" title="Owner statements" subtitle="Rent collected for each landlord, your fee, repairs paid, and what to send them" />
      <section class="section flex flex-wrap items-end gap-3 print:hidden">
        <label><span class="label">Owner</span>
          <select class="input" name="owner" [(ngModel)]="ownerId" (change)="load()">
            <option [ngValue]="null">Choose an owner</option>
            @for (o of owners(); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }
          </select></label>
        <label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (change)="load()" /></label>
        <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
      </section>
      @if (st(); as s) {
        <h2 class="text-lg font-semibold">{{ s.owner.name }}, {{ s.from }} to {{ s.to }}</h2>
        @for (g of s.groups; track g.currency) {
          <section class="section space-y-2">
            <h3 class="font-semibold">{{ g.currency }}</h3>
            <table class="w-full text-left">
              <tbody>
                <tr><td class="p-1">Rent collected (without VAT)</td><td class="p-1 text-right">{{ g.collected | number: '1.2-2' }}</td></tr>
                <tr><td class="p-1">Management fee ({{ s.owner.feePercent }}%)</td><td class="p-1 text-right">-{{ g.fee | number: '1.2-2' }}</td></tr>
                <tr><td class="p-1">Repairs charged to the owner</td><td class="p-1 text-right">-{{ g.maintenance | number: '1.2-2' }}</td></tr>
                <tr class="border-t border-slate-200 font-semibold dark:border-slate-700"><td class="p-1">To pay the owner</td><td class="p-1 text-right">{{ g.net | number: '1.2-2' }}</td></tr>
              </tbody>
            </table>
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Property</th><th class="p-2 text-right">Invoiced</th><th class="p-2 text-right">Collected</th><th class="p-2 text-right">Owing</th></tr></thead>
              <tbody>
                @for (p of g.properties; track p.property) {
                  <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ p.property }}</td><td class="p-2 text-right">{{ p.invoiced | number: '1.2-2' }}</td><td class="p-2 text-right">{{ p.collected | number: '1.2-2' }}</td><td class="p-2 text-right">{{ p.owing | number: '1.2-2' }}</td></tr>
                }
              </tbody>
            </table>
            @if (canPay && g.net > 0) {
              <div class="flex flex-wrap items-end gap-3 print:hidden">
                <label><span class="label">Paid on</span><input type="date" class="input" name="paidOn" [(ngModel)]="paidOn" /></label>
                <label><span class="label">Reference</span><input class="input" name="ref" [(ngModel)]="reference" /></label>
                <button class="btn" (click)="payout(g.currency)">Record payout of {{ g.net | number: '1.2-2' }}</button>
              </div>
            }
          </section>
        } @empty { <p class="text-slate-500">Nothing was collected in this period.</p> }
        @if (s.payouts.length) {
          <section class="section">
            <h3 class="mb-2 font-semibold">Payouts already made</h3>
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Period</th><th class="p-2">Paid on</th><th class="p-2">Reference</th><th class="p-2 text-right">Amount</th></tr></thead>
              <tbody>
                @for (p of s.payouts; track $index) {
                  <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ p.periodFrom }} to {{ p.periodTo }}</td><td class="p-2">{{ p.paidOn }}</td><td class="p-2">{{ p.reference }}</td><td class="p-2 text-right">{{ p.currencyCode }} {{ p.amount | number: '1.2-2' }}</td></tr>
                }
              </tbody>
            </table>
          </section>
        }
      }
    </div>
  `,
})
export class OwnerStatements implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canPay = inject(Session).can('REN.STATEMENT.CREATE');
  readonly owners = signal<{ id: number; name: string }[]>([]);
  readonly st = signal<Statement | null>(null);
  ownerId: number | null = null;
  from = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toLocaleDateString('en-CA');
  to = new Date().toLocaleDateString('en-CA');
  paidOn = new Date().toLocaleDateString('en-CA');
  reference = '';

  async ngOnInit(): Promise<void> {
    try {
      this.owners.set((await firstValueFrom(this.http.get<{ items: { id: number; name: string }[] }>('/api/rentals/owners'))).items);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async load(): Promise<void> {
    this.st.set(null);
    if (!this.ownerId || !this.from || !this.to) return;
    try {
      this.st.set(await firstValueFrom(this.http.get<Statement>('/api/rentals/statements', { params: { ownerId: this.ownerId, from: this.from, to: this.to } })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async payout(currencyCode: string): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/rentals/statements/payouts', { ownerId: this.ownerId, from: this.from, to: this.to, currencyCode, paidOn: this.paidOn, reference: this.reference || null }));
      this.toast.success('Payout recorded');
      this.reference = '';
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  print(): void {
    window.print();
  }
}
