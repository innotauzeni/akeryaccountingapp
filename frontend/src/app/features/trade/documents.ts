import { WarehousePicker } from '../../shared/warehouse-picker';
import { Sheet, SheetData, money } from '../inventory/sheet';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Attachments } from '../../shared/attachments';
import { Toast } from '../../shared/toast';
import { BADGES, today } from '../ledger/journals';
import { TRADE, TradeKind, TradeOptions } from './kinds';

interface Row { id: number; number: string | null; date: string; dueDate: string; partyId: number; party: string; currencyCode: string; total: number; outstanding: number; status: string; fiscal: string | null }
interface Line { productId: number | null; accountId: number | null; description: string; quantity: number | null; unitPrice: number | null; discountPercent: number | null; taxCodeId: number | null; costCentreId: number | null }
interface Detail { document: Row; exchangeRate: number; taxInclusive: boolean; reference: string; notes: string; netTotal: number; taxTotal: number; baseTotal: number; needsApproval: boolean; originalDocumentId: number | null; warehouseId?: number | null; lines: Line[] }
interface Fiscal { configured: boolean; auto: boolean; deviceId?: string | null; receipt: { status: string; fiscalDayNo: number | null; receiptGlobalNo: number | null; qrUrl: string | null; errorMessage: string | null; gatewayId: string | null } | null }
interface Form { warehouseId?: number | null; id?: number; partyId: number | null; documentDate: string; dueDate: string | null; currencyCode: string; exchangeRate: number | null; taxInclusive: boolean; reference: string; notes: string; originalDocumentId: number | null; lines: Line[] }

