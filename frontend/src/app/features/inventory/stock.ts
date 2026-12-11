import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';

interface OnHand { productId: number; code: string; name: string; unit: string | null; quantity: number; value: number; reserved: number; available: number; reorderLevel: number | null }
interface Movement { date: string; branch: string; type: string; number: string; reversal: boolean; quantity: number; value: number; balance: number }

@Component({
  imports: [FormsModule, FormHead, Icon, Pager, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="box" title="Stock on hand" subtitle="Quantities and values at average cost, for the branch you are viewing" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input max-w-sm" placeholder="Search code or name…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
          <label class="flex items-center gap-2"><input type="checkbox" name="low" [(ngModel)]="low" (change)="page.set(0); load()" /> Only at or below reorder level</label>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Code</th><th class="p-3">Product</th><th class="p-3 text-right">On hand</th><th class="p-3 text-right">Kept for orders</th><th class="p-3 text-right">Available</th><th class="p-3 text-right">Average cost</th><th class="p-3 text-right">Value</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.productId) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3">{{ r.code }}</td>
                  <td class="p-3 font-medium">{{ r.name }}
                    @if (r.reorderLevel !== null && r.quantity <= r.reorderLevel) { <span class="badge badge-amber ml-1">Reorder</span> }</td>
                  <td class="p-3 text-right">{{ r.quantity | number }} {{ r.unit }}</td>
                  <td class="p-3 text-right">@if (r.reserved > 0) { <button class="underline" (click)="holds(r)">{{ r.reserved | number }}</button> } @else { — }</td>
                  <td class="p-3 text-right font-medium" [class.text-red-600]="r.available < 0">{{ r.available | number }}</td>
                  <td class="p-3 text-right">{{ r.quantity ? (r.value / r.quantity | number: '1.2-4') : '—' }}</td>
                  <td class="p-3 text-right">{{ r.value | number: '1.2-2' }}</td>
                  <td class="p-3 text-right"><button class="action" (click)="open(r)" aria-label="Movements"><app-icon name="eye" /></button></td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="8">No stocked products. Turn on "Track stock" on a product to see it here.</td></tr> }
            </tbody>
          </table>
        </div>
        <div class="mt-3"><app-pager [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" /></div>
      </section>
    </div>

    @if (held(); as h) {
      <div class="modal-backdrop">
        <div class="modal max-w-3xl" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="box" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ h.name }}</h2><p class="text-sm text-white/80">Kept back for confirmed customer orders</p></div>
            <button class="modal-close" (click)="held.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-4">
            <table class="w-full text-left text-xs">
              <thead class="grid-head"><tr><th class="p-2">Order</th><th class="p-2">Customer</th><th class="p-2">Branch</th><th class="p-2">Due</th><th class="p-2 text-right">Ordered</th><th class="p-2 text-right">Delivered</th><th class="p-2 text-right">Kept back</th></tr></thead>
              <tbody>
                @for (o of orders(); track o.orderId) {
                  <tr class="border-b border-slate-100 dark:border-slate-800"><td class="p-2">{{ o.number }}</td><td class="p-2">{{ o.customer }}</td><td class="p-2">{{ o.branch }}</td><td class="p-2">{{ o.expectedDate || '—' }}</td>
                    <td class="p-2 text-right">{{ o.ordered | number }}</td><td class="p-2 text-right">{{ o.delivered | number }}</td><td class="p-2 text-right font-medium">{{ o.held | number }}</td></tr>
                } @empty { <tr><td class="p-3 text-slate-500" colspan="7">No confirmed orders are holding this back.</td></tr> }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    }

    @if (product(); as p) {
      <div class="modal-backdrop">
        <div class="modal max-w-3xl" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="box" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ p.name }}</h2><p class="text-sm text-white/80">Latest 200 movements</p></div>
            <button class="modal-close" (click)="product.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-4">
            <table class="w-full text-left text-xs">
              <thead class="grid-head"><tr><th class="p-2">Date</th><th class="p-2">Document</th><th class="p-2">Branch</th><th class="p-2 text-right">Quantity</th><th class="p-2 text-right">Value</th><th class="p-2 text-right">Balance</th></tr></thead>
              <tbody>
                @for (m of movements(); track $index) {
                  <tr class="border-b border-slate-100 dark:border-slate-800">
                    <td class="p-2">{{ m.date }}</td>
                    <td class="p-2">{{ m.number }} <span class="text-slate-400">{{ label(m) }}</span></td>
                    <td class="p-2">{{ m.branch }}</td>
                    <td class="p-2 text-right font-medium" [class]="m.quantity < 0 ? 'text-red-600' : 'text-emerald-600'">{{ m.quantity | number }}</td>
                    <td class="p-2 text-right">{{ m.value | number: '1.2-2' }}</td>
                    <td class="p-2 text-right">{{ m.balance | number }}</td>
                  </tr>
                } @empty { <tr><td class="p-3 text-slate-500" colspan="6">Nothing has moved yet.</td></tr> }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    }
  `,
})
export class Stock implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly rows = signal<OnHand[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(20);
  readonly product = signal<OnHand | null>(null);
  readonly movements = signal<Movement[]>([]);
  readonly held = signal<OnHand | null>(null);
  readonly orders = signal<{ orderId: number; number: string; customer: string; branch: string; expectedDate: string | null; ordered: number; delivered: number; held: number }[]>([]);
  q = '';
  low = false;

  ngOnInit(): void {
    this.load();
  }

  label(m: Movement): string {
    return (m.reversal ? 'cancelled ' : '') + m.type.replace(/_/g, ' ').toLowerCase();
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('q', this.q).set('page', this.page()).set('size', this.size()).set('f_low', this.low);
      const result = await firstValueFrom(this.http.get<{ items: OnHand[]; total: number }>('/api/stock', { params }));
      this.rows.set(result.items);
      this.total.set(result.total);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async holds(row: OnHand): Promise<void> {
    this.orders.set([]);
    this.held.set(row);
    try {
      this.orders.set(await firstValueFrom(this.http.get<any[]>(`/api/stock/${row.productId}/reservations`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async open(row: OnHand): Promise<void> {
    this.movements.set([]);
    this.product.set(row);
    try {
      this.movements.set(await firstValueFrom(this.http.get<Movement[]>(`/api/stock/${row.productId}/movements`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
