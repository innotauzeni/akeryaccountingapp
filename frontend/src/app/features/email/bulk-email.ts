import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Campaign { id: number; subject: string; audience: string; total: number; sent: number; failed: number; status: string; lastError: string | null; createdAt: string }
interface Overview { enabled: boolean; balance: number; customers: number; suppliers: number; loanClients: number; campaigns: Campaign[] }

@Component({
  imports: [FormsModule, FormHead, DatePipe, DecimalPipe],
  template: `
    <div class="mx-auto max-w-4xl space-y-4">
      <app-form-head icon="mail" title="Bulk email" subtitle="One message to many customers or suppliers" />
      @if (view(); as v) {
        @if (!v.enabled) {
          <section class="section">Bulk email is not switched on for your organisation. Ask your system provider for email credits.</section>
        } @else {
          <div class="grid grid-cols-3 gap-3">
            <div class="card"><div class="text-2xl font-bold">{{ v.balance | number }}</div><div class="text-slate-500">Credits left</div></div>
            <div class="card"><div class="text-2xl font-bold">{{ v.customers | number }}</div><div class="text-slate-500">Customers with email</div></div>
            <div class="card"><div class="text-2xl font-bold">{{ v.suppliers | number }}</div><div class="text-slate-500">Suppliers with email</div></div>
          </div>
          @if (canSend) {
            <form class="section space-y-4" (ngSubmit)="send()">
              <h2>New message</h2>
              <div class="grid gap-4 md:grid-cols-2">
                <label><span class="label">Send to</span>
                  <select class="input" name="audience" [(ngModel)]="form.audience">
                    <option value="CUSTOMERS">All customers</option><option value="SUPPLIERS">All suppliers</option><option value="LOAN_CLIENTS">All loan clients</option><option value="LIST">Addresses I type</option>
                  </select></label>
                <label><span class="label">Replies go to</span><input type="email" class="input" name="replyTo" [(ngModel)]="form.replyTo" /></label>
              </div>
              @if (form.audience === 'LIST') {
                <label class="block"><span class="label">Addresses (separated by commas or new lines)</span>
                  <textarea class="input" rows="3" name="addresses" [(ngModel)]="form.addresses"></textarea></label>
              }
              <label class="block"><span class="label">Subject *</span><input class="input" name="subject" [(ngModel)]="form.subject" required maxlength="200" /></label>
              <label class="block"><span class="label">Message *</span><textarea class="input" rows="8" name="body" [(ngModel)]="form.body" required maxlength="10000"></textarea>
                <span class="hint">Write {{ '{name}' }} where the customer's or supplier's name should appear. Only send to people who agreed to hear from you.</span></label>
              <div class="flex items-center justify-end gap-3">
                <span class="text-slate-500">Uses {{ count() | number }} credits</span>
                <button class="btn" [disabled]="busy() || !count()">Send</button>
              </div>
            </form>
            <form class="section" (ngSubmit)="unsubscribe()">
              <h2>Unsubscribe someone</h2>
              <p class="mb-3 text-slate-500">When someone replies asking to stop, enter their address and they are left out from then on.</p>
              <div class="flex flex-wrap gap-2">
                <input type="email" class="input max-w-sm" name="optOut" [(ngModel)]="optOut" required aria-label="Address to unsubscribe" />
                <button class="btn-light" [disabled]="busy()">Unsubscribe</button>
              </div>
            </form>
          }
        }
        @if (v.campaigns.length) {
          <section class="section">
            <h2>Sent messages</h2>
            @for (c of v.campaigns; track c.id) {
              <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2.5 last:border-0 dark:border-slate-800">
                <div class="mr-auto"><div class="font-medium">{{ c.subject }}</div>
                  <div class="text-xs text-slate-400">{{ c.createdAt | date: 'd MMM y HH:mm' }} @if (c.lastError) { · {{ c.lastError }} }</div></div>
                <span>{{ c.sent }} of {{ c.total }} sent</span>
                <span class="badge" [class]="c.status === 'SENT' ? 'badge-green' : c.status === 'FAILED' ? 'badge-red' : 'badge-amber'">{{ c.status }}</span>
              </div>
            }
          </section>
        }
      }
    </div>
  `,
})
export class BulkEmail implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly canSend = this.session.can('COM.BULK.CREATE');
  readonly view = signal<Overview | null>(null);
  readonly busy = signal(false);
  form = { subject: '', body: '', audience: 'CUSTOMERS', addresses: '', replyTo: this.session.me()?.email ?? '' };
  optOut = '';
  private timer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }

  count(): number {
    const v = this.view();
    if (this.form.audience === 'CUSTOMERS') return v?.customers ?? 0;
    if (this.form.audience === 'SUPPLIERS') return v?.suppliers ?? 0;
    if (this.form.audience === 'LOAN_CLIENTS') return v?.loanClients ?? 0;
    return new Set(this.form.addresses.split(/[\s,;]+/).filter(a => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))).size;
  }

  send(): Promise<void> | void {
    if (!confirm(`Send this message to ${this.count()} recipients?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/bulk-email', this.form));
      this.form = { ...this.form, subject: '', body: '', addresses: '' };
      this.toast.success('Sending started');
      await this.load();
    });
  }

  unsubscribe(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/bulk-email/opt-out', { email: this.optOut }));
      this.toast.success(`${this.optOut} will not receive bulk email`);
      this.optOut = '';
      await this.load();
    });
  }

  private async load(): Promise<void> {
    clearTimeout(this.timer);
    try {
      const view = await firstValueFrom(this.http.get<Overview>('/api/bulk-email'));
      this.view.set(view);
      // Keep the progress up to date while something is still going out.
      if (view.campaigns.some(c => c.status === 'SENDING')) this.timer = setTimeout(() => this.load(), 3000);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
