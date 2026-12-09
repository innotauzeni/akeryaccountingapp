import { DecimalPipe, DatePipe } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { message } from '../../core/session';
import { Screen } from '../operations/base';
import { FieldInputs } from '../operations/field-inputs';

interface Batch {
  id: number; productId: number; code: string; product: string; branch: string; batchNumber: string; expiry: string | null; received: string;
  quantityIn: number; quantity: number; sourceType: string; notes: string | null; daysLeft: number | null;
}
interface Loose { productId: number; code: string; product: string; branch: string; unbatchedQuantity: number }
interface Row { level: number; kind?: string; product?: string; batchNumber?: string; quantity?: number; document?: string; date?: string; party?: string }
interface Trace {
  batch: { id: number; product: string; number: string; branch: string }; origin: { type?: string; number?: string; date?: string };
  madeFrom: Row[]; wentTo: Row[]; customers: string[];
}

const ORIGIN: Record<string, string> = {
  GOODS_RECEIPT: 'Goods received', STOCK_ADJUST: 'Stock adjustment', PRODUCTION: 'Production', PURCHASE_BILL: 'Supplier invoice',
  SALES_CREDIT: 'Customer return', STOCK_TRANSFER: 'Branch transfer',
};
const KIND: Record<string, string> = { SOLD: 'Sold to', TRANSFERRED: 'Moved to branch', MADE_INTO: 'Used in production', RETURNED: 'Returned to supplier', ADJUSTED: 'Adjusted / written off', PRODUCT: 'Made' };

