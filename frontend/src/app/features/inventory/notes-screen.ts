import { WarehousePicker } from '../../shared/warehouse-picker';
import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';
import { STATUS_BADGE } from './order-screen';
import { Sheet, SheetData } from './sheet';
import { today } from './stock-documents';

interface Row { id: number; number: string; date: string; orderNumber: string; party: string; deliveryNote?: string | null; reference?: string | null; value?: number; status: string; bill?: string | null; invoice?: string | null }
interface Paper { header: { number: string; date: string; party: string; reference: string | null; orderNumber: string | null }; lines: { description: string; quantity: number }[] }
interface Options { baseCurrency: string; currencies: { id: string; name: string }[]; suppliers: { id: number; name: string; currencyCode: string | null }[]; products: { id: number; name: string; description: string; price: number; taxCodeId: number | null }[] }
interface Line { productId: number | null; description: string; quantity: number; unitPrice: number; taxCodeId: number | null }

const SCREENS = {
  receipts: {
    title: 'Purchase receipts', subtitle: 'Goods that have arrived, and which of them the supplier has invoiced', icon: 'truck', sheet: 'Purchase receipt',
    url: '/api/purchasing/receipts', permission: 'AP.GRN', party: 'Supplier', orders: '/purchasing/orders', fromOrder: 'Receive against an order',
    reference: "Supplier's delivery note", billPermission: 'AP.BILL.CREATE', billUrl: 'bill', billWord: 'invoice', billPage: '/trade/bills', unbilled: 'Not invoiced',
    signature: 'Received by',
  },
  deliveries: {
    title: 'Delivery notes', subtitle: 'Goods sent to customers, and which have been invoiced', icon: 'truck', sheet: 'Delivery note',
    url: '/api/sales/deliveries', permission: 'AR.DELIVERY', party: 'Customer', orders: '/sales/orders', fromOrder: 'Deliver from a sales order',
    reference: 'Reference', billPermission: 'AR.INVOICE.CREATE', billUrl: 'invoice', billWord: 'invoice', billPage: '/trade/invoices', unbilled: 'Not invoiced',
    signature: 'Received in good order by',
  },
};

