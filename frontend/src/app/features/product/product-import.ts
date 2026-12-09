import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { parseCsv } from '../../shared/csv';
import { downloadExcel } from '../../shared/export';
import { Toast } from '../../shared/toast';
import { readXlsx } from '../../shared/xlsx-read';
import { today } from '../ledger/journals';

interface Item {
  code: string | null; name: string; barcode: string | null; hsCode: string | null; category: string | null;
  salesPrice: number | null; costPrice: number | null; quantity: number | null; reorderLevel: number | null;
}

/** The headings people already use in their own sheets, matched without spaces or capitals. */
const HEADINGS: Record<keyof Item, string[]> = {
  code: ['code', 'itemcode', 'productcode', 'sku'],
  name: ['name', 'productname', 'product', 'item', 'itemname', 'description'],
  barcode: ['barcode'],
  hsCode: ['hscode'],
  category: ['category', 'group'],
  salesPrice: ['sellingprice', 'salesprice', 'price', 'retailprice'],
  costPrice: ['costprice', 'cost', 'buyingprice', 'purchaseprice'],
  quantity: ['quantity', 'qty', 'openingquantity', 'stock', 'onhand'],
  reorderLevel: ['reorderlevel', 'minimum'],
};

@Component({
  selector: 'app-product-import',
  imports: [FormsModule, DecimalPipe],
  template: `
    @if (session.can('PRD.PRODUCT.CREATE')) {
      <button type="button" class="btn-light" (click)="template()">Import template</button>
      <label class="btn-light">Import from Excel<input type="file" accept=".xlsx,.csv" class="sr-only" aria-label="Import products file" (change)="read($event)" /></label>
    }
    @if (rows(); as list) {
      <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" (click)="rows.set(null)">
        <div class="card flex max-h-full w-full max-w-4xl flex-col gap-3" role="dialog" aria-label="Import products" (click)="$event.stopPropagation()">
          <h2 class="text-lg font-bold">{{ list.length }} products read</h2>
          <p class="text-slate-500">A product whose code or barcode already exists is updated; its stock is not touched. New products receive their quantity as opening stock.</p>
          <div class="flex flex-wrap gap-3">
            <label><span class="label">Tax for new products</span>
              <select class="input !w-auto" [(ngModel)]="taxCodeId">
                <option [ngValue]="null">No tax</option>
                @for (t of taxes(); track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }
              </select></label>
            <label><span class="label">Date of the stock count</span><input type="date" class="input !w-auto" [(ngModel)]="openingDate" /></label>
          </div>
          <div class="overflow-auto">
            <table class="w-full text-left text-sm tabular-nums">
              <thead class="grid-head text-xs uppercase"><tr>
                <th class="px-2 py-2">Code</th><th class="px-2 py-2">Name</th><th class="px-2 py-2">Barcode</th>
                <th class="px-2 py-2 text-right">Cost</th><th class="px-2 py-2 text-right">Price</th><th class="px-2 py-2 text-right">Quantity</th></tr></thead>
              <tbody>
                @for (r of list.slice(0, 50); track $index) {
                  <tr class="border-t border-slate-100 dark:border-slate-800">
                    <td class="px-2 py-1">{{ r.code }}</td><td class="px-2 py-1">{{ r.name }}</td><td class="px-2 py-1">{{ r.barcode }}</td>
                    <td class="px-2 py-1 text-right">{{ r.costPrice | number: '1.2-4' }}</td><td class="px-2 py-1 text-right">{{ r.salesPrice | number: '1.2-4' }}</td>
                    <td class="px-2 py-1 text-right">{{ r.quantity }}</td>
                  </tr>
                }
              </tbody>
            </table>
            @if (list.length > 50) { <p class="p-2 text-slate-500">and {{ list.length - 50 }} more</p> }
          </div>
          <p class="font-medium">Stock at cost: {{ value(list) | number: '1.2-2' }}</p>
          @if (problem()) { <p class="text-red-600" role="alert">{{ problem() }}</p> }
          <div class="flex justify-end gap-2">
            <button type="button" class="btn-light" (click)="rows.set(null)">Cancel</button>
            <button type="button" class="btn" [disabled]="busy()" (click)="send(list)">Import</button>
          </div>
        </div>
      </div>
    }
  `,
  host: { class: 'flex flex-wrap gap-2' },
})
export class ProductImport {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly done = output<void>();
  readonly rows = signal<Item[] | null>(null);
  readonly taxes = signal<{ id: number; name: string }[]>([]);
  readonly busy = signal(false);
  readonly problem = signal('');
  taxCodeId: number | null = null;
  openingDate = today();

  template(): void {
    downloadExcel('products_import_template', [
      { cells: ['Code', 'Name', 'Barcode', 'HS code', 'Category', 'Cost price', 'Selling price', 'Quantity', 'Reorder level'], style: 'head' },
      { cells: ['SUG2', 'Sugar 2kg (replace this example)', '6001234567890', '17019900', 'Groceries', 2.1, 2.6, 24, 6] },
    ], [10, 36, 18, 12, 16, 12, 14, 10, 14]);
  }

  value(list: Item[]): number {
    return list.reduce((t, r) => t + (r.quantity ?? 0) * (r.costPrice ?? 0), 0);
  }

  async read(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const [head = [], ...body] = /\.xlsx$/i.test(file.name) ? await readXlsx(file) : parseCsv(await file.text());
      const keys = head.map(h => h.toLowerCase().replace(/[^a-z]/g, ''));
      const at = (field: keyof Item) => keys.findIndex(k => HEADINGS[field].includes(k));
      if (at('name') < 0 || at('salesPrice') < 0) throw new Error('The first row must have the headings Name and Selling price. Use the import template');
      if (!body.length) throw new Error('The file has headings but no products');
      this.rows.set(body.map((cells, i) => {
        const text = (field: keyof Item) => cells[at(field)]?.trim() || null;
        const number = (field: keyof Item) => {
          const raw = text(field)?.replace(/[^0-9.\-]/g, '');
          if (!raw) return null;
          const n = Number(raw);
          if (Number.isNaN(n)) throw new Error(`Row ${i + 2}: "${text(field)}" is not a number`);
          return Math.round(n * 10000) / 10000;
        };
        return {
          code: text('code'), name: text('name') ?? '', barcode: text('barcode'), hsCode: text('hsCode'), category: text('category'),
          salesPrice: number('salesPrice'), costPrice: number('costPrice'), quantity: number('quantity'), reorderLevel: number('reorderLevel'),
        };
      }));
      this.problem.set('');
      const options = await firstValueFrom(this.http.get<{ taxes: { id: number; name: string }[] }>('/api/product-options'));
      this.taxes.set(options.taxes);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async send(rows: Item[]): Promise<void> {
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.http.post<{ added: number; updated: number; withStock: number }>('/api/products-import',
        { rows, taxCodeId: this.taxCodeId, openingDate: this.openingDate }));
      this.toast.success(`${r.added} added, ${r.updated} updated, ${r.withStock} with opening stock`);
      this.rows.set(null);
      this.done.emit();
    } catch (e) {
      this.problem.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
