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
import { TradeOptions } from '../trade/kinds';

interface Row { id: number; documentNumber: string; documentDate: string; payee: string; description: string; currencyCode: string; total: number; status: string }
interface Line { accountId: number | null; description: string; amount: number | null; taxCodeId: number | null; costCentreId: number | null }

const SCREENS: Record<string, { title: string; add: string; account: string; lines: string }> = {
  spend: { title: 'Spend money', add: 'Record payment', account: 'Paid from', lines: 'What the money was spent on' },
  receive: { title: 'Receive money', add: 'Record receipt', account: 'Received into', lines: 'Where the money came from' },
  transfer: { title: 'Bank transfers', add: 'New transfer', account: 'From account', lines: '' },
};

@Component({
  imports: [FormsModule, DatePipe, DecimalPipe, HasPermission, Icon, DetailsPopup],
  template: `
    <div class="page-head">
      <app-icon name="cash" class="!h-8 !w-8 text-indigo-500" />
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">{{ screen.title }}</h1>
        <p class="text-slate-500">Cashbook · base currency {{ options()?.baseCurrency }}</p>
      </div>
      @if (adding()) { <button class="btn-light" (click)="adding.set(false)">← Back</button> }
      @else if (session.me()?.branchId) {
        <button *hasPermission="permission + '.CREATE'" class="btn" [disabled]="!options()" (click)="start()"><app-icon name="plus" /> {{ screen.add }}</button>
      } @else { <span class="badge badge-amber">Select a branch to add</span> }
    </div>

    @if (adding()) {
      <form class="space-y-4" (ngSubmit)="save()">
        <div class="card grid gap-3 md:grid-cols-4">
          <label class="md:col-span-2"><span class="label">{{ screen.account }} *</span>
            <select class="input" name="accountId" [(ngModel)]="form.accountId" required>
              <option [ngValue]="null">Select cash or bank account…</option>
              @for (a of options()?.moneyAccounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
            </select></label>
          @if (kind === 'transfer') {
            <label class="md:col-span-2"><span class="label">To account *</span>
              <select class="input" name="toAccountId" [(ngModel)]="form.toAccountId" required>
                <option [ngValue]="null">Select cash or bank account…</option>
                @for (a of options()?.moneyAccounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
              </select></label>
            <label><span class="label">Amount *</span><input type="number" step="any" min="0" class="input" name="amount" [(ngModel)]="form.amount" required /></label>
          } @else {
            <label class="md:col-span-2"><span class="label">{{ kind === 'spend' ? 'Paid to' : 'Received from' }}</span><input class="input" name="payee" [(ngModel)]="form.payee" maxlength="150" /></label>
          }
          <label><span class="label">Date *</span><input type="date" class="input" name="documentDate" [(ngModel)]="form.documentDate" required /></label>
          <label><span class="label">Currency</span>
            <select class="input" name="currencyCode" [(ngModel)]="form.currencyCode" (ngModelChange)="form.exchangeRate = null">
              @for (c of options()?.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }
            </select></label>
          <label><span class="label">Rate to {{ options()?.baseCurrency }}</span>
            <input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="form.exchangeRate" [disabled]="form.currencyCode === options()?.baseCurrency" placeholder="Rate on the date" /></label>
          <label><span class="label">Reference</span><input class="input" name="reference" [(ngModel)]="form.reference" maxlength="60" /></label>
          <label class="md:col-span-4"><span class="label">Description *</span><input class="input" name="description" [(ngModel)]="form.description" required maxlength="250" /></label>
        </div>

        @if (kind !== 'transfer') {
          <div class="card overflow-x-auto !p-0">
            <h2 class="px-4 py-3 font-bold">{{ screen.lines }}</h2>
            <table class="w-full min-w-[46rem] text-left">
              <thead class="grid-head text-xs uppercase"><tr><th class="w-1/3 px-3 py-3">GL account</th><th class="px-3 py-3">Description</th><th class="w-40 px-3 py-3">Tax</th>@if (options()?.costCentres?.length) { <th class="w-40 px-3 py-3">Cost centre</th> }<th class="w-40 px-3 py-3 text-right">Amount (incl. tax)</th><th class="w-12"></th></tr></thead>
              <tbody>
                @for (l of lines; track l; let i = $index) {
                  <tr class="border-t border-slate-100 dark:border-slate-800">
                    <td class="px-3 py-1.5"><select class="input" [name]="'account' + i" [attr.name]="'account' + i" [(ngModel)]="l.accountId" required>
                      <option [ngValue]="null">Choose account…</option>
                      @for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
                    </select></td>
                    <td class="px-3 py-1.5"><input class="input" [name]="'text' + i" [(ngModel)]="l.description" maxlength="250" /></td>
                    <td class="px-3 py-1.5"><select class="input" [name]="'tax' + i" [(ngModel)]="l.taxCodeId">
                      <option [ngValue]="null">No tax</option>
                      @for (t of options()?.taxes; track t.id) { <option [ngValue]="t.id">{{ t.name }}</option> }
                    </select></td>
                    @if (options()?.costCentres?.length) {
                    <td class="px-2 py-1.5"><select class="input min-w-36" [name]="'centre' + i" [attr.name]="'centre' + i" [(ngModel)]="l.costCentreId">
                      <option [ngValue]="null">—</option>
                      @for (k of options()?.costCentres; track k.id) { <option [ngValue]="k.id">{{ k.name }}</option> }
                    </select></td>
                    }
                    <td class="px-3 py-1.5"><input type="number" step="any" min="0" class="input text-right" [name]="'amount' + i" [attr.name]="'amount' + i" [(ngModel)]="l.amount" required /></td>
                    <td>@if (lines.length > 1) { <button type="button" class="btn-icon" aria-label="Remove line" (click)="lines.splice(i, 1)"><app-icon name="trash" /></button> }</td>
                  </tr>
                }
              </tbody>
            </table>
            <div class="flex items-center justify-between border-t border-slate-200 p-3 dark:border-slate-800">
              <button type="button" class="btn-light" (click)="lines.push(blank())"><app-icon name="plus" /> Add line</button>
              <span class="text-lg font-bold tabular-nums">Total {{ total() | number: '1.2-2' }} {{ form.currencyCode }}</span>
            </div>
          </div>
        }
        <button class="btn" [disabled]="busy()">Post</button>
      </form>
    } @else {
      <div class="card !p-0">
        <div class="border-b border-slate-200 p-3 dark:border-slate-800">
          <input class="input max-w-md" placeholder="Search number, payee, reference" aria-label="Search" [ngModel]="query" (ngModelChange)="query = $event; load(0)" />
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Number</th><th class="px-4 py-3">Date</th><th class="px-4 py-3">Details</th><th class="px-4 py-3 text-right">Amount</th><th class="px-4 py-3">Status</th><th></th></tr></thead>
            <tbody>
              @for (r of rows(); track r.id) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="px-4 py-2.5 font-medium">{{ r.documentNumber }}</td><td class="px-4 py-2.5 whitespace-nowrap">{{ r.documentDate | date: 'dd MMM yyyy' }}</td>
                  <td class="max-w-md truncate px-4 py-2.5">{{ r.payee ? r.payee + ' · ' : '' }}{{ r.description }}</td>
                  <td class="px-4 py-2.5 text-right tabular-nums">{{ r.total | number: '1.2-2' }} {{ r.currencyCode }}</td>
                  <td class="px-4 py-2.5"><span class="badge" [class.badge-green]="r.status === 'POSTED'" [class.badge-red]="r.status !== 'POSTED'">{{ r.status }}</span></td>
                  <td class="px-3 text-right whitespace-nowrap"><button class="action" title="View details" aria-label="View details" (click)="view(r)"><app-icon name="eye" /></button> @if (r.status === 'POSTED') { <button *hasPermission="permission + '.REVERSE'" class="btn-light" (click)="cancel(r)">Cancel</button> }</td>
                </tr>
              } @empty { <tr><td colspan="6" class="px-4 py-14 text-center text-slate-400">Nothing recorded yet</td></tr> }
            </tbody>
          </table>
        </div>
        <div class="flex items-center gap-3 border-t border-slate-200 p-3 text-slate-500 dark:border-slate-800">
          <span class="mr-auto">{{ count() }} records</span>
          <button class="btn-light" [disabled]="page() === 0" (click)="load(page() - 1)">Previous</button>
          <button class="btn-light" [disabled]="(page() + 1) * session.pageSize >= count()" (click)="load(page() + 1)">Next</button>
        </div>
      </div>
    }
    @if (viewing(); as data) { <app-details [data]="data" (closed)="viewing.set(null)" /> }
  `,
})
export class Cash implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly route = inject(ActivatedRoute);
  readonly session = inject(Session);

  readonly kind: string = this.route.snapshot.data['kind'];
  readonly screen = SCREENS[this.kind];
  readonly permission = `CSH.${this.kind.toUpperCase()}`;
  private readonly url = `/api/cash/${this.kind}`;
  readonly options = signal<TradeOptions | null>(null);
  readonly rows = signal<Row[]>([]);
  readonly count = signal(0);
  readonly page = signal(0);
  readonly adding = signal(false);
  readonly busy = signal(false);
  query = '';
  lines: Line[] = [];
  form = this.empty('');

  async ngOnInit(): Promise<void> {
    this.load(0);
    await this.run(async () => this.options.set(await firstValueFrom(this.http.get<TradeOptions>('/api/trade-options'))));
    if (this.route.snapshot.queryParamMap.get('new') && this.session.me()?.branchId && this.session.can(this.permission + '.CREATE')) this.start();
  }

  private empty(currencyCode: string) {
    return { accountId: null as number | null, toAccountId: null as number | null, documentDate: today(), currencyCode, exchangeRate: null as number | null, payee: '', reference: '', description: '', amount: null as number | null };
  }

  blank(): Line {
    return { accountId: null, description: '', amount: null, taxCodeId: null, costCentreId: null };
  }

  start(): void {
    this.form = this.empty(this.options()!.baseCurrency);
    this.lines = [this.blank()];
    this.adding.set(true);
  }

  total(): number {
    return this.lines.reduce((t, l) => t + Math.round((l.amount ?? 0) * 10000), 0) / 10000;
  }

  async load(page: number): Promise<void> {
    await this.run(async () => {
      const result = await firstValueFrom(this.http.get<{ items: Row[]; total: number }>(this.url, { params: { page, size: this.session.pageSize, q: this.query } }));
      this.rows.set(result.items);
      this.count.set(result.total);
      this.page.set(page);
    });
  }

  async save(): Promise<void> {
    this.busy.set(true);
    await this.run(async () => {
      const saved = await firstValueFrom(this.http.post<{ number: string }>(this.url, { ...this.form, lines: this.kind === 'transfer' ? [] : this.lines }));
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
    const date = prompt(`Cancel ${r.documentNumber} on date (yyyy-mm-dd)`, today());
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
