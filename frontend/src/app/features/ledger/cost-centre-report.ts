import { DecimalPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { FormHead } from '../../shared/form-page';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { today } from './journals';

interface Amount { centreId: number | null; centre: string; account: string; accountType: 'INCOME' | 'EXPENSE'; amount: number }
interface Group { centre: string; income: number; expense: number; rows: Amount[] }

@Component({
  imports: [FormsModule, FormHead, Icon, DecimalPipe],
  template: `
    <div class="mx-auto max-w-5xl space-y-4">
      <app-form-head icon="chart" title="Cost centre report" subtitle="Income, expenses and profit for each cost centre, in base currency" />
      <section class="section flex flex-wrap items-end gap-3 print:hidden">
        <label><span class="label">From</span><input type="date" class="input" name="from" [(ngModel)]="from" (change)="load()" /></label>
        <label class="mr-auto"><span class="label">To</span><input type="date" class="input" name="to" [(ngModel)]="to" (change)="load()" /></label>
        @if (canExport) { <button class="btn-light" (click)="download()"><app-icon name="download" /> CSV</button> }
        <button class="btn-light" (click)="print()"><app-icon name="print" /> Print</button>
      </section>
      <section class="section overflow-x-auto">
        <table class="w-full text-left">
          <thead class="grid-head"><tr><th class="p-3">Cost centre</th><th class="p-3 text-right">Income</th><th class="p-3 text-right">Expenses</th><th class="p-3 text-right">Profit or loss</th></tr></thead>
          <tbody>
            @for (g of groups(); track g.centre) {
              <tr class="cursor-pointer border-b border-slate-100 font-semibold dark:border-slate-800" (click)="toggle(g.centre)">
                <td class="p-3"><button class="cursor-pointer" [attr.aria-expanded]="open().has(g.centre)">{{ open().has(g.centre) ? '▾' : '▸' }} {{ g.centre }}</button></td>
                <td class="p-3 text-right">{{ g.income | number: '1.2-2' }}</td><td class="p-3 text-right">{{ g.expense | number: '1.2-2' }}</td>
                <td class="p-3 text-right" [class.text-red-600]="g.income < g.expense">{{ g.income - g.expense | number: '1.2-2' }}</td>
              </tr>
              @if (open().has(g.centre)) {
                @for (r of g.rows; track r.account) {
                  <tr class="border-b border-slate-100 text-slate-500 dark:border-slate-800">
                    <td class="p-2 pl-10">{{ r.account }}</td>
                    <td class="p-2 text-right">{{ r.accountType === 'INCOME' ? (r.amount | number: '1.2-2') : '' }}</td>
                    <td class="p-2 text-right">{{ r.accountType === 'EXPENSE' ? (r.amount | number: '1.2-2') : '' }}</td><td></td>
                  </tr>
                }
              }
            } @empty { <tr><td class="p-3 text-slate-500" colspan="4">No income or expenses in this period.</td></tr> }
          </tbody>
          @if (groups().length) {
            <tfoot class="border-t-2 border-slate-400 font-bold"><tr><td class="p-3">Total</td>
              <td class="p-3 text-right">{{ total().income | number: '1.2-2' }}</td><td class="p-3 text-right">{{ total().expense | number: '1.2-2' }}</td>
              <td class="p-3 text-right">{{ total().income - total().expense | number: '1.2-2' }}</td></tr></tfoot>
          }
        </table>
      </section>
    </div>
  `,
})
export class CostCentreReport implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);

  readonly canExport = inject(Session).can('RPT.COSTCENTRE.EXPORT');
  readonly rows = signal<Amount[]>([]);
  readonly open = signal(new Set<string>());
  readonly groups = computed(() => {
    const groups = new Map<string, Group>();
    for (const r of this.rows()) {
      const g = groups.get(r.centre) ?? { centre: r.centre, income: 0, expense: 0, rows: [] };
      g[r.accountType === 'INCOME' ? 'income' : 'expense'] += r.amount;
      g.rows.push(r);
      groups.set(r.centre, g);
    }
    return [...groups.values()];
  });
  readonly total = computed(() => this.groups().reduce((t, g) => ({ income: t.income + g.income, expense: t.expense + g.expense }), { income: 0, expense: 0 }));
  from = today().slice(0, 4) + '-01-01';
  to = today();

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    try {
      const params = new HttpParams().set('from', this.from).set('to', this.to);
      this.rows.set(await firstValueFrom(this.http.get<Amount[]>('/api/reports/cost-centres', { params })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  toggle(centre: string): void {
    const next = new Set(this.open());
    if (!next.delete(centre)) next.add(centre);
    this.open.set(next);
  }

  download(): void {
    // A leading apostrophe stops a spreadsheet running text that looks like a formula.
    const cell = (v: unknown) => `"${String(v).replace(/^[=+@]/, "'$&").replace(/"/g, '""')}"`;
    const lines = [['Cost centre', 'Account', 'Type', 'Amount'], ...this.rows().map(r => [r.centre, r.account, r.accountType, r.amount])];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.map(l => l.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    link.download = `cost-centres-${this.from}-to-${this.to}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  print(): void {
    window.print();
  }
}
