import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { today } from '../inventory/stock-documents';

interface Due { leaseId: number; number: string; unit: string; customer: string; periodStart: string; periodEnd: string; currencyCode: string; amount: number; extras: number }

@Component({
  imports: [FormsModule, FormHead, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="receipt" title="Rent billing" subtitle="Raise invoices for rent that has fallen due" />
      @if (!session.me()?.branchId) { <div class="error">Select a branch at the top to bill.</div> }
      <section class="section">
        <div class="mb-3 flex flex-wrap items-end gap-3">
          <label class="mr-auto"><span class="label">Rent periods starting up to</span><input type="date" class="input" name="upTo" [(ngModel)]="upTo" (change)="load()" /></label>
          <label class="flex items-center gap-2"><input type="checkbox" name="post" [(ngModel)]="post" /> Post the invoices now</label>
          @if (canBill) { <button class="btn" [disabled]="busy() || !chosen().size || !session.me()?.branchId" (click)="bill()">Create {{ chosen().size }} invoices</button> }
          <a class="btn-light" routerLink="/trade/invoices">Invoices</a>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-2"><input type="checkbox" [checked]="rows().length > 0 && chosen().size === rows().length" (change)="all($any($event.target).checked)" aria-label="Select all" /></th>
              <th class="p-2">Lease</th><th class="p-2">Unit</th><th class="p-2">Tenant</th><th class="p-2">Period</th><th class="p-2 text-right">Rent</th></tr></thead>
            <tbody>
              @for (d of rows(); track d.leaseId + d.periodStart) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-2"><input type="checkbox" [checked]="chosen().has(key(d))" (change)="toggle(d)" [attr.aria-label]="'Select ' + d.number + ' ' + d.periodStart" /></td>
                  <td class="p-2 font-medium">{{ d.number }}</td><td class="p-2">{{ d.unit }}</td><td class="p-2">{{ d.customer }}</td><td class="p-2">{{ d.periodStart }} to {{ d.periodEnd }}</td>
                  <td class="p-2 text-right">{{ d.currencyCode }} {{ d.amount + d.extras | number: '1.2-2' }} @if (d.extras) { <span class="text-xs text-slate-400">(rent {{ d.amount | number: '1.2-2' }} + charges {{ d.extras | number: '1.2-2' }})</span> }</td>
                </tr>
              } @empty { <tr><td colspan="6" class="p-3 text-slate-500">Nothing to bill: everything due has an invoice.</td></tr> }
            </tbody>
          </table>
        </div>
        <p class="hint">Each invoice is dated the first day of its period. An invoice needing approval stays as a draft.</p>
      </section>
    </div>
  `,
})
export class RentBilling implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly canBill = this.session.can('REN.BILLING.CREATE') && this.session.can('AR.INVOICE.CREATE');
  readonly rows = signal<Due[]>([]);
  readonly chosen = signal(new Set<string>());
  readonly busy = signal(false);
  upTo = today();
  post = this.session.can('AR.INVOICE.POST');

  ngOnInit(): void {
    this.load();
  }

  key(d: Due): string {
    return d.leaseId + '|' + d.periodStart;
  }

  toggle(d: Due): void {
    const next = new Set(this.chosen());
    if (!next.delete(this.key(d))) next.add(this.key(d));
    this.chosen.set(next);
  }

  all(on: boolean): void {
    this.chosen.set(new Set(on ? this.rows().map(d => this.key(d)) : []));
  }

  async load(): Promise<void> {
    try {
      this.rows.set(await firstValueFrom(this.http.get<Due[]>('/api/rentals/billing', { params: new HttpParams().set('upTo', this.upTo) })));
      this.all(true);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async bill(): Promise<void> {
    const periods = this.rows().filter(d => this.chosen().has(this.key(d))).map(d => ({ leaseId: d.leaseId, periodStart: d.periodStart }));
    if (!confirm(`Create ${periods.length} invoices${this.post ? ' and post them' : ''}?`)) return;
    this.busy.set(true);
    try {
      const done = await firstValueFrom(this.http.post<{ created: number; posted: number }>('/api/rentals/billing', { upTo: this.upTo, post: this.post, periods }));
      this.toast.success(`${done.created} invoices created, ${done.posted} posted`);
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
