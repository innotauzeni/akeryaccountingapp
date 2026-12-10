import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface Material { productId: number; code: string; product: string; unit: string | null; needed: number; onHand: number; onOrder: number; toBuy: number; orders: number }
interface Plan { orders: number; materials: Material[] }
interface Variance { number: string; date: string; product: string; made: number; standardUnit: number; actualUnit: number; standardTotal: number; actualTotal: number; variance: number }
interface Variances { orders: Variance[]; variance: number }

/** What the planned production orders need, what to buy, and how finished orders cost against their standard. */
@Component({
  imports: [FormsModule, DecimalPipe],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto"><h1 class="text-2xl font-bold">Material planning</h1>
        <p class="text-slate-500">What your planned orders need, what you have and have ordered, and what is left to buy</p></div>
      <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" /></label>
      <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" /></label>
      <button class="btn" (click)="load()">Show</button>
    </div>
    @if (plan(); as p) {
      <p class="mb-2 text-slate-500">{{ p.orders }} planned order{{ p.orders === 1 ? '' : 's' }} start in this period. Needs include the waste allowance on each recipe.</p>
      <div class="card mb-6 overflow-x-auto !p-0">
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Material</th><th class="px-3 py-2 text-right">Needed</th><th class="px-3 py-2 text-right">In stock</th><th class="px-3 py-2 text-right">On order</th><th class="px-3 py-2 text-right">To buy</th></tr></thead>
          <tbody>
            @for (m of p.materials; track m.productId) {
              <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-1.5">{{ m.code }} {{ m.product }} @if (m.unit) { <span class="text-slate-400">({{ m.unit }})</span> }</td>
                <td class="px-3 py-1.5 text-right">{{ m.needed | number: '1.0-4' }}</td><td class="px-3 py-1.5 text-right">{{ m.onHand | number: '1.0-4' }}</td><td class="px-3 py-1.5 text-right">{{ m.onOrder | number: '1.0-4' }}</td>
                <td class="px-3 py-1.5 text-right font-bold" [class.text-red-600]="m.toBuy > 0" [class.text-emerald-600]="m.toBuy === 0">{{ m.toBuy | number: '1.0-4' }}</td></tr>
            } @empty { <tr><td colspan="5" class="px-3 py-10 text-center text-slate-400">No planned orders in this period</td></tr> }
          </tbody>
        </table>
      </div>
    }
    @if (variances(); as v) {
      <h2 class="mb-2 text-lg font-bold">Cost against standard</h2>
      <p class="mb-2 text-slate-500">Orders finished in the 90 days before the start date above, whose recipe has a standard cost. A positive variance means it cost more than it should have.</p>
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Order</th><th class="px-3 py-2">Finished</th><th class="px-3 py-2">Product</th><th class="px-3 py-2 text-right">Made</th><th class="px-3 py-2 text-right">Standard unit</th><th class="px-3 py-2 text-right">Actual unit</th><th class="px-3 py-2 text-right">Standard total</th><th class="px-3 py-2 text-right">Actual total</th><th class="px-3 py-2 text-right">Variance</th></tr></thead>
          <tbody>
            @for (o of v.orders; track o.number) {
              <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-1.5">{{ o.number }}</td><td class="px-3 py-1.5">{{ o.date }}</td><td class="px-3 py-1.5">{{ o.product }}</td>
                <td class="px-3 py-1.5 text-right">{{ o.made | number: '1.0-4' }}</td><td class="px-3 py-1.5 text-right">{{ o.standardUnit | number: '1.2-4' }}</td><td class="px-3 py-1.5 text-right">{{ o.actualUnit | number: '1.2-4' }}</td>
                <td class="px-3 py-1.5 text-right">{{ o.standardTotal | number: '1.2-2' }}</td><td class="px-3 py-1.5 text-right">{{ o.actualTotal | number: '1.2-2' }}</td>
                <td class="px-3 py-1.5 text-right font-medium" [class.text-red-600]="o.variance > 0" [class.text-emerald-600]="o.variance < 0">{{ o.variance | number: '1.2-2' }}</td></tr>
            } @empty { <tr><td colspan="9" class="px-3 py-10 text-center text-slate-400">No finished orders with a standard cost</td></tr> }
            @if (v.orders.length) { <tr class="border-t-2 border-slate-400 font-bold"><td class="px-3 py-2" colspan="8">Total variance</td><td class="px-3 py-2 text-right">{{ v.variance | number: '1.2-2' }}</td></tr> }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class MaterialPlanning implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly plan = signal<Plan | null>(null);
  readonly variances = signal<Variances | null>(null);
  from = today();
  to = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    try {
      const params = { from: this.from, to: this.to };
      this.plan.set(await firstValueFrom(this.http.get<Plan>('/api/manufacturing/requirements', { params })));
      const back = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
      this.variances.set(await firstValueFrom(this.http.get<Variances>('/api/manufacturing/variances', { params: { from: back, to: this.from } })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
