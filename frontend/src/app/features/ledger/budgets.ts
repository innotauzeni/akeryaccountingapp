import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';

export interface Budget { id: number; name: string; startDate: string; branchId: number | null; branch: string | null; costCentreId: number | null; costCentre: string | null; status: string; approvedBy: string | null; income: number; expense: number }
interface Account { id: number; code: string; name: string; accountType: 'INCOME' | 'EXPENSE' }
interface Option { id: number; name: string }
interface Line { accountId: number; amounts: (number | null)[] }

export const monthNames = (start: string): string[] => Array.from({ length: 12 }, (_, i) => {
  const [y, m] = start.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + i, 1)).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
});
const total = (values: (number | null)[]) => values.reduce<number>((t, v) => t + Math.round((v ?? 0) * 10000), 0) / 10000;

/** The list of budgets, and the grid of twelve months used to write one. */
@Component({
  imports: [FormsModule, DecimalPipe, DatePipe, RouterLink, Icon],
  template: `
    @if (!editing()) {
      <div class="page-head">
        <div class="mr-auto"><h1 class="text-2xl font-bold">Budgets</h1><p class="text-slate-500">What you plan to earn and spend, month by month</p></div>
        @if (can('CREATE')) { <button class="btn" (click)="start()"><app-icon name="plus" /> New budget</button> }
      </div>
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-4 py-3">Budget</th><th class="px-4 py-3">Year from</th><th class="px-4 py-3">Covers</th><th class="px-4 py-3 text-right">Income</th><th class="px-4 py-3 text-right">Expenses</th><th class="px-4 py-3 text-right">Surplus</th><th class="px-4 py-3">Status</th><th class="px-4 py-3"></th></tr></thead>
          <tbody class="tabular-nums">
            @for (b of budgets(); track b.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-4 py-2.5 font-medium">{{ b.name }}</td><td class="px-4 py-2.5">{{ b.startDate | date: 'MMM yyyy' }}</td>
                <td class="px-4 py-2.5">{{ b.branch ?? 'All branches' }}@if (b.costCentre) { · {{ b.costCentre }} }</td>
                <td class="px-4 py-2.5 text-right">{{ b.income | number: '1.2-2' }}</td><td class="px-4 py-2.5 text-right">{{ b.expense | number: '1.2-2' }}</td>
                <td class="px-4 py-2.5 text-right" [class.text-red-600]="b.income < b.expense">{{ b.income - b.expense | number: '1.2-2' }}</td>
                <td class="px-4 py-2.5"><span class="badge" [class]="b.status === 'APPROVED' ? 'badge-green' : 'badge-amber'">{{ b.status }}</span></td>
                <td class="px-4 py-1.5 text-right whitespace-nowrap">
                  @if (session.can('RPT.BUDGET.VIEW')) { <a class="btn-light !py-1" routerLink="/reports/budget" [queryParams]="{ id: b.id }">vs actual</a> }
                  <button class="btn-icon" title="Open" aria-label="Open" (click)="open(b)"><app-icon name="pencil" /></button>
                </td>
              </tr>
            } @empty { <tr><td colspan="8" class="px-4 py-12 text-center text-slate-400">No budgets yet</td></tr> }
          </tbody>
        </table>
      </div>
    } @else {
      <div class="card mb-3 flex flex-wrap items-end gap-3">
        <button class="btn-light" (click)="back()">← Budgets</button>
        <label class="min-w-52 flex-1"><span class="label">Name</span><input class="input" name="name" [(ngModel)]="name" [disabled]="locked()" maxlength="100" /></label>
        <label><span class="label">Year starts</span><input type="month" class="input !w-auto" name="month" [(ngModel)]="month" [disabled]="locked()" /></label>
        <label><span class="label">Branch</span><select class="input !w-auto" name="branch" [(ngModel)]="branchId" [disabled]="locked()"><option [ngValue]="null">All branches</option>@for (b of branches(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }</select></label>
        <label><span class="label">Cost centre</span><select class="input !w-auto" name="centre" [(ngModel)]="costCentreId" [disabled]="locked()"><option [ngValue]="null">All</option>@for (c of centres(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }</select></label>
        @if (!locked() && can(id ? 'EDIT' : 'CREATE')) { <button class="btn" [disabled]="busy()" (click)="save()">Save</button> }
        @if (id && !locked() && can('APPROVE')) { <button class="btn-light" (click)="act('approve', 'Approved')">Approve</button> }
        @if (id && locked() && can('APPROVE')) { <button class="btn-light" (click)="act('reopen', 'Reopened')">Reopen</button> }
        @if (id && !locked() && can('DELETE')) { <button class="btn-light !text-red-600" (click)="remove()">Delete</button> }
      </div>

      @if (!locked()) {
        <div class="mb-3 flex flex-wrap items-end gap-2">
          <select class="input !w-80" aria-label="Add an account" [ngModel]="null" (ngModelChange)="add($event)">
            <option [ngValue]="null">+ Add an account…</option>
            @for (a of unused(); track a.id) { <option [ngValue]="a.id">{{ a.code }} {{ a.name }}</option> }
          </select>
          @if (can('CREATE')) {
            <span class="ml-auto self-center text-slate-500">Start from last year's actual figures, changed by</span>
            <input type="number" step="any" class="input !w-20" aria-label="Percent change" [(ngModel)]="percent" /> <span class="self-center">%</span>
            <button class="btn-light" (click)="copyActuals()">Copy actuals</button>
          }
        </div>
      }

      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr>
            <th class="sticky left-0 z-10 min-w-60 px-3 py-2" style="background: var(--table-head)">Account</th>
            @for (m of months(); track m) { <th class="px-1 py-2 text-right">{{ m }}</th> }
            <th class="px-3 py-2 text-right">Year</th><th class="px-2 py-2"></th></tr></thead>
          <tbody class="tabular-nums">
            @for (group of groups; track group[0]) {
              <tr class="bg-slate-100 font-bold dark:bg-slate-800"><td class="sticky left-0 bg-slate-100 px-3 py-1.5 dark:bg-slate-800">{{ group[1] }}</td>
                @for (v of sums(group[0]); track $index) { <td class="px-1 py-1.5 text-right">{{ v | number: '1.0-2' }}</td> }
                <td class="px-3 py-1.5 text-right">{{ yearOf(group[0]) | number: '1.2-2' }}</td><td></td></tr>
              @for (l of linesOf(group[0]); track l.accountId) {
                <tr class="border-t border-slate-100 dark:border-slate-800">
                  <td class="sticky left-0 bg-white px-3 py-1 dark:bg-slate-900">{{ accountName(l.accountId) }}</td>
                  @for (m of months(); track $index; let i = $index) {
                    <td class="px-0.5 py-1"><input type="number" step="any" class="input !w-24 !px-1.5 !py-1 text-right" [attr.aria-label]="accountName(l.accountId) + ' ' + m" [(ngModel)]="l.amounts[i]" [disabled]="locked()" /></td>
                  }
                  <td class="px-3 py-1 text-right font-medium">{{ rowTotal(l) | number: '1.2-2' }}</td>
                  <td class="px-2 py-1 whitespace-nowrap">
                    @if (!locked()) {
                      <button class="btn-icon !p-1" title="Spread a yearly figure evenly" aria-label="Spread" (click)="spread(l)">÷12</button>
                      <button class="btn-icon !p-1" title="Copy the first month to all" aria-label="Fill across" (click)="across(l)">→</button>
                      <button class="btn-icon !p-1 !text-red-600" title="Remove" aria-label="Remove account" (click)="drop(l)">×</button>
                    }
                  </td>
                </tr>
              }
            }
          </tbody>
          <tfoot class="border-t-4 border-double border-slate-400 font-bold"><tr><td class="sticky left-0 bg-white px-3 py-2 dark:bg-slate-900">Surplus or deficit</td>
            @for (v of sums('INCOME'); track $index) { <td class="px-1 py-2 text-right">{{ v - sums('EXPENSE')[$index] | number: '1.0-2' }}</td> }
            <td class="px-3 py-2 text-right">{{ yearOf('INCOME') - yearOf('EXPENSE') | number: '1.2-2' }}</td><td></td></tr></tfoot>
        </table>
      </div>
    }
  `,
})
export class Budgets implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly groups: ['INCOME' | 'EXPENSE', string][] = [['INCOME', 'Income'], ['EXPENSE', 'Expenses']];
  readonly budgets = signal<Budget[]>([]);
  readonly accounts = signal<Account[]>([]);
  readonly branches = signal<Option[]>([]);
  readonly centres = signal<Option[]>([]);
  readonly lines = signal<Line[]>([]);
  readonly editing = signal(false);
  readonly locked = signal(false);
  readonly busy = signal(false);

  id: number | null = null;
  name = '';
  month = `${new Date().getFullYear()}-01`;
  branchId: number | null = null;
  costCentreId: number | null = null;
  percent = 0;

  ngOnInit(): void {
    this.run(async () => {
      const o = await firstValueFrom(this.http.get<{ accounts: Account[]; branches: Option[]; costCentres: Option[] }>('/api/budgets/options'));
      this.accounts.set(o.accounts);
      this.branches.set(o.branches);
      this.centres.set(o.costCentres);
    });
    this.load();
  }

  can(action: string): boolean {
    return this.session.can(`FIN.BUDGET.${action}`);
  }

  private load(): Promise<void> {
    return this.run(async () => this.budgets.set(await firstValueFrom(this.http.get<Budget[]>('/api/budgets'))));
  }

  months(): string[] {
    return monthNames(`${this.month || '2000-01'}-01`);
  }

  start(): void {
    this.id = null;
    this.name = `Budget ${new Date().getFullYear()}`;
    this.month = `${new Date().getFullYear()}-01`;
    this.branchId = this.costCentreId = null;
    this.lines.set([]);
    this.locked.set(false);
    this.editing.set(true);
  }

  open(b: Budget): Promise<void> {
    return this.run(async () => {
      const found = await firstValueFrom(this.http.get<{ budget: Budget; lines: Line[] }>(`/api/budgets/${b.id}`));
      this.id = b.id;
      this.name = found.budget.name;
      this.month = found.budget.startDate.slice(0, 7);
      this.branchId = found.budget.branchId;
      this.costCentreId = found.budget.costCentreId;
      this.lines.set(found.lines);
      this.locked.set(found.budget.status !== 'DRAFT');
      this.editing.set(true);
    });
  }

  back(): void {
    this.editing.set(false);
    this.load();
  }

  accountName(id: number): string {
    const a = this.accounts().find(x => x.id === id);
    return a ? `${a.code} ${a.name}` : '';
  }

  unused(): Account[] {
    const used = new Set(this.lines().map(l => l.accountId));
    return this.accounts().filter(a => !used.has(a.id));
  }

  linesOf(type: string): Line[] {
    const rank = new Map(this.accounts().map((a, i) => [a.id, [a.accountType, i] as const]));
    return this.lines().filter(l => rank.get(l.accountId)?.[0] === type).sort((a, b) => rank.get(a.accountId)![1] - rank.get(b.accountId)![1]);
  }

  rowTotal(l: Line): number {
    return total(l.amounts);
  }

  sums(type: string): number[] {
    const lines = this.linesOf(type);
    return Array.from({ length: 12 }, (_, i) => total(lines.map(l => l.amounts[i])));
  }

  yearOf(type: string): number {
    return total(this.sums(type));
  }

  add(accountId: number | null): void {
    if (accountId) this.lines.update(l => [...l, { accountId, amounts: Array(12).fill(0) }]);
  }

  drop(line: Line): void {
    this.lines.update(l => l.filter(x => x !== line));
  }

  private replace(line: Line, amounts: number[]): void {
    this.lines.update(l => l.map(x => x === line ? { ...x, amounts } : x));
  }

  /** Cents that do not divide go into the last month, so the year still adds up. */
  spread(line: Line): void {
    const answer = prompt('Amount for the whole year', String(this.rowTotal(line) || ''));
    const year = Number(answer?.replaceAll(',', ''));
    if (!answer || !Number.isFinite(year)) return;
    const each = Math.floor((year * 100) / 12) / 100;
    this.replace(line, [...Array(11).fill(each), Math.round((year - each * 11) * 100) / 100]);
  }

  across(line: Line): void {
    this.replace(line, Array(12).fill(line.amounts[0] ?? 0));
  }

  copyActuals(): Promise<void> {
    return this.run(async () => {
      const [y, m] = this.month.split('-');
      const params: Record<string, string | number> = { startDate: `${Number(y) - 1}-${m}-01` };
      if (this.branchId) params['branchId'] = this.branchId;
      if (this.costCentreId) params['costCentreId'] = this.costCentreId;
      const found = await firstValueFrom(this.http.get<Line[]>('/api/budgets/actuals', { params }));
      if (!found.length) {
        this.toast.error('Nothing was posted in the year before');
        return;
      }
      if (this.lines().length && !confirm('Replace the figures with last year’s actuals?')) return;
      const factor = 1 + (this.percent || 0) / 100;
      this.lines.set(found.map(l => ({ accountId: l.accountId, amounts: l.amounts.map(v => Math.round((v ?? 0) * factor * 100) / 100) })));
    });
  }

  async save(): Promise<void> {
    if (!this.name.trim() || !this.month) {
      this.toast.error('Give the budget a name and a starting month');
      return;
    }
    this.busy.set(true);
    await this.run(async () => {
      const body = { name: this.name, startDate: `${this.month}-01`, branchId: this.branchId, costCentreId: this.costCentreId,
        lines: this.lines().map(l => ({ accountId: l.accountId, amounts: l.amounts.map(v => v ?? 0) })) };
      if (this.id) await firstValueFrom(this.http.put(`/api/budgets/${this.id}`, body));
      else this.id = (await firstValueFrom(this.http.post<{ id: number }>('/api/budgets', body))).id;
      this.toast.success('Saved');
    });
    this.busy.set(false);
  }

  act(action: 'approve' | 'reopen', done: string): Promise<void> {
    return this.run(async () => {
      await firstValueFrom(this.http.post(`/api/budgets/${this.id}/${action}`, {}));
      this.locked.set(action === 'approve');
      this.toast.success(done);
    });
  }

  async remove(): Promise<void> {
    if (!confirm(`Delete "${this.name}"?`)) return;
    await this.run(async () => {
      await firstValueFrom(this.http.delete(`/api/budgets/${this.id}`));
      this.back();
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
