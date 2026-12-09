import { DecimalPipe } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { downloadExcel, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Screen } from './base';
import { FieldDefinition, FieldInputs } from './field-inputs';

interface Product { id: number; name: string; inStock: number }
interface Log {
  id: number; number: string; date: string; shift: string | null; workCentre: string | null; product: string; quantity: number; hoursRun: number; downtimeHours: number;
  conversionRate: number; inputCost: number; value: number; unitCost: number; notes: string | null; status: string;
}
interface Summary {
  entries: number; quantity: number; hoursRun: number; downtime: number; utilisation: number | null; quantityPerHour: number | null;
  absorbed: number; absorbedPerUnit: number | null; actualCost: number; actualPerUnit: number | null; variance: number;
}
interface Listing { logs: Log[]; inputs: Record<number, { product: string; quantity: number; cost: number }[]>; fields: FieldDefinition[]; values: Record<number, Record<number, string>> }

/** What each shift or day produced, for work that does not go order by order. */
@Component({
  imports: [FormsModule, DecimalPipe, Icon, FieldInputs],
  template: `
    <div class="page-head">
      <div class="mr-auto"><h1 class="text-2xl font-bold">Production log</h1>
        <p class="text-slate-500">Record what each shift or day produced. Output goes into stock at what its inputs cost plus a rate for every unit</p></div>
      @if (can('MFG.LOG.EXPORT')) { <button class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button> }
      @if (can('MFG.LOG.CREATE') && session.me()?.branchId) { <button class="btn" (click)="open.set(!open())"><app-icon name="plus" /> New entry</button> }
    </div>
    @if (!session.me()?.branchId) { <p class="card mb-4 py-6 text-center text-slate-500">Choose a branch at the top right to record production.</p> }

    @if (open()) {
      <form class="card mb-4 space-y-3 !border-[var(--primary)]" (ngSubmit)="save()">
        <div class="flex flex-wrap gap-2">
          <label><span class="label">Date</span><input type="date" class="input !w-auto" name="date" [(ngModel)]="entry.date" required /></label>
          <label><span class="label">Shift</span><input class="input !w-32" name="shift" [(ngModel)]="entry.shift" maxlength="30" placeholder="Day" /></label>
          @if (centres().length) { <label><span class="label">Work centre</span><select class="input" name="centre" [(ngModel)]="entry.workCentreId"><option [ngValue]="null">None</option>@for (c of centres(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label> }
          <label class="min-w-52 flex-1"><span class="label">Produced</span><select class="input" name="product" [(ngModel)]="entry.productId" required>@for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
          <label><span class="label">Quantity</span><input type="number" step="any" min="0" class="input !w-32" name="qty" [(ngModel)]="entry.quantity" required /></label>
          <label><span class="label">Rate per unit</span><input type="number" step="any" min="0" class="input !w-32" name="rate" [(ngModel)]="entry.conversionRate" title="Labour and running costs put into each unit, over and above the cost of the inputs" /></label>
          <label><span class="label">Hours run</span><input type="number" step="any" min="0" max="24" class="input !w-28" name="run" [(ngModel)]="entry.hoursRun" /></label>
          <label><span class="label">Hours lost</span><input type="number" step="any" min="0" max="24" class="input !w-28" name="down" [(ngModel)]="entry.downtimeHours" /></label>
        </div>
        @for (i of entry.inputs; track $index; let k = $index) {
          <div class="flex gap-2">
            <select class="input flex-1" [name]="'in' + k" [attr.name]="'in' + k" [(ngModel)]="i.productId" required aria-label="Material used">@for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }} ({{ p.inStock | number }} in stock)</option> }</select>
            <input type="number" step="any" min="0" class="input !w-36" [name]="'iq' + k" [attr.name]="'iq' + k" [(ngModel)]="i.quantity" required aria-label="Quantity used" />
            <button type="button" class="btn-icon !text-red-600" aria-label="Remove material" (click)="entry.inputs.splice(k, 1)">×</button>
          </div>
        }
        <div class="flex flex-wrap items-end gap-2">
          <app-field-inputs entity="LOG" [(values)]="entry.fields" />
          <label class="min-w-48 flex-1"><span class="label">Notes</span><input class="input" name="notes" [(ngModel)]="entry.notes" maxlength="250" /></label>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn-light" (click)="entry.inputs.push({ productId: null, quantity: null })">+ Material used</button>
          <span class="mr-auto text-slate-500">Put into stock: {{ preview() | number: '1.2-2' }} (rate only; materials are added at their cost)</span>
          <button type="button" class="btn-light" (click)="open.set(false)">Cancel</button><button class="btn" [disabled]="busy() || !entry.productId || !entry.quantity">Save entry</button>
        </div>
      </form>
    }

    <div class="mb-3 flex flex-wrap items-end gap-2">
      <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label>
      <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
      <label><span class="label">Product</span><select class="input" [(ngModel)]="productFilter" (ngModelChange)="load()"><option [ngValue]="null">All</option>@for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
    </div>

    <div class="card mb-4 space-y-2">
      <h2 class="font-bold">Cost against the rate</h2>
      <p class="text-sm text-slate-500">Choose the expense accounts that belong to this work (fuel, labour, explosives…). Do not choose the account the rate is credited to.</p>
      <div class="flex flex-wrap items-start gap-3">
        <select multiple size="5" class="input min-w-72 flex-1" aria-label="Expense accounts of this work" [(ngModel)]="accountIds" (ngModelChange)="load()">@for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select>
        @if (summary(); as s) {
          <div class="grid flex-1 grid-cols-2 gap-x-6 gap-y-1 tabular-nums sm:grid-cols-3">
            <p><span class="text-slate-500">Produced </span>{{ s.quantity | number }}</p>
            <p><span class="text-slate-500">Hours run </span>{{ s.hoursRun | number }}</p>
            <p><span class="text-slate-500">Hours lost </span>{{ s.downtime | number }}</p>
            <p><span class="text-slate-500">Time running </span>{{ s.utilisation === null ? '' : (s.utilisation | number: '1.0-1') + '%' }}</p>
            <p><span class="text-slate-500">Per hour run </span>{{ s.quantityPerHour === null ? '' : (s.quantityPerHour | number: '1.0-2') }}</p>
            <p><span class="text-slate-500">Rate used </span>{{ s.absorbedPerUnit === null ? '' : (s.absorbedPerUnit | number: '1.2-4') }}</p>
            <p><span class="text-slate-500">Put into stock </span>{{ s.absorbed | number: '1.2-2' }}</p>
            <p><span class="text-slate-500">Really cost </span>{{ accountIds.length ? (s.actualCost | number: '1.2-2') : '' }}</p>
            <p><span class="text-slate-500">Really cost each </span>{{ s.actualPerUnit === null ? '' : (s.actualPerUnit | number: '1.2-4') }}</p>
            @if (accountIds.length) {
              <p class="col-span-full font-semibold" [class.text-red-600]="s.variance > 0" [class.text-emerald-600]="s.variance < 0">
                {{ s.variance > 0 ? 'Spent ' + (s.variance | number: '1.2-2') + ' more than was put into stock: raise the rate' : s.variance < 0 ? 'Put ' + (-s.variance | number: '1.2-2') + ' more into stock than was spent: lower the rate' : 'The rate matches the cost' }}
              </p>
            }
          </div>
        }
      </div>
    </div>

    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left tabular-nums">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Date</th><th class="px-3 py-2">Entry</th><th class="px-3 py-2">Produced</th><th class="px-3 py-2 text-right">Quantity</th><th class="px-3 py-2 text-right">Hours run / lost</th>
          <th class="px-3 py-2 text-right">Cost each</th><th class="px-3 py-2 text-right">Value</th><th class="px-3 py-2">Recorded</th><th class="px-3 py-2">Status</th><th></th></tr></thead>
        <tbody>
          @for (l of data()?.logs ?? []; track l.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800" [class.opacity-50]="l.status === 'CANCELLED'">
              <td class="px-3 py-2">{{ l.date }}</td>
              <td class="px-3 py-2">{{ l.number }}<div class="text-xs text-slate-400">{{ l.shift }} {{ l.workCentre }}</div></td>
              <td class="px-3 py-2">{{ l.product }}@for (i of inputsOf(l.id); track $index) { <div class="text-xs text-slate-400">uses {{ i.quantity | number }} × {{ i.product }}</div> }</td>
              <td class="px-3 py-2 text-right">{{ l.quantity | number }}</td><td class="px-3 py-2 text-right">{{ l.hoursRun | number }} / {{ l.downtimeHours | number }}</td>
              <td class="px-3 py-2 text-right">{{ l.unitCost | number: '1.2-4' }}</td><td class="px-3 py-2 text-right">{{ l.value | number: '1.2-2' }}</td>
              <td class="px-3 py-2 text-sm">{{ shown(l.id) }}@if (l.notes) { <div class="text-xs text-slate-400">{{ l.notes }}</div> }</td>
              <td class="px-3 py-2"><span class="badge" [class]="l.status === 'POSTED' ? 'badge-green' : 'badge-red'">{{ l.status === 'POSTED' ? 'Recorded' : 'Cancelled' }}</span></td>
              <td class="px-3 py-1.5 text-right">@if (l.status === 'POSTED' && can('MFG.LOG.REVERSE')) { <button class="btn-light !py-1" (click)="cancel(l)">Cancel</button> }</td>
            </tr>
          } @empty { <tr><td colspan="10" class="px-3 py-12 text-center text-slate-400">No entries in this period</td></tr> }
        </tbody>
      </table>
    </div>
  `,
})
export class ProductionLog extends Screen implements OnInit {
  readonly data = signal<Listing | null>(null);
  readonly summary = signal<Summary | null>(null);
  readonly products = signal<Product[]>([]);
  readonly centres = signal<{ id: number; name: string }[]>([]);
  readonly accounts = signal<{ id: number; name: string }[]>([]);
  readonly open = signal(false);
  from = `${new Date().getFullYear()}-01-01`;
  to = this.today;
  productFilter: number | null = null;
  accountIds: number[] = [];
  entry = this.blank();

