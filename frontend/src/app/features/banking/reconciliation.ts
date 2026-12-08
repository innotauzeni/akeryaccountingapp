import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Toast } from '../../shared/toast';
import { today } from '../ledger/journals';

interface Line { id: number; date: string; number: string; description: string; amount: number; onStatement: boolean }
interface Sheet { reconciledBalance: number; open: Line[]; history: { id: number; statementDate: string; statementBalance: number; status: string; createdBy: string }[] }

@Component({
  imports: [FormsModule, DatePipe, DecimalPipe, RouterLink],
  template: `
    <div class="page-head">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Bank reconciliation</h1>
        <p class="text-slate-500">Tick the entries that appear on the bank statement until the difference is zero.</p>
      </div>
      <a class="btn" routerLink="/cash/statements" [queryParams]="{ account: accountId }">Import bank statement</a>
    </div>
    <div class="card mb-4 grid gap-3 md:grid-cols-3">
      <label><span class="label">Bank or cash account</span>
        <select class="input" name="account" [(ngModel)]="accountId" (ngModelChange)="load()">
          <option [ngValue]="null">Choose account…</option>
          @for (a of accounts(); track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
        </select></label>
      <label><span class="label">Statement date</span><input type="date" class="input" name="date" [(ngModel)]="date" (change)="load()" /></label>
      <label><span class="label">Closing balance on the statement</span><input type="number" step="any" class="input" name="balance" [(ngModel)]="balance" /></label>
    </div>

    @if (sheet(); as s) {
      <div class="mb-4 grid gap-4 sm:grid-cols-3">
        <div class="card"><div class="text-slate-500">Already reconciled + ticked</div><div class="text-2xl font-bold tabular-nums">{{ cleared() | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-slate-500">Statement balance</div><div class="text-2xl font-bold tabular-nums">{{ balance ?? 0 | number: '1.2-2' }}</div></div>
        <div class="card" [class.!border-emerald-500]="difference() === 0"><div class="text-slate-500">Difference</div>
          <div class="text-2xl font-bold tabular-nums" [class.text-emerald-600]="difference() === 0" [class.text-red-600]="difference() !== 0">{{ difference() | number: '1.2-2' }}</div></div>
      </div>
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase"><tr>
            <th class="w-12 px-4 py-3"><input type="checkbox" aria-label="Tick all" [checked]="ticked().size === s.open.length && s.open.length > 0" (change)="all()" /></th>
            <th class="px-4 py-3">Date</th><th class="px-4 py-3">Journal</th><th class="px-4 py-3">Description</th><th class="px-4 py-3 text-right">Money in</th><th class="px-4 py-3 text-right">Money out</th></tr></thead>
          <tbody>
            @for (l of s.open; track l.id) {
              <tr class="border-t border-slate-100 dark:border-slate-800" [class.bg-emerald-50]="ticked().has(l.id)" [class.dark:bg-emerald-950]="ticked().has(l.id)">
                <td class="px-4 py-2"><input type="checkbox" [attr.aria-label]="'Tick ' + l.number" [checked]="ticked().has(l.id)" (change)="tick(l.id)" /></td>
                <td class="px-4 py-2 whitespace-nowrap">{{ l.date | date: 'dd MMM yyyy' }}</td><td class="px-4 py-2 whitespace-nowrap">{{ l.number }}</td><td class="px-4 py-2">{{ l.description }} @if (l.onStatement) { <span class="badge badge-green">On statement</span> }</td>
                <td class="px-4 py-2 text-right tabular-nums">{{ l.amount > 0 ? (l.amount | number: '1.2-2') : '' }}</td>
                <td class="px-4 py-2 text-right tabular-nums">{{ l.amount < 0 ? (-l.amount | number: '1.2-2') : '' }}</td>
              </tr>
            } @empty { <tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">No entries waiting up to this date</td></tr> }
          </tbody>
        </table>
      </div>
      @if (session.can('CSH.RECON.CREATE')) {
        <button class="btn mt-4" [disabled]="balance === null || difference() !== 0" (click)="complete()">Complete reconciliation</button>
      }
      @if (s.history.length) {
        <h2 class="mt-6 mb-2 font-bold">History</h2>
        <div class="card !p-0">
          @for (h of s.history; track h.id; let first = $first) {
            <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-2 last:border-0 dark:border-slate-800">
              <span class="mr-auto">{{ h.statementDate | date: 'dd MMM yyyy' }} · balance {{ h.statementBalance | number: '1.2-2' }} · {{ h.createdBy }}</span>
              <span class="badge" [class.badge-green]="h.status === 'COMPLETED'">{{ h.status }}</span>
              @if (h.status === 'COMPLETED' && session.can('CSH.RECON.REVERSE')) { <button class="btn-light" (click)="reopen(h.id)">Reopen</button> }
            </div>
          }
        </div>
      }
    }
  `,
})
export class Reconciliation implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly accounts = signal<{ id: number; name: string }[]>([]);
  readonly sheet = signal<Sheet | null>(null);
  readonly ticked = signal(new Set<number>());
  accountId: number | null = Number(inject(ActivatedRoute).snapshot.queryParamMap.get('account')) || null;
  date = today();
  balance: number | null = null;

  ngOnInit(): void {
    this.load();
    this.run(async () => this.accounts.set((await firstValueFrom(this.http.get<{ moneyAccounts: { id: number; name: string }[] }>('/api/trade-options'))).moneyAccounts));
  }

  async load(): Promise<void> {
    this.ticked.set(new Set());
    this.sheet.set(null);
    if (!this.accountId || !this.date) return;
    await this.run(async () => {
      const sheet = await firstValueFrom(this.http.get<Sheet>('/api/reconciliations', { params: { accountId: this.accountId!, to: this.date } }));
      this.ticked.set(new Set(sheet.open.filter(l => l.onStatement).map(l => l.id)));
      this.sheet.set(sheet);
    });
  }

  cleared(): number {
    const s = this.sheet()!;
    return s.open.filter(l => this.ticked().has(l.id)).reduce((t, l) => t + Math.round(l.amount * 10000), Math.round(s.reconciledBalance * 10000)) / 10000;
  }

  difference(): number {
    return Math.round(((this.balance ?? 0) - this.cleared()) * 10000) / 10000;
  }

  tick(id: number): void {
    const next = new Set(this.ticked());
    if (!next.delete(id)) next.add(id);
    this.ticked.set(next);
  }

  all(): void {
    const open = this.sheet()!.open;
    this.ticked.set(new Set(this.ticked().size === open.length ? [] : open.map(l => l.id)));
  }

  async complete(): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.http.post('/api/reconciliations', { accountId: this.accountId, statementDate: this.date, statementBalance: this.balance, lineIds: [...this.ticked()] }));
      this.toast.success('Reconciled');
      await this.load();
    });
  }

  async reopen(id: number): Promise<void> {
    if (!confirm('Reopen this reconciliation?')) return;
    await this.run(async () => {
      await firstValueFrom(this.http.post(`/api/reconciliations/${id}/reopen`, {}));
      await this.load();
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
