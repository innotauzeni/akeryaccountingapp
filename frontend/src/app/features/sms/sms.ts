import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

interface Overview { enabled: boolean; balance: number; senderId: string; perMessage: string }
interface Quote { recipients: number; credits: number; balance: number; enough: boolean; example: string }
interface Msg { id: number; toNumber: string; body: string; segments: number; status: string; purpose: string; error: string | null; createdBy: string; createdAt: string }

const BADGE: Record<string, string> = { QUEUED: 'badge', SENT: 'badge-amber', DELIVERED: 'badge-green', FAILED: 'badge-red' };

/** An organisation's SMS: its credits, messages to clients, and what became of every message. */
@Component({
  imports: [FormsModule, FormHead, DecimalPipe, RouterLink],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="mail" title="SMS" subtitle="Reminders, receipts and messages to your clients" />
      @if (overview(); as o) {
        <section class="section flex flex-wrap items-center gap-4">
          <div><div class="text-3xl font-bold">{{ o.balance | number }}</div><div class="text-slate-500">SMS credits left</div></div>
          <span class="badge" [class.badge-green]="o.enabled" [class.badge-red]="!o.enabled">{{ o.enabled ? 'On' : 'Not switched on' }}</span>
          <p class="mr-auto text-slate-500">
            @if (!o.enabled) { Ask your provider to switch SMS on and add credits. }
            @else { One credit sends one part of a message (160 characters, or 70 if it has accents or symbols).@if (o.perMessage) { Usual price {{ o.perMessage }} a credit. } }
          </p>
          <a class="btn-light" routerLink="/settings">Automatic messages: Settings, SMS</a>
        </section>
      }
      @if (canSend && overview()?.enabled) {
        <section class="section">
          <h2>Send a message</h2>
          <div class="grid gap-3 sm:grid-cols-3">
            <label><span class="label">To</span>
              <select class="input" name="audience" [(ngModel)]="audience" (ngModelChange)="quote.set(null)"><option value="LIST">Numbers I type</option><option value="CUSTOMERS">All customers with a phone number</option><option value="SUPPLIERS">All suppliers with a phone number</option><option value="LOAN_CLIENTS">All loan clients</option><option value="ARREARS">Clients behind on payments</option><option value="RUNNING">Clients with a running loan</option></select></label>
            @if (audience === 'ARREARS') { <label><span class="label">At least this many days late</span><input type="number" min="1" class="input" name="days" [(ngModel)]="days" (ngModelChange)="quote.set(null)" /></label> }
          </div>
          @if (audience === 'LIST') { <label class="mt-3 block"><span class="label">Numbers, separated by commas or new lines</span><textarea class="input" rows="3" name="numbers" [(ngModel)]="numbers" (ngModelChange)="quote.set(null)" placeholder="0771234567, 0712345678"></textarea></label> }
          <label class="mt-3 block"><span class="label">Message</span><textarea class="input" rows="3" name="text" maxlength="1600" [(ngModel)]="text" (ngModelChange)="quote.set(null)"></textarea>
            <span class="hint">{{ text.length }} characters. @if (audience === 'ARREARS' || audience === 'RUNNING') { Words in braces are filled in for each client: {{ '{name} {loan} {arrears} {days} {balance} {company}' }}. } @else if (audience !== 'LIST') { Words in braces are filled in for each person: {{ '{name} {company}' }}. } @else { {{ '{company}' }} is filled in with your company name. }</span></label>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <button class="btn-light" [disabled]="busy() || !text" (click)="check()">Check cost</button>
            <button class="btn" [disabled]="busy() || !text" (click)="send()">Send</button>
            @if (quote(); as q) { <span [class.text-red-600]="!q.enough">{{ q.recipients }} people, {{ q.credits }} credits needed, {{ q.balance }} left.</span> }
          </div>
          @if (quote(); as q) { @if (q.recipients) { <p class="hint mt-2">Example: {{ q.example }}</p> } }
          @if (canSend) { <div class="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800"><button class="btn-light" [disabled]="busy()" (click)="reminders()">Send today's reminders now</button>
            <span class="hint ml-2">Reminders also go out by themselves each morning, as set in Settings. Nobody is reminded twice for the same instalment.</span></div> }
        </section>
      }
      <section class="section">
        <div class="mb-3 flex flex-wrap items-end gap-3">
          <h2 class="mr-auto !border-0 !pb-0">Messages</h2>
          <label><span class="label">Show</span><select class="input" name="status" [(ngModel)]="status" (ngModelChange)="page.set(0); load()"><option value="">All</option><option value="SENT">Sent</option><option value="DELIVERED">Delivered</option><option value="FAILED">Failed</option></select></label>
          <input class="input max-w-xs" placeholder="Number or words…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
          <button class="btn-light" [disabled]="busy()" (click)="refresh()">Check delivery</button>
        </div>
        <div class="overflow-x-auto"><table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-3">When</th><th class="p-3">To</th><th class="p-3">Message</th><th class="p-3 text-right">Parts</th><th class="p-3">Status</th></tr></thead>
          <tbody>
            @for (m of rows(); track m.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                <td class="whitespace-nowrap p-3">{{ m.createdAt.slice(0, 16) }}<div class="text-xs text-slate-500">{{ m.purpose.toLowerCase() }}</div></td><td class="p-3">{{ m.toNumber }}</td>
                <td class="p-3">{{ m.body }}@if (m.error) { <div class="text-xs text-red-600">{{ m.error }}</div> }</td><td class="p-3 text-right">{{ m.segments }}</td>
                <td class="p-3"><span class="badge" [class]="badge(m.status)">{{ m.status.toLowerCase() }}</span></td>
              </tr>
            } @empty { <tr><td class="p-3 text-slate-500" colspan="5">No messages yet.</td></tr> }
          </tbody>
        </table></div>
        <div class="mt-3 flex items-center gap-3 text-slate-500"><span class="mr-auto">{{ total() }} messages</span>
          <button class="btn-light" [disabled]="page() === 0" (click)="page.set(page() - 1); load()">Previous</button><button class="btn-light" [disabled]="(page() + 1) * 25 >= total()" (click)="page.set(page() + 1); load()">Next</button></div>
      </section>
    </div>
  `,
})
export class Sms implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly canSend = inject(Session).can('COM.SMS.CREATE');
  readonly overview = signal<Overview | null>(null);
  readonly quote = signal<Quote | null>(null);
  readonly rows = signal<Msg[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly busy = signal(false);
  audience: 'LIST' | 'ARREARS' | 'RUNNING' | 'CUSTOMERS' | 'SUPPLIERS' | 'LOAN_CLIENTS' = 'LIST';
  numbers = '';
  text = '';
  days = 1;
  status = '';
  q = '';

  ngOnInit(): void { this.load(); }

  badge = (s: string): string => BADGE[s] ?? 'badge';

  private body(): Record<string, unknown> { return { audience: this.audience, numbers: this.numbers, text: this.text, minDaysLate: this.audience === 'ARREARS' ? this.days : null }; }

  check(): Promise<void> {
    return this.run(async () => this.quote.set(await firstValueFrom(this.http.post<Quote>('/api/sms/quote', this.body()))));
  }

  send(): Promise<void> | void {
    return this.run(async () => {
      const q = await firstValueFrom(this.http.post<Quote>('/api/sms/quote', this.body()));
      this.quote.set(q);
      if (!q.recipients) { this.toast.error('Nobody to send to: check the numbers or the choice of clients'); return; }
      if (!confirm(`Send to ${q.recipients} people? It uses ${q.credits} credits.`)) return;
      const r = await firstValueFrom(this.http.post<{ queued: number; refused: number; reason?: string }>('/api/sms/send', this.body()));
      this.toast.success(`${r.queued} messages sent${r.refused ? `, ${r.refused} not sent: ${r.reason}` : ''}`);
      this.text = '';
      this.quote.set(null);
      await this.load();
    });
  }

  reminders(): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ sent: number; skipped: number; failed: number }>('/api/sms/reminders', {}));
      this.toast.success(`${r.sent} reminders sent, ${r.skipped} already sent or without a number${r.failed ? `, ${r.failed} failed` : ''}`);
      await this.load();
    });
  }

  refresh(): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ changed: number }>('/api/sms/refresh', {}));
      this.toast.success(r.changed ? `${r.changed} messages updated` : 'Nothing new from the gateway');
      await this.load();
    });
  }

  async load(): Promise<void> {
    try {
      this.overview.set(await firstValueFrom(this.http.get<Overview>('/api/sms')));
      const r = await firstValueFrom(this.http.get<{ items: Msg[]; total: number }>('/api/sms/messages', { params: { status: this.status, q: this.q, page: this.page(), size: 25 } }));
      this.rows.set(r.items);
      this.total.set(r.total);
    } catch (e) { this.toast.error(message(e)); }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try { await work(); } catch (e) { this.toast.error(message(e)); } finally { this.busy.set(false); }
  }
}
