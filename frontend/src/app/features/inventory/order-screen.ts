import { WarehousePicker } from '../../shared/warehouse-picker';
import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';
import { Sheet, SheetData, money } from './sheet';
import { today } from './stock-documents';
import { ActivatedRoute, Router } from '@angular/router';

interface Row { id: number; number: string; date: string; expectedDate: string | null; party: string; currencyCode: string; total: number; status: string }
interface Order extends Row { partyId: number; orderDate: string; exchangeRate: number; notes: string | null; netTotal: number; taxTotal: number }
interface Line { id: number; productId: number | null; description: string; quantity: number; unitPrice: number; taxCodeId: number | null; discountPercent?: number; net: number; tax: number; fulfilled: number }
interface View { order: Order; lines: Line[]; needsApproval: boolean }
interface Options {
  baseCurrency: string; currencies: { id: string; name: string }[];
  parties?: { id: number; name: string; currencyCode: string | null }[];
  suppliers?: { id: number; name: string; currencyCode: string | null }[];
  products: { id: number; name: string; description: string; price: number; taxCodeId: number | null }[];
  taxes: { id: number; name: string; rate: number }[];
}
interface DraftLine { productId: number | null; description: string; quantity: number; unitPrice: number; discountPercent: number | null; taxCodeId: number | null }

export const STATUS_BADGE: Record<string, string> = {
  OPEN: 'badge-amber', PARTIAL: 'badge-amber', SUBMITTED: 'badge-amber', APPROVED: 'badge-green', RECEIVED: 'badge-green',
  POSTED: 'badge-green', SENT: 'badge-amber', ACCEPTED: 'badge-green', DELIVERED: 'badge-green', DECLINED: 'badge-red', REJECTED: 'badge-red', CANCELLED: 'badge-red',
};

/** Purchase orders, quotations and sales orders are one screen with different words and addresses. */
const SCREENS = {
  purchase: {
    title: 'Purchase orders', subtitle: 'Order from suppliers, then record what arrives', sheet: 'Purchase order', one: 'order', icon: 'cart',
    url: '/api/purchasing/orders', options: '/api/purchasing/options', permission: 'AP.ORDER', party: 'Supplier',
    issue: 'Issue to supplier', stop: 'Cancel order', fulfil: { action: 'receive', permission: 'AP.GRN.CREATE', button: 'Receive goods', save: 'Record goods received', column: 'Received', now: 'Arrived now', date: 'Received on', done: 'Goods received' },
    discount: false, note: 'Prices exclude tax. Nothing is posted until goods arrive',
    statuses: ['DRAFT', 'SUBMITTED', 'APPROVED', 'OPEN', 'PARTIAL', 'RECEIVED', 'CLOSED', 'CANCELLED', 'REJECTED'],
  },
  quotation: {
    title: 'Quotations', subtitle: 'Offer a price; an accepted quotation becomes a sales order', sheet: 'Quotation', one: 'quotation', icon: 'receipt',
    url: '/api/sales/quotations', options: '/api/sales/options', permission: 'AR.QUOTE', party: 'Customer',
    issue: 'Mark as sent', stop: 'Declined', fulfil: null,
    discount: true, note: 'Prices exclude tax. Nothing is posted',
    statuses: ['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED'],
  },
  proforma: {
    title: 'Proforma invoices', subtitle: 'An invoice in advance, for payment or approval before the goods. Nothing is posted', sheet: 'Proforma invoice', one: 'proforma', icon: 'receipt',
    url: '/api/sales/proformas', options: '/api/sales/options', permission: 'AR.PROFORMA', party: 'Customer',
    issue: 'Mark as sent', stop: 'Declined', fulfil: null,
    discount: true, note: 'Prices exclude tax. Nothing is posted; this is not a tax invoice',
    statuses: ['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED'],
  },
  sales: {
    title: 'Sales orders', subtitle: 'What customers have ordered, and what is still to deliver', sheet: 'Sales order', one: 'order', icon: 'briefcase',
    url: '/api/sales/orders', options: '/api/sales/options', permission: 'AR.ORDER', party: 'Customer',
    issue: 'Confirm order', stop: 'Cancel order', fulfil: { action: 'deliver', permission: 'AR.DELIVERY.CREATE', button: 'Deliver goods', save: 'Create delivery note', column: 'Delivered', now: 'Delivering now', date: 'Delivered on', done: 'Delivery note created' },
    discount: true, note: 'Prices exclude tax. Stock leaves when goods are delivered',
    statuses: ['DRAFT', 'SUBMITTED', 'APPROVED', 'OPEN', 'PARTIAL', 'DELIVERED', 'CLOSED', 'CANCELLED', 'REJECTED'],
  },
};