  private blank() {
    return { date: this.today, shift: '', workCentreId: null as number | null, productId: null as number | null, quantity: null as number | null, hoursRun: 0, downtimeHours: 0, conversionRate: 0,
      notes: '', inputs: [] as { productId: number | null; quantity: number | null }[], fields: {} as Record<string, string> };
  }

  ngOnInit(): void {
    void this.run(async () => {
      this.products.set((await this.get<{ products: Product[] }>('/api/manufacturing/boms')).products);
      this.centres.set((await this.get<{ centres: { id: number; name: string }[] }>('/api/manufacturing/schedule').catch(() => ({ centres: [] }))).centres);
      this.accounts.set((await this.get<{ accounts: { id: number; name: string }[] }>('/api/trade-options')).accounts.filter(a => /^[56]/.test(a.name)));
      await this.load();
    });
  }

  async load(): Promise<void> {
    if (!this.from || !this.to) return;
    const product = this.productFilter ? `&productId=${this.productFilter}` : '';
    this.data.set(await this.get<Listing>(`/api/manufacturing/logs?from=${this.from}&to=${this.to}${product}`));
    const accounts = this.accountIds.length ? `&accounts=${this.accountIds.join(',')}` : '';
    this.summary.set(await this.get<Summary>(`/api/manufacturing/logs/summary?from=${this.from}&to=${this.to}${product}${accounts}`));
  }

