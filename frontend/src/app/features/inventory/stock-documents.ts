import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Pager } from '../../shared/pager';
import { Toast } from '../../shared/toast';

interface Row { id: number; number: string; date: string; branch: string; toBranch: string | null; reason: string; value: number; status: string }
interface Choice { id: number; name: string }
interface Line { productId: number | null; quantity: number | null; unitCost: number | null }

/** Stock adjustments and branch transfers: the same list and form with one field different. */
@Component({
  imports: [FormsModule, FormHead, Icon, Pager, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="box" [title]="transfer ? 'Stock transfers' : 'Stock adjustments'"
        [subtitle]="transfer ? 'Move stock from the branch you are in to another' : 'Opening stock, counts, damage and losses'" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <input class="input mr-auto max-w-sm" placeholder="Search…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
          @if (canCreate) { <button class="btn" (click)="start()"><app-icon name="plus" /> New {{ transfer ? 'transfer' : 'adjustment' }}</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Number</th><th class="p-3">Date</th><th class="p-3">{{ transfer ? 'From → To' : 'Branch' }}</th><th class="p-3">Reason</th><th class="p-3 text-right">Value</th><th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ r.number }}</td><td class="p-3">{{ r.date }}</td>
                  <td class="p-3">{{ r.branch }} @if (r.toBranch) { → {{ r.toBranch }} }</td>
                  <td class="p-3">{{ r.reason }}</td><td class="p-3 text-right">{{ r.value | number: '1.2-2' }}</td>
                  <td class="p-3"><span class="badge" [class]="r.status === 'POSTED' ? 'badge-green' : 'badge-red'">{{ r.status }}</span></td>
                  <td class="p-3 text-right">
                    @if (canReverse && r.status === 'POSTED') { <button class="action" (click)="cancel(r)" aria-label="Cancel"><app-icon name="ban" /></button> }
                  </td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="7">Nothing yet.</td></tr> }
            </tbody>
          </table>
        </div>
        <div class="mt-3"><app-pager [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" /></div>
      </section>
    </div>

    @if (editing()) {
      <div class="modal-backdrop">
        <form class="modal max-w-3xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="box" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">New {{ transfer ? 'transfer' : 'adjustment' }}</h2>
              <p class="text-sm text-white/80">{{ transfer ? 'Stock leaves at its average cost' : 'Use a minus sign to take stock out' }}</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="space-y-4 overflow-y-auto p-6">
            <div class="grid gap-4 sm:grid-cols-3">
              <label><span class="label">Date *</span><input type="date" class="input" name="date" [(ngModel)]="form.date" required /></label>
              @if (transfer) {
                <label><span class="label">Send to *</span>
                  <select class="input" name="toBranchId" [(ngModel)]="form.toBranchId" required>
                    @for (b of branches(); track b.id) { @if (b.id !== ownBranch) { <option [ngValue]="b.id">{{ b.name }}</option> } }
                  </select></label>
              }
              <label [class.sm:col-span-2]="!transfer"><span class="label">Reason *</span><input class="input" name="reason" [(ngModel)]="form.reason" required maxlength="250" /></label>
            </div>
            @if (!transfer) {
              <label class="flex items-center gap-2"><input type="checkbox" name="opening" [(ngModel)]="form.opening" /> This is opening stock (posts against opening balances)</label>
            }
            @for (l of form.lines; track $index; let i = $index) {
              <div class="flex flex-wrap items-end gap-2">
                <label class="min-w-48 flex-1"><span class="label">Product</span>
                  <select class="input" [name]="'product' + i" [attr.name]="'product' + i" [(ngModel)]="l.productId" required>
                    @for (p of products(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
                  </select></label>
                <label class="w-28"><span class="label">Quantity</span><input type="number" step="any" class="input" [name]="'quantity' + i" [attr.name]="'quantity' + i" [(ngModel)]="l.quantity" required /></label>
                @if (!transfer) {
                  <label class="w-32"><span class="label">Unit cost</span><input type="number" step="any" min="0" class="input" [name]="'cost' + i" [attr.name]="'cost' + i" [(ngModel)]="l.unitCost" placeholder="Average" /></label>
                }
                <button type="button" class="action mb-0.5" (click)="form.lines.splice(i, 1)" [disabled]="form.lines.length === 1" aria-label="Remove line"><app-icon name="trash" /></button>
              </div>
            }
            <button type="button" class="btn-light" (click)="form.lines.push({ productId: null, quantity: null, unitCost: null })"><app-icon name="plus" /> Add line</button>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button>
            <button class="btn" [disabled]="busy()">Post</button>
          </div>
        </form>
      </div>
    }
  `,
})
export class StockDocuments implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly transfer = inject(ActivatedRoute).snapshot.data['kind'] === 'transfers';
  private readonly code = this.transfer ? 'INV.TRANSFER' : 'INV.ADJUST';
  private readonly url = `/api/stock/${this.transfer ? 'transfers' : 'adjustments'}`;
  readonly canCreate = this.session.can(this.code + '.CREATE');
  readonly canReverse = this.session.can(this.code + '.REVERSE');
  readonly ownBranch = this.session.me()?.branchId;

  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(20);
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly products = signal<Choice[]>([]);
  readonly branches = signal<Choice[]>([]);
  q = '';
  form = this.blank();

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      const options = await firstValueFrom(this.http.get<{ products: Choice[]; branches: Choice[] }>('/api/stock/options'));
      this.products.set(options.products);
      this.branches.set(options.branches);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  start(): void {
    this.form = this.blank();
    this.editing.set(true);
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('q', this.q).set('page', this.page()).set('size', this.size());
      const result = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>(this.url, { params }));
      this.rows.set(result.items);
      this.total.set(result.total);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  save(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(this.url, this.form));
      this.editing.set(false);
      this.toast.success('Posted');
    });
  }

  cancel(row: Row): Promise<void> | void {
    if (!confirm(`Cancel ${row.number}? The stock is put back.`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${this.url}/${row.id}/cancel`, { date: today() }));
      this.toast.success('Cancelled');
    });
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

  private blank() {
    return { date: today(), toBranchId: null as number | null, reason: '', opening: false, lines: [{ productId: null, quantity: null, unitCost: null }] as Line[] };
  }
}

/** Today in the user's own time zone. */
export function today(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