/** Purchase receipts and delivery notes. */
@Component({
  imports: [WarehousePicker, FormsModule, FormHead, Icon, Pager, DecimalPipe, RouterLink, Sheet],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head [icon]="screen.icon" [title]="screen.title" [subtitle]="screen.subtitle" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input mr-auto max-w-sm" placeholder="Search number, order or name…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
          <a class="btn-light" [routerLink]="screen.orders">{{ screen.fromOrder }}</a>
          @if (canCreate) { <button class="btn" (click)="start()"><app-icon name="plus" /> New purchase receipt</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Number</th><th class="p-3">Date</th><th class="p-3">{{ screen.party }}</th><th class="p-3">Order</th><th class="p-3">Reference</th>
              @if (receipts) { <th class="p-3 text-right">Value</th> }<th class="p-3">Invoice</th><th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ r.number }}</td><td class="p-3">{{ r.date }}</td><td class="p-3">{{ r.party }}</td><td class="p-3">{{ r.orderNumber }}</td>
                  <td class="p-3">{{ r.deliveryNote ?? r.reference }}</td>
                  @if (receipts) { <td class="p-3 text-right">{{ r.value | number: '1.2-2' }}</td> }
                  <td class="p-3">{{ r.bill ?? r.invoice ?? screen.unbilled }}</td>
                  <td class="p-3"><span class="badge" [class]="badge[r.status]">{{ r.status }}</span></td>
                  <td class="p-3 text-right whitespace-nowrap">
                    <button class="action" (click)="paper(r)" aria-label="View and print"><app-icon name="print" /></button>
                    @if (r.status === 'POSTED' && !r.bill && !r.invoice) {
                      @if (canBill) { <button class="btn-light" [disabled]="busy()" (click)="bill(r)">Create {{ screen.billWord }}</button> }
                      @if (canReverse) { <button class="action" (click)="cancel(r)" aria-label="Cancel"><app-icon name="ban" /></button> }
                    }
                  </td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="9">Nothing yet.</td></tr> }
            </tbody>
          </table>
        </div>
        <div class="mt-3"><app-pager [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" /></div>
      </section>
    </div>

    @if (editing() && options(); as o) {
      <div class="modal-backdrop">
        <form class="modal max-w-4xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="truck" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">New purchase receipt</h2><p class="text-sm text-white/80">For goods that arrived without a purchase order. Prices exclude tax</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="space-y-4 overflow-y-auto p-6">
            <div class="grid gap-4 sm:grid-cols-4">
              <label class="sm:col-span-2"><span class="label">Supplier *</span>
                <select class="input" name="partyId" [(ngModel)]="form.partyId" required>
                  @for (s of o.suppliers; track s.id) { <option [ngValue]="s.id">{{ s.name }}</option> }
                </select></label>
              <label><span class="label">Received on *</span><input type="date" class="input" name="date" [(ngModel)]="form.date" required /></label>
              <label><span class="label">Delivery note</span><input class="input" name="deliveryNote" [(ngModel)]="form.deliveryNote" maxlength="60" /></label>
              <app-warehouse-picker label="Receive into" [(value)]="form.warehouseId" />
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
                <label class="w-52"><span class="label">Product</span>
                  <select class="input" [name]="'product' + i" [attr.name]="'product' + i" [(ngModel)]="l.productId" (ngModelChange)="productChosen(l)">
                    <option [ngValue]="null">Not a product</option>
                    @for (p of o.products; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
                  </select></label>
                <label class="min-w-40 flex-1"><span class="label">Description</span><input class="input" [name]="'description' + i" [attr.name]="'description' + i" [(ngModel)]="l.description" required maxlength="250" /></label>
                <label class="w-24"><span class="label">Quantity</span><input type="number" step="any" min="0" class="input" [name]="'quantity' + i" [attr.name]="'quantity' + i" [(ngModel)]="l.quantity" required /></label>
                <label class="w-28"><span class="label">Unit price</span><input type="number" step="any" min="0" class="input" [name]="'price' + i" [attr.name]="'price' + i" [(ngModel)]="l.unitPrice" required /></label>
                <button type="button" class="action mb-0.5" (click)="form.lines.splice(i, 1)" [disabled]="form.lines.length === 1" aria-label="Remove line"><app-icon name="trash" /></button>
              </div>
            }
            <button type="button" class="btn-light" (click)="form.lines.push(blankLine())"><app-icon name="plus" /> Add line</button>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button>
            <button class="btn" [disabled]="busy()">Receive</button>
          </div>
        </form>
      </div>
    }

    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class NotesScreen implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly kind = inject(ActivatedRoute).snapshot.data['screen'] as keyof typeof SCREENS;

  readonly screen = SCREENS[this.kind];
  readonly receipts = this.kind === 'receipts';
  readonly badge = STATUS_BADGE;
  readonly canCreate = this.receipts && this.session.can('AP.GRN.CREATE');
  readonly canBill = this.session.can(this.screen.billPermission);
  readonly canReverse = this.session.can(this.screen.permission + '.REVERSE');
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(20);
  readonly busy = signal(false);
  readonly editing = signal(false);
  readonly options = signal<Options | null>(null);
  readonly sheet = signal<SheetData | null>(null);
  q = '';
  form = this.blank();

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('q', this.q).set('page', this.page()).set('size', this.size());
      const result = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>(this.screen.url, { params }));
      this.rows.set(result.items);
      this.total.set(result.total);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  start(): Promise<void> {
    return this.run(async () => {
      const options = await firstValueFrom(this.http.get<Options>('/api/purchasing/options'));
      this.options.set(options);
      this.form = this.blank();
      this.editing.set(true);
    });
  }

  blankLine(): Line {
    return { productId: null, description: '', quantity: 1, unitPrice: 0, taxCodeId: null };
  }

  productChosen(line: Line): void {
    const p = this.options()?.products.find(x => x.id === line.productId);
    if (p) Object.assign(line, { description: p.description, unitPrice: p.price, taxCodeId: p.taxCodeId });
  }

  save(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(this.screen.url, this.form));
      this.editing.set(false);
      this.toast.success('Goods received');
      await this.load();
    });
  }

  paper(row: Row): Promise<void> {
    return this.run(async () => {
      const { header, lines } = await firstValueFrom(this.http.get<Paper>(`${this.screen.url}/${row.id}`));
      this.sheet.set({
        title: this.screen.sheet, number: header.number, party: [this.screen.party, header.party],
        facts: [['Date', header.date], ['Order', header.orderNumber ?? ''], [this.screen.reference, header.reference ?? '']],
        headings: ['Item', 'Quantity'], rows: lines.map(l => [l.description, l.quantity]), totals: [], signature: this.screen.signature,
      });
    });
  }

  bill(row: Row): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${this.screen.url}/${row.id}/${this.screen.billUrl}`, { date: today(), reference: row.deliveryNote }));
      this.toast.success('Draft invoice created. Check it and post it');
      await this.router.navigateByUrl(this.screen.billPage);
    });
  }

  cancel(row: Row): Promise<void> | void {
    if (!confirm(`Cancel ${row.number}? The stock movement is undone.`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${this.screen.url}/${row.id}/cancel`, { date: today() }));
      await this.load();
    });
  }

  private blank() {
    return { partyId: null as number | null, date: today(), deliveryNote: '', currencyCode: this.options()?.baseCurrency ?? 'USD', exchangeRate: null as number | null, warehouseId: null as number | null | undefined, lines: [this.blankLine()] };
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
