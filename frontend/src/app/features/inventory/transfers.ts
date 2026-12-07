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
import { Sheet, SheetData, money } from './sheet';
import { today } from './stock-documents';
import { TransferView, TransferDetail } from './transfer-view';

interface Row { id: number; number: string; date: string; fromBranchId: number; fromBranch: string; toBranchId: number; toBranch: string; reason: string; currencyCode: string | null; amount: number | null; value: number; status: string; receivedDate: string | null }
interface Choice { id: number; name: string }
interface Options { baseCurrency: string; currencies: { id: string; name: string }[]; branches: Choice[]; products: Choice[]; accounts: Choice[] }

export const TRANSFER_BADGE: Record<string, string> = { SENT: 'badge-amber', RECEIVED: 'badge-green', CANCELLED: 'badge-red', POSTED: 'badge-green' };
export const TRANSFER_STATUS: Record<string, string> = { SENT: 'In transit', RECEIVED: 'Received', CANCELLED: 'Cancelled', POSTED: 'Done' };

/** Stock or money sent between branches: incoming and outgoing. */
@Component({
  imports: [FormsModule, FormHead, Icon, Pager, DecimalPipe, Sheet, TransferView],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head [icon]="stock ? 'box' : 'cash'" [title]="stock ? 'Stock transfers' : 'Branch money transfers'"
        subtitle="The sending branch dispatches; the receiving branch confirms what arrived" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          @if (ownBranch) {
            <div class="inline-flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700" role="tablist">
              @for (t of tabs; track t.id) {
                <button type="button" role="tab" class="cursor-pointer px-4 py-2 font-medium" [attr.aria-selected]="direction === t.id"
                  [class]="direction === t.id ? 'bg-[var(--primary)] text-white' : ''" (click)="direction = t.id; page.set(0); load()">{{ t.label }}</button>
              }
            </div>
          }
          <input class="input mr-auto max-w-xs" placeholder="Search…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
          @if (canCreate) { <button class="btn" (click)="start()"><app-icon name="plus" /> New transfer</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Number</th><th class="p-3">Sent</th><th class="p-3">From → To</th><th class="p-3">Reason</th><th class="p-3 text-right">{{ stock ? 'Value' : 'Amount' }}</th><th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ r.number }}</td><td class="p-3">{{ r.date }}</td><td class="p-3">{{ r.fromBranch }} → {{ r.toBranch }}</td><td class="p-3">{{ r.reason }}</td>
                  <td class="p-3 text-right">{{ r.currencyCode }} {{ (r.amount ?? r.value) | number: '1.2-2' }}</td>
                  <td class="p-3"><span class="badge" [class]="badge[r.status]">{{ label[r.status] }}</span></td>
                  <td class="p-3 text-right whitespace-nowrap">
                    @if (r.status === 'SENT' && r.toBranchId === ownBranch && canReceive) { <button class="btn" (click)="open(r.id, true)">Receive</button> }
                    <button class="action" (click)="open(r.id)" aria-label="View"><app-icon name="eye" /></button>
                  </td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="7">Nothing here.</td></tr> }
            </tbody>
          </table>
        </div>
        <div class="mt-3"><app-pager [total]="total()" [page]="page()" (pageChange)="page.set($event); load()" [size]="size()" (sizeChange)="size.set($event); load()" /></div>
      </section>
    </div>

    @if (detail(); as d) {
      <app-transfer-view [detail]="d" [receiving]="receiving()" (closed)="detail.set(null)">
        @if (receiving()) {
          <div class="mt-4 grid gap-4 sm:grid-cols-3">
            <label><span class="label">Arrived on</span><input type="date" class="input" name="receivedOn" [(ngModel)]="arrival.date" /></label>
            @if (stock) {
              @for (l of d.lines; track l.id) {
                <label><span class="label">Arrived: {{ l.product }}</span><input type="number" min="0" [max]="l.quantity" step="any" class="input" [name]="'a' + l.id" [(ngModel)]="arrival.quantities[l.id]" [attr.aria-label]="'Quantity arrived: ' + l.product" /></label>
              }
            } @else {
              <label class="sm:col-span-2"><span class="label">Into account *</span>
                <select class="input" name="intoAccount" [(ngModel)]="arrival.accountId">
                  @for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                </select></label>
            }
          </div>
          @if (stock) { <p class="hint">Anything short is written off to stock adjustments.</p> }
        }
        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <button class="btn-light mr-auto" (click)="paper(d)">Print transfer note</button>
          @if (d.transfer.status === 'SENT') {
            @if (canReverse && (d.transfer.fromBranchId === ownBranch || d.transfer.toBranchId === ownBranch)) {
              <button class="btn-light" [disabled]="busy()" (click)="cancel(d)">{{ d.transfer.toBranchId === ownBranch ? 'Refuse' : 'Cancel transfer' }}</button>
            }
            @if (d.transfer.toBranchId === ownBranch && canReceive) {
              <button class="btn" [disabled]="busy()" (click)="receiving() ? receive(d) : startReceiving(d)">{{ receiving() ? 'Confirm receipt' : 'Receive' }}</button>
            }
          }
        </div>
      </app-transfer-view>
    }

    @if (editing() && options(); as o) {
      <div class="modal-backdrop">
        <form class="modal max-w-3xl" (ngSubmit)="send()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon [name]="stock ? 'box' : 'cash'" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">New transfer</h2><p class="text-sm text-white/80">It leaves this branch now and waits for the other to receive it</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="space-y-4 overflow-y-auto p-6">
            <div class="grid gap-4 sm:grid-cols-3">
              <label><span class="label">Date *</span><input type="date" class="input" name="date" [(ngModel)]="form.date" required /></label>
              <label><span class="label">Send to *</span>
                <select class="input" name="toBranchId" [(ngModel)]="form.toBranchId" required>
                  @for (b of o.branches; track b.id) { @if (b.id !== ownBranch) { <option [ngValue]="b.id">{{ b.name }}</option> } }
                </select></label>
              <label><span class="label">Reason *</span><input class="input" name="reason" [(ngModel)]="form.reason" required maxlength="250" /></label>
            </div>
            @if (stock) {
              @for (l of form.lines; track $index; let i = $index) {
                <div class="flex items-end gap-2">
                  <label class="flex-1"><span class="label">Product</span>
                    <select class="input" [name]="'product' + i" [attr.name]="'product' + i" [(ngModel)]="l.productId" required>
                      @for (p of o.products; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
                    </select></label>
                  <label class="w-32"><span class="label">Quantity</span><input type="number" step="any" min="0" class="input" [name]="'quantity' + i" [attr.name]="'quantity' + i" [(ngModel)]="l.quantity" required /></label>
                  <button type="button" class="action mb-0.5" (click)="form.lines.splice(i, 1)" [disabled]="form.lines.length === 1" aria-label="Remove line"><app-icon name="trash" /></button>
                </div>
              }
              <button type="button" class="btn-light" (click)="form.lines.push({ productId: null, quantity: null })"><app-icon name="plus" /> Add line</button>
            } @else {
              <div class="grid gap-4 sm:grid-cols-3">
                <label class="sm:col-span-3"><span class="label">From account *</span>
                  <select class="input" name="accountId" [(ngModel)]="form.accountId" required>
                    @for (a of o.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                  </select></label>
                <label><span class="label">Currency</span>
                  <select class="input" name="currencyCode" [(ngModel)]="form.currencyCode">
                    @for (c of o.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }
                  </select></label>
                <label><span class="label">Amount *</span><input type="number" step="any" min="0" class="input" name="amount" [(ngModel)]="form.amount" required /></label>
                @if (form.currencyCode !== o.baseCurrency) {
                  <label><span class="label">Exchange rate</span><input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="form.exchangeRate" placeholder="From rates" /></label>
                }
              </div>
            }
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button>
            <button class="btn" [disabled]="busy()">Send</button>
          </div>
        </form>
      </div>
    }

    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class Transfers implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly stock = inject(ActivatedRoute).snapshot.data['type'] === 'stock';
  private readonly url = `/api/transfers/${this.stock ? 'stock' : 'money'}`;
  private readonly code = this.stock ? 'INV.TRANSFER' : 'CSH.BRANCH';
  readonly canCreate = this.session.can(this.code + '.CREATE');
  readonly canReceive = this.session.can(this.code + '.RECEIVE');
  readonly canReverse = this.session.can(this.code + '.REVERSE');
  readonly ownBranch = this.session.me()?.branchId;
  readonly badge = TRANSFER_BADGE;
  readonly label = TRANSFER_STATUS;
  readonly tabs = [{ id: 'in', label: 'Incoming' }, { id: 'out', label: 'Outgoing' }, { id: '', label: 'All' }];

  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(20);
  readonly options = signal<Options | null>(null);
  readonly detail = signal<TransferDetail | null>(null);
  readonly receiving = signal(false);
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly sheet = signal<SheetData | null>(null);
  direction = '';
  q = '';
  form = this.blank();
  arrival = { date: today(), accountId: null as number | null, quantities: {} as Record<number, number> };

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.options.set(await firstValueFrom(this.http.get<Options>(this.url + '/options')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('direction', this.direction).set('q', this.q).set('page', this.page()).set('size', this.size());
      const result = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>(this.url, { params }));
      this.rows.set(result.items);
      this.total.set(result.total);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  start(): void {
    this.form = this.blank();
    this.editing.set(true);
  }

  async open(id: number, receive = false): Promise<void> {
    try {
      const detail = await firstValueFrom(this.http.get<TransferDetail>(`${this.url}/${id}`));
      this.receiving.set(false);
      this.detail.set(detail);
      if (receive) this.startReceiving(detail);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  startReceiving(d: TransferDetail): void {
    this.arrival = { date: today(), accountId: null, quantities: Object.fromEntries(d.lines.map(l => [l.id, l.quantity])) };
    this.receiving.set(true);
  }

  send(): Promise<void> {
    return this.run(async () => {
      const f = this.form;
      await firstValueFrom(this.http.post(this.url, this.stock
        ? { date: f.date, toBranchId: f.toBranchId, reason: f.reason, lines: f.lines }
        : { date: f.date, toBranchId: f.toBranchId, reason: f.reason, accountId: f.accountId, currencyCode: f.currencyCode, amount: f.amount, exchangeRate: f.exchangeRate }));
      this.editing.set(false);
      this.toast.success('Sent');
    });
  }

  receive(d: TransferDetail): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${this.url}/${d.transfer.id}/receive`, {
        date: this.arrival.date, accountId: this.arrival.accountId,
        lines: d.lines.map(l => ({ lineId: l.id, quantity: this.arrival.quantities[l.id] || 0 })),
      }));
      this.toast.success('Received');
      await this.open(d.transfer.id);
    });
  }

  cancel(d: TransferDetail): Promise<void> | void {
    if (!confirm(`Cancel ${d.transfer.number}? It goes back to the sending branch.`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`${this.url}/${d.transfer.id}/cancel`, { date: today() }));
      await this.open(d.transfer.id);
    });
  }

  paper(d: TransferDetail): void {
    const t = d.transfer;
    this.sheet.set({
      title: this.stock ? 'Stock transfer note' : 'Money transfer note', number: t.number, party: ['To branch', t.toBranch],
      facts: [['From', t.fromBranch], ['Sent', t.date], ['Received', t.receivedDate ?? '']],
      headings: this.stock ? ['Item', 'Sent', 'Received'] : ['Details', 'Amount'],
      rows: this.stock ? d.lines.map(l => [l.product, l.quantity, l.received ?? '']) : [[t.reason, `${t.currencyCode} ${money(t.amount!)}`]],
      totals: [], notes: this.stock ? t.reason : null, signature: 'Received by',
    });
  }

  private blank() {
    return { date: today(), toBranchId: null as number | null, reason: '', lines: [{ productId: null as number | null, quantity: null as number | null }],
      accountId: null as number | null, currencyCode: this.options()?.baseCurrency ?? 'USD', amount: null as number | null, exchangeRate: null as number | null };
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
