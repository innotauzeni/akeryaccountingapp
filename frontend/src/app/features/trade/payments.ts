import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Details, DetailsPopup } from '../../shared/details';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';
import { TradeOptions } from './kinds';

interface Row { id: number; number: string; date: string; party: string; currencyCode: string; amount: number; reference: string; status: string }
interface Open { documentId: number; number: string; date: string; dueDate: string; outstanding: number; reduces: boolean; apply: number | null }

/** Customer receipts and supplier payments. The amount is the sum of what is allocated below. */
@Component({
  imports: [FormsModule, DatePipe, DecimalPipe, HasPermission, Icon, DetailsPopup],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <h1 class="mr-auto text-2xl font-bold">{{ receipt ? 'Receipts' : 'Payments' }}</h1>
      @if (!adding() && session.me()?.branchId) {
        <button *hasPermission="permission + '.CREATE'" class="btn" [disabled]="!options()" (click)="start()"><app-icon name="plus" /> New {{ receipt ? 'receipt' : 'payment' }}</button>
      }
    </div>

    @if (adding()) {
      <form class="space-y-4" (ngSubmit)="save()">
        <div class="card grid gap-3 md:grid-cols-4">
          <label class="md:col-span-2"><span class="label">{{ receipt ? 'Received from' : 'Paid to' }}</span>
            <select class="input" name="partyId" [(ngModel)]="form.partyId" (ngModelChange)="chose()" required>
              <option [ngValue]="null">Choose…</option>
              @for (p of receipt ? options()?.customers : options()?.suppliers; track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
            </select></label>
          <label><span class="label">Date</span><input type="date" class="input" name="paymentDate" [(ngModel)]="form.paymentDate" required /></label>
          @if (methods().length) {
            <label><span class="label">Payment method</span>
              <select class="input" name="paymentMethodId" [(ngModel)]="form.paymentMethodId" (ngModelChange)="methodChosen()">
                <option [ngValue]="null">—</option>
                @for (m of methods(); track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }
              </select></label>
          }
          <label><span class="label">Bank or cash account</span>
            <select class="input" name="bankAccountId" [(ngModel)]="form.bankAccountId" required>
              <option [ngValue]="null">Choose…</option>
              @for (a of options()?.moneyAccounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
            </select></label>
          <label><span class="label">Currency</span>
            <select class="input" name="currencyCode" [(ngModel)]="form.currencyCode" (ngModelChange)="form.exchangeRate = null; loadOpen()">
              @for (c of options()?.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }
            </select></label>
          <label><span class="label">Rate to {{ options()?.baseCurrency }}</span>
            <input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="form.exchangeRate" [disabled]="form.currencyCode === options()?.baseCurrency" placeholder="Rate on the date" /></label>
          <label class="md:col-span-2"><span class="label">Reference</span><input class="input" name="reference" [(ngModel)]="form.reference" maxlength="60" /></label>
        </div>
        <div class="card overflow-x-auto !p-0">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase">
              <tr><th class="px-4 py-3">Document</th><th class="px-4 py-3">Date</th><th class="px-4 py-3">Due</th><th class="px-4 py-3 text-right">Open</th><th class="w-48 px-4 py-3 text-right">Settle now</th><th></th></tr>
            </thead>
            <tbody>
              @for (d of open(); track d.documentId) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-4 py-2">{{ d.number }} @if (d.reduces) { <span class="badge badge-amber">{{ receipt ? 'credit note' : 'debit note' }}</span> }</td>
                  <td class="px-4 py-2">{{ d.date | date: 'dd MMM yyyy' }}</td>
                  <td class="px-4 py-2">{{ d.dueDate | date: 'dd MMM yyyy' }}</td>
                  <td class="px-4 py-2 text-right tabular-nums">{{ d.outstanding | number: '1.2-2' }}</td>
                  <td class="px-4 py-1.5"><input type="number" step="any" min="0" class="input text-right" [name]="'apply' + d.documentId" [attr.aria-label]="'Settle ' + d.number" [(ngModel)]="d.apply" /></td>
                  <td class="pr-3"><button type="button" class="btn-light" (click)="d.apply = d.outstanding">All</button></td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="px-4 py-8 text-center text-slate-400">No open documents in this currency</td></tr>
              }
            </tbody>
          </table>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <span class="mr-auto text-lg font-bold tabular-nums">Amount {{ amount() | number: '1.2-2' }} {{ form.currencyCode }}</span>
          <button type="button" class="btn-light" (click)="adding.set(false)">Cancel</button>
          <button class="btn" [disabled]="busy() || !allocated().length || amount() < 0">Post {{ receipt ? 'receipt' : 'payment' }}</button>
        </div>
      </form>
    } @else {
      <div class="card !p-0">
        <div class="border-b border-slate-200 p-3 dark:border-slate-800">
          <input class="input max-w-md" placeholder="Search number or reference" aria-label="Search" [ngModel]="query" (ngModelChange)="query = $event; load(0)" />
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase">
              <tr><th class="px-4 py-3">Number</th><th class="px-4 py-3">Date</th><th class="px-4 py-3">Name</th><th class="px-4 py-3">Reference</th><th class="px-4 py-3 text-right">Amount</th><th class="px-4 py-3">Status</th><th></th></tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-4 py-2.5 font-medium">{{ r.number }}</td><td class="px-4 py-2.5">{{ r.date | date: 'dd MMM yyyy' }}</td><td class="px-4 py-2.5">{{ r.party }}</td><td class="px-4 py-2.5">{{ r.reference }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ r.amount | number: '1.2-2' }} {{ r.currencyCode }}</td>
                  <td class="px-4 py-2.5"><span class="badge" [class.badge-green]="r.status === 'POSTED'" [class.badge-red]="r.status !== 'POSTED'">{{ r.status }}</span></td>
                  <td class="px-3 text-right whitespace-nowrap"><button class="action" title="View details" aria-label="View details" (click)="view(r)"><app-icon name="eye" /></button> @if (r.status === 'POSTED') { <button *hasPermission="permission + '.REVERSE'" class="btn-light" (click)="cancel(r)">Cancel</button> }</td>
                </tr>
              } @empty {
                <tr><td colspan="7" class="px-4 py-12 text-center text-slate-400">Nothing found</td></tr>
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
    }
    @if (viewing(); as data) { <app-details [data]="data" (closed)="viewing.set(null)" /> }
  `,
})
export class Payments implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  private readonly slug: string = inject(ActivatedRoute).snapshot.data['kind'];
  readonly receipt = this.slug === 'receipts';
  readonly permission = this.receipt ? 'AR.RECEIPT' : 'AP.PAYMENT';
  private readonly url = `/api/payments/${this.slug}`;
  readonly options = signal<TradeOptions | null>(null);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly adding = signal(false);
  readonly open = signal<Open[]>([]);
  readonly busy = signal(false);
  query = '';
  form = this.blank();
  readonly methods = signal<{ id: number; name: string; accountId: number | null; active: boolean }[]>([]);

  /** Choosing a method fills in the account it normally goes through. */
  methodChosen(): void {
    const account = this.methods().find(m => m.id === this.form.paymentMethodId)?.accountId;
    if (account) this.form.bankAccountId = account;
  }

  private async loadMethods(): Promise<void> {
    try {
      const result = await firstValueFrom(this.http.get<{ items: { id: number; name: string; accountId: number | null; active: boolean }[] }>('/api/payment-methods', { params: { size: 200 } }));
      this.methods.set(result.items.filter(m => m.active));
    } catch {
      // Without methods the form works as before.
    }
  }

  ngOnInit(): void {
    this.loadMethods();
    this.run(async () => this.options.set(await firstValueFrom(this.http.get<TradeOptions>('/api/trade-options'))));
    this.load(0);
  }

  private blank() {
    return { partyId: null as number | null, bankAccountId: null as number | null, paymentMethodId: null as number | null, paymentDate: today(), currencyCode: '', exchangeRate: null as number | null, reference: '' };
  }

  start(): void {
    this.form = { ...this.blank(), currencyCode: this.options()!.baseCurrency };
    this.open.set([]);
    this.adding.set(true);
  }

  chose(): void {
    const list = this.receipt ? this.options()!.customers : this.options()!.suppliers;
    const currency = list.find(p => p.id === this.form.partyId)?.currencyCode;
    if (currency) this.form.currencyCode = currency;
    this.loadOpen();
  }

  async loadOpen(): Promise<void> {
    if (!this.form.partyId) return;
    await this.run(async () => {
      const found = await firstValueFrom(this.http.get<Open[]>(`${this.url}/open`, { params: { partyId: this.form.partyId!, currency: this.form.currencyCode } }));
      this.open.set(found.map(d => ({ ...d, apply: null })));
    });
  }

  allocated(): Open[] {
    return this.open().filter(d => !!d.apply);
  }

  amount(): number {
    return this.allocated().reduce((t, d) => t + Math.round((d.apply! * (d.reduces ? -1 : 1)) * 10000), 0) / 10000;
  }

  async load(page: number): Promise<void> {
    await this.run(async () => {
      const result = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>(this.url, { params: { page, size: this.session.pageSize, q: this.query } }));
      this.rows.set(result.items);
      this.total.set(result.total);
      this.page.set(page);
    });
  }

  async save(): Promise<void> {
    this.busy.set(true);
    await this.run(async () => {
      const saved = await firstValueFrom(this.http.post<{ number: string }>(this.url, {
        ...this.form, amount: this.amount(), allocations: this.allocated().map(d => ({ documentId: d.documentId, amount: d.apply })),
      }));
      this.toast.success(`${saved.number} posted`);
      this.adding.set(false);
      await this.load(0);
    });
    this.busy.set(false);
  }

  readonly viewing = signal<Details | null>(null);

  async view(r: Row): Promise<void> {
    await this.run(async () => this.viewing.set(await firstValueFrom(this.http.get<Details>(`${this.url}/${r.id}`))));
  }

  async cancel(r: Row): Promise<void> {
    const date = prompt(`Cancel ${r.number} on date (yyyy-mm-dd)`, today());
    if (!date) return;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`${this.url}/${r.id}/cancel`, { date }));
      this.toast.success('Cancelled');
      await this.load(this.page());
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
