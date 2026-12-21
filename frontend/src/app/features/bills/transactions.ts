import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { downloadExcel } from '../../shared/export';
import { Toast } from '../../shared/toast';
import { printReceipt } from './receipt';

/** Every bill and token sold, and what became of it. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Bill sales</h1><p class="text-slate-500">Tokens, airtime and bills sold, and their outcome</p></div>
      @if (session.can('BIL.VEND.VIEW')) { <a class="btn-light" routerLink="/bills">Sell</a> }<button class="btn-light" [disabled]="!rows().length" (click)="excel()">Download Excel</button></div>
    <div class="mb-3 flex flex-wrap gap-2">
      <input class="input !w-64" name="search" [(ngModel)]="search" (input)="load()" placeholder="Search receipt, account or customer" aria-label="Search" />
      <select class="input !w-44" name="fstatus" [(ngModel)]="status" (change)="load()" aria-label="Outcome"><option value="">All outcomes</option><option value="SUCCESS">Sold</option><option value="FAILED">Not sold</option><option value="UNKNOWN">No answer</option></select>
    </div>
    <div class="card overflow-x-auto !p-0"><table class="w-full text-left text-sm"><thead class="text-slate-500"><tr><th class="px-3 py-2">When</th><th class="px-3">Receipt</th><th class="px-3">Service</th><th class="px-3">Account</th><th class="px-3 text-right">Amount</th><th class="px-3 text-right">Fee</th><th class="px-3">Outcome</th><th class="px-3">By</th><th></th></tr></thead>
      <tbody>@for (t of rows(); track t.id) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2">{{ t.createdAt.slice(0, 16) }}</td><td class="px-3">{{ t.number }}</td><td class="px-3">{{ t.service }}</td><td class="px-3">{{ t.account }}<div class="text-xs text-slate-500">{{ t.customerName }}</div></td>
        <td class="px-3 text-right tabular-nums">{{ t.amount | number: '1.2-2' }}</td><td class="px-3 text-right tabular-nums">{{ t.fee | number: '1.2-2' }}</td>
        <td class="px-3"><span class="badge" [class.badge-green]="t.status === 'SUCCESS'" [class.badge-red]="t.status === 'FAILED'" [class.badge-amber]="t.status === 'UNKNOWN'">{{ t.status === 'SUCCESS' ? 'sold' : t.status === 'FAILED' ? 'not sold' : t.status === 'UNKNOWN' ? 'no answer' : 'pending' }}</span>
          @if (t.status === 'SUCCESS' && !t.posted) { <span class="badge badge-red" [title]="t.postingNote">not in the books</span> }<div class="max-w-xs text-xs text-slate-500">{{ t.status === 'SUCCESS' ? '' : t.narrative }}</div></td><td class="px-3">{{ t.performedBy }}</td>
        <td class="px-3 whitespace-nowrap"><button class="btn-light !py-1" (click)="open(t.id)">Open</button></td></tr> }
        @empty { <tr><td colspan="9" class="px-3 py-8 text-center text-slate-400">Nothing sold yet</td></tr> }</tbody></table></div>

    @if (view(); as t) {
      <div class="modal-backdrop"><div class="modal max-w-lg" role="dialog" aria-modal="true" aria-label="Sale">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">{{ t.number }} · {{ t.serviceName }}</h2><button type="button" class="modal-close" aria-label="Close" (click)="view.set(null)">×</button></div>
        <div class="overflow-y-auto px-6 py-5 text-sm">
          <p>{{ t.account }} · {{ t.currency }} {{ t.amount | number: '1.2-2' }}@if (t.fee > 0) { + fee {{ t.fee | number: '1.2-2' }} } · {{ t.createdAt.slice(0, 16) }} by {{ t.performedBy }}</p>
          @if (t.customerName || t.customerPhone) { <p>{{ t.customerName }} {{ t.customerPhone }}</p> }
          @if (t.status !== 'SUCCESS') { <p class="error my-2">{{ t.narrative }}</p> }
          @for (k of tokens(t); track k) { <div class="my-2 rounded-lg bg-slate-100 px-4 py-3 text-center font-mono text-xl tracking-widest dark:bg-slate-800">{{ k }}</div> }
          @if (t.voucher) { <div class="my-2 rounded-lg bg-slate-100 px-4 py-3 text-center font-mono text-lg dark:bg-slate-800">{{ t.voucher }}</div> }
          @if (t.units) { <p>Units {{ t.units }}</p> }
          @if (t.vendorReference) { <p class="text-xs text-slate-500">Provider reference {{ t.vendorReference }} {{ t.transactionReference }}</p> }
          @if (t.postingNote) { <p class="error mt-2">{{ t.postingNote }}</p> }
          @if (t.status === 'UNKNOWN' && session.can('BIL.TXN.EDIT')) {
            <div class="mt-3 rounded-lg border border-amber-300 p-3"><p class="mb-2">The provider did not answer. Ask them whether this went through, then record what they say.</p>
              <label class="block"><span class="label">Token or voucher they gave (if it went through)</span><input class="input" name="rtoken" [(ngModel)]="token" /></label>
              <div class="mt-2 flex gap-2"><button class="btn-light" (click)="resolve('SUCCESS')">It went through</button><button class="btn-light !text-red-600" (click)="resolve('FAILED')">It did not go through</button></div></div>
          }
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5">
          @if (t.status === 'SUCCESS' && t.customerPhone && session.can('BIL.TXN.EDIT')) { <button class="btn-light" (click)="sms(t.id)">SMS the token again</button> }
          @if (t.status === 'SUCCESS') { <button class="btn-light" (click)="print(t)">Print receipt</button> }<button class="btn" (click)="view.set(null)">Close</button></div>
      </div></div>
    }
  `,
})
export class Transactions implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly rows = signal<any[]>([]);
  readonly view = signal<any>(null);
  search = '';
  status = '';
  token = '';

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => this.rows.set((await firstValueFrom(this.http.get<{ items: any[] }>('/api/bills/transactions', { params: { size: 200, status: this.status, search: this.search } }))).items));
  }

  open(id: number): void {
    void this.run(async () => this.view.set(await firstValueFrom(this.http.get<any>(`/api/bills/transactions/${id}`))));
  }

  tokens(t: any): string[] {
    return (t.token ?? '').split('#').map((r: string) => r.split('|')[0]).filter((x: string) => x).map((x: string) => x.replace(/(\d{4})(?=\d)/g, '$1 '));
  }

  resolve(outcome: string): void {
    const t = this.view();
    void this.run(async () => {
      this.view.set(await firstValueFrom(this.http.post<any>(`/api/bills/transactions/${t.id}/resolve`, { outcome, token: this.token || null })));
      this.token = '';
      this.toast.success('Recorded');
      await this.load();
    });
  }

  sms(id: number): void {
    void this.run(async () => {
      await firstValueFrom(this.http.post(`/api/bills/transactions/${id}/sms`, {}));
      this.toast.success('Sent');
    });
  }

  print(t: any): void {
    const company = this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.name ?? '';
    printReceipt(t, company, this.tokens(t));
  }

  excel(): void {
    downloadExcel('bill-sales', [{ style: 'head', cells: ['When', 'Receipt', 'Service', 'Account', 'Customer', 'Amount', 'Fee', 'Outcome', 'By'] },
      ...this.rows().map(t => ({ cells: [t.createdAt.slice(0, 16), t.number, t.service, t.account, t.customerName ?? '', +t.amount, +t.fee, t.status, t.performedBy] }))], [18, 14, 20, 18, 22, 12, 10, 12, 24]);
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