@Component({
  imports: [WarehousePicker, FormsModule, FormHead, Icon, Pager, DecimalPipe, Sheet],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head [icon]="screen.icon" [title]="screen.title" [subtitle]="screen.subtitle" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input max-w-xs" placeholder="Search number or name…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
          <select class="input mr-auto !w-auto" name="status" [(ngModel)]="status" (change)="page.set(0); load()" aria-label="Status">
            <option value="">All statuses</option>
            @for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }
          </select>
          @if (can('CREATE')) { <button class="btn" (click)="start()"><app-icon name="plus" /> New {{ screen.one }}</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Number</th><th class="p-3">Date</th><th class="p-3">{{ screen.party }}</th><th class="p-3">{{ screen.expected }}</th><th class="p-3 text-right">Total</th><th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ r.number }}</td><td class="p-3">{{ r.date }}</td><td class="p-3">{{ r.party }}</td><td class="p-3">{{ r.expectedDate }}</td>
                  <td class="p-3 text-right">{{ r.currencyCode }} {{ r.total | number: '1.2-2' }}</td>
                  <td class="p-3"><span class="badge" [class]="badge[r.status]">{{ r.status }}</span></td>
                  <td class="p-3 text-right"><button class="action" (click)="open(r.id)" aria-label="View"><app-icon name="eye" /></button></td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="7">Nothing yet.</td></tr> }
            </tbody>
          </table>
        </div>
        <div class="mt-3"><app-pager [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" /></div>
      </section>
    </div>

    @if (view(); as v) {
      <div class="modal-backdrop">
        <div class="modal max-w-4xl" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon [name]="screen.icon" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ v.order.number }}</h2><p class="text-sm text-white/80">{{ v.order.party }} · {{ v.order.orderDate }} · {{ v.order.status }}</p></div>
            <button class="modal-close" (click)="view.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-6">
            <table class="w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Item</th><th class="p-2 text-right">Quantity</th><th class="p-2 text-right">Price</th><th class="p-2 text-right">Amount</th>@if (screen.fulfil) { <th class="p-2 text-right">{{ screen.fulfil.column }}</th> }
                @if (receiving()) { <th class="p-2 text-right">{{ screen.fulfil!.now }}</th> }</tr></thead>
              <tbody>
                @for (l of v.lines; track l.id) {
                  <tr class="border-b border-slate-100 dark:border-slate-800">
                    <td class="p-2">{{ l.description }}</td><td class="p-2 text-right">{{ l.quantity | number }}</td>
                    <td class="p-2 text-right">{{ l.unitPrice | number: '1.2-4' }}</td><td class="p-2 text-right">{{ l.net | number: '1.2-2' }}</td>
                    @if (screen.fulfil) { <td class="p-2 text-right">{{ l.fulfilled | number }}</td> }
                    @if (receiving()) {
                      <td class="p-2 text-right"><input type="number" min="0" step="any" [max]="l.quantity - l.fulfilled" class="input !w-24 text-right" [name]="'r' + l.id" [attr.name]="'r' + l.id" [(ngModel)]="arrived[l.id]" [attr.aria-label]="'Quantity now: ' + l.description" /></td>
                    }
                  </tr>
                }
              </tbody>
            </table>
            <div class="mt-3 text-right">
              <div class="text-slate-500">Net {{ v.order.netTotal | number: '1.2-2' }} · Tax {{ v.order.taxTotal | number: '1.2-2' }}</div>
              <div class="text-lg font-bold">{{ v.order.currencyCode }} {{ v.order.total | number: '1.2-2' }}</div>
            </div>
            @if (v.order.notes) { <p class="mt-2 text-slate-500">{{ v.order.notes }}</p> }
            @if (receiving()) {
              <div class="mt-4 grid gap-4 sm:grid-cols-3">
                <label><span class="label">{{ screen.fulfil!.date }}</span><input type="date" class="input" name="date" [(ngModel)]="receipt.date" /></label>
                <label><span class="label">Reference</span><input class="input" name="deliveryNote" [(ngModel)]="receipt.deliveryNote" maxlength="60" /></label>
                <app-warehouse-picker [label]="screen.permission === 'AP.ORDER' ? 'Receive into' : 'Deliver from'" [(value)]="receipt.warehouseId" />
                @if (screen.permission === 'AP.ORDER' && v.order.currencyCode !== options()?.baseCurrency) {
                  <label><span class="label">Exchange rate</span><input type="number" step="any" class="input" name="rate" [(ngModel)]="receipt.exchangeRate" /></label>
                }
              </div>
            }
          </div>
          <div class="modal-foot flex-wrap">
            @if (receiving()) {
              <button class="btn-light" (click)="receiving.set(false)">Back</button>
              <button class="btn" [disabled]="busy()" (click)="receive()">{{ screen.fulfil!.save }}</button>
            } @else {
              <button class="btn-light mr-auto" (click)="paper(v)">Print</button>
              @if (draft(v) && can('DELETE')) { <button class="btn-light" (click)="remove(v)">Delete</button> }
              @if (draft(v) && can('EDIT')) { <button class="btn-light" (click)="edit(v)">Edit</button> }
              @if (draft(v) && v.needsApproval && can('SUBMIT')) { <button class="btn" [disabled]="busy()" (click)="act(v, 'submit', 'Sent for approval')">Submit for approval</button> }
              @if ((v.order.status === 'SUBMITTED' || v.order.status === 'APPROVED') && can('SUBMIT')) { <button class="btn-light" (click)="act(v, 'withdraw', 'Back to draft')">Withdraw</button> }
              @if (((v.order.status === 'DRAFT' && !v.needsApproval) || v.order.status === 'APPROVED') && can('POST')) { <button class="btn" [disabled]="busy()" (click)="act(v, 'issue', 'Done')">{{ screen.issue }}</button> }
              @if (['OPEN', 'APPROVED', 'PARTIAL', 'SENT'].includes(v.order.status) && can('REVERSE')) { <button class="btn-light" (click)="close(v)">{{ v.order.status === 'PARTIAL' ? 'Close order' : screen.stop }}</button> }
              @if (v.order.status === 'SENT' && canAccept) { <button class="btn" [disabled]="busy()" (click)="accept(v)">Accepted: make a sales order</button> }
              @if (['OPEN', 'PARTIAL'].includes(v.order.status) && canFulfil) { <button class="btn" (click)="startReceiving(v)">{{ screen.fulfil!.button }}</button> }
            }
          </div>
        </div>
      </div>
    }

    @if (editing() && options(); as o) {
      <div class="modal-backdrop">
        <form class="modal max-w-5xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon [name]="screen.icon" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ editingId ? 'Edit' : 'New' }} {{ screen.sheet.toLowerCase() }}</h2><p class="text-sm text-white/80">{{ screen.note }}</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="space-y-4 overflow-y-auto p-6">
            <div class="grid gap-4 sm:grid-cols-4">
              <label class="sm:col-span-2"><span class="label">{{ screen.party }} *</span>
                <select class="input" name="partyId" [(ngModel)]="form.partyId" (ngModelChange)="partyChosen()" required>
                  @for (s of parties(); track s.id) { <option [ngValue]="s.id">{{ s.name }}</option> }
                </select></label>
              <label><span class="label">Date *</span><input type="date" class="input" name="orderDate" [(ngModel)]="form.orderDate" required /></label>
              <label><span class="label">{{ screen.expected }}</span><input type="date" class="input" name="expectedDate" [(ngModel)]="form.expectedDate" /></label>
              <label><span class="label">Currency</span>
                <select class="input" name="currencyCode" [(ngModel)]="form.currencyCode">
                  @for (c of o.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }
                </select></label>
              @if (form.currencyCode !== o.baseCurrency) {
                <label><span class="label">Exchange rate</span><input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="form.exchangeRate" placeholder="From rates" /></label>
              }
            </div>
            @for (l of form.lines; track $index; let i = $index) {
              <div class="flex flex-wrap items-end gap-2">
                <label class="w-48"><span class="label">Product</span>
                  <select class="input" [name]="'product' + i" [attr.name]="'product' + i" [(ngModel)]="l.productId" (ngModelChange)="productChosen(l)">
                    <option [ngValue]="null">Not a product</option>
                    @for (p of o.products; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
                  </select></label>
                <label class="min-w-40 flex-1"><span class="label">Description</span><input class="input" [name]="'description' + i" [attr.name]="'description' + i" [(ngModel)]="l.description" required maxlength="250" /></label>
                <label class="w-24"><span class="label">Quantity</span><input type="number" step="any" min="0" class="input" [name]="'quantity' + i" [attr.name]="'quantity' + i" [(ngModel)]="l.quantity" required /></label>
                <label class="w-28"><span class="label">Unit price</span><input type="number" step="any" min="0" class="input" [name]="'price' + i" [attr.name]="'price' + i" [(ngModel)]="l.unitPrice" required /></label>
                @if (screen.discount) {
                  <label class="w-20"><span class="label">Disc %</span><input type="number" step="any" min="0" max="100" class="input" [name]="'discount' + i" [attr.name]="'discount' + i" [(ngModel)]="l.discountPercent" /></label>
                }
                <label class="w-36"><span class="label">Tax</span>
                  <select class="input" [name]="'tax' + i" [attr.name]="'tax' + i" [(ngModel)]="l.taxCodeId">
                    <option [ngValue]="null">None</option>
                    @for (t of o.taxes; track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }
                  </select></label>
                <button type="button" class="action mb-0.5" (click)="form.lines.splice(i, 1)" [disabled]="form.lines.length === 1" aria-label="Remove line"><app-icon name="trash" /></button>
              </div>
            }
            <div class="flex items-center justify-between">
              <button type="button" class="btn-light" (click)="form.lines.push(blankLine())"><app-icon name="plus" /> Add line</button>
              <div class="text-lg font-bold">{{ form.currencyCode }} {{ formTotal() | number: '1.2-2' }}</div>
            </div>
            <label class="block"><span class="label">Notes</span><textarea class="input" rows="2" name="notes" [(ngModel)]="form.notes" maxlength="500"></textarea></label>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button>
            <button class="btn" [disabled]="busy()">Save</button>
          </div>
        </form>
      </div>
    }

    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class OrderScreen implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  private readonly router = inject(Router);
  private readonly kind = inject(ActivatedRoute).snapshot.data['screen'] as keyof typeof SCREENS;
  readonly screen = { ...SCREENS[this.kind], expected: this.kind === 'quotation' || this.kind === 'proforma' ? 'Valid until' : 'Expected' };
  readonly badge = STATUS_BADGE;
  readonly statuses = this.screen.statuses;
  readonly canFulfil = !!this.screen.fulfil && this.session.can(this.screen.fulfil.permission);
  readonly canAccept = (this.kind === 'quotation' || this.kind === 'proforma') && this.session.can('AR.ORDER.CREATE');
  readonly sheet = signal<SheetData | null>(null);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(20);
  readonly view = signal<View | null>(null);
  readonly receiving = signal(false);
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly options = signal<Options | null>(null);
  q = '';
  status = '';
  editingId = 0;
  form = this.blank();
  arrived: Record<number, number> = {};
  receipt = { date: today(), deliveryNote: '', exchangeRate: null as number | null, warehouseId: null as number | null | undefined };

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.options.set(await firstValueFrom(this.http.get<Options>(this.screen.options)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  can(action: string): boolean {
    return this.session.can(`${this.screen.permission}.${action}`);
  }

  draft(v: View): boolean {
    return v.order.status === 'DRAFT' || v.order.status === 'REJECTED';
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('q', this.q).set('f_status', this.status).set('page', this.page()).set('size', this.size());
      const result = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>(this.screen.url, { params }));
      this.rows.set(result.items);
      this.total.set(result.total);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async open(id: number): Promise<void> {
    try {
      const view = await firstValueFrom(this.http.get<View>(`${this.screen.url}/${id}`));
      this.receiving.set(false);
      this.view.set(view);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  start(): void {
    this.editingId = 0;
    this.form = this.blank();
    this.editing.set(true);
  }

  edit(v: View): void {
    const o = v.order;
    this.editingId = o.id;
    this.form = {
      partyId: o.partyId, orderDate: o.orderDate, expectedDate: o.expectedDate, currencyCode: o.currencyCode, exchangeRate: o.exchangeRate,
      notes: o.notes ?? '', lines: v.lines.map(l => ({ productId: l.productId, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discountPercent ?? null, taxCodeId: l.taxCodeId })),
    };
    this.view.set(null);
    this.editing.set(true);
  }

  blankLine(): DraftLine {
    return { productId: null, description: '', quantity: 1, unitPrice: 0, discountPercent: null, taxCodeId: null };
  }

  parties(): { id: number; name: string; currencyCode: string | null }[] {
    return this.options()?.parties ?? this.options()?.suppliers ?? [];
  }

  partyChosen(): void {
    const currency = this.parties().find(p => p.id === this.form.partyId)?.currencyCode;
    if (currency) this.form.currencyCode = currency;
  }

  productChosen(line: DraftLine): void {
    const p = this.options()?.products.find(x => x.id === line.productId);
    if (p) Object.assign(line, { description: p.description, unitPrice: p.price, taxCodeId: p.taxCodeId });
  }

  formTotal(): number {
    const rates = new Map(this.options()?.taxes.map(t => [t.id, t.rate]));
    return this.form.lines.reduce((sum, l) => sum + (l.quantity || 0) * (l.unitPrice || 0) * (1 - (l.discountPercent || 0) / 100) * (1 + (rates.get(l.taxCodeId!) ?? 0) / 100), 0);
  }

  save(): Promise<void> {
    return this.run(async () => {
      const body = { ...this.form, expectedDate: this.form.expectedDate || null };
      const id = this.editingId;
      const saved = await firstValueFrom(id ? this.http.put(`${this.screen.url}/${id}`, body) : this.http.post<{ id: number }>(this.screen.url, body));
      this.editing.set(false);
      this.toast.success('Saved');
      await this.open(id || (saved as { id: number }).id);
    });
  }

  act(v: View, action: string, done: string): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${this.screen.url}/${v.order.id}/${action}`, {}));
      this.toast.success(done);
      await this.open(v.order.id);
    });
  }

  close(v: View): Promise<void> | void {
    if (confirm(v.order.status === 'PARTIAL' ? 'Close this order? Nothing more will follow.' : `${this.screen.stop}: ${v.order.number}?`)) {
      return this.act(v, 'cancel', 'Done');
    }
  }

  remove(v: View): Promise<void> | void {
    if (!confirm(`Delete ${v.order.number}?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`${this.screen.url}/${v.order.id}`));
      this.view.set(null);
    });
  }

  startReceiving(v: View): void {
    this.arrived = Object.fromEntries(v.lines.map(l => [l.id, l.quantity - l.fulfilled]));
    this.receipt = { date: today(), deliveryNote: '', exchangeRate: v.order.exchangeRate, warehouseId: null };
    this.receiving.set(true);
  }

  receive(): Promise<void> {
    const v = this.view()!;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${this.screen.url}/${v.order.id}/${this.screen.fulfil!.action}`, {
        ...this.receipt, lines: v.lines.map(l => ({ lineId: l.id, quantity: this.arrived[l.id] || 0 })),
      }));
      this.toast.success(this.screen.fulfil!.done);
      await this.open(v.order.id);
    });
  }


  accept(v: View): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${this.screen.url}/${v.order.id}/accept`, { date: today() }));
      this.toast.success('Sales order created as a draft');
      await this.router.navigateByUrl('/sales/orders');
    });
  }

  paper(v: View): void {
    const o = v.order;
    this.sheet.set({
      title: this.screen.sheet, number: o.number, party: [this.screen.party, o.party],
      facts: [['Date', o.orderDate], [this.screen.expected, o.expectedDate ?? ''], ['Currency', o.currencyCode]],
      headings: ['Item', 'Quantity', 'Unit price', ...(this.screen.discount ? ['Disc %'] : []), 'Amount'],
      rows: v.lines.map(l => [l.description, l.quantity, money(l.unitPrice), ...(this.screen.discount ? [l.discountPercent || ''] : []), money(l.net)]),
      totals: [['Net', money(o.netTotal)], ['Tax', money(o.taxTotal)], [`Total ${o.currencyCode}`, money(o.total)]],
      notes: o.notes,
    });
  }

  private blank() {
    return { partyId: null as number | null, orderDate: today(), expectedDate: null as string | null, currencyCode: this.options()?.baseCurrency ?? 'USD',
      exchangeRate: null as number | null, notes: '', lines: [this.blankLine()] };
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
