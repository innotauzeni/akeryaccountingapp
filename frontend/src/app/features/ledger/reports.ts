import { Letterhead } from '../../shared/print-letterhead';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface TrialRow { accountId: number | null; code: string; name: string; accountType: string; opening: number; debit: number; credit: number; closing: number }
interface Entry { journalId: number; date: string; number: string; description: string; currency: string; amount: number; debit: number; credit: number; balance: number }
interface Ledger { account: string; opening: number; entries: Entry[]; closing: number; truncated: boolean }
interface Options { baseCurrency: string; accounts: { id: number; name: string }[] }

@Component({
  imports: [Letterhead, FormsModule, DecimalPipe, DatePipe, RouterLink, HasPermission, Icon],
  template: `
    <app-letterhead />
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">{{ trial ? 'Trial balance' : 'General ledger' }}</h1>
        <p class="text-slate-500">{{ scope() }} · amounts in {{ options()?.baseCurrency }}</p>
      </div>
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        @if (!trial) {
          <label><span class="label">Account</span>
            <select class="input !w-72" aria-label="Account" [(ngModel)]="accountId" (ngModelChange)="load()">
              <option [ngValue]="null">Choose account…</option>
              @for (a of options()?.accounts; track a.id) { <option [ngValue]="a.id">{{ a.name }}</option> }
            </select></label>
        }
        <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" (change)="load()" /></label>
        <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" (change)="load()" /></label>
        <button *hasPermission="permission + '.EXPORT'" class="btn-light" (click)="exportCsv()"><app-icon name="download" /> Export</button>
        <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
      </div>
    </div>

    <div class="card overflow-x-auto !p-0">
      @if (trial) {
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase">
            <tr><th class="px-4 py-3">Code</th><th class="px-4 py-3">Account</th><th class="px-4 py-3 text-right">Opening</th><th class="px-4 py-3 text-right">Debit</th><th class="px-4 py-3 text-right">Credit</th><th class="px-4 py-3 text-right">Closing</th></tr>
          </thead>
          <tbody class="tabular-nums">
            @for (r of rows(); track r.accountId) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-4 py-2">{{ r.code }}</td>
                <td class="px-4 py-2">
                  @if (r.accountId && session.can('RPT.LEDGER.VIEW')) { <button class="cursor-pointer hover:underline" (click)="drill(r)">{{ r.name }}</button> }
                  @else { {{ r.name }} }
                </td>
                <td class="px-4 py-2 text-right">{{ r.opening | number: '1.2-2' }}</td>
                <td class="px-4 py-2 text-right">{{ r.debit | number: '1.2-2' }}</td>
                <td class="px-4 py-2 text-right">{{ r.credit | number: '1.2-2' }}</td>
                <td class="px-4 py-2 text-right font-medium">{{ r.closing | number: '1.2-2' }}</td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="px-4 py-12 text-center text-slate-400">Nothing posted for these dates</td></tr>
            }
          </tbody>
          <tfoot class="border-t-2 border-slate-300 font-bold tabular-nums dark:border-slate-700">
            <tr><td class="px-4 py-3" colspan="2">Total</td><td class="px-4 text-right">{{ total('opening') | number: '1.2-2' }}</td><td class="px-4 text-right">{{ total('debit') | number: '1.2-2' }}</td><td class="px-4 text-right">{{ total('credit') | number: '1.2-2' }}</td><td class="px-4 text-right">{{ total('closing') | number: '1.2-2' }}</td></tr>
          </tfoot>
        </table>
      } @else if (ledger(); as l) {
        <table class="w-full text-left">
          <thead class="grid-head text-xs uppercase">
            <tr><th class="px-4 py-3">Date</th><th class="px-4 py-3">Journal</th><th class="px-4 py-3">Description</th><th class="px-4 py-3 text-right">Original amount</th><th class="px-4 py-3 text-right">Debit</th><th class="px-4 py-3 text-right">Credit</th><th class="px-4 py-3 text-right">Balance</th></tr>
          </thead>
          <tbody class="tabular-nums">
            <tr class="border-t border-slate-100 font-medium dark:border-slate-800"><td class="px-4 py-2" colspan="6">Opening balance</td><td class="px-4 text-right">{{ l.opening | number: '1.2-2' }}</td></tr>
            @for (e of l.entries; track $index) {
              <tr class="border-t border-slate-100 dark:border-slate-800">
                <td class="px-4 py-2 whitespace-nowrap">{{ e.date | date: 'dd MMM yyyy' }}</td>
                <td class="px-4 py-2 whitespace-nowrap"><a class="hover:underline" routerLink="/journals" [queryParams]="{ id: e.journalId }">{{ e.number }}</a></td>
                <td class="max-w-md truncate px-4 py-2">{{ e.description }}</td>
                <td class="px-4 py-2 text-right">{{ e.amount | number: '1.2-2' }} {{ e.currency }}</td>
                <td class="px-4 py-2 text-right">{{ e.debit | number: '1.2-2' }}</td>
                <td class="px-4 py-2 text-right">{{ e.credit | number: '1.2-2' }}</td>
                <td class="px-4 py-2 text-right">{{ e.balance | number: '1.2-2' }}</td>
              </tr>
            }
            <tr class="border-t-2 border-slate-300 font-bold dark:border-slate-700"><td class="px-4 py-3" colspan="6">Closing balance</td><td class="px-4 text-right">{{ l.closing | number: '1.2-2' }}</td></tr>
          </tbody>
        </table>
        @if (l.truncated) { <p class="p-3 text-red-600">Only the first 5000 entries are shown. Narrow the dates.</p> }
      } @else {
        <p class="p-12 text-center text-slate-400">Choose an account</p>
      }
    </div>
    <app-letterhead part="foot" />
  `,
})
export class Reports implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);

  readonly trial = this.route.snapshot.data['report'] === 'trial';
  readonly permission = this.trial ? 'RPT.TRIAL' : 'RPT.LEDGER';
  readonly options = signal<Options | null>(null);
  readonly rows = signal<TrialRow[]>([]);
  readonly ledger = signal<Ledger | null>(null);
  readonly scope = computed(() => {
    const me = this.session.me();
    const company = me?.companies.find(c => c.id === me.companyId);
    return `${company?.name ?? ''} · ${company?.branches.find(b => b.id === me?.branchId)?.name ?? 'All branches (consolidated)'}`;
  });

  from = this.route.snapshot.queryParamMap.get('from') ?? `${today().slice(0, 4)}-01-01`;
  to = this.route.snapshot.queryParamMap.get('to') ?? today();
  accountId: number | null = Number(this.route.snapshot.queryParamMap.get('account')) || null;

  async ngOnInit(): Promise<void> {
    await this.run(async () => this.options.set(await firstValueFrom(this.http.get<Options>('/api/ledger/options'))));
    await this.load();
  }

  async load(): Promise<void> {
    if (!this.from || !this.to) return;
    const params: Record<string, string | number> = { from: this.from, to: this.to };
    await this.run(async () => {
      if (this.trial) {
        const result = await firstValueFrom(this.http.get<{ rows: TrialRow[] }>('/api/reports/trial-balance', { params }));
        this.rows.set(result.rows);
      } else if (this.accountId) {
        params['accountId'] = this.accountId;
        this.ledger.set(await firstValueFrom(this.http.get<Ledger>('/api/reports/ledger', { params })));
      } else {
        this.ledger.set(null);
      }
    });
  }

  total(key: 'opening' | 'debit' | 'credit' | 'closing'): number {
    return this.rows().reduce((t, r) => t + Math.round(r[key] * 10000), 0) / 10000;
  }

  drill(r: TrialRow): void {
    this.router.navigate(['/reports/ledger'], { queryParams: { account: r.accountId, from: this.from, to: this.to } });
  }

  exportCsv(): void {
    const table: unknown[][] = this.trial
      ? [['Code', 'Account', 'Opening', 'Debit', 'Credit', 'Closing'], ...this.rows().map(r => [r.code, r.name, r.opening, r.debit, r.credit, r.closing])]
      : [['Date', 'Journal', 'Description', 'Debit', 'Credit', 'Balance'], ...(this.ledger()?.entries ?? []).map(e => [e.date, e.number, e.description, e.debit, e.credit, e.balance])];
    // A leading apostrophe stops spreadsheets running text as a formula; negative numbers stay numbers.
    const cell = (v: unknown) =>
      `"${(typeof v === 'string' ? v.replace(/^[=+\-@\t\r]/, "'$&") : String(v ?? '')).replace(/"/g, '""')}"`;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['﻿' + table.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    link.download = this.trial ? 'trial-balance.csv' : 'general-ledger.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  print(): void {
    window.print();
  }

  private async run(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
