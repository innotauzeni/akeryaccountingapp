import { DecimalPipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Screen } from './base';
import { FieldInputs } from './field-inputs';

interface Output { bomId: number; productId: number; product: string; role: 'CO' | 'BY'; quantity: number; unitValue: number; shelfLifeDays: number | null }
interface Bom { standardCost: number | null; shelfLifeDays: number | null; allocation: string; workCentreId: number | null; hours: number; id: number; name: string; productId: number; product: string; quantity: number; active: number | boolean }
interface Part { bomId: number; productId: number; product: string; quantity: number; scrapPercent: number }
interface Product { id: number; name: string; inStock: number; cost: number }
interface Order { bomId: number; mainCost: number | null; conversionCost: number; quantityMade: number | null; hours: number | null; ratePerHour: number; workCentre: string | null; scheduledStart: string | null; scheduledEnd: string | null; id: number; number: string; date: string; bom: string; product: string; quantity: number; status: string; materialCost: number | null; otherCost: number }

/** Recipes, and the orders that make goods from them. */
@Component({
  imports: [FormsModule, DecimalPipe, FieldInputs],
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
          <label class="flex items-center gap-2"><span class="label !mb-0">Standard cost per unit</span><input type="number" step="0.0001" min="0" class="input !w-28" name="standard" [(ngModel)]="f.standardCost" title="What one unit should cost to make. Finished orders are compared with it under Material planning" /></label>
          <label class="flex items-center gap-2"><span class="label !mb-0">Main product keeps (days)</span><input type="number" step="1" min="0" class="input !w-28" name="life" [(ngModel)]="f.shelfLifeDays" title="Days it keeps; batches of products with batch tracking get an expiry date this many days after they are made" /></label>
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
              <input type="number" step="any" min="0" max="90" class="input !w-28" [name]="'scrap' + i" [attr.name]="'scrap' + i" [(ngModel)]="part.scrapPercent" placeholder="% waste" aria-label="Waste allowance in percent" title="Material lost in making, as a percentage on top of the quantity" />
              <button type="button" class="btn-icon !text-red-600" aria-label="Remove material" (click)="f.parts.splice(i, 1)" [disabled]="f.parts.length === 1">×</button>
            </div>
          }
          @if (f.outputs.length) {
            <div class="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <p class="mb-2 font-semibold">Also made</p>
              @for (x of f.outputs; track $index; let j = $index) {
                <div class="mb-2 flex flex-wrap gap-2">
                  <select class="input min-w-48 flex-1" [name]="'out' + j" [attr.name]="'out' + j" [(ngModel)]="x.productId" required aria-label="Product also made">@for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }</select>
                  <input type="number" step="any" min="0" class="input !w-32" [name]="'oq' + j" [attr.name]="'oq' + j" [(ngModel)]="x.quantity" required aria-label="Quantity also made" />
                  <select class="input !w-44" [name]="'role' + j" [attr.name]="'role' + j" [(ngModel)]="x.role" aria-label="Kind of output"><option value="CO">Co-product (shares cost)</option><option value="BY">By-product (fixed value)</option></select>
                  @if (x.role === 'BY') { <input type="number" step="any" min="0" class="input !w-32" [name]="'ov' + j" [attr.name]="'ov' + j" [(ngModel)]="x.unitValue" placeholder="Value each" aria-label="Value of each unit" title="What one unit is worth. It lowers the cost of the other products" /> }
                  <input type="number" step="1" min="0" class="input !w-32" [name]="'life' + j" [attr.name]="'life' + j" [(ngModel)]="x.shelfLifeDays" placeholder="Keeps (days)" aria-label="Shelf life in days" title="Days it keeps; the batch gets an expiry date this many days after it is made" />
                  <button type="button" class="btn-icon !text-red-600" aria-label="Remove output" (click)="f.outputs.splice(j, 1)">×</button>
                </div>
              }
              <label class="flex items-center gap-2"><span class="label !mb-0">Share the cost between products</span>
                <select class="input !w-52" name="allocation" [(ngModel)]="f.allocation"><option value="QUANTITY">By quantity</option><option value="VALUE">By selling price × quantity</option></select></label>
            </div>
          }
          <div class="flex flex-wrap items-center gap-2"><button type="button" class="btn-light" (click)="f.outputs.push({ productId: null, quantity: null, role: 'CO', unitValue: 0, shelfLifeDays: null })">+ Another product made</button><button type="button" class="btn-light" (click)="f.parts.push({ productId: null, quantity: null, scrapPercent: 0 })">+ Material</button>
            <span class="mr-auto text-slate-500">Estimated material cost {{ estimate(f) | number: '1.2-2' }} (at purchase prices)</span>
            <button type="button" class="btn-light" (click)="form.set(null)">Cancel</button><button class="btn" [disabled]="busy()">Save</button></div>
        </form>
      }
      <div class="grid gap-3 md:grid-cols-2">
        @for (b of boms(); track b.id) {
          <div class="card">
            <div class="flex items-center gap-2"><strong class="mr-auto">{{ b.name }}</strong>@if (can('MFG.BOM.EDIT')) { <button class="btn-light !py-1" (click)="edit(b)">Edit</button> }</div>
            <div class="text-slate-500">Makes {{ b.quantity | number }} × {{ b.product }}@for (x of outputsOf(b.id); track x.productId) { <span>, {{ x.quantity | number }} × {{ x.product }} ({{ x.role === 'BY' ? 'by-product' : 'co-product' }})</span> }</div>
            <ul class="mt-2 text-sm">@for (p of partsOf(b.id); track p.productId) { <li>{{ p.quantity | number }} × {{ p.product }}@if (p.scrapPercent) { <span class="text-slate-400"> (+{{ p.scrapPercent | number }}% waste)</span> }</li> }</ul>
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
      @if (completing(); as c) {
        <form class="card mb-4 space-y-2 !border-[var(--primary)]" (ngSubmit)="finish()">
          <h2 class="font-bold">Complete {{ c.order.number }}: {{ c.order.quantity | number }} × {{ c.order.product }}</h2>
          <div class="flex flex-wrap items-end gap-3">
            <label><span class="label">Quantity actually made</span><input type="number" step="any" min="0" class="input !w-40" name="made" [(ngModel)]="c.quantityMade" required /></label>
            @for (x of c.outputs; track x.productId; let k = $index) {
              <label><span class="label">{{ x.product }} made{{ x.role === 'BY' ? ' (by-product)' : '' }}</span><input type="number" step="any" min="0" class="input !w-36" [name]="'made' + k" [attr.name]="'made' + k" [(ngModel)]="x.quantity" required /></label>
            }
            <app-field-inputs entity="ORDER" [(values)]="c.fields" />
            <label><span class="label">Other costs to add</span><input type="number" step="any" min="0" class="input !w-40" name="extra" [(ngModel)]="c.extra" /></label>
            <button type="button" class="btn-light" (click)="completing.set(null)">Cancel</button><button class="btn" [disabled]="busy() || !c.quantityMade">Complete</button>
          </div>
          <p class="text-sm text-slate-500">Labour and overheads are added automatically: {{ c.order.hours ?? 0 | number }} hours at {{ c.order.ratePerHour | number: '1.2-2' }} an hour = {{ (c.order.hours ?? 0) * c.order.ratePerHour | number: '1.2-2' }}. With several products, the cost is shared between them as the recipe says; by-products lower it first.</p>
        </form>
      }
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Order</th><th class="px-3 py-2">Date</th><th class="px-3 py-2">Product</th><th class="px-3 py-2 text-right">Quantity</th><th class="px-3 py-2 text-right">Materials</th><th class="px-3 py-2 text-right">Labour & overheads</th><th class="px-3 py-2 text-right">Cost each</th><th class="px-3 py-2">Status</th><th></th></tr></thead>
          <tbody class="tabular-nums">
            @for (o of orders(); track o.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-3 py-2">{{ o.number }}</td><td class="px-3 py-2">{{ o.date }}@if (o.scheduledStart && o.status !== 'COMPLETED') { <div class="text-xs text-slate-400">{{ o.scheduledStart }} → {{ o.scheduledEnd }}</div> }</td><td class="px-3 py-2">{{ o.product }}</td><td class="px-3 py-2 text-right">{{ (o.quantityMade ?? o.quantity) | number }}@if (o.quantityMade !== null && o.quantityMade !== o.quantity) { <div class="text-xs text-slate-400">of {{ o.quantity | number }} planned</div> }</td>
                <td class="px-3 py-2 text-right">{{ o.materialCost | number: '1.2-2' }}</td><td class="px-3 py-2 text-right">{{ o.otherCost | number: '1.2-2' }}</td>
                <td class="px-3 py-2 text-right">@if (o.materialCost !== null) { {{ (o.mainCost ?? (o.materialCost + o.otherCost)) / (o.quantityMade ?? o.quantity) | number: '1.2-4' }} }</td>
                <td class="px-3 py-2"><span class="badge" [class]="o.status === 'COMPLETED' ? 'badge-green' : o.status === 'CANCELLED' ? 'badge-red' : 'badge-amber'">{{ o.status }}</span></td>
                <td class="px-3 py-1.5 text-right whitespace-nowrap">
                  <button class="btn-light !py-1" (click)="card(o)">Job card</button>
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
  readonly outputs = signal<Output[]>([]);
  readonly orders = signal<Order[]>([]);
  readonly form = signal<any>(null);
  readonly completing = signal<{ order: Order; quantityMade: number; extra: number; fields: Record<string, string>; outputs: { productId: number; product: string; role: string; quantity: number }[] } | null>(null);
  readonly centres = signal<{ id: number; name: string }[]>([]);
  order = { bomId: null as number | null, quantity: null as number | null, date: this.today };

  ngOnInit(): void {
    this.load();
  }

  load(): Promise<void> {
    return this.run(async () => {
      const found = await this.get<{ boms: Bom[]; parts: Part[]; outputs: Output[]; products: Product[] }>('/api/manufacturing/boms');
      this.outputs.set(found.outputs);
      this.boms.set(found.boms);
      this.parts.set(found.parts);
      this.products.set(found.products);
      this.centres.set((await this.get<{ centres: { id: number; name: string }[] }>('/api/manufacturing/schedule').catch(() => ({ centres: [] }))).centres);
      if (!this.boms_view) this.orders.set(await this.get<Order[]>('/api/manufacturing/orders'));
    });
  }

  outputsOf(bom: number): Output[] {
    return this.outputs().filter(o => o.bomId === bom);
  }

  partsOf(bom: number): Part[] {
    return this.parts().filter(p => p.bomId === bom);
  }

  edit(b: Bom | null): void {
    this.form.set(b ? { standardCost: b.standardCost, shelfLifeDays: b.shelfLifeDays, allocation: b.allocation ?? 'QUANTITY', outputs: this.outputsOf(b.id).map(o => ({ productId: o.productId, quantity: o.quantity, role: o.role, unitValue: o.unitValue, shelfLifeDays: o.shelfLifeDays })), workCentreId: b.workCentreId, hours: b.hours, id: b.id, name: b.name, productId: b.productId, quantity: b.quantity, active: !!b.active, parts: this.partsOf(b.id).map(p => ({ productId: p.productId, quantity: p.quantity, scrapPercent: p.scrapPercent ?? 0 })) }
      : { standardCost: null, shelfLifeDays: null, allocation: 'QUANTITY', outputs: [], workCentreId: null, hours: 0, name: '', productId: null, quantity: 1, parts: [{ productId: null, quantity: null, scrapPercent: 0 }] });
  }

  estimate(f: { parts: { productId: number | null; quantity: number | null; scrapPercent?: number | null }[] }): number {
    return f.parts.reduce((t, p) => t + (this.products().find(x => x.id === p.productId)?.cost ?? 0) * (p.quantity ?? 0) * (1 + (p.scrapPercent ?? 0) / 100), 0);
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
      const quantity = Math.round((p.quantity * this.order.quantity! * (1 + (p.scrapPercent ?? 0) / 100) * 10000) / bom.quantity) / 10000;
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
    const bom = this.boms().find(b => b.id === o.bomId);
    const scale = bom ? o.quantity / bom.quantity : 1;
    this.completing.set({ order: o, quantityMade: o.quantity, extra: 0, fields: {}, outputs: this.outputsOf(o.bomId).map(x => ({ productId: x.productId, product: x.product, role: x.role, quantity: Math.round(x.quantity * scale * 10000) / 10000 })) });
  }

  async finish(): Promise<void> {
    const c = this.completing()!;
    if (await this.send('post', `/api/manufacturing/orders/${c.order.id}/complete`, { date: this.today, otherCost: c.extra || 0, quantityMade: c.quantityMade, fields: c.fields, outputs: c.outputs.map(x => ({ productId: x.productId, quantity: x.quantity })) }, 'Goods are in stock')) this.completing.set(null);
  }

  /** A sheet for the shop floor: what to pick, how much, and when. */
  async card(o: Order): Promise<void> {
    await this.run(async () => {
      const r = await this.get<{ order: Record<string, any>; parts: { code: string; product: string; unit: string; needed: number; scrapPercent: number; inStock: number }[] }>(`/api/manufacturing/orders/${o.id}/card`);
      const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
      const k = r.order;
      const rows = r.parts.map(p => `<tr><td>${esc(p.code)}</td><td>${esc(p.product)}</td><td class="n">${esc(p.needed)} ${esc(p.unit)}</td><td class="n">${p.scrapPercent ? '+' + esc(p.scrapPercent) + '%' : ''}</td><td class="n">${esc(p.inStock)}</td><td class="box"></td></tr>`).join('');
      const win = window.open('', '_blank', 'width=900,height=700');
      if (!win) {
        this.toast.error('Allow pop-ups to print the job card');
        return;
      }
      win.document.write(`<!doctype html><title>Job card ${esc(k['number'])}</title><style>body{font:13px Arial;margin:24px}h1{margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:12px}th,td{border:1px solid #888;padding:6px 8px;text-align:left}th{background:#eee}.n{text-align:right}.box{width:70px}.meta td{border:0;padding:2px 12px 2px 0}.sign{margin-top:40px}</style>
        <h1>Production job card ${esc(k['number'])}</h1><p>${esc(k['status'])}</p>
        <table class="meta"><tr><td><b>Make</b></td><td>${esc(k['quantity'])} × ${esc(k['product'])}</td><td><b>Recipe</b></td><td>${esc(k['recipe'])}</td></tr>
        <tr><td><b>Branch</b></td><td>${esc(k['branch'])}</td><td><b>Work centre</b></td><td>${esc(k['workCentre'] ?? '')} ${k['hours'] ? esc(k['hours']) + ' h' : ''}</td></tr>
        <tr><td><b>Ordered</b></td><td>${esc(k['date'])}</td><td><b>Scheduled</b></td><td>${esc(k['scheduledStart'] ?? '')} ${k['scheduledEnd'] ? '→ ' + esc(k['scheduledEnd']) : ''}</td></tr></table>
        <table><tr><th>Code</th><th>Material</th><th>Needed</th><th>Waste</th><th>In stock</th><th>Picked</th></tr>${rows}</table>
        <p class="sign">Quantity made: ____________ &nbsp; Rejected: ____________ &nbsp; Signed: ____________ &nbsp; Date: ____________</p>
        <script>window.onload = () => window.print()</script>`);
      win.document.close();
    });
  }

  cancel(o: Order): void {
    if (confirm(o.status === 'COMPLETED' ? 'Undo this production? Materials go back and the goods come out of stock.' : 'Cancel this order?'))
      this.send('post', `/api/manufacturing/orders/${o.id}/cancel`, { date: this.today }, 'Cancelled');
  }
}
