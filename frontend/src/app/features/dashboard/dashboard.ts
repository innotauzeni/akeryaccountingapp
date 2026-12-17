import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message, Session } from '../../core/session';
import { Icon } from '../../shared/icon';
import { Toast } from '../../shared/toast';
import { LendingPanel } from '../lending/lending-panel';
import { today } from '../ledger/journals';

interface Card { key: string; label: string; value: number; money: boolean; hint: string; icon: string; tone: string; route: string }
interface Data { cards: Card[]; counts: Card[]; trend: { month: string; sales: number; purchases: number }[] }

const TONES: Record<string, string> = {
  emerald: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950', indigo: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950',
  violet: 'bg-violet-100 text-violet-600 dark:bg-violet-950', amber: 'bg-amber-100 text-amber-600 dark:bg-amber-950', rose: 'bg-rose-100 text-rose-600 dark:bg-rose-950',
};
const QUICK = [
  { permission: 'CSH.SPEND.CREATE', label: 'Spend money', route: '/cash/spend', icon: 'cash' },
  { permission: 'CSH.RECEIVE.CREATE', label: 'Receive money', route: '/cash/receive', icon: 'cash' },
  { permission: 'AR.INVOICE.CREATE', label: 'New invoice', route: '/trade/invoices', icon: 'receipt' },
  { permission: 'AP.BILL.CREATE', label: 'Supplier bill', route: '/trade/bills', icon: 'truck' },
  { permission: 'AR.RECEIPT.CREATE', label: 'Customer receipt', route: '/payments/receipts', icon: 'cash' },
  { permission: 'AR.CUSTOMER.CREATE', label: 'New customer', route: '/m/customers', icon: 'users' },
  { permission: 'PRD.PRODUCT.CREATE', label: 'New product', route: '/m/products', icon: 'box' },
  { permission: 'FIN.JOURNAL.CREATE', label: 'Journal entry', route: '/journals', icon: 'book' },
];