@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, FieldInputs],
  template: `
    <div class="page-head">
      <div class="mr-auto"><h1 class="text-2xl font-bold">Batches</h1>
        <p class="text-slate-500">What is left of each batch, when it expires, and where it came from and went. Goods leave the batch that expires first</p></div>
    </div>

    <div class="mb-3 flex flex-wrap items-end gap-2">
      @for (t of tabs; track t[0]) { <button [class]="status() === t[0] ? 'btn' : 'btn-light'" (click)="show(t[0])">{{ t[1] }}</button> }
      <input class="input min-w-60 flex-1" placeholder="Search batch number or product" aria-label="Search batches" [(ngModel)]="search" (ngModelChange)="load()" />
    </div>

    @if (loose().length) {
      <div class="card mb-3 !border-amber-400">
        <p class="font-semibold">Goods not in any batch</p>
        <p class="text-sm text-slate-500">These were in stock before batch tracking was switched on. They are used after the batches below. Adjust them in again to give them a batch.</p>
        <ul class="mt-1">@for (l of loose(); track $index) { <li>{{ l.product }}: {{ l.unbatchedQuantity | number }} ({{ l.branch }})</li> }</ul>
      </div>
    }

    @if (editing(); as e) {
      <form class="card mb-3 flex flex-wrap items-end gap-2 !border-[var(--primary)]" (ngSubmit)="save()">
        <h2 class="w-full font-bold">{{ e.product }}: batch {{ e.batchNumber }}</h2>
        <label><span class="label">Batch number (for example the supplier's lot)</span><input class="input" name="number" [(ngModel)]="form.batchNumber" required maxlength="60" /></label>
        <label><span class="label">Expires on</span><input type="date" class="input !w-auto" name="expiry" [(ngModel)]="form.expiryDate" /></label>
        <app-field-inputs entity="BATCH" [(values)]="form.fields" />
        <label class="min-w-60 flex-1"><span class="label">Note</span><input class="input" name="notes" [(ngModel)]="form.notes" maxlength="250" /></label>
        <button type="button" class="btn-light" (click)="editing.set(null)">Cancel</button><button class="btn" [disabled]="busy()">Save</button>
      </form>
    }

    <div class="card overflow-x-auto !p-0">
      <table class="w-full text-left tabular-nums">
        <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Product</th><th class="px-3 py-2">Batch</th><th class="px-3 py-2">Branch</th><th class="px-3 py-2">Received</th><th class="px-3 py-2">Expires</th>
          <th class="px-3 py-2 text-right">Started with</th><th class="px-3 py-2 text-right">Left</th><th class="px-3 py-2">From</th><th></th></tr></thead>
        <tbody>
          @for (b of items(); track b.id) {
            <tr class="border-t border-slate-100 dark:border-slate-800">
              <td class="px-3 py-2">{{ b.product }}</td><td class="px-3 py-2 font-medium">{{ b.batchNumber }}@if (b.notes) { <div class="text-xs text-slate-400">{{ b.notes }}</div> }</td>
              <td class="px-3 py-2">{{ b.branch }}</td><td class="px-3 py-2">{{ b.received | date: 'dd MMM yyyy' }}</td>
              <td class="px-3 py-2">@if (b.expiry) { {{ b.expiry | date: 'dd MMM yyyy' }}
                @if (b.quantity > 0 && b.daysLeft !== null && b.daysLeft < 0) { <span class="badge badge-red ml-1">Expired</span> }
                @else if (b.quantity > 0 && b.daysLeft !== null && b.daysLeft <= 30) { <span class="badge badge-amber ml-1">{{ b.daysLeft }} days</span> } }</td>
              <td class="px-3 py-2 text-right">{{ b.quantityIn | number }}</td><td class="px-3 py-2 text-right font-semibold">{{ b.quantity | number }}</td>
              <td class="px-3 py-2">{{ origin(b.sourceType) }}</td>
              <td class="px-3 py-1.5 text-right whitespace-nowrap">
                <button class="btn-light !py-1" (click)="trace(b)">Trace</button>
                @if (can('PRD.BATCH.EDIT')) { <button class="btn-light !py-1" (click)="edit(b)">Edit</button> }
              </td>
            </tr>
          } @empty { <tr><td colspan="9" class="px-3 py-12 text-center text-slate-400">No batches here. Switch on "Keep stock by batch" on a product, then bring goods in.</td></tr> }
        </tbody>
      </table>
    </div>

    @if (tracing(); as t) {
      <div class="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" (click)="tracing.set(null)">
        <div class="card my-8 w-full max-w-3xl space-y-3" role="dialog" aria-label="Batch trace" (click)="$event.stopPropagation()">
          <div class="flex items-center gap-2"><h2 class="mr-auto text-lg font-bold">Trace: {{ t.batch.product }}, batch {{ t.batch.number }} ({{ t.batch.branch }})</h2>
            <button class="btn-light print:hidden" (click)="print()">Print</button><button class="btn-light print:hidden" (click)="tracing.set(null)">Close</button></div>
          <p class="text-slate-500">Came in: {{ t.origin.type ? origin(t.origin.type) : '' }} {{ t.origin.number }} {{ t.origin.date }}</p>

          <div>
            <h3 class="font-semibold">Made from</h3>
            @for (r of t.madeFrom; track $index) { <p [style.padding-left.px]="(r.level - 1) * 20">{{ r.quantity | number }} × {{ r.product }}, batch {{ r.batchNumber }} <span class="text-slate-400">({{ r.document }})</span></p> }
            @empty { <p class="text-slate-400">Nothing recorded: it was bought or counted in, not made.</p> }
          </div>
          <div>
            <h3 class="font-semibold">Where it went</h3>
            @for (r of t.wentTo; track $index) {
              <p [style.padding-left.px]="(r.level - 1) * 20">
                @if (r.kind === 'PRODUCT') { → made {{ r.product }}, batch {{ r.batchNumber }} }
                @else { {{ kind(r.kind) }}@if (r.party) { {{ r.party }}}: {{ r.quantity | number }} on {{ r.document }} <span class="text-slate-400">({{ r.date }})</span> }
              </p>
            } @empty { <p class="text-slate-400">Nothing has left this batch yet.</p> }
          </div>
          <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <h3 class="font-semibold">Customers reached</h3>
            @if (t.customers.length) { <p>{{ t.customers.join(', ') }}</p> } @else { <p class="text-slate-400">None.</p> }
            <p class="mt-1 text-xs text-slate-500">Sales take goods from the batch that expires first. If a different batch was handed over, correct the batches before relying on this for a recall.</p>
          </div>
        </div>
      </div>
    }
  `,
})
export class Batches extends Screen implements OnInit {
  readonly tabs: [string, string][] = [['stock', 'In stock'], ['soon', 'Expiring in 30 days'], ['expired', 'Expired'], ['all', 'All']];
  readonly status = signal('stock');
  readonly items = signal<Batch[]>([]);
  readonly loose = signal<Loose[]>([]);
  readonly editing = signal<Batch | null>(null);
  readonly tracing = signal<Trace | null>(null);
  search = '';
  form = { batchNumber: '', expiryDate: '' as string | null, notes: '' as string | null, fields: {} as Record<string, string> };

  ngOnInit(): void {
    void this.run(() => this.load());
  }

  async load(): Promise<void> {
    const r = await this.get<{ items: Batch[]; unbatched: Loose[] }>(`/api/batches?status=${this.status()}&search=${encodeURIComponent(this.search)}`);
    this.items.set(r.items);
    this.loose.set(r.unbatched);
  }

  show(status: string): void {
    this.status.set(status);
    void this.run(() => this.load());
  }

  origin(type: string): string {
    return ORIGIN[type] ?? type;
  }

  kind(kind: string | undefined): string {
    return KIND[kind ?? ''] ?? '';
  }

  async edit(b: Batch): Promise<void> {
    const fields = await this.get<Record<string, string>>(`/api/production-fields/values/BATCH/${b.id}`).catch(() => ({}));
    this.form = { batchNumber: b.batchNumber, expiryDate: b.expiry, notes: b.notes, fields };
    this.editing.set(b);
  }

  async save(): Promise<void> {
    if (await this.send('put', `/api/batches/${this.editing()!.id}`, this.form, 'Saved')) this.editing.set(null);
  }

  async trace(b: Batch): Promise<void> {
    await this.run(async () => this.tracing.set(await this.get<Trace>(`/api/batches/${b.id}/trace`)));
  }

  print(): void {
    window.print();
  }
}
