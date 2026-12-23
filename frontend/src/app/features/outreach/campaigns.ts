import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';

const SUBJECT = '{{name}}: one system for your sales, stock and accounts';
const BODY = `Hello {{name}} team,

I am writing from DaraERP in Harare. We make Akery, accounting and business software built for Zimbabwe: invoicing, stock, payroll with PAYE and NSSA, several currencies, and the reports your accountant asks for, in one place.

For {{category}} businesses in {{city}}, the saving owners mention most is time: no more copying between spreadsheets, the till and the books.

I would like to show you how it would work for you, in a 30 minute call. Pick any time that suits you:

{{booking_button}}

Or just reply to this email.

Regards,
The DaraERP team`;

/** Marketing e-mail to the prospects, sent a few at a time from the platform's default sender. */
@Component({
  imports: [FormHead, FormsModule],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="mail" title="Outreach campaigns" subtitle="E-mail to prospects, with a button that books a demo" />

      <section class="section">
        <div class="flex flex-wrap items-center gap-3"><div class="mr-auto text-sm text-slate-600 dark:text-slate-300">Sending from <b>{{ settings()?.sender ?? 'no default sender yet' }}</b>
          @if (!settings()?.sender) { <span class="text-red-600"> Set one up under Platform &gt; Email Providers, and make it the default.</span> }</div>
          <label class="text-sm">Most e-mails a day <input type="number" min="1" max="1000" class="input !inline-block !w-24" name="daily" [(ngModel)]="daily" (change)="saveLimits()" /></label>
          <label class="text-sm">A few at a time <input type="number" min="1" max="20" class="input !inline-block !w-20" name="perRun" [(ngModel)]="perRun" (change)="saveLimits()" /> each minute</label></div>
        <p class="mt-1 text-xs text-slate-500">Messages go out between 8 in the morning and 5 in the evening, Monday to Saturday, Harare time. Start low (50 a day) and raise it over a few weeks: a new sending address that sends hundreds at once is treated as spam.</p>
      </section>

      <section class="section overflow-x-auto">
        <div class="mb-2 flex items-center"><h2 class="mr-auto">Campaigns</h2>@if (can('PLT.OUTREACH.CREATE')) { <button class="btn" (click)="startNew()">New campaign</button> }</div>
        <table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">Campaign</th><th class="p-2">List</th><th class="p-2">Status</th><th class="p-2 text-right">To send</th><th class="p-2 text-right">Sent</th><th class="p-2 text-right">Failed</th><th class="p-2 text-right">Waiting</th><th class="p-2"></th></tr></thead>
          <tbody>@for (c of campaigns(); track c.id) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ c.name }}<div class="text-xs text-slate-500">{{ c.subject }}</div></td><td class="p-2">{{ c.list ?? 'All' }}</td>
            <td class="p-2"><span class="badge" [class.badge-green]="c.status === 'DONE'" [class.badge-amber]="c.status === 'SENDING' || c.status === 'PAUSED'">{{ c.status.toLowerCase() }}</span>@if (c.lastError) { <div class="text-xs text-red-600">{{ c.lastError }}</div> }</td>
            <td class="p-2 text-right">{{ c.total }}</td><td class="p-2 text-right">{{ c.sent }}</td><td class="p-2 text-right">{{ c.failed }}</td><td class="p-2 text-right">{{ c.queued }}</td><td class="p-2"><button class="underline" (click)="open(c.id)">Open</button></td></tr>
            } @empty { <tr><td colspan="8" class="p-6 text-center text-slate-400">No campaigns yet.</td></tr> }</tbody></table>
      </section>

      @if (form(); as f) {
        <section class="section">
          <h2 class="mb-2">{{ f.id ? f.name : 'New campaign' }}@if (f.id) { <span class="ml-2 badge">{{ f.status.toLowerCase() }}</span> }</h2>
          @if (f.id && f.status !== 'DRAFT') {
            <div class="mb-3 grid gap-3 sm:grid-cols-4">
              <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div class="text-xs text-slate-500">Sent</div><div class="text-2xl font-bold">{{ f.sent }}<span class="text-base font-normal text-slate-500"> of {{ f.total }}</span></div></div>
              <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div class="text-xs text-slate-500">Still waiting</div><div class="text-2xl font-bold">{{ f.queued }}</div></div>
              <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div class="text-xs text-slate-500">Failed</div><div class="text-2xl font-bold">{{ f.failed }}</div></div>
              <div class="flex items-center gap-2">@if (f.status === 'SENDING') { <button class="btn-light" (click)="act('pause')">Pause</button> }@if (f.status === 'PAUSED') { <button class="btn" (click)="act('resume')">Resume</button> }</div>
            </div>
            <div class="mb-3 overflow-x-auto"><table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">Last sent</th><th class="p-2">Business</th><th class="p-2">Address</th><th class="p-2">Result</th></tr></thead>
              <tbody>@for (r of f.recent; track $index) { <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ r.sentAt }}</td><td class="p-2">{{ r.name }}</td><td class="p-2">{{ r.email }}</td><td class="p-2" [class.text-red-600]="r.status === 'FAILED'">{{ r.status === 'SENT' ? 'sent' : r.error }}</td></tr> }</tbody></table></div>
          }
          <fieldset class="grid gap-3 sm:grid-cols-2" [disabled]="!!f.id && f.status !== 'DRAFT'">
            <label><span class="label">Name (for you)</span><input class="input" name="cn" [(ngModel)]="f.name" maxlength="120" /></label>
            <label><span class="label">Subject</span><input class="input" name="cs" [(ngModel)]="f.subject" maxlength="200" /></label>
            <label><span class="label">Who it is from</span><input class="input" name="cf" [(ngModel)]="f.fromName" maxlength="100" placeholder="DaraERP" /></label>
            <label><span class="label">Replies go to</span><input class="input" type="email" name="cr" [(ngModel)]="f.replyTo" maxlength="190" placeholder="info@daraerp.co.zw" /></label>
            <label class="sm:col-span-2"><span class="label">Message. Separate paragraphs with a blank line. Fields: {{ '{{name}}' }}, {{ '{{category}}' }}, {{ '{{city}}' }}, {{ '{{booking_button}}' }} (a button on its own line), {{ '{{booking_link}}' }}</span>
              <textarea class="input min-h-64 font-mono text-sm" name="cb" [(ngModel)]="f.body" maxlength="10000"></textarea></label>
            <label><span class="label">Send to this list</span><select class="input" name="cl" [(ngModel)]="f.listId" (ngModelChange)="count()"><option [ngValue]="null">All lists</option>@for (l of lists(); track l.id) { <option [ngValue]="l.id">{{ l.name }} ({{ l.fresh }} new)</option> }</select></label>
            <div class="grid grid-cols-2 gap-3"><label><span class="label">Type contains</span><input class="input" name="cc" [(ngModel)]="f.categoryFilter" (change)="count()" placeholder="school" /></label>
              <label><span class="label">City contains</span><input class="input" name="cy" [(ngModel)]="f.cityFilter" (change)="count()" placeholder="Harare" /></label></div>
          </fieldset>
          <p class="mt-2 text-sm">{{ f.status === 'DRAFT' || !f.id ? audience() + ' prospects would receive it: new, with an address, not unsubscribed and not written to in the last 30 days.' : '' }}</p>
          <p class="text-xs text-slate-500">Every e-mail says who it is from, why the person is receiving it, and has an unsubscribe link that works at once.</p>
          <div class="mt-3 flex flex-wrap items-end gap-2">
            @if (!f.id || f.status === 'DRAFT') {
              <button class="btn-light" [disabled]="busy()" (click)="save()">Save the draft</button>
              @if (f.id) {
                <label class="ml-4"><span class="label">Send me a test at</span><input class="input !w-64" type="email" name="tt" [(ngModel)]="testTo" placeholder="you@example.com" /></label>
                <button class="btn-light" [disabled]="busy() || !testTo" (click)="test()">Send the test</button>
                <button class="btn ml-auto" [disabled]="busy() || audience() === 0" (click)="start()">Start sending to {{ audience() }}</button>
                <button class="underline" (click)="remove()">Delete</button>
              }
            }
          </div>
        </section>
      }
    </div>
  `,
})
export class Campaigns implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly campaigns = signal<any[]>([]);
  readonly lists = signal<any[]>([]);
  readonly settings = signal<any>(null);
  readonly form = signal<any>(null);
  readonly audience = signal(0);
  readonly busy = signal(false);
  daily = 100;
  perRun = 3;
  testTo = '';
  private timer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    void this.refresh();
    this.timer = setInterval(() => { if (this.form()?.status === 'SENDING') void this.open(this.form().id, true); void this.loadCampaigns(); }, 8000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  can(p: string): boolean {
    return this.session.can(p);
  }

  async refresh(): Promise<void> {
    try {
      this.lists.set(await firstValueFrom(this.http.get<any[]>('/api/platform/outreach/lists')));
      this.settings.set(await firstValueFrom(this.http.get<any>('/api/platform/outreach/settings')));
      this.daily = this.settings().daily;
      this.perRun = this.settings().perRun;
      await this.loadCampaigns();
    } catch (e) { this.toast.error(message(e)); }
  }

  async loadCampaigns(): Promise<void> {
    this.campaigns.set(await firstValueFrom(this.http.get<any[]>('/api/platform/outreach/campaigns')));
  }

  async saveLimits(): Promise<void> {
    try {
      await firstValueFrom(this.http.put('/api/platform/outreach/settings', { ...this.settings(), daily: this.daily, perRun: this.perRun }));
      this.settings.set({ ...this.settings(), daily: this.daily, perRun: this.perRun });
      this.toast.success('Saved');
    } catch (e) { this.toast.error(message(e)); }
  }

  startNew(): void {
    this.form.set({ id: 0, name: '', subject: SUBJECT, body: BODY, listId: this.lists()[0]?.id ?? null, categoryFilter: '', cityFilter: '', fromName: 'DaraERP', replyTo: this.settings()?.sender ?? '', status: 'DRAFT' });
    void this.count();
  }

  async open(id: number, quiet = false): Promise<void> {
    try {
      const c = await firstValueFrom(this.http.get<any>(`/api/platform/outreach/campaigns/${id}`));
      this.form.set(c);
      this.audience.set(c.audience);
      if (!quiet) window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
    } catch (e) { if (!quiet) this.toast.error(message(e)); }
  }

  async count(): Promise<void> {
    const f = this.form();
    if (!f) return;
    try {
      this.audience.set((await firstValueFrom(this.http.post<{ count: number }>('/api/platform/outreach/audience', { name: 'x', subject: 'x', body: 'x', listId: f.listId, categoryFilter: f.categoryFilter || null, cityFilter: f.cityFilter || null }))).count);
    } catch { this.audience.set(0); }
  }

  private body(): any {
    const f = this.form();
    return { name: f.name, subject: f.subject, body: f.body, listId: f.listId, categoryFilter: f.categoryFilter || null, cityFilter: f.cityFilter || null, fromName: f.fromName || null, replyTo: f.replyTo || null };
  }

  async save(): Promise<number | null> {
    const f = this.form();
    if (!f.name?.trim() || !f.subject?.trim() || !f.body?.trim()) { this.toast.error('Give the campaign a name, a subject and a message'); return null; }
    this.busy.set(true);
    try {
      let id = f.id;
      if (id) await firstValueFrom(this.http.put(`/api/platform/outreach/campaigns/${id}`, this.body()));
      else id = (await firstValueFrom(this.http.post<{ id: number }>('/api/platform/outreach/campaigns', this.body()))).id;
      this.toast.success('Draft saved');
      await this.loadCampaigns();
      await this.open(id, true);
      return id;
    } catch (e) { this.toast.error(message(e)); return null; } finally { this.busy.set(false); }
  }

  async test(): Promise<void> {
    const id = await this.save();
    if (!id) return;
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<{ sentTo: string; from: string }>(`/api/platform/outreach/campaigns/${id}/test`, { to: this.testTo }));
      this.toast.success(`A test was sent to ${r.sentTo} from ${r.from}`);
    } catch (e) { this.toast.error(message(e)); } finally { this.busy.set(false); }
  }

  async start(): Promise<void> {
    const id = await this.save();
    if (!id || !confirm(`Start sending to ${this.audience()} prospects, a few at a time?`)) return;
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<{ queued: number }>(`/api/platform/outreach/campaigns/${id}/start`, {}));
      this.toast.success(`${r.queued} e-mails are queued and will go out through the day`);
      await this.loadCampaigns();
      await this.open(id, true);
    } catch (e) { this.toast.error(message(e)); } finally { this.busy.set(false); }
  }

  async act(action: 'pause' | 'resume'): Promise<void> {
    try { await firstValueFrom(this.http.post(`/api/platform/outreach/campaigns/${this.form().id}/${action}`, {})); await this.loadCampaigns(); await this.open(this.form().id, true); } catch (e) { this.toast.error(message(e)); }
  }

  async remove(): Promise<void> {
    if (!confirm('Delete this draft?')) return;
    try { await firstValueFrom(this.http.delete(`/api/platform/outreach/campaigns/${this.form().id}`)); this.form.set(null); await this.loadCampaigns(); } catch (e) { this.toast.error(message(e)); }
  }
}