  /** The rate part of the value: quantity times rate. Materials are added at their cost by the server. */
  preview(): number {
    return Math.round((this.entry.quantity ?? 0) * (this.entry.conversionRate ?? 0) * 100) / 100;
  }

  inputsOf(id: number) {
    return this.data()?.inputs[id] ?? [];
  }

  /** The values recorded on an entry, as "Grade g/t: 3.2, Pit: North". */
  shown(id: number): string {
    const values = this.data()?.values[id] ?? {};
    return (this.data()?.fields ?? []).filter(f => values[f.id] !== undefined).map(f => `${f.label}: ${values[f.id]}`).join(', ');
  }

  async save(): Promise<void> {
    const body = { ...this.entry, shift: this.entry.shift || null, inputs: this.entry.inputs.filter(i => i.productId && i.quantity) };
    if (await this.send('post', '/api/manufacturing/logs', body, 'Recorded')) {
      this.entry = this.blank();
      this.open.set(false);
    }
  }

  cancel(l: Log): void {
    if (confirm(`Cancel ${l.number}? The inputs return to stock and the output leaves it.`)) this.send('post', `/api/manufacturing/logs/${l.id}/cancel`, { date: this.today }, 'Cancelled');
  }

  excel(): void {
    const fields = (this.data()?.fields ?? []);
    const rows: SheetRow[] = [{ cells: [`Production log, ${this.from} to ${this.to}`], style: 'title' }, { cells: [] },
      { cells: ['Date', 'Entry', 'Shift', 'Work centre', 'Product', 'Quantity', 'Hours run', 'Hours lost', 'Cost each', 'Value', ...fields.map(f => f.label), 'Status'], style: 'head' }];
    for (const l of this.data()?.logs ?? []) {
      const values = this.data()?.values[l.id] ?? {};
      rows.push({ cells: [l.date, l.number, l.shift ?? '', l.workCentre ?? '', l.product, l.quantity, l.hoursRun, l.downtimeHours, l.unitCost, l.value,
        ...fields.map(f => values[f.id] === undefined ? '' : f.dataType === 'NUMBER' ? Number(values[f.id]) : values[f.id]), l.status === 'POSTED' ? 'Recorded' : 'Cancelled'] });
    }
    downloadExcel(`production-log-${this.from}-to-${this.to}`, rows, [12, 20, 10, 16, 24, 12, 10, 10, 12, 14, ...fields.map(() => 14), 12]);
  }
}
