import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { CustomerImport } from '../party/customer-import';
import { ProductImport } from '../product/product-import';
import { Details, DetailsPopup } from '../../shared/details';
import { Field, Resource } from './resources';

type Row = Record<string, any>;
type Choice = { id: any; name: string };

@Component({
  imports: [FormsModule, DatePipe, HasPermission, Icon, DetailsPopup, CustomerImport, ProductImport],
  host: { '(document:keydown.escape)': 'editing.set(null); passwordFor.set(null)' },
  template: `
    <div class="page-head">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">{{ resource.title }}</h1>
        <p class="text-slate-500">{{ resource.subtitle }}</p>
      </div>
      <button *hasPermission="resource.code + '.EXPORT'" class="btn-light" (click)="exportCsv()"><app-icon name="download" /> Export</button>
      @if (resource.importCustomers) { <app-customer-import [kind]="resource.key" (done)="load(0)" /> }
      @for (b of resource.bulk ?? []; track b.url) {
        <button *hasPermission="resource.code + '.' + b.permission" class="btn-light" (click)="bulk(b)">{{ b.label }}</button>
      }
      @if (resource.importProducts) { <app-product-import (done)="load(0)" /> }
      @if (resource.action; as extra) {
        <button *hasPermission="resource.code + '.CREATE'" class="btn-light" (click)="toolbar(extra.url)">{{ extra.label }}</button>
      }
      @if (resource.create) {
        <button *hasPermission="resource.code + '.CREATE'" class="btn" (click)="edit(null)"><app-icon name="plus" /> Add</button>
      }
    </div>

    <div class="card !p-0">
      <div class="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
        <div class="relative min-w-60 flex-1">
          <app-icon name="search" class="absolute top-2.5 left-3 text-slate-400" />
          <input class="input !pl-9" [placeholder]="resource.search ?? 'Search'" [ngModel]="query" (ngModelChange)="search($event)" aria-label="Search records" />
        </div>
        @for (f of resource.filters; track f.key) {
          <select class="input !w-auto" [attr.aria-label]="f.label" [(ngModel)]="filters[f.key]" (ngModelChange)="load(0)">
            <option value="">{{ f.label }}: all</option>
            @for (o of choices(f); track o.id) { <option [value]="o.id">{{ o.name }}</option> }
          </select>
        }
        @if (resource.dateRange) {
          <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (ngModelChange)="load(0)" /></label>
          <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (ngModelChange)="load(0)" /></label>
        }
        @if (filtering()) { <button class="btn-light" (click)="clear()"><app-icon name="x" /> Clear</button> }
        <div class="relative">
          <button class="btn-light" (click)="chooser.set(!chooser())"><app-icon name="columns" /> Columns</button>
          @if (chooser()) {
            <div class="fixed inset-0 z-10" (click)="chooser.set(false)"></div>
            <div class="card absolute right-0 z-20 mt-1 max-h-72 w-52 overflow-y-auto !p-2 shadow-lg">
              @for (c of resource.columns; track c.key) {
                <label class="menu-item"><input type="checkbox" [checked]="visible(c)" (change)="toggleColumn(c)" /> {{ c.label }}</label>
              }
            </div>
          }
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase">
            <tr>
              @for (c of shown(); track c.key) {
                <th class="px-4 py-3 font-semibold whitespace-nowrap">
                  @if (c.sortable) {
                    <button class="cursor-pointer font-semibold uppercase hover:underline" (click)="sortBy(c.key)">
                      {{ c.label }} {{ sort.startsWith(c.key + ',') ? (sort.endsWith('asc') ? '↑' : '↓') : '↕' }}
                    </button>
                  } @else { {{ c.label }} }
                </th>
              }
              <th class="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row['id']) {
              <tr class="border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40">
                @for (c of shown(); track c.key) {
                  <td class="max-w-72 truncate px-4 py-2.5" [title]="row[c.key] ?? ''">
                    @switch (c.type) {
                      @case ('checkbox') { @if (row[c.key]) { <app-icon name="check" class="text-emerald-600" /> } }
                      @case ('date') { {{ row[c.key] | date: 'dd MMM yyyy, HH:mm' }} }
                      @case ('status') { <span class="badge" [class]="badge(row[c.key])">{{ label(row[c.key]) }}</span> }
                      @default { {{ row[c.key] }} }
                    }
                  </td>
                }
                <td class="px-4 py-1.5 text-right whitespace-nowrap">
                  <button class="btn-icon" title="View details" aria-label="View details" (click)="view(row)"><app-icon name="eye" /></button>
                  @if (resource.edit) {
                    <button *hasPermission="resource.code + '.EDIT'" class="btn-icon" title="Edit" aria-label="Edit" (click)="edit(row)"><app-icon name="pencil" /></button>
                  }
                  @if (resource.resolve && row['status'] !== 'RESOLVED') {
                    <button *hasPermission="resource.code + '.EDIT'" class="btn-icon !text-emerald-600" title="Mark resolved" aria-label="Mark resolved" (click)="resolve(row)"><app-icon name="check" /></button>
                  }
                  @if (resource.resetPassword) {
                    <button *hasPermission="resource.code + '.RESET_PASSWORD'" class="btn-icon" title="Reset password" aria-label="Reset password" (click)="openReset(row)"><app-icon name="key" /></button>
                  }
                  @if (resource.resetTwoStep) {
                    <button *hasPermission="resource.code + '.RESET_PASSWORD'" class="btn-icon" title="Remove two-step sign-in (lost phone)" aria-label="Reset two-step sign-in" (click)="resetTwoStep(row)"><app-icon name="shield" /></button>
                  }
                  @if (resource.signInAs && !row['systemOwner']) {
                    <button *hasPermission="resource.code + '.IMPERSONATE'" class="btn-icon" title="Sign in as this user" aria-label="Sign in as" (click)="signInAs(row)"><app-icon name="enter" /></button>
                  }
                  @if (resource.openTenant) {
                    <button class="btn-icon" title="Open organisation" aria-label="Open organisation" (click)="session.openTenant(row['id'])"><app-icon name="enter" /></button>
                  }
                  @if (resource.toggleActive && !row['platform']) {
                    <button *hasPermission="resource.code + '.EDIT'" class="btn-icon" [title]="row['active'] ? 'Deactivate' : 'Activate'" [attr.aria-label]="row['active'] ? 'Deactivate' : 'Activate'" (click)="toggleActive(row)"><app-icon name="power" /></button>
                  }
                  @if (resource.rowTest) {
                    <button *hasPermission="resource.code + '.EDIT'" class="btn-icon" title="Test connection" aria-label="Test connection" (click)="test(row)"><app-icon name="qr" /></button>
                  }
                  @if (resource.remove) {
                    <button *hasPermission="resource.code + '.DELETE'" class="btn-icon !text-red-600" [title]="resource.remove" [attr.aria-label]="resource.remove" (click)="remove(row)"><app-icon name="trash" /></button>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td class="px-4 py-14 text-center" [attr.colspan]="shown().length + 1">
                <app-icon name="folder" class="!h-10 !w-10 text-indigo-300" />
                <div class="mt-2 text-base font-semibold">{{ busy() ? 'Loading…' : 'No records found' }}</div>
                @if (!busy() && resource.create && session.can(resource.code + '.CREATE') && !filtering()) {
                  <button class="btn mt-4" (click)="edit(null)"><app-icon name="plus" /> Add the first one</button>
                }
              </td></tr>
            }
          </tbody>
        </table>
      </div>

      <div class="flex flex-wrap items-center gap-3 border-t border-slate-200 p-3 text-slate-500 dark:border-slate-800">
        <span class="mr-auto">{{ total() ? page() * size + 1 : 0 }}–{{ page() * size + rows().length }} of {{ total() }}</span>
        <select class="input !w-auto" aria-label="Rows per page" [(ngModel)]="size" (ngModelChange)="load(0)">
          @for (n of sizes; track n) { <option [ngValue]="n">{{ n }} per page</option> }
        </select>
        <button class="btn-light" [disabled]="page() === 0" (click)="load(page() - 1)">Previous</button>
        <button class="btn-light" [disabled]="(page() + 1) * size >= total()" (click)="load(page() + 1)">Next</button>
      </div>
    </div>

    @if (editing(); as row) {
      <!-- A click outside does not close the form, so typing is never lost by accident. -->
      <div class="modal-backdrop">
        <form class="modal" [class.max-w-3xl]="formFields(row).length > 4" [class.max-w-lg]="formFields(row).length <= 4"
          role="dialog" aria-modal="true" aria-labelledby="form-title" (ngSubmit)="save()">
          <div class="modal-head">
            <span class="modal-icon"><app-icon [name]="row['id'] ? 'pencil' : 'plus'" class="!h-6 !w-6" /></span>
            <div class="mr-auto">
              <h2 id="form-title" class="text-xl font-bold">{{ row['id'] ? 'Edit' : 'Add' }} · {{ resource.title }}</h2>
              <p class="text-xs text-white/70">Fields marked * are required</p>
            </div>
            <button type="button" class="modal-close" aria-label="Close" (click)="editing.set(null)"><app-icon name="x" class="!h-5 !w-5" /></button>
          </div>
          <div class="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-6 py-5" [class.sm:grid-cols-2]="formFields(row).length > 4">
            @if (error()) { <div class="error col-span-full" role="alert">{{ error() }}</div> }
            @for (f of formFields(row); track f.key) {
              @if (f.type === 'checkbox') {
                <label class="flex cursor-pointer items-center gap-3 self-end rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700">
                  <input type="checkbox" class="h-4 w-4 accent-[var(--primary)]" [name]="f.key" [attr.name]="f.key" [(ngModel)]="row[f.key]" /> {{ f.label }}</label>
              } @else {
                <label class="block">
                  <span class="label">{{ f.label }}{{ f.required ? ' *' : '' }}</span>
                  @if (f.type === 'suggest') {
                    <input class="input" [name]="f.key" [attr.name]="f.key" [(ngModel)]="row[f.key]" [attr.list]="'list-' + f.key" />
                    <datalist [id]="'list-' + f.key">@for (o of choices(f); track o.id) { <option [value]="o.id">{{ o.name }}</option> }</datalist>
                  } @else if (f.type === 'select') {
                    <select class="input" [name]="f.key" [attr.name]="f.key" [(ngModel)]="row[f.key]" [required]="!!f.required">
                      @if (!f.required) { <option [ngValue]="null">—</option> }
                      @for (o of choices(f); track o.id) { <option [ngValue]="o.id">{{ o.name }}</option> }
                    </select>
                  } @else {
                    <input class="input" [type]="f.type ?? 'text'" [name]="f.key" [attr.name]="f.key" [(ngModel)]="row[f.key]" [required]="!!f.required" autocomplete="new-password" />
                  }
                </label>
              }
            }
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="editing.set(null)">Cancel</button>
            <button class="btn min-w-28" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
          </div>
        </form>
      </div>
    }

    @if (viewing(); as data) { <app-details [data]="data" (closed)="viewing.set(null)" /> }

    @if (passwordFor(); as row) {
      <div class="modal-backdrop" (click)="passwordFor.set(null)">
        <form class="modal max-w-md" role="dialog" aria-modal="true" aria-label="Reset password" (click)="$event.stopPropagation()" (ngSubmit)="resetPassword()">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="key" class="!h-6 !w-6" /></span>
            <div class="mr-auto min-w-0"><h2 class="text-xl font-bold">Reset password</h2><p class="truncate text-xs text-white/70">{{ row['email'] }}</p></div>
            <button type="button" class="modal-close" aria-label="Close" (click)="passwordFor.set(null)"><app-icon name="x" class="!h-5 !w-5" /></button>
          </div>
          <div class="space-y-3 px-6 py-5">
            <p class="text-slate-500">They will be signed out everywhere.</p>
            <input class="input" type="password" name="newPassword" [(ngModel)]="newPassword" minlength="10" required placeholder="New password (10+ characters)" autocomplete="new-password" />
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="passwordFor.set(null)">Cancel</button>
            <button class="btn">Set password</button>
          </div>
        </form>
      </div>
    }
  `,
})
export class ResourcePage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(Session);
  readonly resource: Resource = this.route.snapshot.data['resource'];

  readonly sizes = [10, 20, 50, 100];
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly editing = signal<Row | null>(null);
  readonly passwordFor = signal<Row | null>(null);
  readonly options = signal<Record<string, Choice[]>>({});
  readonly error = signal('');
  readonly busy = signal(false);
  readonly chooser = signal(false);
  private readonly columnChoice = signal<Record<string, boolean>>(
    JSON.parse(localStorage.getItem(`columns.${this.resource.key}`) ?? '{}'));

  query = '';
  filters: Record<string, string> = Object.fromEntries((this.resource.filters ?? []).map(f => [f.key, '']));
  from = '';
  to = '';
  sort = this.resource.defaultSort ?? '';
  size = inject(Session).pageSize;
  newPassword = '';
  private timer?: ReturnType<typeof setTimeout>;
  private requested = 0;

  ngOnInit(): void {
    if (this.resource.optionsUrl && this.resource.filters) this.loadOptions();
    // Global search opens this screen with ?q=…
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(p => {
      this.query = p.get('q') ?? '';
      this.load(0);
    });
    this.destroy.onDestroy(() => clearTimeout(this.timer));
  }

  visible(c: Field): boolean {
    return this.columnChoice()[c.key] ?? !c.hidden;
  }

  shown(): Field[] {
    return this.resource.columns.filter(c => this.visible(c));
  }

  toggleColumn(c: Field): void {
    const next = { ...this.columnChoice(), [c.key]: !this.visible(c) };
    this.columnChoice.set(next);
    localStorage.setItem(`columns.${this.resource.key}`, JSON.stringify(next));
  }

  search(value: string): void {
    this.query = value;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(0), 300);
  }

  sortBy(key: string): void {
    this.sort = this.sort === `${key},asc` ? `${key},desc` : `${key},asc`;
    this.load(0);
  }

  filtering(): boolean {
    return !!(this.query || this.from || this.to || Object.values(this.filters).some(Boolean));
  }

  clear(): void {
    this.query = this.from = this.to = '';
    for (const key of Object.keys(this.filters)) this.filters[key] = '';
    this.load(0);
  }

  private fetch(page: number, size: number) {
    const params: Record<string, string | number> = { page, size, q: this.query, sort: this.sort, from: this.from, to: this.to };
    for (const [key, value] of Object.entries(this.filters)) params[`f_${key}`] = value;
    return firstValueFrom(this.http.get<{ items: Row[]; total: number }>(this.resource.url, { params }));
  }

  async load(page: number): Promise<void> {
    const request = ++this.requested;
    this.busy.set(true);
    try {
      const result = await this.fetch(page, this.size);
      if (request !== this.requested) return; // a newer search is already on its way
      this.rows.set(result.items);
      this.total.set(result.total);
      this.page.set(page);
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      if (request === this.requested) this.busy.set(false);
    }
  }

  choices(field: Field): Choice[] {
    return typeof field.options === 'string'
      ? (this.options()[field.options] ?? [])
      : (field.options ?? []).map(o => ({ id: o, name: o === 'true' ? 'Yes' : o === 'false' ? 'No' : o }));
  }

  formFields(row: Row): Field[] {
    return (this.resource.fields ?? []).filter(f => !f.createOnly || !row['id']);
  }

  private async loadOptions(): Promise<void> {
    await this.run(async () => this.options.set(await firstValueFrom(this.http.get<any>(this.resource.optionsUrl!))));
  }

  async edit(row: Row | null): Promise<void> {
    if (this.resource.formRoute) {
      await this.router.navigateByUrl(row ? `${this.resource.formRoute}/${row['id']}${this.resource.formSuffix ?? ''}` : `${this.resource.formRoute}/new`);
      return;
    }
    this.error.set('');
    if (this.resource.optionsUrl) await this.loadOptions();
    const form: Row = { id: row?.['id'] };
    for (const f of this.resource.fields ?? []) form[f.key] = row?.[f.key] ?? f.default ?? null;
    this.editing.set(form);
  }

  async save(): Promise<void> {
    const { id, ...body } = this.editing()!;
    this.busy.set(true);
    this.error.set('');
    try {
      await firstValueFrom(id ? this.http.put(`${this.resource.url}/${id}`, body) : this.http.post(this.resource.url, body));
      this.editing.set(null);
      this.toast.success('Saved');
      await this.session.load(); // menus, companies, branches or my own access may have changed
      await this.load(this.page());
    } catch (e) {
      this.error.set(message(e));
      this.busy.set(false);
    }
  }

  async remove(row: Row): Promise<void> {
    if (!confirm(`${this.resource.remove}?`)) return;
    await this.run(async () => {
      await firstValueFrom(this.http.delete(`${this.resource.url}/${row['id']}`));
      this.toast.success('Done');
      await this.session.load();
      await this.load(this.page());
    });
  }

  async resolve(row: Row): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post(`${this.resource.url}/${row['id']}/resolve`, {}));
      this.toast.success('Marked as resolved');
      await this.load(this.page());
    });
  }

  async bulk(action: { label: string; url: string; ask: string }): Promise<void> {
    if (!confirm(action.ask)) return;
    await this.run(async () => {
      const r = await firstValueFrom(this.http.post<Record<string, number>>(action.url, {}));
      this.toast.success(`${Object.values(r)[0] ?? 0} errors updated`);
      await this.load(0);
    });
  }

  async toggleActive(row: Row): Promise<void> {
    if (!confirm(`${row['active'] ? 'Deactivate' : 'Activate'} ${row['name'] ?? row['email']}?`)) return;
    await this.run(async () => {
      await firstValueFrom(this.http.put(`${this.resource.url}/${row['id']}`, { active: !row['active'] }));
      await this.load(this.page());
    });
  }

  async toolbar(url: string): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post(url, {}));
      this.toast.success('Done');
      await this.load(0);
    });
  }

  async test(row: Row): Promise<void> {
    await this.run(async () => {
      const result = await firstValueFrom(this.http.post<{ message: string }>(`${this.resource.url}/${row['id']}/test`, {}));
      this.toast.success(result.message);
    });
  }

  readonly viewing = signal<Details | null>(null);

  view(row: Row): void {
    if (this.resource.detailUrl) {
      this.run(async () => this.viewing.set(await firstValueFrom(this.http.get<Details>(`${this.resource.detailUrl}/${row['id']}`))));
      return;
    }
    if (this.resource.viewRoute) {
      this.router.navigateByUrl(`${this.resource.viewRoute}/${row['id']}`);
      return;
    }
    const text = (c: Field) => c.type === 'status' ? this.label(row[c.key]) : c.type === 'checkbox' ? (row[c.key] ? 'Yes' : 'No')
      : c.type === 'date' && row[c.key] ? new Date(row[c.key]).toLocaleString() : String(row[c.key] ?? '');
    const heading = String(row['name'] ?? row['fullName'] ?? row['number'] ?? row['code'] ?? row['email'] ?? row['user'] ?? this.resource.title);
    this.viewing.set({ title: heading, subtitle: this.resource.title, fields: this.resource.columns.map(c => [c.label, text(c)]) });
  }

  openReset(row: Row): void {
    this.newPassword = '';
    this.passwordFor.set(row);
  }

  async resetPassword(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post(`${this.resource.url}/${this.passwordFor()!['id']}/password`, { password: this.newPassword }));
      this.passwordFor.set(null);
      this.toast.success('Password changed');
    });
  }

  async resetTwoStep(row: Row): Promise<void> {
    if (!confirm(`Remove two-step sign-in for ${row['email']}? They sign in with the password and can set it up again.`)) return;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`${this.resource.url}/${row['id']}/two-step/reset`, {}));
      this.toast.success('Two-step sign-in removed');
    });
  }

  async signInAs(row: Row): Promise<void> {
    if (!confirm(`Sign in as ${row['email']}? This is recorded in the audit trail.`)) return;
    await this.run(() => this.session.signInAs(row['id']));
  }

  /** Exports what the search and filters match, visible columns only. */
  async exportCsv(): Promise<void> {
    await this.run(async () => {
      const all: Row[] = [];
      for (let page = 0; page < 25; page++) {
        const result = await this.fetch(page, 200);
        all.push(...result.items);
        if (all.length >= result.total) break;
      }
      const columns = this.shown();
      // A leading apostrophe stops spreadsheets running cell text as a formula.
      const cell = (v: unknown) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
      const csv = [columns.map(c => cell(c.label)), ...all.map(r => columns.map(c => cell(r[c.key])))].map(r => r.join(',')).join('\r\n');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
      link.download = `${this.resource.key}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    });
  }

  label(value: unknown): string {
    const [yes, no] = this.resource.statusLabels ?? ['Active', 'Inactive'];
    return value === true ? yes : value === false ? no : String(value ?? '');
  }

  badge(value: unknown): string {
    return value === true || value === 'RESOLVED' ? 'badge-green' : value === 'INVESTIGATING' ? 'badge-amber' : 'badge-red';
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
