import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Account { tenantId: number; organisation: string; enabled: boolean; providerId: number | null; balance: number; sent: number }
interface Entry { change: number; price: number | null; currency: string | null; note: string | null; by: string; at: string }

/** System owner: which organisations may send bulk email, through which provider, and how many. */
@Component({
  imports: [FormsModule, FormHead, Icon, DatePipe, DecimalPipe],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="cash" title="Email reselling" subtitle="Sell prepaid email credits to organisations: one credit sends one email" />
      <section class="section">
        <input class="input mb-3 max-w-sm" placeholder="Find an organisation…" [(ngModel)]="search" name="search" aria-label="Search" />
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Organisation</th><th class="p-3">Bulk email</th><th class="p-3 text-right">Credits left</th><th class="p-3 text-right">Sent</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (a of shown(); track a.tenantId) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ a.organisation }}</td>
                  <td class="p-3"><span class="badge" [class.badge-green]="a.enabled">{{ a.enabled ? 'On' : 'Off' }}</span></td>
                  <td class="p-3 text-right">{{ a.balance | number }}</td>
                  <td class="p-3 text-right">{{ a.sent | number }}</td>
                  <td class="p-3 text-right"><button class="btn-light" (click)="open(a)">Manage</button></td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="5">No organisations found.</td></tr> }
            </tbody>
          </table>
        </div>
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
              <label class="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="enabled" [(ngModel)]="form.enabled" /> Allow this organisation to send bulk email</label>
              <label class="sm:col-span-2"><span class="label">Send through</span>
                <select class="input" name="providerId" [(ngModel)]="form.providerId">
                  <option [ngValue]="null">The default provider</option>
                  @for (p of providers(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
                </select></label>
              <label><span class="label">Add credits</span><input type="number" class="input" name="credits" [(ngModel)]="form.credits" />
                <span class="hint">A negative number takes credits away.</span></label>
              <div class="flex gap-2">
                <label class="flex-1"><span class="label">Amount charged</span><input type="number" min="0" step="0.01" class="input" name="price" [(ngModel)]="form.price" /></label>
                <label class="w-20"><span class="label">Currency</span><input class="input uppercase" maxlength="3" name="currency" [(ngModel)]="form.currency" /></label>
              </div>
              <label class="sm:col-span-2"><span class="label">Note</span><input class="input" name="note" [(ngModel)]="form.note" maxlength="200" placeholder="e.g. payment reference" /></label>
            </fieldset>
            @if (history().length) {
              <h3 class="mt-5 mb-2 font-bold">History</h3>
              @for (h of history(); track $index) {
                <div class="flex justify-between gap-3 border-b border-slate-100 py-1.5 text-xs dark:border-slate-800">
                  <span class="text-slate-400">{{ h.at + 'Z' | date: 'd MMM y HH:mm' }}</span>
                  <span class="mr-auto truncate">{{ h.note }} @if (h.price) { · {{ h.currency }} {{ h.price | number: '1.2-2' }} }</span>
                  <b [class]="h.change < 0 ? 'text-red-600' : 'text-emerald-600'">{{ h.change > 0 ? '+' : '' }}{{ h.change | number }}</b>
                </div>
              }
            }
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="account.set(null)">Close</button>
            @if (canEdit) { <button class="btn" [disabled]="busy()">Save</button> }
          </div>
        </form>
      </div>
    }
  `,
})
export class EmailCredits implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly canEdit = this.session.can('PLT.RESELL.EDIT');
  readonly accounts = signal<Account[]>([]);
  readonly providers = signal<{ id: number; name: string }[]>([]);
  readonly account = signal<Account | null>(null);
  readonly history = signal<Entry[]>([]);
  readonly busy = signal(false);
  search = '';
  form = { enabled: false, providerId: null as number | null, credits: 0, price: null as number | null, currency: 'USD', note: '' };

  async ngOnInit(): Promise<void> {
    await this.load();
    if (this.session.can('PLT.EMAIL.VIEW')) {
      const view = await firstValueFrom(this.http.get<{ providers: { id: number; name: string }[] }>('/api/platform/email'));
      this.providers.set(view.providers);
    }
  }

  shown(): Account[] {
    const q = this.search.toLowerCase();
    return this.accounts().filter(a => a.organisation.toLowerCase().includes(q));
  }

  async open(a: Account): Promise<void> {
    this.form = { enabled: a.enabled, providerId: a.providerId, credits: 0, price: null, currency: 'USD', note: '' };
    this.history.set([]);
    this.account.set(a);
    this.history.set(await firstValueFrom(this.http.get<Entry[]>(`/api/platform/email-credits/${a.tenantId}/history`)));
  }

  async save(): Promise<void> {
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.put(`/api/platform/email-credits/${this.account()!.tenantId}`, { ...this.form, credits: this.form.credits || 0 }));
      this.account.set(null);
      this.toast.success('Saved');
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }

  private async load(): Promise<void> {
    try {
      this.accounts.set(await firstValueFrom(this.http.get<Account[]>('/api/platform/email-credits')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
