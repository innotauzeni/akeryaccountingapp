import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Account { tenantId: number; organisation: string; enabled: boolean; providerId: number | null; balance: number; pricePerSms: number | null; senderId: string | null; sent: number; delivered: number; failed: number }
interface Entry { change: number; price: number | null; currency: string | null; note: string | null; by: string; at: string }
interface Summary { creditsSold: number; revenue: number; segmentsSent: number; gatewayCost: number }

/** System owner: which organisations may send SMS, through which gateway, and the credits they have bought. */
@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="cash" title="SMS reselling" subtitle="Sell prepaid SMS credits to organisations: one credit is one part of a message (160 characters)" />
      @if (summary(); as s) {
        <section class="section grid gap-3 sm:grid-cols-4">
          <div class="card"><b class="text-xl">{{ s.creditsSold | number }}</b><br /><span class="text-slate-500">credits sold</span></div>
          <div class="card"><b class="text-xl">{{ s.revenue | number: '1.2-2' }}</b><br /><span class="text-slate-500">received for them</span></div>
          <div class="card"><b class="text-xl">{{ s.segmentsSent | number }}</b><br /><span class="text-slate-500">message parts sent</span></div>
          <div class="card"><b class="text-xl">{{ s.gatewayCost | number: '1.2-2' }}</b><br /><span class="text-slate-500">gateways charged you (estimate)</span></div>
        </section>
      }
      <section class="section">
        <div class="mb-3 flex flex-wrap items-end gap-3">
          <input class="input max-w-sm" placeholder="Find an organisation…" [(ngModel)]="search" name="search" aria-label="Search" />
          @if (canEdit) {
            <label class="ml-auto"><span class="label">Usual price of one credit to a customer</span><input type="number" step="any" min="0" class="input !w-32" name="dp" [(ngModel)]="defaultPrice" /></label>
            <button class="btn-light" (click)="savePrice()">Save</button>
          }
        </div>
        <div class="overflow-x-auto"><table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-3">Organisation</th><th class="p-3">SMS</th><th class="p-3 text-right">Credits left</th><th class="p-3 text-right">Sent</th><th class="p-3 text-right">Delivered</th><th class="p-3 text-right">Failed</th><th class="p-3"></th></tr></thead>
          <tbody>
            @for (a of shown(); track a.tenantId) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                <td class="p-3 font-medium">{{ a.organisation }}</td>
                <td class="p-3"><span class="badge" [class.badge-green]="a.enabled">{{ a.enabled ? 'On' : 'Off' }}</span></td>
                <td class="p-3 text-right">{{ a.balance | number }}</td><td class="p-3 text-right">{{ a.sent | number }}</td><td class="p-3 text-right">{{ a.delivered | number }}</td><td class="p-3 text-right">{{ a.failed | number }}</td>
                <td class="p-3 text-right"><button class="btn-light" (click)="open(a)">Manage</button></td>
              </tr>
            } @empty { <tr><td class="p-3 text-slate-500" colspan="7">No organisations found.</td></tr> }
          </tbody>
        </table></div>
      </section>
    </div>

    @if (account(); as a) {
      <div class="modal-backdrop">
        <form class="modal max-w-xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="mail" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ a.organisation }}</h2><p class="text-sm text-white/80">{{ a.balance | number }} credits left</p></div>
            <button type="button" class="modal-close" (click)="account.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-y-auto p-6">
            <fieldset class="grid gap-4 sm:grid-cols-2" [disabled]="!canEdit">
              <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="enabled" [(ngModel)]="form.enabled" /> SMS is on for this organisation</label>
              <label><span class="label">Gateway</span><select class="input" name="providerId" [(ngModel)]="form.providerId"><option [ngValue]="null">The default gateway</option>@for (p of gateways(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
              <label><span class="label">Sender name they use</span><input class="input" name="senderId" [(ngModel)]="form.senderId" maxlength="20" /></label>
              <label><span class="label">Add credits (a minus takes some away)</span><input type="number" class="input" name="credits" [(ngModel)]="form.credits" /></label>
              <label><span class="label">They paid</span><input type="number" step="any" min="0" class="input" name="price" [(ngModel)]="form.price" /></label>
              <label><span class="label">Currency</span><input class="input" name="currency" [(ngModel)]="form.currency" maxlength="3" /></label>
              <label><span class="label">Note</span><input class="input" name="note" [(ngModel)]="form.note" maxlength="200" /></label>
              <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="invoice" [(ngModel)]="form.invoice" /> Raise an invoice for this top-up</label>
            </fieldset>
            <h3 class="mb-1 mt-5 font-bold">History</h3>
            @for (h of history(); track $index) {
              <div class="flex gap-3 border-b border-slate-100 py-1 text-sm dark:border-slate-800"><span class="w-36 text-slate-500">{{ h.at.slice(0, 16) }}</span><span class="mr-auto">{{ h.note }}</span>
                <b [class.text-red-600]="h.change < 0">{{ h.change > 0 ? '+' : '' }}{{ h.change | number }}</b>@if (h.price) { <span class="text-slate-500">{{ h.price | number: '1.2-2' }} {{ h.currency }}</span> }</div>
            } @empty { <p class="text-slate-500">No credits sold yet.</p> }
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="account.set(null)">Close</button>@if (canEdit) { <button class="btn" [disabled]="busy()">Save</button> }</div>
        </form>
      </div>
    }
  `,
})
export class SmsCredits implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canEdit = inject(Session).can('PLT.SMSRESELL.EDIT');
  readonly accounts = signal<Account[]>([]);
  readonly account = signal<Account | null>(null);
  readonly history = signal<Entry[]>([]);
  readonly gateways = signal<{ id: number; name: string }[]>([]);
  readonly summary = signal<Summary | null>(null);
  readonly busy = signal(false);
  search = '';
  defaultPrice: number | null = null;
  form = { enabled: true, providerId: null as number | null, senderId: '', credits: 0, price: null as number | null, currency: 'USD', note: '', invoice: false };

  ngOnInit(): void { this.load(); }

  shown(): Account[] { const q = this.search.toLowerCase(); return this.accounts().filter(a => a.organisation.toLowerCase().includes(q)); }

  async open(a: Account): Promise<void> {
    this.form = { enabled: a.enabled, providerId: a.providerId, senderId: a.senderId ?? '', credits: 0, price: null, currency: 'USD', note: '', invoice: false };
    this.account.set(a);
    this.history.set([]);
    try { this.history.set(await firstValueFrom(this.http.get<Entry[]>(`/api/platform/sms-credits/${a.tenantId}/history`))); } catch (e) { this.toast.error(message(e)); }
  }

  async save(): Promise<void> {
    const a = this.account()!;
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.put(`/api/platform/sms-credits/${a.tenantId}`, { ...this.form, credits: Number(this.form.credits) || 0, price: this.form.price ?? null, pricePerSms: null }));
      this.toast.success('Saved');
      this.account.set(null);
      await this.load();
    } catch (e) { this.toast.error(message(e)); } finally { this.busy.set(false); }
  }

  async savePrice(): Promise<void> {
    try { await firstValueFrom(this.http.put('/api/platform/sms-credits/options', { defaultPrice: this.defaultPrice })); this.toast.success('Saved'); } catch (e) { this.toast.error(message(e)); }
  }

  private async load(): Promise<void> {
    try {
      this.accounts.set(await firstValueFrom(this.http.get<Account[]>('/api/platform/sms-credits')));
      this.summary.set(await firstValueFrom(this.http.get<Summary>('/api/platform/sms-credits/summary')));
      const v = await firstValueFrom(this.http.get<{ providers: { id: number; name: string }[]; defaultPrice: string }>('/api/platform/sms'));
      this.gateways.set(v.providers);
      this.defaultPrice = v.defaultPrice === '' ? null : Number(v.defaultPrice);
    } catch (e) { this.toast.error(message(e)); }
  }
}
