import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface Investment { id: number; number: string; type: string; institution: string; description: string | null; currencyCode: string; cost: number; carrying: number; income: number; annualRate: number; startDate: string; maturityDate: string | null; status: string }
interface Row { investment: Investment; expectedInterest: number | null }
interface Data { baseCurrency: string; currencies: { id: string; name: string }[]; accounts: { id: number; name: string }[]; investments: Row[] }
interface Movement { date: string; kind: string; amount: number; note: string | null; status: string; createdBy: string }

const TYPES: Record<string, string> = { FIXED_DEPOSIT: 'Fixed deposit', TREASURY_BILL: 'Treasury bill', MONEY_MARKET: 'Money market', SHARES: 'Shares', OTHER: 'Other' };
const KINDS: Record<string, string> = { INCOME: 'Income received', REINVEST: 'Income added to it', WITHDRAW: 'Withdraw or sell', REVALUE: 'New market value' };

@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-6xl space-y-4">
      <app-form-head icon="chart" title="Investments" subtitle="Deposits, bills and shares: what they cost, what they are carried at and what they have earned" />
      <section class="section overflow-x-auto">
        @if (canCreate) { <button class="btn mb-3" (click)="start()"><app-icon name="plus" /> New investment</button> }
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-2">Number</th><th class="p-2">With</th><th class="p-2">Type</th><th class="p-2 text-right">Cost</th><th class="p-2 text-right">Carried at</th><th class="p-2 text-right">Income so far</th><th class="p-2">Matures</th><th class="p-2">Status</th><th class="p-2"></th></tr></thead>
          <tbody>
            @for (r of data()?.investments; track r.investment.id) {
              <tr class="border-b border-slate-100 dark:border-slate-800">
                <td class="p-2 font-medium">{{ r.investment.number }}</td><td class="p-2">{{ r.investment.institution }}</td><td class="p-2">{{ types[r.investment.type] }}</td>
                <td class="p-2 text-right">{{ r.investment.currencyCode }} {{ r.investment.cost | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.investment.carrying | number: '1.2-2' }}</td><td class="p-2 text-right">{{ r.investment.income | number: '1.2-2' }}</td>
                <td class="p-2">{{ r.investment.maturityDate }} @if (due(r.investment); as d) { <span class="badge" [class]="d === 'Matured' ? 'badge-red' : 'badge-amber'">{{ d }}</span> }
                  @if (r.expectedInterest !== null) { <div class="text-xs text-slate-400">≈ {{ r.expectedInterest | number: '1.2-2' }} interest</div> }</td>
                <td class="p-2"><span class="badge" [class.badge-green]="r.investment.status === 'ACTIVE'">{{ r.investment.status }}</span></td>
                <td class="p-2 text-right"><button class="action" (click)="open(r.investment)" aria-label="View"><app-icon name="eye" /></button></td>
              </tr>
            } @empty { <tr><td colspan="9" class="p-3 text-slate-500">No investments yet.</td></tr> }
          </tbody>
        </table>
      </section>
    </div>

    @if (current(); as i) {
      <div class="modal-backdrop">
        <div class="modal max-w-3xl" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="chart" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">{{ i.number }} · {{ i.institution }}</h2><p class="text-sm text-white/80">{{ types[i.type] }} · carried at {{ i.currencyCode }} {{ i.carrying | number: '1.2-2' }} · {{ i.annualRate }}% a year</p></div>
            <button class="modal-close" (click)="selected.set(0)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="overflow-auto p-6">
            @if (canPost && i.status === 'ACTIVE') {
              <form class="grid items-end gap-3 rounded-xl bg-slate-100 p-3 sm:grid-cols-3 dark:bg-slate-800" (ngSubmit)="record(i)">
                <label><span class="label">What happened</span><select class="input" name="kind" [(ngModel)]="move.kind">@for (k of kinds; track k[0]) { <option [value]="k[0]">{{ k[1] }}</option> }</select></label>
                <label><span class="label">Date</span><input type="date" class="input" name="date" [(ngModel)]="move.date" /></label>
                <label><span class="label">{{ move.kind === 'REVALUE' ? 'Worth now' : move.kind === 'WITHDRAW' ? 'Money received' : 'Amount' }}</span><input type="number" step="any" min="0" class="input" name="amount" [(ngModel)]="move.amount" required /></label>
                @if (move.kind === 'INCOME' || move.kind === 'WITHDRAW') {
                  <label><span class="label">Into account</span><select class="input" name="accountId" [(ngModel)]="move.accountId">@for (a of data()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label>
                }
                @if (move.kind === 'WITHDRAW') { <label><span class="label">Part of the investment taken out</span><input type="number" step="any" min="0" class="input" name="carried" [(ngModel)]="move.carried" placeholder="As much as received" /></label> }
                <button class="btn">Post</button>
              </form>
            }
            <table class="mt-4 w-full text-left">
              <thead class="grid-head"><tr><th class="p-2">Date</th><th class="p-2">What</th><th class="p-2 text-right">Amount</th><th class="p-2">By</th></tr></thead>
              <tbody>
                @for (m of movements(); track $index) {
                  <tr class="border-b border-slate-100 dark:border-slate-800" [class.line-through]="m.status === 'CANCELLED'"><td class="p-2">{{ m.date }}</td><td class="p-2">{{ labels[m.kind] }}</td><td class="p-2 text-right">{{ m.amount | number: '1.2-2' }}</td><td class="p-2 text-xs">{{ m.createdBy }}</td></tr>
                } @empty { <tr><td colspan="4" class="p-2 text-slate-500">Nothing since it was placed.</td></tr> }
              </tbody>
            </table>
            @if (canReverse && hasPosted()) { <button class="btn-light mt-3" (click)="reverse(i)">Reverse the latest entry</button> }
          </div>
        </div>
      </div>
    }

    @if (editing() && data(); as d) {
      <div class="modal-backdrop">
        <form class="modal max-w-2xl" (ngSubmit)="create()" role="dialog" aria-modal="true">
          <div class="modal-head">
            <span class="modal-icon"><app-icon name="chart" /></span>
            <div class="mr-auto"><h2 class="text-lg font-bold">New investment</h2><p class="text-sm text-white/80">Posted as soon as you save</p></div>
            <button type="button" class="modal-close" (click)="editing.set(false)" aria-label="Close"><app-icon name="x" /></button>
          </div>
          <div class="grid gap-4 overflow-y-auto p-6 sm:grid-cols-3">
            <label><span class="label">Type</span><select class="input" name="type" [(ngModel)]="form.type">@for (t of typeList; track t[0]) { <option [value]="t[0]">{{ t[1] }}</option> }</select></label>
            <label class="sm:col-span-2"><span class="label">Bank or institution *</span><input class="input" name="institution" [(ngModel)]="form.institution" required maxlength="150" /></label>
            <label><span class="label">Currency</span><select class="input" name="currencyCode" [(ngModel)]="form.currencyCode">@for (c of d.currencies; track c.id) { <option [value]="c.id">{{ c.name }}</option> }</select></label>
            <label><span class="label">Amount *</span><input type="number" step="any" min="0" class="input" name="amount" [(ngModel)]="form.amount" required /></label>
            <label><span class="label">Interest % a year</span><input type="number" step="any" min="0" class="input" name="annualRate" [(ngModel)]="form.annualRate" /></label>
            <label><span class="label">Date *</span><input type="date" class="input" name="startDate" [(ngModel)]="form.startDate" required /></label>
            <label><span class="label">Matures</span><input type="date" class="input" name="maturityDate" [(ngModel)]="form.maturityDate" /></label>
            <label class="sm:col-span-3"><span class="label">Description</span><input class="input" name="description" [(ngModel)]="form.description" maxlength="250" /></label>
            <label class="flex items-center gap-2 sm:col-span-3"><input type="checkbox" name="opening" [(ngModel)]="form.opening" /> We already held this: bring it into the books without moving money</label>
            @if (!form.opening) { <label class="sm:col-span-3"><span class="label">Paid from *</span><select class="input" name="fromAccount" [(ngModel)]="form.accountId" required>@for (a of d.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }</select></label> }
          </div>
          <div class="modal-foot"><button type="button" class="btn-light" (click)="editing.set(false)">Cancel</button><button class="btn">Save and post</button></div>
        </form>
      </div>
    }
  `,
})
export class Investments implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  private readonly session = inject(Session);

  readonly types = TYPES;
  readonly labels = KINDS;
  readonly typeList = Object.entries(TYPES);
  readonly kinds = Object.entries(KINDS);
  readonly canCreate = this.session.can('FIN.INVEST.CREATE') && this.session.can('FIN.INVEST.POST');
  readonly canPost = this.session.can('FIN.INVEST.POST');
  readonly canReverse = this.session.can('FIN.INVEST.REVERSE');
  readonly data = signal<Data | null>(null);
  readonly selected = signal(0);
  readonly current = computed(() => this.data()?.investments.find(r => r.investment.id === this.selected())?.investment);
  readonly movements = signal<Movement[]>([]);
  readonly hasPosted = computed(() => this.movements().some(m => m.status === 'POSTED'));
  readonly editing = signal(false);
  form = this.blank();
  move = { kind: 'INCOME', date: today(), amount: null as number | null, accountId: null as number | null, carried: null as number | null };

  ngOnInit(): void {
    this.load();
  }

  due(i: Investment): string | null {
    if (!i.maturityDate || i.status !== 'ACTIVE') return null;
    const days = (new Date(i.maturityDate).getTime() - new Date(today()).getTime()) / 86400000;
    return days <= 0 ? 'Matured' : days <= 30 ? `in ${days} days` : null;
  }

  start(): void {
    this.form = this.blank();
    this.editing.set(true);
  }

  async open(i: Investment): Promise<void> {
    this.movements.set([]);
    this.selected.set(i.id);
    try {
      this.movements.set(await firstValueFrom(this.http.get<Movement[]>(`/api/investments/${i.id}/movements`)));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  create(): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post('/api/investments', { ...this.form, maturityDate: this.form.maturityDate || null }));
      this.editing.set(false);
      this.toast.success('Posted');
    });
  }

  record(i: Investment): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/investments/${i.id}/movements`, this.move));
      this.move = { ...this.move, amount: null, carried: null };
      this.toast.success('Posted');
      await this.load();
      await this.open(i);
    });
  }

  reverse(i: Investment): Promise<void> | void {
    if (!confirm('Reverse the latest entry?')) return;
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/investments/${i.id}/reverse-last`, {}));
      await this.load();
      await this.open(i);
    });
  }

  private blank() {
    return { type: 'FIXED_DEPOSIT', institution: '', description: '', currencyCode: this.data()?.baseCurrency ?? 'USD', amount: null as number | null, annualRate: 0,
      startDate: today(), maturityDate: null as string | null, accountId: null as number | null, opening: false };
  }

  private async load(): Promise<void> {
    try {
      this.data.set(await firstValueFrom(this.http.get<Data>('/api/investments')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      await this.load();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
