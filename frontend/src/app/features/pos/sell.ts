import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { money, Sheet, SheetData } from '../inventory/sheet';
import { receipt, Till } from './receipt';

interface Product { id: number; code: string; name: string; barcode: string | null; price: number; trackStock: boolean; taxRate: number; quantity: number | null; category: string | null; hsCode: string | null }
interface Line { product: Product; quantity: number; unitPrice: number; discount: number }
interface Summary { cash: { currency: string; opening: number; expected: number }[]; methods: { method: string; currency: string; amount: number }[]; sales: { id: number; number: string; currency: string; total: number; voided: boolean; createdAt: string; fiscalised: number | boolean }[] }

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The selling screen: pick or scan, take the money, print the slip. */
@Component({
  imports: [FormsModule, DecimalPipe, RouterLink, Icon, Sheet],
  template: `
    @if (!till()) {
      <div class="page-head"><div class="mr-auto"><h1 class="text-2xl font-bold">Point of sale</h1><p class="text-slate-500">Choose a till</p></div>
        @if (session.can('POS.TILL.VIEW')) { <a class="btn-light" routerLink="/pos/tills">Tills & cash-up</a> }</div>
      @if (!session.me()?.branchId) { <p class="card py-10 text-center text-slate-500">Choose a branch at the top right: a till sells from one branch.</p> }
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        @for (t of tills(); track t.id) {
          <button class="card cursor-pointer text-left transition hover:shadow-lg" (click)="choose(t)">
            <div class="text-lg font-bold">{{ t.name }}</div>
            <span class="badge" [class]="t.shiftId ? 'badge-green' : ''">{{ t.shiftId ? 'Open · ' + t.openedBy : 'Closed' }}</span>
          </button>
        } @empty { @if (session.me()?.branchId) { <p class="card col-span-full py-10 text-center text-slate-500">No till in this branch yet. Add one under Tills & Cash-up.</p> } }
      </div>
    } @else if (!till()!.shiftId) {
      <form class="card mx-auto max-w-md space-y-3" (ngSubmit)="open()">
        <h2 class="text-lg font-bold">Open {{ till()!.name }}</h2>
        <label class="block"><span class="label">{{ base() }} already in the drawer (float)</span><input type="number" step="any" min="0" class="input" name="float" [(ngModel)]="openingFloat" required autofocus /></label>
        @for (c of till()!.otherCash; track c.currencyCode) {
          <label class="block"><span class="label">{{ c.currencyCode }} already in the drawer</span><input type="number" step="any" min="0" class="input" [name]="'float' + c.currencyCode" [attr.name]="'float' + c.currencyCode" [(ngModel)]="floats[c.currencyCode]" /></label>
        }
        <div class="flex justify-end gap-2"><button type="button" class="btn-light" (click)="till.set(null)">Back</button><button class="btn">Open till</button></div>
      </form>
    } @else {
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <button class="btn-light" (click)="till.set(null)">← Tills</button>
        <strong class="text-lg">{{ till()!.name }}</strong>
        <span class="badge mr-auto" [class]="fiscalDevice() ? 'badge-green' : ''">{{ fiscalDevice() ? 'Fiscalising with ZIMRA' : 'Not fiscalising' }}</span>
        <button class="btn-light" (click)="showShift()">Sales & cash-up</button>
      </div>
      <div class="grid items-start gap-4 lg:grid-cols-[1fr_26rem]">
        <div>
          <input #search class="input !py-3 text-lg" placeholder="Scan a barcode or type a name or code, then Enter" aria-label="Find a product" [ngModel]="query()" (ngModelChange)="query.set($event)" (keydown.enter)="enter()" />
          <div class="mt-3 grid max-h-[65vh] gap-2 overflow-y-auto sm:grid-cols-2 xl:grid-cols-3">
            @for (p of found(); track p.id) {
              <button class="card cursor-pointer !p-3 text-left transition hover:border-[var(--primary)] hover:shadow-md" (click)="add(p)">
                <div class="font-semibold">{{ p.name }}</div>
                <div class="text-xs text-slate-400">{{ p.code }}@if (p.trackStock) { · <span [class.text-red-600]="(p.quantity ?? 0) <= 0">{{ p.quantity ?? 0 | number }} in stock</span> }</div>
                <div class="mt-1 text-lg font-bold tabular-nums">{{ priceOf(p) | number: '1.2-2' }}</div>
                @if (needsHsCode() && !p.hsCode) { <span class="badge badge-red">No HS code: cannot be fiscalised</span> }
              </button>
            } @empty { <p class="col-span-full py-8 text-center text-slate-400">No product matches</p> }
          </div>
        </div>

        <div class="card !p-0">
          @if (currencies().length > 1) {
            <div class="flex gap-1 border-b border-slate-200 p-2 dark:border-slate-700" role="group" aria-label="Sale currency">
              @for (c of currencies(); track c.code) { <button class="flex-1" [class]="currency() === c.code ? 'btn' : 'btn-light'" [attr.aria-pressed]="currency() === c.code" (click)="useCurrency(c.code)">{{ c.code }}</button> }
            </div>
          }
          <div class="max-h-[38vh] overflow-y-auto">
            @for (l of cart(); track l.product.id) {
              <div class="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                <div class="flex items-center gap-2">
                  <div class="mr-auto min-w-0 truncate font-medium">{{ l.product.name }}</div>
                  <div class="font-semibold tabular-nums">{{ gross(l) | number: '1.2-2' }}</div>
                  <button class="btn-icon !p-1 !text-red-600" aria-label="Remove" (click)="remove(l)">×</button>
                </div>
                <div class="mt-1 flex items-center gap-1 text-xs text-slate-500">
                  <button class="btn-light !px-2.5 !py-1" aria-label="One less" (click)="change(l, 'quantity', l.quantity - 1)">−</button>
                  <input type="number" step="any" min="0" class="input !w-16 !px-1 !py-1 text-center" aria-label="Quantity" [ngModel]="l.quantity" (ngModelChange)="change(l, 'quantity', $event)" />
                  <button class="btn-light !px-2.5 !py-1" aria-label="One more" (click)="change(l, 'quantity', l.quantity + 1)">+</button>
                  <span class="ml-2">&#64;</span>
                  @if (mayPrice) {
                    <input type="number" step="any" min="0" class="input !w-20 !px-1 !py-1 text-right" aria-label="Price" [ngModel]="l.unitPrice" (ngModelChange)="change(l, 'unitPrice', $event)" />
                    <span class="ml-2">less</span><input type="number" step="any" min="0" max="100" class="input !w-14 !px-1 !py-1 text-right" aria-label="Discount percent" [ngModel]="l.discount" (ngModelChange)="change(l, 'discount', $event)" />%
                  } @else { <span>{{ l.unitPrice | number: '1.2-2' }} each</span> }
                </div>
              </div>
            } @empty { <p class="px-3 py-10 text-center text-slate-400">The sale is empty</p> }
          </div>
          <div class="space-y-2 border-t-2 border-slate-200 p-3 dark:border-slate-700">
            <div class="flex justify-between text-slate-500"><span>Tax {{ till()!.pricesIncludeTax ? '(included)' : '' }}</span><span class="tabular-nums">{{ totals().tax | number: '1.2-2' }}</span></div>
            <div class="flex justify-between text-3xl font-bold"><span>{{ currency() }}</span><span class="tabular-nums">{{ totals().total | number: '1.2-2' }}</span></div>
            <label class="block"><span class="label">Customer</span><select class="input" name="customer" [(ngModel)]="customerId"><option [ngValue]="null">Walk-in</option>@for (c of customers(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
            @for (m of tenders(); track m) {
              <div class="flex items-center gap-2"><span class="w-28">{{ m }}</span>
                <input type="number" step="any" min="0" class="input text-right" [attr.aria-label]="m + ' received'" [ngModel]="paid()[m] ?? null" (ngModelChange)="pay(m, $event)" />
                <button class="btn-light !px-2" (click)="exact(m)">Exact</button></div>
            }
            <div class="flex justify-between text-lg font-semibold" [class.text-red-600]="balance() < 0" [class.text-emerald-600]="balance() >= 0">
              <span>{{ balance() < 0 ? 'Still due' : 'Change' }}</span><span class="tabular-nums">{{ abs(balance()) | number: '1.2-2' }}</span></div>
            <button class="btn w-full !py-3 text-lg" [disabled]="!cart().length || balance() < 0 || busy()" (click)="complete()">{{ busy() ? 'Working…' : 'Complete sale' }}</button>
          </div>
        </div>
      </div>

      @if (shift(); as s) {
        <div class="modal-backdrop">
          <div class="modal max-w-2xl" role="dialog" aria-modal="true" aria-label="Sales and cash-up">
            <div class="modal-head"><h2 class="mr-auto text-xl font-bold">{{ till()!.name }}: this shift</h2><button class="modal-close" aria-label="Close" (click)="shift.set(null)"><app-icon name="x" class="!h-5 !w-5" /></button></div>
            <div class="space-y-4 overflow-y-auto px-6 py-5">
              <div class="grid gap-2 sm:grid-cols-3">
                @for (m of s.methods; track m.method + m.currency) { <div class="card"><div class="text-slate-500">{{ m.method }} sales, {{ m.currency }}</div><div class="text-xl font-bold">{{ m.amount | number: '1.2-2' }}</div></div> }
                @for (d of s.cash; track d.currency) {
                  <div class="card !border-[var(--primary)]"><div class="text-slate-500">{{ d.currency }} drawer should hold</div><div class="text-xl font-bold">{{ d.expected | number: '1.2-2' }}</div><div class="text-xs text-slate-400">float {{ d.opening | number: '1.2-2' }}</div></div>
                }
              </div>
              <table class="w-full text-left">
                <tbody>
                  @for (x of s.sales; track x.id) {
                    <tr class="border-b border-slate-100 dark:border-slate-800" [class.line-through]="x.voided">
                      <td class="py-1.5">{{ x.number }}</td><td class="py-1.5 text-right tabular-nums">{{ x.currency }} {{ x.total | number: '1.2-2' }}</td>
                      <td class="py-1.5 text-right whitespace-nowrap">
                        <button class="btn-light !py-1" (click)="slip(x.id)">Slip</button>
                        @if (!x.voided && !x.fiscalised) {
                          @if (fiscalDevice()) { <button class="btn-light !py-1" (click)="retryFiscal(x.id)">Fiscalise</button> }
                          @if (session.can('POS.SALE.REVERSE')) { <button class="btn-light !py-1 !text-red-600" (click)="voidSale(x.id)">Void</button> }
                        }
                      </td>
                    </tr>
                  } @empty { <tr><td class="py-3 text-slate-400">No sales yet</td></tr> }
                </tbody>
              </table>
              <form class="flex flex-wrap items-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700" (ngSubmit)="closeShift()">
                <label><span class="label">{{ base() }} counted</span><input type="number" step="any" min="0" class="input !w-32" name="counted" [(ngModel)]="counted" required /></label>
                @for (d of s.cash.slice(1); track d.currency) {
                  <label><span class="label">{{ d.currency }} counted</span><input type="number" step="any" min="0" class="input !w-32" [name]="'counted' + d.currency" [attr.name]="'counted' + d.currency" [(ngModel)]="countedOther[d.currency]" required /></label>
                }
                <label class="flex-1"><span class="label">Note</span><input class="input" name="note" [(ngModel)]="note" maxlength="250" /></label>
                <button class="btn" [disabled]="counted === null">Cash up and close</button>
              </form>
            </div>
          </div>
        </div>
      }
    }
    @if (printing(); as data) { <app-sheet [data]="data" (closed)="closeSlip()" /> }
  `,
})
export class Sell implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');

  readonly mayPrice = this.session.can('POS.SALE.EDIT');
  readonly tills = signal<Till[]>([]);
  readonly till = signal<Till | null>(null);
  readonly products = signal<Product[]>([]);
  readonly methods = signal<{ name: string; currency: string | null }[]>([]);
  readonly currencies = signal<{ code: string; rate: number }[]>([]);
  private readonly chosenCurrency = signal('');
  readonly customers = signal<{ id: number; name: string }[]>([]);
  readonly cart = signal<Line[]>([]);
  readonly paid = signal<Record<string, number>>({});
  readonly query = signal('');
  readonly busy = signal(false);
  readonly shift = signal<Summary | null>(null);
  readonly printing = signal<SheetData | null>(null);
  readonly fiscalDevice = signal(false);
  readonly needsHsCode = signal(false);
  readonly base = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.baseCurrency ?? '');
  readonly currency = computed(() => this.chosenCurrency() || this.base());
  readonly rate = computed(() => this.currencies().find(c => c.code === this.currency())?.rate ?? 1);
  readonly tenders = computed(() => ['Cash', ...this.methods().filter(m => m.name !== 'Cash' && (!m.currency || m.currency === this.currency())).map(m => m.name)]);
  readonly found = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.products().filter(p => !q || `${p.name} ${p.code} ${p.barcode ?? ''}`.toLowerCase().includes(q)).slice(0, 60);
  });
  /** Rounded line by line, as the invoice is. */
  readonly totals = computed(() => {
    const inclusive = this.till()?.pricesIncludeTax;
    let total = 0, tax = 0;
    for (const l of this.cart()) {
      const amount = this.gross(l);
      const t = cents(inclusive ? (amount * l.product.taxRate) / (100 + l.product.taxRate) : (amount * l.product.taxRate) / 100);
      tax += t;
      total += inclusive ? amount : amount + t;
    }
    return { total: cents(total), tax: cents(tax) };
  });
  readonly balance = computed(() => cents(Object.values(this.paid()).reduce((a, b) => a + (b || 0), 0) - this.totals().total));

  openingFloat = 0;
  floats: Record<string, number> = {};
  countedOther: Record<string, number> = {};
  customerId: number | null = null;
  counted: number | null = null;
  note = '';
  /** Stays the same until the sale succeeds, so pressing twice cannot sell twice. */
  private reference = crypto.randomUUID();

  ngOnInit(): void {
    this.run(async () => {
      await this.loadTills();
      const open = this.tills().filter(t => t.shiftId);
      if (open.length === 1 && this.tills().length === 1) await this.choose(open[0]);
    });
  }

  private async loadTills(): Promise<void> {
    const all = (await firstValueFrom(this.http.get<{ tills: Till[] }>('/api/pos/tills'))).tills.filter(t => t.active);
    this.tills.set(this.session.me()?.branchId ? all : []);
    const current = this.till();
    if (current) this.till.set(all.find(t => t.id === current.id) ?? null);
  }

  async choose(t: Till): Promise<void> {
    this.till.set(t);
    this.chosenCurrency.set('');
    this.cart.set([]);
    this.paid.set({});
    await this.run(async () => {
      await this.loadProducts();
    });
    this.focus();
  }

  private async loadProducts(): Promise<void> {
    const o = await firstValueFrom(this.http.get<{ products: Product[]; methods: { name: string; currency: string | null }[]; customers: { id: number; name: string }[]; currencies: { code: string; rate: number }[]; fiscal: boolean; needsHsCode: boolean }>(
      '/api/pos/products', { params: { tillId: this.till()!.id } }));
    this.currencies.set(o.currencies);
    this.fiscalDevice.set(o.fiscal);
    this.needsHsCode.set(o.needsHsCode);
    this.products.set(o.products);
    this.methods.set(o.methods);
    this.customers.set(o.customers);
  }

  private focus(): void {
    setTimeout(() => this.search()?.nativeElement.focus());
  }

  open(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/pos/tills/${this.till()!.id}/open`, { openingFloat: this.openingFloat || 0, otherFloats: Object.fromEntries(Object.entries(this.floats).filter(([, v]) => v != null)) }));
      await this.loadTills();
      await this.loadProducts();
      this.focus();
    });
  }

  /** A scanner types the code and presses Enter. */
  enter(): void {
    const q = this.query().trim().toLowerCase();
    if (!q) return;
    const exact = this.products().find(p => p.barcode?.toLowerCase() === q || p.code.toLowerCase() === q);
    const pick = exact ?? (this.found().length === 1 ? this.found()[0] : null);
    if (pick) {
      this.add(pick);
      this.query.set('');
    }
  }

  add(p: Product): void {
    const line = this.cart().find(l => l.product.id === p.id);
    if (line) this.change(line, 'quantity', line.quantity + 1);
    else this.cart.update(c => [...c, { product: p, quantity: 1, unitPrice: this.priceOf(p), discount: 0 }]);
  }

  /** Converted from the base price at the day's rate, rounded as the server does. */
  priceOf(p: Product): number {
    return this.rate() === 1 ? p.price : cents(p.price / this.rate());
  }

  /** The sale is re-priced; money already typed in belonged to the other currency. */
  useCurrency(code: string): void {
    this.chosenCurrency.set(code);
    this.paid.set({});
    this.cart.update(c => c.map(l => ({ ...l, unitPrice: this.priceOf(l.product) })));
  }

  change(line: Line, key: 'quantity' | 'unitPrice' | 'discount', value: number): void {
    if (key === 'quantity' && value !== null && value <= 0) return this.remove(line);
    this.cart.update(c => c.map(l => l.product.id === line.product.id ? { ...l, [key]: value ?? 0 } : l));
  }

  remove(line: Line): void {
    this.cart.update(c => c.filter(l => l.product.id !== line.product.id));
  }

  gross(l: Line): number {
    return cents(l.quantity * l.unitPrice - cents((l.quantity * l.unitPrice * l.discount) / 100));
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  pay(method: string, value: number | null): void {
    this.paid.update(p => ({ ...p, [method]: value ?? 0 }));
  }

  exact(method: string): void {
    const others = Object.entries(this.paid()).filter(([m]) => m !== method).reduce((t, [, v]) => t + (v || 0), 0);
    this.pay(method, Math.max(0, cents(this.totals().total - others)));
  }

  async complete(): Promise<void> {
    this.busy.set(true);
    await this.run(async () => {
      const sale = await firstValueFrom(this.http.post<{ id: number; changeGiven: number; fiscal: string; fiscalError?: string }>('/api/pos/sales', {
        tillId: this.till()!.id, clientRef: this.reference, customerId: this.customerId, currencyCode: this.currency(),
        items: this.cart().map(l => ({ productId: l.product.id, quantity: l.quantity, unitPrice: l.unitPrice, discountPercent: l.discount })),
        tenders: Object.entries(this.paid()).filter(([, v]) => v > 0).map(([method, amount]) => ({ method, amount })),
      }));
      this.reference = crypto.randomUUID();
      this.cart.set([]);
      this.paid.set({});
      this.customerId = null;
      // The sale stands even if ZIMRA could not be reached; it can be sent again from the shift list.
      if (sale.fiscal === 'FAILED') this.toast.error('Sold, but not fiscalised yet: ' + sale.fiscalError);
      if (sale.changeGiven > 0) this.toast.success(`Change ${this.currency()} ${money(sale.changeGiven)}`);
      await this.slip(sale.id);
      await this.loadProducts();
    });
    this.busy.set(false);
  }

  slip(id: number): Promise<void> {
    return this.run(async () => this.printing.set(receipt(await firstValueFrom(this.http.get<any>(`/api/pos/sales/${id}`)), this.session)));
  }

  closeSlip(): void {
    this.printing.set(null);
    this.focus();
  }

  showShift(): Promise<void> {
    this.counted = null;
    this.countedOther = {};
    this.note = '';
    return this.run(async () => this.shift.set(await firstValueFrom(this.http.get<Summary>(`/api/pos/tills/${this.till()!.id}/summary`))));
  }

  retryFiscal(id: number): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/pos/sales/${id}/fiscalise`, {}));
      await this.showShift();
    });
  }

  async voidSale(id: number): Promise<void> {
    if (!confirm('Void this sale? The money must go back to the customer.')) return;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/pos/sales/${id}/void`, {}));
      await this.showShift();
      await this.loadProducts();
    });
  }

  closeShift(): Promise<void> {
    return this.run(async () => {
      const r = await firstValueFrom(this.http.post<{ currencies: { currency: string; difference: number }[] }>(`/api/pos/tills/${this.till()!.id}/close`,
        { counted: this.counted, otherCounted: this.countedOther, note: this.note }));
      const off = r.currencies.filter(c => c.difference).map(c => `${c.difference > 0 ? 'over' : 'short'} ${c.currency} ${money(Math.abs(c.difference))}`);
      this.toast.success(off.length ? `Closed: ${off.join(', ')}` : 'Closed. The drawer balances');
      this.shift.set(null);
      this.till.set(null);
      await this.loadTills();
    });
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
