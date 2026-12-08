import { DecimalPipe } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Screen } from './base';

interface Warehouse { id: number; code: string; name: string; active: number | boolean }
interface Stock { productId: number; code: string; name: string; total: number; main: number }
interface Place { warehouseId: number; productId: number; quantity: number; bin: string | null }
interface Data { warehouses: Warehouse[]; stock: Stock[]; places: Place[]; moves: { at: string; product: string; fromName: string; toName: string; quantity: number; note: string | null }[] }

@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Warehouses</h1><p class="text-slate-500">Where this branch keeps its goods. Receipts and sales go through the main store.</p></div></div>
    @if (!session.me()?.branchId) { <p class="card py-10 text-center text-slate-500">Choose a branch at the top right.</p> }
    @else {
      <div class="mb-4 grid gap-4 lg:grid-cols-2">
        @if (can('PRD.WAREHOUSE.CREATE')) {
          <form class="card flex flex-wrap items-end gap-2" (ngSubmit)="add()">
            <strong class="w-full">New warehouse</strong>
            <label><span class="label">Code</span><input class="input !w-28" name="code" [(ngModel)]="form.code" required maxlength="20" /></label>
            <label class="flex-1"><span class="label">Name</span><input class="input" name="wname" [(ngModel)]="form.name" required maxlength="100" /></label>
            <button class="btn" [disabled]="busy()">Add</button>
          </form>
        }
        @if (can('PRD.WAREHOUSE.EDIT')) {
          <form class="card flex flex-wrap items-end gap-2" (ngSubmit)="move()">
            <strong class="w-full">Move goods</strong>
            <label class="min-w-48 flex-1"><span class="label">Product</span><select class="input" name="product" [(ngModel)]="shift.productId" required>@for (s of data()?.stock; track s.productId) { <option [ngValue]="s.productId">{{ s.name }}</option> }</select></label>
            <label><span class="label">From</span><select class="input !w-36" name="from" [(ngModel)]="shift.fromId"><option [ngValue]="null">Main store</option>@for (w of open(); track w.id) { <option [ngValue]="w.id">{{ w.name }}</option> }</select></label>
            <label><span class="label">To</span><select class="input !w-36" name="to" [(ngModel)]="shift.toId"><option [ngValue]="null">Main store</option>@for (w of open(); track w.id) { <option [ngValue]="w.id">{{ w.name }}</option> }</select></label>
            <label><span class="label">Quantity</span><input type="number" step="any" min="0" class="input !w-24" name="quantity" [(ngModel)]="shift.quantity" required /></label>
            <label><span class="label">Bin / shelf</span><input class="input !w-24" name="bin" [(ngModel)]="shift.bin" maxlength="40" /></label>
            <button class="btn" [disabled]="busy() || !shift.productId || !shift.quantity">Move</button>
          </form>
        }
      </div>
      <div class="card mb-4 overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Product</th><th class="px-3 py-2 text-right">Main store</th>@for (w of open(); track w.id) { <th class="px-3 py-2 text-right">{{ w.name }}</th> }<th class="px-3 py-2 text-right">Branch total</th></tr></thead>
          <tbody class="tabular-nums">
            @for (s of data()?.stock; track s.productId) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-3 py-2">{{ s.code }} {{ s.name }}</td>
                <td class="px-3 py-2 text-right" [class.text-red-600]="s.main < 0">{{ s.main | number }}</td>
                @for (w of open(); track w.id) { <td class="px-3 py-2 text-right">{{ held(w.id, s.productId)?.quantity | number }} @if (held(w.id, s.productId)?.bin; as bin) { <span class="badge">{{ bin }}</span> }</td> }
                <td class="px-3 py-2 text-right font-semibold">{{ s.total | number }}</td>
              </tr>
            } @empty { <tr><td class="px-3 py-8 text-center text-slate-400" colspan="3">No products with tracked stock</td></tr> }
          </tbody>
        </table>
      </div>
      <p class="mb-4 text-xs text-slate-400">A red main store figure means goods were sold that are recorded in a warehouse: move them to the main store.</p>
      @if (data()?.moves?.length) {
        <h2 class="mb-2 font-bold">Recent moves</h2>
        <div class="card overflow-x-auto !p-0"><table class="w-full text-left"><tbody>
          @for (m of data()!.moves; track $index) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-1.5 whitespace-nowrap">{{ m.at.slice(0, 16) }}</td><td class="px-3">{{ m.product }}</td><td class="px-3">{{ m.fromName }} → {{ m.toName }}</td><td class="px-3 text-right">{{ m.quantity | number }}</td><td class="px-3">{{ m.note }}</td></tr> }
        </tbody></table></div>
      }
    }
  `,
})
export class Warehouses extends Screen implements OnInit {
  readonly data = signal<Data | null>(null);
  readonly open = computed(() => this.data()?.warehouses.filter(w => w.active) ?? []);
  form = { code: '', name: '' };
  shift = { productId: null as number | null, fromId: null as number | null, toId: null as number | null, quantity: null as number | null, bin: '' };

  ngOnInit(): void {
    if (this.session.me()?.branchId) this.load();
  }

  load(): Promise<void> {
    return this.run(async () => this.data.set(await this.get<Data>('/api/warehouses')));
  }

  held(warehouse: number, product: number): Place | undefined {
    return this.data()?.places.find(p => p.warehouseId === warehouse && p.productId === product);
  }

  async add(): Promise<void> {
    if (await this.send('post', '/api/warehouses', this.form)) this.form = { code: '', name: '' };
  }

  async move(): Promise<void> {
    if (await this.send('post', '/api/warehouses/move', this.shift, 'Moved')) this.shift.quantity = null;
  }
}
