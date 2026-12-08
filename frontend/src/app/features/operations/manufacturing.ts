import { DecimalPipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Screen } from './base';

interface Bom { workCentreId: number | null; hours: number; id: number; name: string; productId: number; product: string; quantity: number; active: number | boolean }
interface Part { bomId: number; productId: number; product: string; quantity: number }
interface Product { id: number; name: string; inStock: number; cost: number }
interface Order { scheduledStart: string | null; scheduledEnd: string | null; id: number; number: string; date: string; bom: string; product: string; quantity: number; status: string; materialCost: number | null; otherCost: number }

/** Recipes, and the orders that make goods from them. */
@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">{{ boms_view ? 'Bills of materials' : 'Production orders' }}</h1>
      <p class="text-slate-500">{{ boms_view ? 'What it takes to make a product' : 'Completing an order uses the materials and adds the finished goods to stock' }}</p></div>
      @if (boms_view && can('MFG.BOM.CREATE')) { <button class="btn" (click)="edit(null)">+ New</button> }</div>

    @if (boms_view) {
      @if (form(); as f) {
        <form class="card mb-4 space-y-3" (ngSubmit)="saveBom()">
          <div class="flex flex-wrap gap-2">
            <label class="flex-1"><span class="label">Name</span><input class="input" name="bname" [(ngModel)]="f.name" required maxlength="100" /></label>
            <label class="min-w-60"><span class="label">Makes</span><select class="input" name="product" [(ngModel)]="f.productId" required>@for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select></label>
            <label><span class="label">Quantity made</span><input type="number" step="any" min="0" class="input !w-32" name="made" [(ngModel)]="f.quantity" required /></label>
          </div>
          @if (centres().length) {
            <div class="flex flex-wrap gap-2">
              <label class="min-w-48"><span class="label">Work centre</span><select class="input" name="centre" [(ngModel)]="f.workCentreId"><option [ngValue]="null">None</option>@for (c of centres(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
              <label><span class="label">Hours for the quantity made</span><input type="number" step="any" min="0" class="input !w-40" name="hours" [(ngModel)]="f.hours" /></label>
            </div>
          }
          @for (part of f.parts; track $index; let i = $index) {
            <div class="flex gap-2">
              <select class="input flex-1" [name]="'part' + i" [attr.name]="'part' + i" [(ngModel)]="part.productId" required aria-label="Material">@for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select>
              <input type="number" step="any" min="0" class="input !w-32" [name]="'qty' + i" [attr.name]="'qty' + i" [(ngModel)]="part.quantity" required aria-label="Material quantity" />
              <button type="button" class="btn-icon !text-red-600" aria-label="Remove material" (click)="f.parts.splice(i, 1)" [disabled]="f.parts.length === 1">×</button>
            </div>
          }
          <div class="flex flex-wrap items-center gap-2"><button type="button" class="btn-light" (click)="f.parts.push({ productId: null, quantity: null })">+ Material</button>
            <span class="mr-auto text-slate-500">Estimated material cost {{ estimate(f) | number: '1.2-2' }} (at purchase prices)</span>
            <button type="button" class="btn-light" (click)="form.set(null)">Cancel</button><button class="btn" [disabled]="busy()">Save</button></div>
        </form>
      }
      <div class="grid gap-3 md:grid-cols-2">
        @for (b of boms(); track b.id) {
          <div class="card">
            <div class="flex items-center gap-2"><strong class="mr-auto">{{ b.name }}</strong>@if (can('MFG.BOM.EDIT')) { <button class="btn-light !py-1" (click)="edit(b)">Edit</button> }</div>
            <div class="text-slate-500">Makes {{ b.quantity | number }} × {{ b.product }}</div>
            <ul class="mt-2 text-sm">@for (p of partsOf(b.id); track p.productId) { <li>{{ p.quantity | number }} × {{ p.product }}</li> }</ul>
          </div>
        } @empty { <p class="card col-span-full py-10 text-center text-slate-400">No bills of materials yet. Products must have stock tracking switched on.</p> }
      </div>
    } @else {
      @if (!session.me()?.branchId) { <p class="card mb-4 py-6 text-center text-slate-500">Choose a branch at the top right to plan or complete production.</p> }
      @else if (can('MFG.ORDER.CREATE')) {
        <form class="card mb-4 flex flex-wrap items-end gap-2" (ngSubmit)="plan()">
          <label class="min-w-60 flex-1"><span class="label">Bill of materials</span><select class="input" name="bom" [(ngModel)]="order.bomId" required>@for (b of boms(); track b.id) { @if (b.active) { <option [ngValue]="b.id">{{ b.name }} ({{ b.product }})</option> } }</select></label>
          <label><span class="label">Quantity to make</span><input type="number" step="any" min="0" class="input !w-36" name="quantity" [(ngModel)]="order.quantity" required /></label>
          <label><span class="label">Date</span><input type="date" class="input !w-auto" name="date" [(ngModel)]="order.date" required /></label>
          <button class="btn" [disabled]="busy() || !order.bomId || !order.quantity">Plan production</button>
        </form>
        @if (needs().length) { <p class="mb-3 text-sm">Needs: @for (n of needs(); track n.product) { <span class="badge mr-1" [class]="n.short ? 'badge-red' : 'badge-green'">{{ n.quantity | number }} {{ n.product }}@if (n.short) { (only {{ n.inStock | number }}) }</span> }</p> }
      }
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Order</th><th class="px-3 py-2">Date</th><th class="px-3 py-2">Product</th><th class="px-3 py-2 text-right">Quantity</th><th class="px-3 py-2 text-right">Materials</th><th class="px-3 py-2 text-right">Labour & overheads</th><th class="px-3 py-2 text-right">Cost each</th><th class="px-3 py-2">Status</th><th></th></tr></thead>
          <tbody class="tabular-nums">
            @for (o of orders(); track o.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-3 py-2">{{ o.number }}</td><td class="px-3 py-2">{{ o.date }}@if (o.scheduledStart && o.status !== 'COMPLETED') { <div class="text-xs text-slate-400">{{ o.scheduledStart }} → {{ o.scheduledEnd }}</div> }</td><td class="px-3 py-2">{{ o.product }}</td><td class="px-3 py-2 text-right">{{ o.quantity | number }}</td>
                <td class="px-3 py-2 text-right">{{ o.materialCost | number: '1.2-2' }}</td><td class="px-3 py-2 text-right">{{ o.otherCost | number: '1.2-2' }}</td>
                <td class="px-3 py-2 text-right">@if (o.materialCost !== null) { {{ (o.materialCost + o.otherCost) / o.quantity | number: '1.2-4' }} }</td>
                <td class="px-3 py-2"><span class="badge" [class]="o.status === 'COMPLETED' ? 'badge-green' : o.status === 'CANCELLED' ? 'badge-red' : 'badge-amber'">{{ o.status }}</span></td>
                <td class="px-3 py-1.5 text-right whitespace-nowrap">
                  @if (o.status === 'PLANNED' && can('MFG.ORDER.POST')) { <button class="btn-light !py-1" (click)="begin(o)">Start</button> }
                  @if ((o.status === 'PLANNED' || o.status === 'IN_PROGRESS') && can('MFG.ORDER.POST')) { <button class="btn !py-1" (click)="complete(o)">Complete</button> }
                  @if (o.status !== 'CANCELLED' && can('MFG.ORDER.REVERSE')) { <button class="btn-light !py-1" (click)="cancel(o)">{{ o.status === 'PLANNED' ? 'Cancel' : 'Undo' }}</button> }
                </td>
              </tr>
            } @empty { <tr><td colspan="9" class="px-3 py-10 text-center text-slate-400">No production orders yet</td></tr> }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class Manufacturing extends Screen implements OnInit {
  readonly boms_view = inject(ActivatedRoute).snapshot.data['view'] === 'boms';
  readonly boms = signal<Bom[]>([]);
  readonly parts = signal<Part[]>([]);
  readonly products = signal<Product[]>([]);
  readonly orders = signal<Order[]>([]);
  readonly form = signal<any>(null);
  readonly centres = signal<{ id: number; name: string }[]>([]);
  order = { bomId: null as number | null, quantity: null as number | null, date: this.today };

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      const found = await this.get<{ boms: Bom[]; parts: Part[]; products: Product[] }>('/api/manufacturing/boms');
      this.boms.set(found.boms);
      this.parts.set(found.parts);
      this.products.set(found.products);
      this.centres.set((await this.get<{ centres: { id: number; name: string }[] }>('/api/manufacturing/schedule').catch(() => ({ centres: [] }))).centres);
      if (!this.boms_view) this.orders.set(await this.get<Order[]>('/api/manufacturing/orders'));
    });
  }

  partsOf(bom: number): Part[] {
    return this.parts().filter(p => p.bomId === bom);
  }

  edit(b: Bom | null): void {
    this.form.set(b ? { workCentreId: b.workCentreId, hours: b.hours, id: b.id, name: b.name, productId: b.productId, quantity: b.quantity, active: !!b.active, parts: this.partsOf(b.id).map(p => ({ productId: p.productId, quantity: p.quantity })) }
      : { workCentreId: null, hours: 0, name: '', productId: null, quantity: 1, parts: [{ productId: null, quantity: null }] });
  }

  estimate(f: { parts: { productId: number | null; quantity: number | null }[] }): number {
    return f.parts.reduce((t, p) => t + (this.products().find(x => x.id === p.productId)?.cost ?? 0) * (p.quantity ?? 0), 0);
  }

  async saveBom(): Promise<void> {
    const f = this.form();
    if (await this.send(f.id ? 'put' : 'post', f.id ? `/api/manufacturing/boms/${f.id}` : '/api/manufacturing/boms', f)) this.form.set(null);
  }

  /** What the quantity typed would take from stock. */
  needs(): { product: string; quantity: number; inStock: number; short: boolean }[] {
    const bom = this.boms().find(b => b.id === this.order.bomId);
    if (!bom || !this.order.quantity) return [];
    return this.partsOf(bom.id).map(p => {
      const quantity = Math.round((p.quantity * this.order.quantity! * 10000) / bom.quantity) / 10000;
      const inStock = this.products().find(x => x.id === p.productId)?.inStock ?? 0;
      return { product: p.product, quantity, inStock, short: quantity > inStock };
    });
  }

  async plan(): Promise<void> {
    if (await this.send('post', '/api/manufacturing/orders', this.order, 'Planned')) this.order.quantity = null;
  }

  begin(o: Order): void {
    if (confirm('Take the materials out of stock and start?')) this.send('post', `/api/manufacturing/orders/${o.id}/start`, { date: this.today }, 'Started: materials are in work in progress');
  }

  complete(o: Order): void {
    const extra = prompt('Labour and overheads to add to the cost of these goods (0 for none)', '0');
    if (extra !== null) this.send('post', `/api/manufacturing/orders/${o.id}/complete`, { date: this.today, otherCost: Number(extra) || 0 }, 'Goods are in stock');
  }

  cancel(o: Order): void {
    if (confirm(o.status === 'COMPLETED' ? 'Undo this production? Materials go back and the goods come out of stock.' : 'Cancel this order?'))
      this.send('post', `/api/manufacturing/orders/${o.id}/cancel`, { date: this.today }, 'Cancelled');
  }
}
