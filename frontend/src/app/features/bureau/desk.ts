import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { Sheet, SheetData, money } from '../inventory/sheet';
import { Deal, Options, Rate } from './common';

/** Where the cashier buys and sells. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe, RouterLink, Sheet],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="globe" title="Dealing desk" subtitle="Buy and sell currency at today's rates" />
      @if (options(); as o) {
        @if (!session.me()?.branchId) { <div class="error">Select a branch at the top to deal.</div> }
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          @for (t of o.tills; track t.currencyCode) {
            <div class="card"><div class="text-xl font-bold">{{ t.quantity | number: '1.2-2' }}</div><div class="text-slate-500">{{ t.currencyCode }} in the till</div></div>
          } @empty { <div class="card col-span-4">This branch has no tills yet. <a routerLink="/bureau/tills" class="font-medium text-[var(--primary)]">Set them up</a></div> }
        </div>
        <div class="grid gap-4 lg:grid-cols-3">
          @if (canDeal) {
            <form class="section lg:col-span-2" (ngSubmit)="deal()">
              <h2>New transaction</h2>
              <div class="mb-4 grid grid-cols-2 gap-2">
                <button type="button" class="cursor-pointer rounded-xl border-2 p-3 font-bold" [class]="form.direction === 'BUY' ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950' : 'border-slate-200 dark:border-slate-800'" (click)="form.direction = 'BUY'">We buy <span class="block text-xs font-normal">customer brings foreign money</span></button>
                <button type="button" class="cursor-pointer rounded-xl border-2 p-3 font-bold" [class]="form.direction === 'SELL' ? 'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950' : 'border-slate-200 dark:border-slate-800'" (click)="form.direction = 'SELL'">We sell <span class="block text-xs font-normal">customer takes foreign money</span></button>
              </div>
              <div class="grid gap-4 md:grid-cols-3">
                <label><span class="label">Currency *</span>
                  <select class="input" name="currencyCode" [(ngModel)]="form.currencyCode" required>
                    @for (r of o.rates; track r.currencyCode) { <option [value]="r.currencyCode">{{ r.currencyCode }}</option> }
                  </select></label>
                <label><span class="label">{{ form.currencyCode || 'Foreign' }} amount *</span><input type="number" min="0" step="any" class="input text-lg font-bold" name="quantity" [(ngModel)]="form.quantity" required /></label>
                <label><span class="label">Commission ({{ o.baseCurrency }})</span><input type="number" min="0" step="any" class="input" name="commission" [(ngModel)]="form.commission" /></label>
                <label><span class="label">Customer name</span><input class="input" name="customerName" [(ngModel)]="form.customerName" maxlength="150" /></label>
                <label><span class="label">ID or passport number</span><input class="input" name="customerIdNumber" [(ngModel)]="form.customerIdNumber" maxlength="40" /></label>
                <label><span class="label">Purpose</span><input class="input" name="purpose" [(ngModel)]="form.purpose" maxlength="150" /></label>
              </div>
              @if (o.idRequiredFrom) { <p class="hint">Name and ID are required from {{ o.idRequiredFrom | number }} {{ o.baseCurrency }}.</p> }
              @if (rate(); as r) {
                <div class="mt-4 rounded-xl bg-slate-100 p-4 dark:bg-slate-800">
                  @if (!r.today) { <p class="font-medium text-red-600">This rate is from {{ r.rateDate }}. Set today's rate before dealing.</p> }
                  <p class="text-slate-500">Rate {{ used(r) | number: '1.2-6' }} {{ quoted(r) }}</p>
                  <p class="text-2xl font-bold">{{ form.direction === 'BUY' ? 'Pay the customer' : 'Customer pays' }} {{ o.baseCurrency }} {{ payable(r) | number: '1.2-2' }}</p>
                </div>
              }
              <button class="btn mt-4 w-full !py-3 text-base" [disabled]="busy() || !form.quantity">Complete transaction</button>
            </form>
          }
          <section class="section">
            <h2>Rate board</h2>
            <table class="w-full text-left">
              <thead><tr class="text-xs text-slate-500"><th class="py-1">Currency</th><th class="py-1 text-right">We buy</th><th class="py-1 text-right">We sell</th></tr></thead>
              <tbody>
                @for (r of o.rates; track r.currencyCode) {
                  <tr class="border-t border-slate-100 dark:border-slate-800" [class.opacity-50]="!r.today"><td class="py-2 font-bold">{{ r.currencyCode }}</td>
                    <td class="py-2 text-right">{{ r.buyRate | number: '1.2-6' }}</td><td class="py-2 text-right">{{ r.sellRate | number: '1.2-6' }}</td></tr>
                } @empty { <tr><td colspan="3" class="py-2 text-slate-500">No rates yet.</td></tr> }
              </tbody>
            </table>
          </section>
        </div>
        <section class="section overflow-x-auto">
          <h2>Today</h2>
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2">Receipt</th><th class="p-2">Type</th><th class="p-2 text-right">Foreign</th><th class="p-2 text-right">{{ o.baseCurrency }}</th><th class="p-2">Customer</th><th class="p-2">Cashier</th><th class="p-2"></th></tr></thead>
            <tbody>
              @for (d of deals(); track d.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800" [class.line-through]="d.status === 'CANCELLED'">
                  <td class="p-2 font-medium">{{ d.number }}</td><td class="p-2">{{ d.direction === 'BUY' ? 'Bought' : 'Sold' }}</td><td class="p-2 text-right">{{ d.currencyCode }} {{ d.quantity | number: '1.2-2' }}</td>
                  <td class="p-2 text-right">{{ d.value | number: '1.2-2' }}</td><td class="p-2">{{ d.customerName }}</td><td class="p-2 text-xs">{{ d.dealer }}</td>
                  <td class="p-2 text-right whitespace-nowrap">
                    <button class="btn-light" (click)="receipt(d)">Receipt</button>
                    @if (canReverse && d.status === 'POSTED') { <button class="btn-light" (click)="reverse(d)">Reverse</button> }
                  </td>
                </tr>
              } @empty { <tr><td colspan="7" class="p-3 text-slate-500">No transactions yet today.</td></tr> }
            </tbody>
          </table>
        </section>
      }
    </div>
    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class Desk implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly canDeal = this.session.can('BDC.DEAL.CREATE');
  readonly canReverse = this.session.can('BDC.DEAL.REVERSE');
  readonly options = signal<Options | null>(null);
  readonly deals = signal<Deal[]>([]);
  readonly busy = signal(false);
  readonly sheet = signal<SheetData | null>(null);
  form = this.blank('');

  ngOnInit(): void {
    this.load();
  }

  rate(): Rate | undefined {
    return this.options()?.rates.find(r => r.currencyCode === this.form.currencyCode);
  }

  used(r: Rate): number {
    return this.form.direction === 'BUY' ? r.buyRate : r.sellRate;
  }

  quoted(r: Rate): string {
    const base = this.options()!.baseCurrency;
    return r.inverted ? `${r.currencyCode} to ${base} 1` : `${base} to ${r.currencyCode} 1`;
  }

  /** On screen only; the server calculates the figure that is posted. */
  payable(r: Rate): number {
    const quantity = this.form.quantity ?? 0;
    const value = Math.round((r.inverted ? quantity / this.used(r) : quantity * this.used(r)) * 100) / 100;
    return value + (this.form.direction === 'BUY' ? -1 : 1) * (this.form.commission ?? 0);
  }

  deal(): Promise<void> {
    return this.run(async () => {
      const done = await firstValueFrom(this.http.post<{ number: string }>('/api/bureau/deals', this.form));
      this.toast.success(`Done: ${done.number}`);
      this.form = this.blank(this.form.currencyCode);
    });
  }

  reverse(d: Deal): Promise<void> | void {
    if (!confirm(`Reverse ${d.number}? The money goes back.`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/bureau/deals/${d.id}/reverse`, {}));
    });
  }

  receipt(d: Deal): void {
    const base = this.options()!.baseCurrency;
    const bought = d.direction === 'BUY';
    this.sheet.set({
      title: 'Currency exchange receipt', number: d.number, party: ['Customer', d.customerName || 'Walk-in'],
      facts: [['Date', d.date], ['ID', d.customerIdNumber ?? ''], ['Cashier', d.dealer], ['Status', d.status === 'CANCELLED' ? 'CANCELLED' : '']],
      headings: ['Details', 'Amount'],
      rows: [[bought ? 'Foreign money received' : 'Foreign money paid out', `${d.currencyCode} ${money(d.quantity)}`],
        ['Rate', `${d.rate} ${d.inverted ? d.currencyCode + ' to ' + base + ' 1' : base + ' to ' + d.currencyCode + ' 1'}`],
        ['Value', `${base} ${money(d.value)}`], ['Commission', `${base} ${money(d.commission)}`]],
      totals: [[bought ? 'Paid to customer' : 'Received from customer', `${base} ${money(bought ? d.value - d.commission : d.value + d.commission)}`]],
      signature: 'Customer',
    });
  }

  private blank(currencyCode: string) {
    return { direction: 'BUY', currencyCode, quantity: null as number | null, commission: null as number | null, customerName: '', customerIdNumber: '', purpose: '' };
  }

  private async load(): Promise<void> {
    try {
      const options = await firstValueFrom(this.http.get<Options>('/api/bureau/options'));
      this.options.set(options);
      this.form.currencyCode ||= options.rates[0]?.currencyCode ?? '';
      this.deals.set(await firstValueFrom(this.http.get<Deal[]>('/api/bureau/deals')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
