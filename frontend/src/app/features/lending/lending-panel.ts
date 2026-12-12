import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Toast } from '../../shared/toast';

interface Group { id: number | null; name: string; loans: number; principal: number; arrears: number; par1: number; par30: number; par90: number }
interface Dash {
  asOf: string; total: Group; par1Percent: number; par30Percent: number; par90Percent: number;
  collectedToday: number; collectedMonth: number; dueThisMonth: number; paidOfDueThisMonth: number; collectionRatePercent: number | null;
  dueNextSevenDays: { loans: number; amount: number }; disbursedMonth: { loans: number; amount: number };
  newClientsMonth: number; waitingForApproval: number;
  trend: { month: string; collected: number; disbursed: number }[]; worstBranches: Group[];
  buckets: { bucket: string; loans: number; principal: number }[];
}

/** The lender's front page: the book, the arrears, and what came in. Shown on the dashboard to anyone who may see portfolio risk. */
@Component({
  selector: 'app-lending-panel',
  imports: [DecimalPipe, RouterLink],
  template: `
    @if (d(); as d) {
     @if (active(d)) {
      <div class="mb-2 flex items-center gap-3">
        <h2 class="mr-auto text-lg font-bold">Lending</h2>
        <span class="text-xs text-slate-500">Position on {{ d.asOf }}</span>
        <a routerLink="/lending/risk" class="btn-light">Portfolio risk</a>
      </div>
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div class="card"><div class="text-xs text-slate-500">Running loans</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ d.total.loans | number }}</div><div class="text-xs text-slate-500">Principal owed {{ d.total.principal | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-xs text-slate-500">Arrears</div><div class="mt-1 text-2xl font-bold tabular-nums text-rose-600">{{ d.total.arrears | number: '1.2-2' }}</div><div class="text-xs text-slate-500">{{ d.par1Percent }}% of the book is behind</div></div>
        <div class="card"><div class="text-xs text-slate-500">More than 30 days late</div><div class="mt-1 text-2xl font-bold tabular-nums" [class.text-rose-600]="d.par30Percent > 5">{{ d.par30Percent }}%</div><div class="text-xs text-slate-500">More than 90 days: {{ d.par90Percent }}%</div></div>
        <div class="card"><div class="text-xs text-slate-500">Collected this month</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ d.collectedMonth | number: '1.2-2' }}</div><div class="text-xs text-slate-500">Today {{ d.collectedToday | number: '1.2-2' }}</div></div>
        <div class="card"><div class="text-xs text-slate-500">Due so far this month</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ d.dueThisMonth | number: '1.2-2' }}</div><div class="text-xs text-slate-500">@if (d.collectionRatePercent !== null) { {{ d.collectionRatePercent }}% of it has been paid } @else { Nothing has fallen due }</div></div>
        <div class="card"><div class="text-xs text-slate-500">Due in the next 7 days</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ d.dueNextSevenDays.amount | number: '1.2-2' }}</div><div class="text-xs text-slate-500">{{ d.dueNextSevenDays.loans }} instalments</div></div>
        <div class="card"><div class="text-xs text-slate-500">Paid out this month</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ d.disbursedMonth.amount | number: '1.2-2' }}</div><div class="text-xs text-slate-500">{{ d.disbursedMonth.loans }} loans</div></div>
        <a routerLink="/lending/applications" class="card"><div class="text-xs text-slate-500">Waiting for a decision</div><div class="mt-1 text-2xl font-bold tabular-nums">{{ d.waitingForApproval | number }}</div><div class="text-xs text-slate-500">{{ d.newClientsMonth }} new clients this month</div></a>
      </div>
      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <div class="card">
          <h3 class="font-bold">Paid out and collected, last six months</h3>
          <div class="mb-3 flex gap-4 text-xs text-slate-500">
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-[var(--primary)] dark:bg-slate-300"></span> Paid out</span>
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-[var(--accent)]"></span> Collected</span>
          </div>
          <div class="flex h-40 items-end gap-1 sm:gap-3">
            @for (m of d.trend; track m.month) {
              <div class="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                <div class="flex w-full flex-1 items-end justify-center gap-1">
                  <div class="w-3 rounded-t bg-[var(--primary)] sm:w-5 dark:bg-slate-300" [style.height.%]="height(m.disbursed)" [title]="'Paid out ' + (m.disbursed | number: '1.2-2')"></div>
                  <div class="w-3 rounded-t bg-[var(--accent)] sm:w-5" [style.height.%]="height(m.collected)" [title]="'Collected ' + (m.collected | number: '1.2-2')"></div>
                </div>
                <div class="mt-1 text-xs text-slate-500">{{ m.month }}</div>
              </div>
            }
          </div>
        </div>
        <div class="card">
          <h3 class="font-bold">Principal by days late</h3>
          <div class="mt-2 space-y-2">
            @for (b of d.buckets; track b.bucket) {
              <div>
                <div class="flex justify-between text-xs"><span>{{ b.bucket === 'CURRENT' ? 'Not late' : b.bucket + ' days' }} <span class="text-slate-400">({{ b.loans }} loans)</span></span><span class="tabular-nums">{{ b.principal | number: '1.2-2' }}</span></div>
                <div class="h-2 rounded bg-slate-100 dark:bg-slate-800"><div class="h-2 rounded" [class]="b.bucket === 'CURRENT' ? 'bg-emerald-500' : b.bucket === '1-30' ? 'bg-amber-400' : 'bg-rose-500'" [style.width.%]="share(b.principal)"></div></div>
              </div>
            }
          </div>
          @if (d.worstBranches.length) {
            <h3 class="mt-4 font-bold">Branches with the most loans over 30 days late</h3>
            <table class="mt-1 w-full text-sm">
              @for (g of d.worstBranches; track g.id) {
                <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1">{{ g.name }}</td><td class="py-1 text-right tabular-nums">{{ g.principal ? (g.par30 * 100 / g.principal | number: '1.1-1') : 0 }}%</td></tr>
              }
            </table>
          }
        </div>
      </div>
     }
    }
  `,
})
export class LendingPanel implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly d = signal<Dash | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.d.set(await firstValueFrom(this.http.get<Dash>('/api/lending/dashboard')));
    } catch (e) {
      this.toast.error(message(e));
    }
  }

  /** A company that has never lent anything sees nothing here, so a producer or a shop is not shown a row of zeros. */
  active(d: Dash): boolean {
    return d.total.loans > 0 || d.waitingForApproval > 0 || d.newClientsMonth > 0 || d.trend.some(m => m.collected > 0 || m.disbursed > 0);
  }

  height(v: number): number {
    const max = Math.max(1, ...(this.d()?.trend ?? []).flatMap(m => [m.collected, m.disbursed]));
    return Math.max(v > 0 ? 3 : 0, (v / max) * 100);
  }

  share(v: number): number {
    const total = (this.d()?.buckets ?? []).reduce((a, b) => a + b.principal, 0);
    return total ? (v / total) * 100 : 0;
  }
}
