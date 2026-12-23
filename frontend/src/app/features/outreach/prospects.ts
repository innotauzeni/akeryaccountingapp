import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { parseCsv } from '../../shared/csv';
import { FormHead } from '../../shared/form-page';
import { Toast } from '../../shared/toast';
import { readXlsx } from '../../shared/xlsx-read';

interface Row { name: string; category: string | null; city: string | null; address: string | null; phone: string | null; website: string | null; email: string | null }

/** The headings a Google Maps scrape, or a client's own sheet, usually has, matched without spaces or capitals. */
const HEADINGS: Record<keyof Row, string[]> = {
  name: ['name', 'businessname', 'company', 'companyname', 'organisation', 'organization'],
  category: ['categories', 'category', 'type', 'industry'],
  city: ['city', 'town', 'municipality'],
  address: ['fulladdress', 'address', 'street'],
  phone: ['phone', 'phonenumber', 'mobile', 'telephone', 'phones'],
  website: ['website', 'domain', 'url', 'site'],
  email: ['email', 'emails', 'emailaddress', 'emailaddresses'],
};
const STATUSES = ['NEW', 'CONTACTED', 'REPLIED', 'DEMO_BOOKED', 'DEMO_DONE', 'NOT_INTERESTED', 'UNSUBSCRIBED', 'BOUNCED'];