@Component({
  imports: [RouterLink, Icon, FormsModule, DecimalPipe, LendingPanel],
  template: `
    @if (session.me(); as me) {
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <div class="mr-auto">
          <p class="font-semibold text-slate-500">Good day, {{ me.fullName.split(' ')[0] }}</p>
          <span class="mt-1 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 font-semibold dark:border-slate-800 dark:bg-slate-900">
            <app-icon name="building" /> {{ company()?.name }} <span class="text-xs text-slate-400 uppercase">{{ branchName() }}</span>
          </span>
        </div>
        <button class="btn-light" (click)="load()">↻ Refresh</button>
      </div>

      @if (needsSetup()) {
        <a routerLink="/setup" class="card mb-4 flex flex-wrap items-center gap-3 !border-[var(--primary)]">
          <app-icon name="settings" class="!h-7 !w-7" />
          <span class="mr-auto"><strong class="block text-base">Set up your accounting</strong><span class="text-slate-500">Describe your business and the assistant prepares the chart of accounts, year and tax.</span></span>
          <span class="btn">Start</span>
        </a>
      }
      @if (session.can('LON.RISK.VIEW')) { <div class="mb-6"><app-lending-panel /></div> }

      @if (session.can('AR.INVOICE.VIEW') || session.can('AP.BILL.VIEW')) {
      <div class="card mb-4 flex flex-wrap items-center gap-2">
        <span class="mr-2 font-semibold text-slate-500">Sales and purchases</span>
        @for (p of periods; track p.key) { <button [class]="period() === p.key ? 'btn' : 'btn-light'" (click)="pick(p.key)">{{ p.label }}</button> }
        <span class="ml-4 text-slate-400">Custom:</span>
        <input type="date" class="input !w-auto" aria-label="From date" [(ngModel)]="from" />
        <span class="text-slate-400">to</span>
        <input type="date" class="input !w-auto" aria-label="To date" [(ngModel)]="to" />
        <button class="btn" (click)="period.set('custom'); load()">Apply</button>
      </div>
      }

      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        @for (c of data()?.cards; track c.key) {
          <a [routerLink]="c.route" class="card transition hover:-translate-y-0.5 hover:shadow-md">
            <div class="flex items-start justify-between">
              <span class="font-semibold">{{ c.label }}</span>
              <span class="flex rounded-lg p-2" [class]="tones[c.tone]"><app-icon [name]="c.icon" class="!h-5 !w-5" /></span>
            </div>
            <div class="mt-2 text-2xl font-bold tabular-nums">{{ c.value | number: (c.money ? '1.2-2' : '1.0-0') }}</div>
            <div class="text-xs text-slate-500">{{ c.money ? company()?.baseCurrency + ' · ' : '' }}{{ c.hint }}</div>
          </a>
        }
      </div>

      <div class="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        @for (c of data()?.counts; track c.key) {
          <a [routerLink]="c.route" class="card flex items-center gap-3">
            <span class="flex rounded-lg p-2.5" [class]="tones[c.tone]"><app-icon [name]="c.icon" class="!h-5 !w-5" /></span>
            <span><span class="block text-lg font-bold">{{ c.value | number }}</span><span class="text-xs text-slate-500">{{ c.label }}</span></span>
          </a>
        }
      </div>

      @if (data()?.trend?.length) {
        <div class="card mt-4">
          <h2 class="font-bold">Last six months</h2>
          <div class="mb-3 flex gap-4 text-xs text-slate-500">
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-[var(--primary)] dark:bg-slate-300"></span> Sales</span>
            <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-sm bg-[var(--accent)]"></span> Purchases</span>
          </div>
          <div class="flex h-44 items-end gap-1 sm:gap-4">
            @for (m of data()!.trend; track $index) {
              <div class="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                <div class="flex w-full flex-1 items-end justify-center gap-1">
                  <div class="w-3 rounded-t bg-[var(--primary)] sm:w-6 dark:bg-slate-300" [style.height.%]="height(m.sales)" [title]="'Sales ' + (m.sales | number: '1.2-2')"></div>
                  <div class="w-3 rounded-t bg-[var(--accent)] sm:w-6" [style.height.%]="height(m.purchases)" [title]="'Purchases ' + (m.purchases | number: '1.2-2')"></div>
                </div>
                <div class="mt-1 text-xs text-slate-500">{{ m.month }}</div>
              </div>
            }
          </div>
        </div>
      }

      @if (quick().length) {
        <div class="card mt-4">
          <h2 class="font-bold">Quick actions</h2>
          <p class="mb-3 text-xs text-slate-500">Shortcuts to common screens</p>
          <div class="flex flex-wrap gap-2">
            @for (q of quick(); track q.label) {
              <a [routerLink]="q.route" [queryParams]="q.route.startsWith('/m/') || q.route === '/journals' || q.route.startsWith('/payments') ? {} : { new: 1 }" class="btn-light font-semibold">
                <app-icon [name]="q.icon" class="text-indigo-500" /> {{ q.label }}
              </a>
            }
          </div>
        </div>
      }
    }
  `,
})
export class Dashboard implements OnInit {
  readonly needsSetup = signal(false);
  private readonly http = inject(HttpClient);
  private readonly toast = inject(Toast);
  readonly session = inject(Session);
  readonly tones = TONES;
  readonly periods = [{ key: 'today', label: 'Today' }, { key: 'week', label: 'Past week' }, { key: 'month', label: 'This month' }];
  readonly period = signal('month');
  readonly data = signal<Data | null>(null);
  readonly company = computed(() => this.session.me()?.companies.find(c => c.id === this.session.me()?.companyId));
  readonly branchName = computed(() =>
    this.company()?.branches.find(b => b.id === this.session.me()?.branchId)?.name ?? 'Company');
  readonly quick = computed(() => QUICK.filter(q => this.session.can(q.permission)));
  from = `${today().slice(0, 7)}-01`;
  to = today();

  ngOnInit(): void {
    if (this.session.can('FIN.SETUP.VIEW')) void firstValueFrom(this.http.get<{ accounts: number }>('/api/setup/status')).then(s => this.needsSetup.set(!s.accounts)).catch(() => {});
    this.load();
  }

  pick(key: string): void {
    this.period.set(key);
    this.to = today();
    if (key === 'today') this.from = this.to;
    else if (key === 'week') {
      const d = new Date(Date.now() - 6 * 86_400_000);
      this.from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } else this.from = `${this.to.slice(0, 7)}-01`;
    this.load();
  }

  height(value: number): number {
    const max = Math.max(1, ...(this.data()?.trend ?? []).flatMap(m => [m.sales, m.purchases]));
    return Math.max(value > 0 ? 3 : 0, (value / max) * 100);
  }

  async load(): Promise<void> {
    if (!this.from || !this.to) return;
    try {
      this.data.set(await firstValueFrom(this.http.get<Data>('/api/dashboard', { params: { from: this.from, to: this.to } })));
    } catch (e) {
      this.toast.error(message(e));
    }
  }
}
