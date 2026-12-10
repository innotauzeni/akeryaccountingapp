import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { HasPermission } from '../../core/access';
import { message } from '../../core/session';
import { downloadExcel, SheetRow } from '../../shared/export';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface Company { id: number; name: string; baseCurrency: string; rate: number }
interface Row { code: string; name: string; accountType: string; byCompany: Record<number, number>; total: number }
interface Group { from: string; to: string; currency: string; companies: Company[]; rows: Row[]; translationDifference: number; profit: number }

/** The trial balance of every company of the group in one currency. */
@Component({
  imports: [FormsModule, DecimalPipe, HasPermission, Icon],
  template: `
    <div class="mb-4 flex flex-wrap items-end gap-2">
      <div class="mr-auto">
        <h1 class="text-2xl font-bold">Group consolidation</h1>
        <p class="text-slate-500">All your companies together, in one currency. Debit balances are positive, credit balances negative.</p>
      </div>
      <label><span class="label">Currency</span><input class="input !w-24 uppercase" maxlength="3" [(ngModel)]="currency" /></label>
      <label><span class="label">From</span><input type="date" class="input !w-auto" [(ngModel)]="from" /></label>
      <label><span class="label">To</span><input type="date" class="input !w-auto" [(ngModel)]="to" /></label>
      <button class="btn" (click)="load()">Show</button>
      @if (group()) { <button *hasPermission="'RPT.GROUP.EXPORT'" class="btn-light" (click)="excel()"><app-icon name="download" /> Excel</button> }
    </div>
    @if (group(); as g) {
      <p class="mb-2 text-slate-500">Each company is translated at its own rate on {{ g.to }}:
        @for (c of g.companies; track c.id) { <span class="mr-3"><b>{{ c.name }}</b> {{ c.baseCurrency === g.currency ? 'already in ' + g.currency : '1 ' + g.currency + ' = ' + (c.rate | number: '1.2-6') + ' ' + c.baseCurrency }}</span> }</p>
      <div class="card overflow-x-auto !p-0">
        <table class="w-full text-left tabular-nums">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Code</th><th class="px-3 py-2">Account</th>
            @for (c of g.companies; track c.id) { <th class="px-3 py-2 text-right">{{ c.name }}</th> }<th class="px-3 py-2 text-right">Group</th></tr></thead>
          <tbody>
            @for (r of g.rows; track r.code) {
              <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-1.5">{{ r.code }}</td><td class="px-3 py-1.5">{{ r.name }}</td>
                @for (c of g.companies; track c.id) { <td class="px-3 py-1.5 text-right">{{ r.byCompany[c.id] ? (r.byCompany[c.id] | number: '1.2-2') : '' }}</td> }
                <td class="px-3 py-1.5 text-right font-medium">{{ r.total | number: '1.2-2' }}</td></tr>
            }
            <tr class="border-t-2 border-slate-400 font-bold"><td class="px-3 py-2" colspan="2">Profit for the period</td><td class="px-3 py-2 text-right" [attr.colspan]="g.companies.length + 1">{{ g.profit | number: '1.2-2' }}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="mt-2 text-xs text-slate-400">Accounts are matched across companies by code. Dealings between the companies are not removed: the accounts they use should net to nothing across the group.
        Difference from translating: {{ g.translationDifference | number: '1.2-2' }}</p>
    }
  `,
})
export class GroupReport {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly group = signal<Group | null>(null);
  currency = 'USD';
  from = `${today().slice(0, 4)}-01-01`;
  to = today();

  async load(): Promise<void> {
    try {
      this.group.set(await firstValueFrom(this.http.get<Group>('/api/reports/group', { params: { from: this.from, to: this.to, currency: this.currency } })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  excel(): void {
    const g = this.group();
    if (!g) return;
    const out: SheetRow[] = [
      { cells: [`Group trial balance, ${g.from} to ${g.to} (${g.currency})`], style: 'title' },
      { cells: ['Code', 'Account', ...g.companies.map(c => c.name), 'Group'], style: 'head' },
      ...g.rows.map(r => ({ cells: [r.code, r.name, ...g.companies.map(c => r.byCompany[c.id] ?? null), r.total] })),
      { cells: ['', 'Profit for the period', ...g.companies.map(() => null), g.profit], style: 'bold' },
    ];
    downloadExcel(`group-${g.to}`, out, [10, 40, ...g.companies.map(() => 16), 16]);
  }
}
