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
import { Sheet, SheetData, money } from '../inventory/sheet';
import { today } from '../inventory/stock-documents';

interface Loan {
  id: number; number: string; direction: 'BORROWED' | 'LENT'; counterparty: string; currencyCode: string; principal: number; annualRate: number;
  method: string; months: number; startDate: string; notes: string | null; status: string; outstanding: number; nextDue: string | null; overdue: number;
}
interface Instalment { id?: number; no: number; due: string; principal: number; interest: number; paidDate?: string | null; paidInterest?: number | null }
interface View { loan: Loan; schedule: Instalment[] }
interface Options { baseCurrency: string; currencies: { id: string; name: string }[]; accounts: { id: number; name: string }[] }
type Action = 'start' | 'repay' | 'payoff';

const BADGE: Record<string, string> = { ACTIVE: 'badge-amber', SETTLED: 'badge-green', CANCELLED: 'badge-red' };

@Component({
  imports: [FormsModule, FormHead, Icon, Pager, DecimalPipe, Sheet],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="cash" title="Loans" subtitle="Money you have borrowed and money you have lent, with their repayment schedules" />
      <section class="section">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <div class="inline-flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700" role="tablist">
            @for (t of tabs; track t.id) {
              <button type="button" role="tab" class="cursor-pointer px-4 py-2 font-medium" [attr.aria-selected]="direction === t.id"
                [class]="direction === t.id ? 'bg-[var(--primary)] text-white' : ''" (click)="direction = t.id; page.set(0); load()">{{ t.label }}</button>
            }
          </div>
          <input class="input mr-auto max-w-xs" placeholder="Search number or name…" name="q" [(ngModel)]="q" (ngModelChange)="page.set(0); load()" aria-label="Search" />
          @if (canCreate) { <button class="btn" (click)="start()"><app-icon name="plus" /> New loan</button> }
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="grid-head"><tr><th class="p-3">Number</th><th class="p-3">Name</th><th class="p-3">Type</th><th class="p-3 text-right">Amount</th><th class="p-3 text-right">Still owed</th><th class="p-3">Next due</th><th class="p-3">Status</th><th class="p-3"></th></tr></thead>
            <tbody>
              @for (l of rows(); track l.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <td class="p-3 font-medium">{{ l.number }}</td><td class="p-3">{{ l.counterparty }}</td><td class="p-3">{{ l.direction === 'BORROWED' ? 'Borrowed' : 'Lent' }}</td>
                  <td class="p-3 text-right">{{ l.currencyCode }} {{ l.principal | number: '1.2-2' }}</td><td class="p-3 text-right">{{ l.outstanding | number: '1.2-2' }}</td>
                  <td class="p-3">{{ l.nextDue }} @if (l.overdue) { <span class="badge badge-red ml-1">Overdue {{ l.overdue | number: '1.2-2' }}</span> }</td>
                  <td class="p-3"><span class="badge" [class]="badge[l.status]">{{ l.status }}</span></td>
                  <td class="p-3 text-right"><button class="action" (click)="open(l.id)" aria-label="View"><app-icon name="eye" /></button></td>
                </tr>
              } @empty { <tr><td class="p-3 text-slate-500" colspan="8">No loans.</td></tr> }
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
            <span class="modal-icon"><app-icon name="cash" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ v.loan.number }} · {{ v.loan.counterparty }}</h2>
              <p class="text-sm text-white/80">{{ v.loan.direction === 'BORROWED' ? 'Borrowed' : 'Lent' }} {{ v.loan.currencyCode }} {{ v.loan.principal | number: '1.2-2' }} at {{ v.loan.annualRate }}% a year · {{ v.loan.status }}</p></div>
            <button class="modal-close" (click)="view.set(null)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-6">
            @if (action(); as a) {
              <h3 class="mb-3 font-bold">{{ a === 'start' ? (v.loan.direction === 'BORROWED' ? 'Receive the money' : 'Pay out the money') : a === 'repay' ? 'Record the next repayment' : 'Pay off in full' }}</h3>
              <div class="grid gap-4 sm:grid-cols-3">
                @if (a === 'start') {
                  <label class="flex items-center gap-2 sm:col-span-3"><input type="checkbox" name="opening" [(ngModel)]="move.opening" /> This loan already existed: bring its balance into the books without moving money</label>
                } @else {
                  <label><span class="label">Date paid</span><input type="date" class="input" name="date" [(ngModel)]="move.date" /></label>
                  <label><span class="label">Interest</span><input type="number" step="any" min="0" class="input" name="interest" [(ngModel)]="move.interest" /></label>
                }
                @if (a !== 'start' || !move.opening) {
                  <label><span class="label">Bank or cash account *</span>
                    <select class="input" name="accountId" [(ngModel)]="move.accountId">
                      @for (x of options()?.accounts; track x.id) { <option [ngValue]="x.id">{{ x.name }}</option> }
                    </select></label>
                }
                @if (v.loan.currencyCode !== options()?.baseCurrency) {
                  <label><span class="label">Exchange rate</span><input type="number" step="any" class="input" name="exchangeRate" [(ngModel)]="move.exchangeRate" placeholder="From rates" /></label>
                }
              </div>
              <div class="mt-5 flex justify-end gap-2">
                <button class="btn-light" (click)="action.set(null)">Back</button>
                <button class="btn" [disabled]="busy()" (click)="confirmMove(v)">Post</button>
              </div>
            } @else {
              <table class="w-full text-left">
                <thead class="grid-head"><tr><th class="p-2">#</th><th class="p-2">Due</th><th class="p-2 text-right">Principal</th><th class="p-2 text-right">Interest</th><th class="p-2 text-right">Payment</th><th class="p-2">Paid</th></tr></thead>
                <tbody>
                  @for (i of v.schedule; track i.no) {
                    <tr class="border-b border-slate-100 dark:border-slate-800" [class.text-slate-400]="i.paidDate">
                      <td class="p-2">{{ i.no }}</td><td class="p-2">{{ i.due }}</td><td class="p-2 text-right">{{ i.principal | number: '1.2-2' }}</td>
                      <td class="p-2 text-right">{{ i.interest | number: '1.2-2' }}</td><td class="p-2 text-right">{{ i.principal + i.interest | number: '1.2-2' }}</td>
                      <td class="p-2">{{ i.paidDate }}</td>
                    </tr>
                  }
                </tbody>
              </table>
              @if (v.loan.notes) { <p class="mt-3 text-slate-500">{{ v.loan.notes }}</p> }
              <div class="mt-5 flex flex-wrap justify-end gap-2">
                <button class="btn-light mr-auto" (click)="paper(v)">Print schedule</button>
                @if (v.loan.status === 'DRAFT') {
                  @if (can('DELETE')) { <button class="btn-light" (click)="remove(v)">Delete</button> }
                  @if (can('POST')) { <button class="btn" (click)="begin('start', v)">{{ v.loan.direction === 'BORROWED' ? 'Receive money' : 'Pay out' }}</button> }
                }
                @if (can('REVERSE') && repaid(v)) { <button class="btn-light" (click)="reverse(v, 'reverse-repayment', 'Reverse the latest repayment?')">Reverse last repayment</button> }
                @if (v.loan.status === 'ACTIVE') {
                  @if (can('REVERSE') && !repaid(v)) { <button class="btn-light" (click)="reverse(v, 'cancel', 'Cancel this loan?')">Cancel loan</button> }
                  @if (can('POST')) {
                    <button class="btn-light" (click)="begin('payoff', v)">Pay off in full</button>
                    <button class="btn" (click)="begin('repay', v)">Record repayment</button>
                  }
                }
              </div>
            }
          </div>
        </div>
      </div>
    }

    @if (editing() && options(); as o) {
      <div class="modal-backdrop">
        <form class="modal max-w-3xl" (ngSubmit)="save()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="cash" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">New loan</h2><p class="text-sm text-white/80">Nothing is posted until the money moves</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-y-auto p-6">
            <div class="grid gap-4 sm:grid-cols-3">
              <label><span class="label">Type *</span><select class="input" name="direction" [(ngModel)]="form.direction"><option value="BORROWED">We borrow</option><option value="LENT">We lend</option></select></label>
              <label class="sm:col-span-2"><span class="label">{{ form.direction === 'BORROWED' ? 'Lender' : 'Borrower' }} *</span><input class="input" name="counterparty" [(ngModel)]="form.counterparty" required maxlength="150" /></label>
              <label><span class="label">Currency</span><select class="input" name="currencyCode" [(ngModel)]="form.currencyCode" (change)="preview.set([])">@for (c of o.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
              <label><span class="label">Amount *</span><input type="number" step="any" min="0" class="input" name="principal" [(ngModel)]="form.principal" (change)="preview.set([])" required /></label>
              <label><span class="label">Interest % a year *</span><input type="number" step="any" min="0" class="input" name="annualRate" [(ngModel)]="form.annualRate" (change)="preview.set([])" required /></label>
              <label><span class="label">Interest worked on</span><select class="input" name="method" [(ngModel)]="form.method" (change)="preview.set([])"><option value="REDUCING">Reducing balance</option><option value="FLAT">Flat (original amount)</option></select></label>
              <label><span class="label">Monthly repayments *</span><input type="number" min="1" max="600" class="input" name="months" [(ngModel)]="form.months" (change)="preview.set([])" required /></label>
              <label><span class="label">Money moves on *</span><input type="date" class="input" name="startDate" [(ngModel)]="form.startDate" required /></label>
              <label><span class="label">First repayment *</span><input type="date" class="input" name="firstDueDate" [(ngModel)]="form.firstDueDate" (change)="preview.set([])" required /></label>
              <label class="sm:col-span-3"><span class="label">Notes</span><input class="input" name="notes" [(ngModel)]="form.notes" maxlength="500" /></label>
            </div>
            @if (preview().length) {
              <p class="mt-4 font-semibold">First payment {{ preview()[0].principal + preview()[0].interest | number: '1.2-2' }} · total interest {{ totalInterest() | number: '1.2-2' }} · last due {{ preview()[preview().length - 1].due }}</p>
            }
          </div>
          <div class="modal-foot">
            <button type="button" class="btn-light mr-auto" (click)="showPreview()">Work out repayments</button>
            <button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button>
            <button class="btn" [disabled]="busy()">Save loan</button>
          </div>
        </form>
      </div>
    }

    @if (sheet(); as s) { <app-sheet [data]="s" (closed)="sheet.set(null)" /> }
  `,
})
export class Loans implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly badge = BADGE;
  readonly tabs = [{ id: '', label: 'All' }, { id: 'BORROWED', label: 'Borrowed' }, { id: 'LENT', label: 'Lent' }];
  readonly canCreate = this.session.can('FIN.LOAN.CREATE');
  readonly rows = signal<Loan[]>([]);
  readonly total = signal(0);
  readonly page = signal(0);
  readonly size = signal(20);
  readonly options = signal<Options | null>(null);
  readonly view = signal<View | null>(null);
  readonly action = signal<Action | null>(null);
  readonly editing = signal(false);
  readonly busy = signal(false);
  readonly preview = signal<Instalment[]>([]);
  readonly sheet = signal<SheetData | null>(null);
  direction = '';
  q = '';
  form = this.blank();
  move = { accountId: null as number | null, opening: false, date: today(), interest: null as number | null, exchangeRate: null as number | null };

  async ngOnInit(): Promise<void> {
    await this.load();
    try {
      this.options.set(await firstValueFrom(this.http.get<Options>('/api/loans/options')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  can(action: string): boolean {
    return this.session.can('FIN.LOAN.' + action);
  }

  repaid(v: View): boolean {
    return v.schedule.some(i => i.paidDate);
  }

  totalInterest(): number {
    return this.preview().reduce((n, i) => n + i.interest, 0);
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('direction', this.direction).set('q', this.q).set('page', this.page()).set('size', this.size());
      const result = await firstValueFrom(this.http.get<{ items: Loan[]; total: number }>('/api/loans', { params }));
      this.rows.set(result.items);
      this.total.set(result.total);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  async open(id: number): Promise<void> {
    try {
      const view = await firstValueFrom(this.http.get<View>(`/api/loans/${id}`));
      this.action.set(null);
      this.view.set(view);
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  start(): void {
    this.form = this.blank();
    this.preview.set([]);
    this.editing.set(true);
  }

  showPreview(): Promise<void> {
    return this.run(async () => this.preview.set(await firstValueFrom(this.http.post<Instalment[]>('/api/loans/preview', this.form))), false);
  }

  save(): Promise<void> {
    return this.run(async () => {
      const { id } = await firstValueFrom(this.http.post<{ id: number }>('/api/loans', this.form));
      this.editing.set(false);
      this.toast.success('Loan saved');
      await this.open(id);
    });
  }

  begin(action: Action, v: View): void {
    const next = v.schedule.find(i => !i.paidDate);
    this.move = { accountId: null, opening: false, date: today(), interest: action === 'repay' ? next?.interest ?? 0 : 0, exchangeRate: null };
    this.action.set(action);
  }

  confirmMove(v: View): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/loans/${v.loan.id}/${this.action()}`, this.move));
      this.toast.success('Posted');
      await this.open(v.loan.id);
    });
  }

  reverse(v: View, path: string, question: string): Promise<void> | void {
    if (!confirm(question)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/loans/${v.loan.id}/${path}`, { date: today() }));
      await this.open(v.loan.id);
    });
  }

  remove(v: View): Promise<void> | void {
    if (!confirm(`Delete ${v.loan.number}?`)) return;
    return this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/loans/${v.loan.id}`));
      this.view.set(null);
    });
  }

  paper(v: View): void {
    const l = v.loan;
    this.sheet.set({
      title: 'Loan schedule', number: l.number, party: [l.direction === 'BORROWED' ? 'Lender' : 'Borrower', l.counterparty],
      facts: [['Amount', `${l.currencyCode} ${money(l.principal)}`], ['Interest', `${l.annualRate}% a year, ${l.method === 'FLAT' ? 'flat' : 'reducing balance'}`], ['Date', l.startDate]],
      headings: ['Due', 'Principal', 'Interest', 'Payment', 'Paid'],
      rows: v.schedule.map(i => [i.due, money(i.principal), money(i.interest), money(i.principal + i.interest), i.paidDate ?? '']),
      totals: [['Still owed', `${l.currencyCode} ${money(l.outstanding)}`]], notes: l.notes, signature: 'Borrower',
    });
  }

  private blank() {
    return { direction: 'BORROWED', counterparty: '', currencyCode: this.options()?.baseCurrency ?? 'USD', principal: null as number | null, annualRate: 0,
      method: 'REDUCING', months: 12, startDate: today(), firstDueDate: today(), notes: '' };
  }

  private async run(work: () => Promise<unknown>, reload = true): Promise<void> {
    this.busy.set(true);
    try {
      await work();
      if (reload) await this.load();
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