/** Invoices, credit notes, bills and debit notes share this screen. */
@Component({
  imports: [Attachments, WarehousePicker, Sheet, FormsModule, DatePipe, DecimalPipe, HasPermission, Icon, RouterLink],
  template: `
    @if (!form()) {
      <div class="mb-4 flex flex-wrap items-end gap-2">
        <h1 class="mr-auto text-2xl font-bold">{{ kind.title }}</h1>
        @if (session.me()?.branchId) {
          <button *hasPermission="kind.permission + '.CREATE'" class="btn" [disabled]="!options()" (click)="create()"><app-icon name="plus" /> New {{ kind.one }}</button>
        } @else {
          <span class="badge badge-amber">Select a branch to add</span>
        }
      </div>
      <div class="card !p-0">
        <div class="flex flex-wrap items-end gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
          <input class="input min-w-60 flex-1" placeholder="Search number, reference" aria-label="Search documents" [ngModel]="query" (ngModelChange)="search($event)" />
          <select class="input !w-52" aria-label="Filter by party" [(ngModel)]="partyFilter" (ngModelChange)="load(0)">
            <option value="">All {{ kind.party }}</option>
            @for (p of parties(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
          </select>
          <select class="input !w-auto" aria-label="Status" [(ngModel)]="status" (ngModelChange)="load(0)">
            <option value="">Status: all</option>
            @for (s of statuses; track s) { <option [value]="s">{{ s }}</option> }
          </select>
          <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (ngModelChange)="load(0)" /></label>
          <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (ngModelChange)="load(0)" /></label>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase">
              <tr><th class="px-4 py-3">Number</th><th class="px-4 py-3">Date</th><th class="px-4 py-3">Due</th><th class="px-4 py-3">Name</th><th class="px-4 py-3 text-right">Total</th><th class="px-4 py-3 text-right">Open</th><th class="px-4 py-3">Status</th>@if (sales) { <th class="px-4 py-3">Fiscal</th> }<th class="px-4 py-3 text-right">View</th></tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40" (click)="open(r.id)">
                  <td class="px-4 py-2.5 font-medium whitespace-nowrap"><button class="cursor-pointer">{{ r.number ?? 'Draft ' + r.id }}</button></td>
                  <td class="px-4 py-2.5 whitespace-nowrap">{{ r.date | date: 'dd MMM yyyy' }}</td>
                  <td class="px-4 py-2.5 whitespace-nowrap">{{ r.dueDate | date: 'dd MMM yyyy' }}</td>
                  <td class="px-4 py-2.5">{{ r.party }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ r.total | number: '1.2-2' }} {{ r.currencyCode }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ r.outstanding | number: '1.2-2' }}</td>
                  <td class="px-4 py-2.5"><span class="badge" [class]="badges[r.status]">{{ r.status }}</span></td>
                  @if (sales) { <td class="px-4 py-2.5">@if (r.fiscal) { <span class="badge" [class]="r.fiscal === 'Refused' ? 'badge-red' : 'badge-green'">{{ r.fiscal }}</span> } @else if (r.status === 'POSTED') { <span class="badge badge-amber">Not fiscalised</span> }</td> }
                  <td class="px-4 py-1.5 text-right"><button class="action" title="View details" aria-label="View details" (click)="$event.stopPropagation(); open(r.id)"><app-icon name="eye" /></button></td>
                </tr>
              } @empty {
                <tr><td colspan="9" class="px-4 py-12 text-center text-slate-400">Nothing found</td></tr>
              }
            </tbody>
          </table>
        </div>
        <div class="flex items-center gap-3 border-t border-slate-200 p-3 text-slate-500 dark:border-slate-800">
          <span class="mr-auto">{{ total() }} records</span>
          <button class="btn-light" [disabled]="page() === 0" (click)="load(page() - 1)">Previous</button>
          <button class="btn-light" [disabled]="(page() + 1) * session.pageSize >= total()" (click)="load(page() + 1)">Next</button>
        </div>
      </div>
    } @else {
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <button class="btn-light print:hidden" (click)="close()">← Back</button>
        <h1 class="text-2xl font-bold">{{ detail() ? (detail()!.document.number ?? 'Draft ' + detail()!.document.id) : 'New ' + kind.one }}</h1>
        @if (detail(); as d) {
          <span class="badge" [class]="badges[d.document.status]">{{ d.document.status }}</span>
          <div class="ml-auto flex flex-wrap gap-2 print:hidden">
            <button *hasPermission="kind.permission + '.PRINT'" class="btn-light" (click)="print()"><app-icon name="print" /> Print / PDF</button>
            @if (editable()) {
              <button *hasPermission="kind.permission + '.DELETE'" class="btn-light !text-red-600" (click)="remove()"><app-icon name="trash" /> Delete</button>
              @if (d.needsApproval) { <button *hasPermission="kind.permission + '.SUBMIT'" class="btn" (click)="act('submit', 'Sent for approval')">Submit for approval</button> }
            }
            @if (d.document.status === 'SUBMITTED' || d.document.status === 'APPROVED') {
              <button *hasPermission="kind.permission + '.SUBMIT'" class="btn-light" (click)="act('withdraw', 'Back to draft')">Withdraw</button>
            }
            @if (d.document.status === 'APPROVED' || (d.document.status === 'DRAFT' && !d.needsApproval)) {
              <button *hasPermission="kind.permission + '.POST'" class="btn" (click)="act('post', 'Posted')">Post</button>
            }
            @if (d.document.status === 'POSTED') {
              <button *hasPermission="kind.permission + '.REVERSE'" class="btn-light" (click)="cancel()">Cancel {{ kind.one }}</button>
            }
          </div>
        }
      </div>

      @if (form(); as f) {
        @if (fiscal(); as z) {
          @if (true) {
            <div class="card mb-4 flex flex-wrap items-center gap-3 print:hidden">
              <app-icon name="qr" class="!h-6 !w-6" />
              @if (z.receipt?.gatewayId) {
                <span class="badge badge-green">Fiscalised</span><span class="mr-auto">Receipt {{ z.receipt!.receiptGlobalNo }} · {{ z.receipt!.status }}</span>
                @if (z.receipt!.qrUrl; as url) { <a class="btn-light" [href]="url" target="_blank" rel="noopener">Verify with ZIMRA</a> }
              } @else if (!z.configured) {
                <span class="badge badge-amber">Not fiscalised</span>
                <span class="mr-auto">No fiscal device is set up for this branch yet.</span>
                @if (session.can('SET.FISCAL.CREATE')) { <a class="btn" routerLink="/m/fiscal-devices">Set up FiscalHub device</a> }
              } @else {
                <span class="mr-auto">Not fiscalised{{ z.receipt?.errorMessage ? ': ' + z.receipt!.errorMessage : '' }}</span>
                <button *hasPermission="kind.permission + '.FISCALISE'" class="btn" (click)="fiscalise()">Fiscalise</button>
              }
            </div>
          }
        }
        <form (ngSubmit)="save()" class="space-y-4">
          <fieldset class="card grid gap-3 md:grid-cols-4" [disabled]="!editable()">
            <label class="md:col-span-2"><span class="label">{{ kind.party === 'customers' ? 'Customer' : 'Supplier' }}</span>
              <select class="input" name="partyId" [(ngModel)]="f.partyId" (ngModelChange)="chose($event)" required>
                <option [ngValue]="null">Choose…</option>
                @for (p of parties(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
              </select></label>
            <label><span class="label">Date</span><input type="date" class="input" name="documentDate" [(ngModel)]="f.documentDate" required /></label>
            <label><span class="label">Due date (empty = terms)</span><input type="date" class="input" name="dueDate" [(ngModel)]="f.dueDate" /></label>
            <label><span class="label">Currency</span>
              <select class="input" name="currencyCode" [(ngModel)]="f.currencyCode" (ngModelChange)="f.exchangeRate = null">
                @for (c of options()?.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }
              </select></label>
            <label><span class="label">Rate to {{ options()?.baseCurrency }}</span>
              <input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="f.exchangeRate" [disabled]="f.currencyCode === options()?.baseCurrency" placeholder="Rate on the date" /></label>
            <label><span class="label">Reference</span><input class="input" name="reference" [(ngModel)]="f.reference" maxlength="60" /></label>
            <label class="flex items-end gap-2 pb-2"><input type="checkbox" name="taxInclusive" [(ngModel)]="f.taxInclusive" /> Prices include tax</label>
            <app-warehouse-picker [label]="sales ? 'Goods from' : 'Goods into'" [(value)]="f.warehouseId" />
            @if (slug !== 'invoices' && slug !== 'bills') {
              <label class="md:col-span-2"><span class="label">Original document (needed to fiscalise it)</span>
                <select class="input" name="originalDocumentId" [(ngModel)]="f.originalDocumentId">
                  <option [ngValue]="null">—</option>
                  @for (o of originals(); track o.id) { <option [ngValue]="o.id">{{ o.number }} · {{ o.total | number: '1.2-2' }} {{ o.currencyCode }}</option> }
                </select></label>
            }
          </fieldset>

          <fieldset class="card min-w-0 overflow-x-auto !p-0" [disabled]="!editable()">
            <table class="w-full text-left" [class]="options()?.costCentres?.length ? 'min-w-[86rem]' : 'min-w-[74rem]'">
              <thead class="grid-head text-xs uppercase">
                <tr><th class="w-40 px-2 py-3">Product</th><th class="min-w-48 px-2 py-3">Description</th><th class="w-40 px-2 py-3">Account</th>@if (options()?.costCentres?.length) { <th class="w-36 px-2 py-3">Cost centre</th> }<th class="w-20 px-2 py-3 text-right">Qty</th><th class="w-28 px-2 py-3 text-right">Price</th><th class="w-20 px-2 py-3 text-right">Disc %</th><th class="w-40 px-2 py-3">Tax</th><th class="w-28 px-2 py-3 text-right">Amount</th><th class="w-10"></th></tr>
              </thead>
              <tbody>
                @for (l of f.lines; track l; let i = $index) {
                  <tr class="border-t border-slate-100 dark:border-slate-800">
                    <td class="px-2 py-1.5"><select class="input" [name]="'product' + i" [attr.name]="'product' + i" [(ngModel)]="l.productId" (ngModelChange)="pick(l, $event)">
                      <option [ngValue]="null">—</option>
                      @for (p of options()?.products; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
                    </select></td>
                    <td class="px-2 py-1.5"><input class="input" [name]="'description' + i" [attr.name]="'description' + i" [(ngModel)]="l.description" required maxlength="250" /></td>
                    <td class="px-2 py-1.5"><select class="input" [name]="'account' + i" [attr.name]="'account' + i" [(ngModel)]="l.accountId">
                      <option [ngValue]="null">Default</option>
                      @for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                    </select></td>
                    @if (options()?.costCentres?.length) {
                    <td class="px-2 py-1.5"><select class="input" [name]="'centre' + i" [attr.name]="'centre' + i" [(ngModel)]="l.costCentreId">
                      <option [ngValue]="null">—</option>
                      @for (k of options()?.costCentres; track k.id) { <option [ngValue]="k.id">{{ k.name }}</option> }
                    </select></td>
                    }
                    <td class="px-2 py-1.5"><input type="number" step="any" min="0" class="input text-right" [name]="'quantity' + i" [attr.name]="'quantity' + i" [(ngModel)]="l.quantity" required /></td>
                    <td class="px-2 py-1.5"><input type="number" step="any" min="0" class="input text-right" [name]="'price' + i" [attr.name]="'price' + i" [(ngModel)]="l.unitPrice" required /></td>
                    <td class="px-2 py-1.5"><input type="number" step="any" min="0" max="100" class="input text-right" [name]="'discount' + i" [(ngModel)]="l.discountPercent" /></td>
                    <td class="px-2 py-1.5"><select class="input" [name]="'tax' + i" [attr.name]="'tax' + i" [(ngModel)]="l.taxCodeId">
                      <option [ngValue]="null">No tax</option>
                      @for (t of options()?.taxes; track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }
                    </select></td>
                    <td class="px-2 py-1.5 text-right tabular-nums">{{ amount(l) | number: '1.2-2' }}</td>
                    <td>@if (editable() && f.lines.length > 1) { <button type="button" class="btn-icon" aria-label="Remove line" (click)="f.lines.splice(i, 1)"><app-icon name="x" /></button> }</td>
                  </tr>
                }
              </tbody>
            </table>
            @if (editable()) { <div class="border-t border-slate-200 p-2 dark:border-slate-800"><button type="button" class="btn-light" (click)="f.lines.push(blank())"><app-icon name="plus" /> Add line</button></div> }
          </fieldset>

          <div class="grid items-start gap-4 md:grid-cols-2">
            <fieldset class="card" [disabled]="!editable()"><label class="block"><span class="label">Notes</span><textarea class="input" rows="3" name="notes" [(ngModel)]="f.notes" maxlength="500"></textarea></label></fieldset>
            <div class="card space-y-1 tabular-nums">
              <div class="flex justify-between"><span>Net</span><span>{{ totals().net | number: '1.2-2' }}</span></div>
              <div class="flex justify-between"><span>Tax</span><span>{{ totals().tax | number: '1.2-2' }}</span></div>
              <div class="flex justify-between border-t border-slate-200 pt-1 text-lg font-bold dark:border-slate-700"><span>Total {{ f.currencyCode }}</span><span>{{ totals().net + totals().tax | number: '1.2-2' }}</span></div>
              @if (detail(); as d) { <div class="flex justify-between text-slate-500"><span>In {{ options()?.baseCurrency }}</span><span>{{ d.baseTotal | number: '1.2-2' }}</span></div> }
            </div>
          </div>
          @if (editable()) { <button class="btn print:hidden" [disabled]="busy()">Save draft</button> }
        </form>
      }
    }
    @if (detail(); as d) { <app-attachments [entityType]="kind.permission.replace('.', '_')" [entityId]="d.document.id" /> }
    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class Documents implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(Session);

  readonly slug: string = this.route.snapshot.data['kind'];
  readonly fiscal = signal<Fiscal | null>(null);
  readonly sheet = signal<SheetData | null>(null);
  readonly originals = signal<Row[]>([]);
  readonly kind: TradeKind = TRADE[this.slug];
  readonly sales = this.kind.party === 'customers';
  private readonly url = `/api/trade/${this.slug}`;
  readonly badges: Record<string, string> = { ...BADGES, CANCELLED: 'badge-red' };
  readonly statuses = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'POSTED', 'CANCELLED'];
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly options = signal<TradeOptions | null>(null);
  readonly parties = computed(() => this.options()?.[this.kind.party] ?? []);
  readonly detail = signal<Detail | null>(null);
  readonly form = signal<Form | null>(null);
  readonly busy = signal(false);
  readonly editable = computed(() => {
    const d = this.detail();
    return d
      ? (d.document.status === 'DRAFT' || d.document.status === 'REJECTED') && this.session.can(this.kind.permission + '.EDIT')
      : this.session.can(this.kind.permission + '.CREATE');
  });

  query = '';
  status = '';
  partyFilter = '';
  from = '';
  to = '';
  private timer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.run(async () => this.options.set(await firstValueFrom(this.http.get<TradeOptions>('/api/trade-options'))));
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroy)).subscribe(p => {
      const id = p.get('id');
      this.query = p.get('q') ?? '';
      this.form.set(null);
      this.load(0);
      if (id) this.open(Number(id));
      else if (p.get('new')) this.createWhenReady();
    });
  }

  private async createWhenReady(): Promise<void> {
    if (!this.options()) this.options.set(await firstValueFrom(this.http.get<TradeOptions>('/api/trade-options')));
    if (this.session.me()?.branchId && this.session.can(this.kind.permission + '.CREATE')) this.create();
  }

  search(value: string): void {
    this.query = value;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(0), 300);
  }

  async load(page: number): Promise<void> {
    await this.run(async () => {
      const result = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>(this.url, {
        params: { page, size: this.session.pageSize, q: this.query, f_status: this.status, f_partyId: this.partyFilter, dateFrom: this.from, dateTo: this.to },
      }));
      this.rows.set(result.items);
      this.total.set(result.total);
      this.page.set(page);
    });
  }

  /** Accounts in the invoice's currency; if there are none, every account marked for invoices. */
  banks() {
    const all = this.options()?.invoiceBanks ?? [];
    const same = all.filter(b => b.currencyCode === this.form()?.currencyCode);
    return same.length ? same : all;
  }

  blank(): Line {
    return { productId: null, accountId: null, description: '', quantity: 1, unitPrice: null, discountPercent: null, taxCodeId: null, costCentreId: null };
  }

  create(): void {
    this.detail.set(null);
    this.form.set({
      partyId: null, documentDate: today(), dueDate: null, currencyCode: this.options()!.baseCurrency, exchangeRate: null,
      taxInclusive: false, reference: '', notes: '', originalDocumentId: null, lines: [this.blank()],
    });
  }

  chose(id: number): void {
    this.loadOriginals(id);
    const currency = this.parties().find(p => p.id === id)?.currencyCode;
    if (currency) {
      this.form()!.currencyCode = currency;
      this.form()!.exchangeRate = null;
    }
  }

  /** On screen preview only; the server calculates the figures that are saved. */
  amount(l: Line): number {
    return Math.round((l.quantity ?? 0) * (l.unitPrice ?? 0) * (100 - (l.discountPercent ?? 0))) / 100;
  }

  totals(): { net: number; tax: number } {
    let net = 0;
    let tax = 0;
    for (const l of this.form()?.lines ?? []) {
      const rate = this.options()?.taxes.find(t => t.id === l.taxCodeId)?.rate ?? 0;
      const amount = this.amount(l);
      const part = Math.round((this.form()!.taxInclusive ? (amount * rate) / (100 + rate) : (amount * rate) / 100) * 100) / 100;
      tax += part;
      net += this.form()!.taxInclusive ? amount - part : amount;
    }
    return { net, tax };
  }

  async open(id: number): Promise<void> {
    await this.run(async () => {
      const d = await firstValueFrom(this.http.get<Detail>(`${this.url}/${id}`));
      this.fiscal.set(null);
      this.loadOriginals(d.document.partyId);
      if (d.document.status === 'POSTED' && this.sales) {
        this.fiscal.set(await firstValueFrom(this.http.get<Fiscal>(`/api/fiscal/${this.slug}/${id}`)));
      }
      this.detail.set(d);
      this.form.set({
        id, partyId: d.document.partyId, documentDate: d.document.date, dueDate: d.document.dueDate, currencyCode: d.document.currencyCode,
        exchangeRate: d.exchangeRate, taxInclusive: d.taxInclusive, reference: d.reference, notes: d.notes, originalDocumentId: d.originalDocumentId, warehouseId: d.warehouseId,
        lines: d.lines.map(l => ({ ...l })),
      });
    });
  }

  close(): void {
    this.form.set(null);
    this.detail.set(null);
    this.load(this.page());
  }

  async save(): Promise<void> {
    const { id, ...body } = this.form()!;
    this.busy.set(true);
    await this.run(async () => {
      let saved = id;
      const payload = { ...body, dueDate: body.dueDate || null };
      if (id) await firstValueFrom(this.http.put(`${this.url}/${id}`, payload));
      else saved = (await firstValueFrom(this.http.post<{ id: number }>(this.url, payload))).id;
      this.toast.success('Saved');
      await this.open(saved!);
    });
    this.busy.set(false);
  }

  async act(action: string, done: string, body: object = {}): Promise<void> {
    const id = this.detail()!.document.id;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`${this.url}/${id}/${action}`, body));
      if (action === 'post' && this.sales) {
        const z = await firstValueFrom(this.http.get<Fiscal>(`/api/fiscal/${this.slug}/${id}`));
        if (z.auto && this.session.can(this.kind.permission + '.FISCALISE')) {
          await firstValueFrom(this.http.post(`/api/fiscal/${this.slug}/${id}`, {})).catch(e => this.toast.error(message(e)));
        }
      }
      this.toast.success(done);
      await this.open(id);
    });
  }

  pick(line: Line, id: number | null): void {
    const p = this.options()?.products.find(x => x.id === id);
    if (!p) return;
    const sales = this.kind.party === 'customers';
    line.description = p.description;
    line.unitPrice = sales ? p.salesPrice : p.purchasePrice;
    line.taxCodeId = p.taxCodeId;
    line.accountId = sales ? p.salesAccountId : p.purchaseAccountId;
  }

  private async loadOriginals(partyId: number | null): Promise<void> {
    const source = this.slug === 'credit-notes' || this.slug === 'customer-debit-notes' ? 'invoices' : this.slug === 'debit-notes' ? 'bills' : null;
    if (!source || !partyId) return;
    await this.run(async () => {
      const result = await firstValueFrom(this.http.get<{ items: Row[] }>(`/api/trade/${source}`, { params: { f_partyId: partyId, f_status: 'POSTED', size: 200 } }));
      this.originals.set(result.items);
    });
  }

  async fiscalise(): Promise<void> {
    const id = this.detail()!.document.id;
    await this.run(async () => {
      try {
        await firstValueFrom(this.http.post(`/api/fiscal/${this.slug}/${id}`, {}));
        this.toast.success('Fiscalised');
      } finally {
        await this.open(id);
      }
    });
  }

  async cancel(): Promise<void> {
    const date = prompt('Date of the cancellation (yyyy-mm-dd)', today());
    if (date) await this.act('cancel', 'Cancelled', { date });
  }

  async remove(): Promise<void> {
    if (!confirm('Delete this draft?')) return;
    await this.run(async () => {
      await firstValueFrom(this.http.delete(`${this.url}/${this.detail()!.document.id}`));
      this.close();
    });
  }

  /** A finished document for paper: not a picture of the entry form. */
  async print(): Promise<void> {
    const d = this.detail()!;
    const o = this.options()!;
    const doc = d.document;
    const customer = this.kind.party === 'customers';
    let party: Record<string, any> = {};
    try {
      party = (await firstValueFrom(this.http.get<{ party: Record<string, any> }>(`/api/${this.kind.party}/${doc.partyId}/profile`))).party;
    } catch {
      // Without permission to open the customer, the name alone is printed.
    }
    const settings = this.session.me()?.settings ?? {};
    const rate = (id: number | null) => o.taxes.find(t => t.id === id)?.rate;
    const discounted = d.lines.some(l => l.discountPercent);
    const hs = (id: number | null) => (o.products as { id: number; hsCode?: string | null }[]).find(p => p.id === id)?.hsCode ?? '';
    const coded = d.lines.some((l: any) => hs(l.productId));
    const invoice = this.slug === 'invoices' || this.slug === 'customer-debit-notes';
    const banks = this.banks().map(b => [b.currencyCode + ':', b.bankName, b.bankBranch, b.accountName, b.accountNumber, b.swiftCode && 'SWIFT ' + b.swiftCode].filter(Boolean).join(' '));
    const blocks: [string, string][] = [];
    if (invoice && (banks.length || settings['print.bankDetails'])) blocks.push(['Bank details', banks.length ? banks.join('\n') : settings['print.bankDetails']]);
    if (invoice && settings['print.terms']) blocks.push(['Terms', settings['print.terms']]);
    const receipt = this.fiscal()?.receipt;
    // Only a receipt ZIMRA has accepted makes the document fiscal.
    const fiscal = receipt?.gatewayId && receipt.qrUrl ? receipt : null;
    const vat = party['vatNumber'] || this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId)?.vatNumber;
    const titles: Record<string, string> = { invoices: fiscal ? 'Fiscal tax invoice' : vat ? 'Tax invoice' : 'Invoice',
      'credit-notes': fiscal ? 'Fiscal credit note' : 'Credit note', bills: 'Purchase invoice', 'debit-notes': 'Debit note', 'customer-debit-notes': fiscal ? 'Fiscal debit note' : 'Customer debit note' };
    this.sheet.set({
      title: titles[this.slug], number: doc.number ?? 'Draft ' + doc.id,
      party: [customer ? 'Bill to' : 'Supplier', doc.party],
      partyDetails: [party['address'], [party['city'], party['country']].filter(Boolean).join(', '), party['tin'] && 'TIN: ' + party['tin'], party['vatNumber'] && 'VAT: ' + party['vatNumber'], party['phone'], party['email']].filter(Boolean),
      facts: [['Date', doc.date], ['Due', doc.dueDate], ['Currency', doc.currencyCode], ['Reference', d.reference ?? ''],
        ['Status', doc.status === 'POSTED' ? '' : doc.status === 'CANCELLED' ? 'CANCELLED' : 'DRAFT - NOT VALID']],
      headings: ['Description', ...(coded ? ['HS Code'] : []), 'Quantity', 'Unit price', ...(discounted ? ['Disc %'] : []), 'Tax %', 'Amount'],
      rows: d.lines.map((l: any) => [l.description, ...(coded ? [hs(l.productId)] : []), l.quantity, money(l.unitPrice), ...(discounted ? [l.discountPercent || ''] : []), rate(l.taxCodeId) ?? '', money(d.taxInclusive ? l.net + l.tax : l.net)]),
      totals: [['Net', money(d.netTotal)], ['Tax', money(d.taxTotal)], ...(doc.status === 'POSTED' && doc.outstanding !== doc.total ? [['Paid or credited', money(doc.total - doc.outstanding)], ['Balance due', money(doc.outstanding)]] as [string, string][] : []),
        [`Total ${doc.currencyCode}`, money(doc.total)]],
      notes: d.notes, blocks,
      fiscal: fiscal ? { deviceId: this.fiscal()?.deviceId ?? null, receiptGlobalNo: fiscal.receiptGlobalNo, fiscalDayNo: fiscal.fiscalDayNo, receiptId: fiscal.gatewayId, qrUrl: fiscal.qrUrl } : undefined,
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
