import { HttpClient } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';

interface Account { id: number; code: string; name: string; accountType: string; categoryId: number | null; description: string | null; parentId: number | null; postable: boolean; currencyCode: string | null; active: boolean; locked: boolean }
interface Category { id: number; accountType: string; name: string }
interface Chart { accounts: Account[]; categories: Category[]; baseCurrency: string }
interface Form { id?: number; code: string; name: string; accountType: string; categoryId: number | null; parentId: number | null; currencyCode: string | null; description: string; postable: boolean; active: boolean }

const TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'];
const BADGE: Record<string, string> = {
  ASSET: 'badge-green', LIABILITY: 'badge-amber', EQUITY: 'bg-violet-100! text-violet-700!', INCOME: 'bg-sky-100! text-sky-700!', EXPENSE: 'badge-red',
};

/** Splits CSV text, including quoted cells that contain commas or line breaks. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell.replace(/\r$/, '')]);
  return rows.filter(r => r.some(v => v.trim()));
}

const HEADINGS = ['code', 'name', 'type', 'parentCode', 'posting', 'subType', 'description'];

@Component({
  imports: [FormsModule, HasPermission, Icon, Pager],
  host: { '(document:keydown.escape)': 'form.set(null)', '(window:beforeprint)': 'printing.set(true)', '(window:afterprint)': 'printing.set(false)' },
  template: `
    <div class="page-head">
      <app-icon name="list" class="!h-8 !w-8 text-indigo-500" />
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Chart of accounts</h1>
        <p class="max-w-xl text-slate-500">Company-wide master accounts. These are the foundation for all branch operations.</p>
      </div>
      <div class="flex flex-wrap gap-2 print:hidden">
        @if (!accounts().length && !busy()) {
          <button *hasPermission="'FIN.ACCOUNT.CREATE'" class="btn-light" (click)="standard()">Load standard chart</button>
        }
        <label *hasPermission="'FIN.ACCOUNT.CREATE'" class="btn-light"><app-icon name="enter" /> Import
          <input type="file" accept=".csv,text/csv" class="sr-only" (change)="importFile($event)" aria-label="Import CSV file" /></label>
        <button *hasPermission="'FIN.ACCOUNT.CREATE'" class="btn" (click)="edit(null)"><app-icon name="plus" /> Create account</button>
      </div>
    </div>

    <div class="card mb-4 space-y-3 print:hidden">
      <div class="relative">
        <app-icon name="search" class="absolute top-3 left-3 text-slate-400" />
        <input class="input !py-2.5 !pl-10" placeholder="Search accounts by code, name or description…" aria-label="Search accounts" [ngModel]="query()" (ngModelChange)="query.set($event); page.set(0)" />
      </div>
      <div class="flex flex-wrap gap-2">
        <select class="input !w-56" aria-label="Account type" [ngModel]="type()" (ngModelChange)="type.set($event); page.set(0)">
          <option value="">All account types</option>
          @for (t of types; track t) { <option [value]="t">{{ title(t) }}</option> }
        </select>
        <select class="input !w-40" aria-label="Status" [ngModel]="status()" (ngModelChange)="status.set($event); page.set(0)">
          <option value="active">Active</option><option value="inactive">Inactive</option><option value="">All</option>
        </select>
        <button *hasPermission="'FIN.ACCOUNT.EXPORT'" class="btn-light" (click)="exportCsv()"><app-icon name="download" /> Export CSV</button>
        <button *hasPermission="'FIN.ACCOUNT.EXPORT'" class="btn-light" (click)="print()" title="Choose 'Save as PDF' in the print window"><app-icon name="print" /> Export PDF</button>
        <button *hasPermission="'FIN.ACCOUNT.CREATE'" class="btn-light ml-auto" (click)="template()">Import template</button>
      </div>
    </div>

    <p class="mb-2 text-slate-500">Showing {{ shown().length }} of {{ accounts().length }} accounts</p>
    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left">
        <thead class="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
          <tr><th class="px-5 py-4">Account code</th><th class="px-5 py-4">Account name</th><th class="px-5 py-4">Account type</th><th class="px-5 py-4">Currency</th><th class="px-5 py-4">Status</th><th class="px-5 py-4 text-center print:hidden">Actions</th></tr>
        </thead>
        <tbody>
          @for (a of visible(); track a.id) {
            <tr class="border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40">
              <td class="px-5 py-3 font-mono whitespace-nowrap"><app-icon [name]="a.postable ? 'cash' : 'folder'" class="mr-2 align-middle text-slate-400" />{{ a.code }}</td>
              <td class="px-5 py-3" [class.font-bold]="!a.postable">
                <span [style.padding-left.rem]="depth(a) * 1.25" [title]="a.description ?? ''">{{ a.name }}</span>
              </td>
              <td class="px-5 py-3"><span class="badge whitespace-nowrap uppercase" [class]="badge[a.accountType]">{{ category(a) }}</span></td>
              <td class="px-5 py-3 text-slate-500">{{ a.currencyCode ?? base() }}</td>
              <td class="px-5 py-3 whitespace-nowrap">
                <span class="badge uppercase" [class.badge-green]="a.active" [class.badge-red]="!a.active">{{ a.active ? 'Active' : 'Inactive' }}</span>
                @if (a.locked) { <span class="badge badge-amber ml-1 uppercase">Locked</span> }
              </td>
              <td class="px-5 py-2 text-center whitespace-nowrap print:hidden">
                @if (a.postable && session.can('RPT.LEDGER.VIEW')) {
                  <button class="action" title="View ledger" aria-label="View ledger" (click)="ledger(a)"><app-icon name="eye" /></button>
                }
                @if (session.can('FIN.ACCOUNT.EDIT')) {
                  <button class="action" title="Edit" aria-label="Edit" [disabled]="a.locked" (click)="edit(a)"><app-icon name="pencil" /></button>
                  <button class="action" [class.!text-amber-600]="a.locked" [title]="a.locked ? 'Unlock' : 'Lock'" [attr.aria-label]="a.locked ? 'Unlock' : 'Lock'" (click)="flag(a, 'lock', !a.locked)"><app-icon name="lock" /></button>
                  <button class="action" [title]="a.active ? 'Deactivate' : 'Activate'" [attr.aria-label]="a.active ? 'Deactivate' : 'Activate'" [disabled]="a.locked" (click)="flag(a, 'active', !a.active)"><app-icon [name]="a.active ? 'ban' : 'check'" /></button>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="px-5 py-14 text-center text-slate-400">{{ busy() ? 'Loading…' : accounts().length ? 'No accounts match' : 'No accounts yet. Load the standard chart, import a file or create one.' }}</td></tr>
          }
        </tbody>
      </table>
    </div>
    <app-pager class="mt-3 block" [total]="shown().length" [(page)]="page" [(size)]="size" />

    @if (form(); as f) {
      <div class="modal-backdrop">
        <form class="modal max-w-3xl" role="dialog" aria-modal="true" aria-label="Account" (ngSubmit)="save()">
          <div class="modal-head">
            <span class="modal-icon"><app-icon [name]="f.id ? 'pencil' : 'plus'" class="!h-6 !w-6" /></span>
            <h2 class="mr-auto text-xl font-bold">{{ f.id ? 'Edit account' : 'Create account' }}</h2>
            <button type="button" class="modal-close" aria-label="Close" (click)="form.set(null)"><app-icon name="x" class="!h-5 !w-5" /></button>
          </div>
          <div class="grid min-h-0 flex-1 gap-4 overflow-y-auto px-6 py-5 sm:grid-cols-2">
            @if (error()) { <div class="error col-span-full" role="alert">{{ error() }}</div> }
            <label><span class="label">Account code *</span><input class="input" name="code" [(ngModel)]="f.code" required maxlength="20" /></label>
            <label><span class="label">Account name *</span><input class="input" name="name" [(ngModel)]="f.name" required maxlength="150" /></label>
            <label><span class="label">Account type *</span>
              <select class="input" name="accountType" [(ngModel)]="f.accountType" (ngModelChange)="f.categoryId = null; f.parentId = null">
                @for (t of types; track t) { <option [value]="t">{{ title(t) }}</option> }
              </select></label>
            <label><span class="label">Sub-type</span>
              <select class="input" name="categoryId" [(ngModel)]="f.categoryId">
                <option [ngValue]="null">—</option>
                @for (c of categoriesOf(f.accountType); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
              </select></label>
            <label><span class="label">Under heading</span>
              <select class="input" name="parentId" [(ngModel)]="f.parentId">
                <option [ngValue]="null">None</option>
                @for (p of headings(f); track p.id) { <option [ngValue]="p.id">{{ p.code }} {{ p.name }}</option> }
              </select></label>
            <label><span class="label">Restrict to currency</span>
              <select class="input" name="currencyCode" [(ngModel)]="f.currencyCode">
                <option [ngValue]="null">Any currency</option>
                @for (c of currencies(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
              </select></label>
            <label class="col-span-full"><span class="label">Description</span><textarea class="input" rows="2" name="description" [(ngModel)]="f.description" maxlength="250"></textarea></label>
            <label class="flex items-center gap-2"><input type="checkbox" name="postable" [(ngModel)]="f.postable" /> Posting account (not a heading)</label>
            <label class="flex items-center gap-2"><input type="checkbox" name="active" [(ngModel)]="f.active" /> Active</label>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="form.set(null)">Cancel</button>
            <button class="btn min-w-28">Save</button>
          </div>
        </form>
      </div>
    }
  `,
})
export class ChartOfAccounts implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(Session);
  readonly types = TYPES;
  readonly badge = BADGE;

  readonly accounts = signal<Account[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly currencies = signal<{ id: string; name: string }[]>([]);
  readonly base = signal('');
  readonly query = signal('');
  readonly type = signal('');
  readonly status = signal('active');
  readonly form = signal<Form | null>(null);
  readonly error = signal('');
  readonly busy = signal(true);
  readonly page = signal(0);
  readonly size = signal(inject(Session).pageSize);
  /** A printed or saved PDF holds every matching account, not just the page on screen. */
  readonly printing = signal(false);
  private readonly byId = computed(() => new Map(this.accounts().map(a => [a.id, a])));
  readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.accounts().filter(a =>
      (!this.type() || a.accountType === this.type())
      && (!this.status() || a.active === (this.status() === 'active'))
      && (!q || `${a.code} ${a.name} ${a.description ?? ''}`.toLowerCase().includes(q)));
  });

  readonly visible = computed(() => {
    if (this.printing()) return this.shown();
    // The last page can disappear when an account is deactivated.
    const start = Math.min(this.page(), Math.max(0, Math.ceil(this.shown().length / this.size()) - 1)) * this.size();
    return this.shown().slice(start, start + this.size());
  });

  ngOnInit(): void {
    this.load();
    this.run(async () => this.currencies.set((await firstValueFrom(this.http.get<{ currencies: { id: string; name: string }[] }>('/api/ledger/options'))).currencies));
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(p => { this.query.set(p.get('q') ?? ''); this.page.set(0); });
  }

  async load(): Promise<void> {
    await this.run(async () => {
      const chart = await firstValueFrom(this.http.get<Chart>('/api/accounts/all'));
      this.accounts.set(chart.accounts);
      this.categories.set(chart.categories);
      this.base.set(chart.baseCurrency);
    });
    this.busy.set(false);
  }

  title(type: string): string {
    return type.charAt(0) + type.slice(1).toLowerCase();
  }

  category(a: Account): string {
    return this.categories().find(c => c.id === a.categoryId)?.name ?? this.title(a.accountType);
  }

  categoriesOf(type: string): Category[] {
    return this.categories().filter(c => c.accountType === type);
  }

  headings(f: Form): Account[] {
    return this.accounts().filter(a => !a.postable && a.accountType === f.accountType && a.id !== f.id);
  }

  depth(a: Account): number {
    let depth = 0;
    for (let p = a.parentId; p && depth < 8; p = this.byId().get(p)?.parentId ?? null) depth++;
    return depth;
  }

  edit(a: Account | null): void {
    this.error.set('');
    this.form.set(a
      ? { id: a.id, code: a.code, name: a.name, accountType: a.accountType, categoryId: a.categoryId, parentId: a.parentId, currencyCode: a.currencyCode, description: a.description ?? '', postable: a.postable, active: a.active }
      : { code: '', name: '', accountType: this.type() || 'ASSET', categoryId: null, parentId: null, currencyCode: null, description: '', postable: true, active: true });
  }

  async save(): Promise<void> {
    const { id, ...body } = this.form()!;
    try {
      await firstValueFrom(id ? this.http.put(`/api/accounts/${id}`, body) : this.http.post('/api/accounts', body));
      this.form.set(null);
      this.toast.success('Saved');
      await this.load();
    } catch (e) {
      this.error.set(message(e));
    }
  }

  async flag(a: Account, what: 'lock' | 'active', value: boolean): Promise<void> {
    if (what === 'active' && !confirm(`${value ? 'Activate' : 'Deactivate'} ${a.code} ${a.name}?`)) return;
    await this.run(async () => {
      await firstValueFrom(this.http.put(`/api/accounts/${a.id}/${what}`, { value }));
      await this.load();
    });
  }

  ledger(a: Account): void {
    this.router.navigate(['/reports/ledger'], { queryParams: { account: a.id } });
  }

  async standard(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post('/api/accounts/standard', {}));
      await this.load();
    });
  }

  async importFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.run(async () => {
      const [head, ...rows] = parseCsv((await file.text()).replace(/^﻿/, ''));
      const at = (name: string) => head.findIndex(h => h.trim().toLowerCase() === name.toLowerCase());
      if (at('code') < 0 || at('name') < 0 || at('type') < 0) throw new Error('The first row needs the headings code, name and type');
      const value = (r: string[], name: string) => r[at(name)]?.trim() || null;
      const result = await firstValueFrom(this.http.post<{ created: number }>('/api/accounts/import', rows.map(r => ({
        code: value(r, 'code'), name: value(r, 'name'), accountType: value(r, 'type'), parentCode: value(r, 'parentCode'),
        postable: value(r, 'posting') ? !/^(no|false|0)$/i.test(value(r, 'posting')!) : null,
        category: value(r, 'subType'), description: value(r, 'description'),
      }))));
      this.toast.success(`${result.created} accounts imported`);
      await this.load();
    });
  }

  template(): void {
    this.download('accounts-import.csv', [HEADINGS, ['7000', 'Marketing', 'EXPENSE', '', 'no', 'Operating expenses', 'Heading'], ['7100', 'Advertising', 'EXPENSE', '7000', 'yes', 'Operating expenses', '']]);
  }

  exportCsv(): void {
    this.download('chart-of-accounts.csv', [HEADINGS, ...this.shown().map(a => [
      a.code, a.name, a.accountType, a.parentId ? (this.byId().get(a.parentId)?.code ?? '') : '', a.postable ? 'yes' : 'no',
      this.categories().find(c => c.id === a.categoryId)?.name ?? '', a.description ?? '',
    ])]);
  }

  print(): void {
    this.printing.set(true);
    setTimeout(() => window.print());
  }

  private download(name: string, rows: string[][]): void {
    // A leading apostrophe stops spreadsheets running cell text as a formula.
    const cell = (v: string) => `"${v.replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
