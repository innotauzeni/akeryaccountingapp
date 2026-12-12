import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

interface Hook { id: number; name: string; url: string; events: string; active: boolean; fetchPath: string | null; hasFetchKey: boolean; template: string | null }
interface Delivery { id: number; webhook: string; event: string; status: string; attempts: number; responseCode: number | null; error: string | null; createdAt: string }
interface Data { events: Record<string, string>; webhooks: Hook[]; deliveries: Delivery[] }

@Component({
  imports: [FormsModule, FormHead, Icon],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="globe" title="Webhooks" subtitle="Tell another system when something happens here" />
      @if (secret()) {
        <section class="section border-2 !border-amber-400">
          <h2>Signing secret: copy it now</h2>
          <code class="block rounded-lg bg-slate-100 p-3 break-all dark:bg-slate-800">{{ secret() }}</code>
          <p class="hint">It is not shown again. Your system uses it to check the X-Akery-Signature header.</p>
          <button class="btn-light mt-2" (click)="secret.set('')">I have copied it</button>
        </section>
      }
      <section class="section">
        <h2>Your webhooks</h2>
        @for (h of data()?.webhooks; track h.id) {
          <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 dark:border-slate-800">
            <div class="mr-auto"><div class="font-medium">{{ h.name }} @if (!h.active) { <span class="badge badge-red">off</span> }</div><div class="text-xs break-all text-slate-400">{{ h.url }} · {{ h.events === '*' ? 'every event' : h.events }}</div></div>
            @if (can('EDIT')) { <button class="btn-light" (click)="test(h)">Send test</button><button class="action" (click)="edit(h)" aria-label="Edit"><app-icon name="pencil" /></button> }
            @if (can('DELETE')) { <button class="action" (click)="remove(h)" aria-label="Delete"><app-icon name="trash" /></button> }
          </div>
        } @empty { <p class="text-slate-500">No webhooks yet.</p> }
      </section>
      @if (can('CREATE') || form.id) {
        <form class="section" (ngSubmit)="save()">
          <h2>{{ form.id ? 'Edit webhook' : 'New webhook' }}</h2>
          <div class="grid gap-3 md:grid-cols-3">
            <label><span class="label">Name</span><input class="input" name="name" [(ngModel)]="form.name" required maxlength="80" /></label>
            <label class="md:col-span-2"><span class="label">Address (https)</span><input class="input" name="url" [(ngModel)]="form.url" required placeholder="https://example.com/hooks/akery" /></label>
          </div>
          <label class="mt-3 flex items-center gap-2 font-medium"><input type="checkbox" name="all" [(ngModel)]="all" /> Every event</label>
          @if (!all) {
            <div class="mt-2 grid gap-1 sm:grid-cols-2 md:grid-cols-3">
              @for (e of events(); track e[0]) {
                <label class="flex items-center gap-2"><input type="checkbox" [name]="e[0]" [checked]="chosen.has(e[0])" (change)="toggle(e[0])" /> {{ e[1] }}</label>
              }
            </div>
          }
          <details class="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700" [open]="!!form.fetchPath || !!form.template">
            <summary class="cursor-pointer font-medium">Send the data itself, in the other system's shape (optional)</summary>
            <p class="hint">By default the message holds only the event and the record's number. Fill these in to have the record fetched and reshaped, so the other system needs no code to read it.</p>
            <div class="mt-2 grid gap-3 md:grid-cols-2">
              <label><span class="label">Fetch the record from</span><input class="input" name="fetchPath" [(ngModel)]="form.fetchPath" [placeholder]="pathExample" /></label>
              <label><span class="label">System key to fetch it with @if (editingHasKey) { <span class="text-slate-400">(leave empty to keep the saved key)</span> }</span><input class="input" type="password" autocomplete="off" name="fetchKey" [(ngModel)]="form.fetchKey" placeholder="ak_… (a read-only key is enough)" /></label>
            </div>
            <label class="mt-3 block"><span class="label">Template: the JSON to send</span>
              <textarea class="input font-mono text-xs" rows="8" name="template" [(ngModel)]="form.template" [placeholder]="templateExample"></textarea></label>
            <p class="hint">The record is available as data, the event as event, and the record's number as recordId. Filters after a bar: upper, lower, trim, number, int, round:2, date, default:x, map:a=b;c=d, replace:x:y.</p>
            <div class="mt-2 flex flex-wrap items-end gap-2">
              <label class="grow"><span class="label">A sample record to try it on (JSON)</span><textarea class="input font-mono text-xs" rows="3" name="sample" [(ngModel)]="sample" [placeholder]="sampleExample"></textarea></label>
              <button type="button" class="btn-light" (click)="preview()">Try it</button>
            </div>
            @if (previewText()) { <pre class="mt-2 max-h-60 overflow-auto rounded-lg bg-slate-100 p-3 text-xs dark:bg-slate-800">{{ previewText() }}</pre> }
          </details>
          <label class="mt-3 flex items-center gap-2"><input type="checkbox" name="active" [(ngModel)]="form.active" /> Active</label>
          <div class="mt-3 flex gap-2"><button class="btn">Save webhook</button>@if (form.id) { <button type="button" class="btn-light" (click)="reset()">Cancel</button> }</div>
        </form>
      }
      <section class="section overflow-x-auto">
        <h2>Recent messages</h2>
        <button class="btn-light mb-2" (click)="load()">Refresh</button>
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">When (UTC)</th><th class="p-2">Webhook</th><th class="p-2">Event</th><th class="p-2">Status</th><th class="p-2">Tries</th><th class="p-2">Answer</th></tr></thead>
          <tbody>
            @for (d of data()?.deliveries; track d.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 text-xs">{{ d.createdAt.slice(0, 19) }}</td><td class="p-2">{{ d.webhook }}</td><td class="p-2">{{ d.event }}</td>
                <td class="p-2"><span class="badge" [class]="d.status === 'SENT' ? 'badge-green' : d.status === 'FAILED' ? 'badge-red' : 'badge-amber'">{{ d.status }}</span></td><td class="p-2">{{ d.attempts }}</td><td class="p-2 text-xs">{{ d.error ?? d.responseCode }}</td></tr>
            } @empty { <tr><td colspan="6" class="p-3 text-slate-500">Nothing sent yet.</td></tr> }
          </tbody>
        </table>
        <p class="hint">A failed message is retried after 1, 5, 30 and 120 minutes. Unless you set a template, the body holds the event and the record's id, and your system reads the details through the API with a system key.</p>
      </section>
    </div>
  `,
})
export class Webhooks implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly data = signal<Data | null>(null);
  readonly secret = signal('');
  form = this.blank();
  all = true;
  chosen = new Set<string>();
  editingHasKey = false;
  readonly pathExample = '/api/trade/invoices/{recordId}';
  readonly templateExample = '{"event": "{{event}}", "invoice": "{{data.document.number}}", "total": "{{data.document.total|number}}"}';
  readonly sampleExample = '{"event": "sales_invoice.post", "recordId": "5", "data": {"document": {"number": "INV/1", "total": 115}}}';
  sample = '';
  readonly previewText = signal('');

  ngOnInit(): void {
    this.load();
  }

  can(action: string): boolean {
    return this.session.can('SET.WEBHOOK.' + action);
  }

  events(): [string, string][] {
    return Object.entries(this.data()?.events ?? {});
  }

  toggle(event: string): void {
    if (!this.chosen.delete(event)) this.chosen.add(event);
  }

  edit(h: Hook): void {
    this.form = { id: h.id, name: h.name, url: h.url, active: h.active, fetchPath: h.fetchPath ?? '', fetchKey: '', template: h.template ?? '' };
    this.editingHasKey = h.hasFetchKey;
    this.all = h.events === '*';
    this.chosen = new Set(this.all ? [] : h.events.split(','));
  }

  reset(): void {
    this.form = this.blank();
    this.editingHasKey = false;
    this.previewText.set('');
    this.all = true;
    this.chosen = new Set();
  }

  save(): Promise<void> {
    const { id, ...rest } = this.form;
    const body = { ...rest, events: this.all ? ['*'] : [...this.chosen], fetchPath: rest.fetchPath.trim() || null, fetchKey: rest.fetchKey.trim() || null, template: rest.template.trim() || null };
    return this.run(async () => {
      if (id) await firstValueFrom(this.http.put(`/api/webhooks/${id}`, body));
      else this.secret.set((await firstValueFrom(this.http.post<{ secret: string }>('/api/webhooks', body))).secret);
      this.reset();
      this.toast.success('Saved');
    });
  }

  async preview(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.post<unknown>('/api/webhooks/try', { template: this.form.template, sample: this.sample }));
      this.previewText.set(JSON.stringify(r, null, 2));
    } catch (e) {
      this.previewText.set('');
      this.toast.error(message(e));
    }
  }

  test(h: Hook): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/webhooks/${h.id}/test`, {}));
      this.toast.success('Test queued: it goes within a few seconds');
    });
  }

  remove(h: Hook): Promise<void> | void {
    if (confirm(`Delete ${h.name}?`)) return this.run(() => firstValueFrom(this.http.delete(`/api/webhooks/${h.id}`)));
  }

  async load(): Promise<void> {
    try {
      this.data.set(await firstValueFrom(this.http.get<Data>('/api/webhooks')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private blank() {
    return { id: 0, name: '', url: '', active: true, fetchPath: '', fetchKey: '', template: '' };
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
