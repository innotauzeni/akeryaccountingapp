import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { printReceipt } from './receipt';

/** The till for bills and tokens: choose what the customer wants, check the account, take the money, and hand over the token. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Sell bills and tokens</h1><p class="text-slate-500">ZESA, airtime, DStv, Nyaradzo and more</p></div>
      @if (session.can('BIL.TXN.VIEW')) { <a class="btn-light" routerLink="/bills/transactions">Sales</a> }
      @if (session.can('BIL.FLOAT.VIEW')) { <a class="btn-light" routerLink="/bills/float">Float</a> }</div>
    @if (opts(); as o) {
      @if (!o.configured) { <p class="error mb-3">Not set up yet. @if (session.can('BIL.SETUP.VIEW')) { <a class="underline" routerLink="/bills/setup">Enter your provider's details</a> } @else { Ask the person who looks after the system to enter the provider's details. }</p> }
      @else if (o.demo) { <p class="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-800">Demonstration mode: the provider is not selling real tokens.</p> }
      <div class="mb-3 grid gap-3 sm:grid-cols-3">
        <div class="card"><div class="text-slate-500">Float with the provider</div><div class="text-2xl font-bold" [class.text-red-600]="o.floatBalance < 20">{{ o.floatBalance | number: '1.2-2' }} <span class="text-base">{{ o.currency }}</span></div></div>
      </div>
      <div class="mb-3 flex flex-wrap gap-2" role="listbox" aria-label="What to sell">
        @for (s of o.services; track s.code) { <button type="button" role="option" [attr.aria-selected]="service()?.code === s.code" class="rounded-xl border-2 px-4 py-3 text-left font-semibold transition hover:shadow-md"
          [style.borderColor]="service()?.code === s.code ? s.colour : 'transparent'" [style.background]="service()?.code === s.code ? s.colour + '22' : ''" [class.bg-white]="service()?.code !== s.code" [class.dark:bg-slate-900]="service()?.code !== s.code" (click)="choose(s)"><span class="mr-2 inline-block h-3 w-3 rounded-full" [style.background]="s.colour"></span>{{ s.name }}</button> }
      </div>
      @if (service(); as s) {
        <form class="card grid gap-3 sm:grid-cols-2" (ngSubmit)="sell()">
          <label class="sm:col-span-2"><span class="label">{{ s.accountLabel }}</span><div class="flex gap-2"><input class="input flex-1" name="account" [(ngModel)]="form.account" required maxlength="80" autocomplete="off" />
            @if (s.needsValidation) { <button type="button" class="btn-light" [disabled]="!form.account || checking()" (click)="check()">{{ checking() ? 'Checking…' : 'Check account' }}</button> }</div></label>
          @if (found(); as f) { <div class="sm:col-span-2 rounded-lg border px-3 py-2" [class.border-emerald-400]="f.success" [class.border-red-300]="!f.success">@if (f.success) { <strong>{{ f.customerName || 'Account found' }}</strong>@if (f.arrears) { <span class="text-slate-500"> · arrears {{ f.arrears }}</span> } } @else { <span class="text-red-700">{{ f.narrative || 'Could not check this account' }}</span> }</div> }
          @if (s.needsProduct) { <label class="sm:col-span-2"><span class="label">Product name (as your provider lists it)</span><input class="input" name="product" [(ngModel)]="form.productName" /></label> }
          <label><span class="label">Amount ({{ o.currency }})</span><input type="number" step="0.01" min="0" class="input" name="amount" [(ngModel)]="form.amount" required /></label>
          <label><span class="label">Paid into</span><select class="input" name="paidTo" [(ngModel)]="form.paidToAccountId">@for (a of o.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
          <label><span class="label">Customer name (optional)</span><input class="input" name="cname" [(ngModel)]="form.customerName" maxlength="150" /></label>
          <label><span class="label">Customer phone, to SMS the token (optional)</span><input class="input" name="cphone" [(ngModel)]="form.customerPhone" maxlength="30" /></label>
          <div class="sm:col-span-2 flex flex-wrap items-center gap-3"><div class="mr-auto text-lg">Collect <strong>{{ total() | number: '1.2-2' }}</strong> {{ o.currency }}@if (fee() > 0) { <span class="text-sm text-slate-500"> (including a fee of {{ fee() | number: '1.2-2' }})</span> }</div>
            <button class="btn" [disabled]="busy() || !o.configured">{{ busy() ? 'Selling…' : 'Sell' }}</button></div>
        </form>
      } @else { <p class="card py-8 text-center text-slate-500">Choose what the customer wants.</p> }
    }

    @if (done(); as t) {
      <div class="modal-backdrop"><div class="modal max-w-lg" role="dialog" aria-modal="true" aria-label="Receipt">
        <div class="modal-head"><h2 class="mr-auto text-xl font-bold">{{ t.status === 'SUCCESS' ? 'Sold' : t.status === 'UNKNOWN' ? 'No answer from the provider' : 'Not sold' }}</h2><button type="button" class="modal-close" aria-label="Close" (click)="done.set(null)">×</button></div>
        <div class="overflow-y-auto px-6 py-5">
          <p class="mb-2"><strong>{{ t.serviceName }}</strong> · {{ t.account }} · {{ t.currency }} {{ t.amount | number: '1.2-2' }} <span class="text-slate-500">({{ t.number }})</span></p>
          @if (t.status !== 'SUCCESS') { <p class="error">{{ t.narrative }}</p> }
          @for (k of tokens(t); track k) { <div class="my-2 rounded-lg bg-slate-100 px-4 py-3 text-center font-mono text-2xl tracking-widest dark:bg-slate-800">{{ k }}</div> }
          @if (t.voucher) { <div class="my-2 rounded-lg bg-slate-100 px-4 py-3 text-center font-mono text-xl dark:bg-slate-800">{{ t.voucher }}</div> }
          @if (t.units) { <p>Units: <strong>{{ t.units }}</strong></p> }
          @if (t.finalBalance) { <p class="text-sm text-slate-500">Balance {{ t.initialBalance }} → {{ t.finalBalance }}</p> }
          @if (t.postingNote) { <p class="error mt-2">{{ t.postingNote }}</p> }
          @if (t.status === 'UNKNOWN') { <p class="mt-2 text-sm">Do not sell again yet. Ask your provider whether it went through, then settle it under Sales.</p> }
        </div>
        <div class="flex justify-end gap-2 px-6 pb-5">@if (t.status === 'SUCCESS') { <button class="btn-light" (click)="print(t)">Print receipt</button> }<button class="btn" (click)="done.set(null)">Done</button></div>
      </div></div>
    }
  `,
})
export class Sell implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly opts = signal<any>(null);
  readonly service = signal<any>(null);
  readonly found = signal<any>(null);
  readonly checking = signal(false);
  readonly busy = signal(false);
  readonly done = signal<any>(null);
  form: any = { account: '', amount: null, productName: '', customerName: '', customerPhone: '', paidToAccountId: null };

  ngOnInit(): void {
    void this.run(async () => {
      this.opts.set(await firstValueFrom(this.http.get<any>('/api/bills/options')));
      this.form.paidToAccountId = this.opts().accounts[0]?.id ?? null;
    });
  }

  choose(s: any): void {
    this.service.set(s);
    this.found.set(null);
    this.form = { ...this.form, account: '', amount: null, productName: '' };
  }

  fee(): number {
    const s = this.service();
    const amount = +(this.form.amount ?? 0);
    return s && amount > 0 ? Math.round((s.feeFixed + (amount * s.feePct) / 100) * 100) / 100 : 0;
  }

  total(): number {
    return (+(this.form.amount ?? 0)) + this.fee();
  }

  tokens(t: any): string[] {
    return (t.token ?? '').split('#').map((r: string) => r.split('|')[0]).filter((x: string) => x).map((x: string) => x.replace(/(\d{4})(?=\d)/g, '$1 '));
  }

  check(): void {
    this.checking.set(true);
    void this.run(async () => {
      const f = await firstValueFrom(this.http.post<any>('/api/bills/validate', { service: this.service().code, account: this.form.account }));
      this.found.set(f);
      if (f.success && f.customerName && !this.form.customerName) this.form.customerName = f.customerName;
    }).finally(() => this.checking.set(false));
  }

  sell(): void {
    this.busy.set(true);
    void this.run(async () => {
      const t = await firstValueFrom(this.http.post<any>('/api/bills/sell', { ...this.form, service: this.service().code }));
      this.done.set(t);
      this.opts.set(await firstValueFrom(this.http.get<any>('/api/bills/options')));
      if (t.status === 'SUCCESS') this.form = { ...this.form, account: '', amount: null, customerName: '', customerPhone: '' };
      this.found.set(null);
    }).finally(() => this.busy.set(false));
  }

  print(t: any): void {
    const company = this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.name ?? '';
    printReceipt(t, company, this.tokens(t));
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