/** The people to sell to: sheets of businesses brought in from Excel or CSV, each kept once by e-mail address. */
@Component({
  imports: [FormHead, FormsModule],
  template: `
    <div class="mx-auto max-w-7xl space-y-4">
      <app-form-head icon="users" title="Prospects" subtitle="Businesses to sell Akery to, from Excel or CSV sheets" />

      <section class="section">
        <h2 class="mb-2">Bring in a sheet</h2>
        <p class="mb-3 text-sm text-slate-500">Use a sheet with a heading row: Name, Categories, City (or Municipality), Phone, Email and Website are picked up by their names. Where a business has several addresses, the likeliest (info@, sales@, contact@) is kept and the rest are remembered. Each address is kept once, and people who unsubscribed are left out.</p>
        <div class="flex flex-wrap items-end gap-3">
          <label><span class="label">Name this list</span><input class="input !w-72" name="listName" [(ngModel)]="listName" placeholder="Zimbabwe schools" maxlength="120" /></label>
          <label class="btn">Choose an Excel or CSV file<input type="file" accept=".xlsx,.csv" class="sr-only" aria-label="Prospect sheet" (change)="read($event)" /></label>
        </div>
        @if (preview(); as p) {
          <div class="mt-3 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <div><b>{{ p.rows.length }}</b> businesses in the sheet, <b>{{ p.withEmail }}</b> with an e-mail address. Columns found: {{ p.found.join(', ') }}.</div>
            @if (!p.found.includes('email')) { <div class="mt-1 text-red-600">No Email column was found, so nobody can be written to.</div> }
            <div class="mt-2 flex gap-2"><button class="btn" [disabled]="busy() || !listName.trim() || !p.withEmail" (click)="send()">Import them as “{{ listName || '…' }}”</button><button class="btn-light" (click)="preview.set(null)">Cancel</button></div>
          </div>
        }
        @if (result(); as r) {
          <p class="mt-3 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">Added <b>{{ r.added }}</b> prospects. {{ r.duplicates }} were already here, {{ r.withoutEmail }} had no usable address, {{ r.unsubscribed }} had asked not to be written to.</p>
        }
      </section>

      <section class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        @for (l of lists(); track l.id) {
          <button type="button" class="rounded-lg border p-3 text-left" [class]="listId === l.id ? 'border-blue-500 bg-blue-50 dark:bg-blue-950' : 'border-slate-200 dark:border-slate-700'" (click)="choose(l.id)">
            <div class="font-semibold">{{ l.name }}</div>
            <div class="text-sm text-slate-500">{{ l.prospects }} prospects · {{ l.fresh }} not yet written to</div>
            <div class="text-sm text-slate-500">{{ l.contacted }} written to · {{ l.interested }} interested · {{ l.unsubscribed }} unsubscribed</div>
          </button>
        }
      </section>

      <section class="section overflow-x-auto">
        <div class="mb-2 flex flex-wrap items-end gap-3">
          <label><span class="label">Search</span><input class="input !w-64" name="q" [(ngModel)]="q" (ngModelChange)="load()" placeholder="Name, address, city, type" /></label>
          <label><span class="label">Status</span><select class="input !w-48" name="status" [(ngModel)]="status" (ngModelChange)="load()"><option value="">All</option>@for (s of statuses; track s) { <option [value]="s">{{ s.replace('_', ' ').toLowerCase() }}</option> }</select></label>
          @if (listId) { <button class="btn-light" (click)="choose(0)">All lists</button> }
          <span class="ml-auto text-sm text-slate-500">{{ total() }} shown</span>
        </div>
        <table class="w-full text-left text-sm"><thead class="grid-head"><tr><th class="p-2">Business</th><th class="p-2">Type</th><th class="p-2">City</th><th class="p-2">E-mail</th><th class="p-2">Phone</th><th class="p-2">Status</th><th class="p-2">Note</th><th class="p-2"></th></tr></thead>
          <tbody>@for (p of rows(); track p.id) {
            <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2 font-medium">{{ p.name }}@if (p.website) { <div class="text-xs text-slate-500">{{ p.website }}</div> }</td><td class="p-2">{{ p.category }}</td><td class="p-2">{{ p.city }}</td>
              <td class="p-2">{{ p.email }}@if (p.otherEmails) { <div class="text-xs text-slate-400">also {{ p.otherEmails }}</div> }</td><td class="p-2">{{ p.phone }}</td>
              <td class="p-2"><select class="input !w-40 !py-1" [ngModel]="p.status" [name]="'s' + p.id" (ngModelChange)="setStatus(p, $event)" [disabled]="!can('PLT.PROSPECT.EDIT')">@for (s of statuses; track s) { <option [value]="s">{{ s.replace('_', ' ').toLowerCase() }}</option> }</select>
                @if (p.clicked) { <div class="text-xs text-emerald-700">opened the booking link</div> }</td>
              <td class="p-2"><input class="input !py-1" [name]="'n' + p.id" [(ngModel)]="p.note" (change)="saveNote(p)" maxlength="500" placeholder="Note" [disabled]="!can('PLT.PROSPECT.EDIT')" /></td>
              <td class="p-2">@if (can('PLT.PROSPECT.DELETE') && p.status !== 'UNSUBSCRIBED') { <button class="underline" (click)="remove(p)">Remove</button> }</td></tr>
            } @empty { <tr><td colspan="8" class="p-6 text-center text-slate-400">No prospects yet. Bring in a sheet above.</td></tr> }</tbody></table>
      </section>
    </div>
  `,
})
export class Prospects implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  readonly statuses = STATUSES;
  readonly lists = signal<any[]>([]);
  readonly rows = signal<any[]>([]);
  readonly total = signal(0);
  readonly busy = signal(false);
  readonly preview = signal<{ rows: Row[]; withEmail: number; found: string[] } | null>(null);
  readonly result = signal<any>(null);
  listName = '';
  listId = 0;
  q = '';
  status = '';

  ngOnInit(): void {
    void this.refresh();
  }

  can(p: string): boolean {
    return this.session.can(p);
  }

  async refresh(): Promise<void> {
    try {
      this.lists.set(await firstValueFrom(this.http.get<any[]>('/api/platform/outreach/lists')));
      await this.load();
    } catch (e) { this.toast.error(message(e)); }
  }

  choose(id: number): void {
    this.listId = id;
    void this.load();
  }

  async load(): Promise<void> {
    const params = new URLSearchParams({ size: '200', q: this.q });
    if (this.listId) params.set('listId', String(this.listId));
    if (this.status) params.set('status', this.status);
    const page = await firstValueFrom(this.http.get<{ items: any[]; total: number }>(`/api/platform/outreach/prospects?${params}`));
    this.rows.set(page.items);
    this.total.set(page.total);
  }

  async read(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const [head = [], ...body] = /\.xlsx$/i.test(file.name) ? await readXlsx(file) : parseCsv(await file.text());
      const keys = head.map(h => h.toLowerCase().replace(/[^a-z]/g, ''));
      const at = (field: keyof Row) => keys.findIndex(k => HEADINGS[field].includes(k));
      if (at('name') < 0) throw new Error('The first row must have a Name heading');
      const text = (cells: string[], field: keyof Row) => (at(field) < 0 ? null : cells[at(field)]?.trim() || null);
      const rows: Row[] = body.filter(c => c.some(x => x?.trim())).map(c => ({ name: text(c, 'name') ?? '', category: text(c, 'category'), city: text(c, 'city'), address: text(c, 'address'), phone: text(c, 'phone'), website: text(c, 'website'), email: text(c, 'email') }));
      if (!rows.length) throw new Error('The file has headings but no businesses');
      if (!this.listName.trim()) this.listName = file.name.replace(/\.(xlsx|csv)$/i, '').replace(/^scraper-africa-/i, '').replace(/[-_]+/g, ' ');
      this.result.set(null);
      this.preview.set({ rows, withEmail: rows.filter(r => r.email && r.email.includes('@')).length, found: (Object.keys(HEADINGS) as (keyof Row)[]).filter(f => at(f) >= 0) });
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async send(): Promise<void> {
    const p = this.preview();
    if (!p) return;
    this.busy.set(true);
    try {
      this.result.set(await firstValueFrom(this.http.post<any>('/api/platform/outreach/import', { listName: this.listName.trim(), rows: p.rows.map(r => ({ ...r, city: r.city?.slice(0, 120) ?? null, address: r.address?.slice(0, 300) ?? null })) })));
      this.preview.set(null);
      this.listName = '';
      await this.refresh();
    } catch (e) { this.toast.error(message(e)); } finally { this.busy.set(false); }
  }

  async setStatus(p: any, status: string): Promise<void> {
    try { await firstValueFrom(this.http.put(`/api/platform/outreach/prospects/${p.id}`, { status, note: p.note })); p.status = status; } catch (e) { this.toast.error(message(e)); }
  }

  async saveNote(p: any): Promise<void> {
    try { await firstValueFrom(this.http.put(`/api/platform/outreach/prospects/${p.id}`, { status: null, note: p.note })); } catch (e) { this.toast.error(message(e)); }
  }

  async remove(p: any): Promise<void> {
    if (!confirm(`Remove ${p.name}?`)) return;
    try { await firstValueFrom(this.http.delete(`/api/platform/outreach/prospects/${p.id}`)); await this.refresh(); } catch (e) { this.toast.error(message(e)); }
  }
}
