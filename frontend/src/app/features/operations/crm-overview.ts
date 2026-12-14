import { DecimalPipe } from '@angular/common';
import { Component, computed, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { message } from '../../core/session';
import { Screen } from './base';
import { CrmDetail } from './crm-detail';

interface Stage { stage: string; deals: number; value: number }
interface Forecast { period: string; deals: number; value: number; weighted: number }
interface Source { source: string; leads: number; customers: number; rate: number }
interface Person { owner: string | null; name: string; openDeals: number; openValue: number; wonDeals: number; wonValue: number; done30: number; overdue: number }
interface Risk { id: number; title: string; who: string; stage: string; amount: number; owner: string | null; expectedClose: string | null; nextStep: string | null; reason: string }
interface Overview {
  kpis: { openDeals: number; openValue: number; weightedValue: number; won90: number; lost90: number; wonValue90: number; winRate: number | null; wonValueYear: number; avgDeal: number | null; cycleDays: number | null };
  followUps: { overdue: number; today: number; week: number; doneWeek: number };
  leads: { total: number; newThisMonth: number; byStatus: Record<string, number>; hot: number; warm: number; cold: number; conversionRate: number | null; callFirst: { id: number; name: string; score: number; phone: string }[] };
  stages: Stage[]; sources: Source[]; forecast: Forecast[]; months: { month: string; won: number; lost: number; wonValue: number; lostValue: number }[];
  lostReasons: { reason: string; deals: number; value: number }[]; people: Person[]; atRisk: Risk[];
  scope: string; target: { month: string; target: number; won: number; people: { owner: string; name: string; target: number; won: number }[] };
}
interface Read { headline: string; insights: { title: string; detail: string }[]; thisWeek: string[] }

const STAGE_NAMES: Record<string, string> = { PROSPECT: 'Prospect', PROPOSAL: 'Proposal', NEGOTIATION: 'Negotiation', WON: 'Won', LOST: 'Lost' };
const STATUS_NAMES: Record<string, string> = { NEW: 'New', CONTACTED: 'Contacted', QUALIFIED: 'Qualified', LOST: 'Lost', CONVERTED: 'Became customers' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** How sales are going, on one page: what is in the pipeline, what is likely to close, what is going cold, and who is doing what. */
@Component({
  imports: [DecimalPipe, RouterLink, CrmDetail],
  template: `
    <div class="page-head">
      <div class="mr-auto"><h1 class="text-2xl font-bold">Sales overview</h1><p class="text-slate-500">How the pipeline looks today, and what needs a push</p></div>
      @if (ai()) { <button class="btn" [disabled]="busy()" (click)="read()">{{ busy() ? 'Reading…' : 'Ask AI to read this' }}</button> }
    </div>

    @if (reading(); as r) {
      <div class="card mb-4 space-y-3 border-[var(--primary)]">
        <div class="flex items-start gap-2"><div class="mr-auto text-lg font-bold">{{ r.headline }}</div><button class="modal-close" aria-label="Close" (click)="reading.set(null)">×</button></div>
        <div class="grid gap-3 md:grid-cols-2">
          @for (i of r.insights; track i.title) { <div class="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60"><div class="font-semibold">{{ i.title }}</div><div class="text-sm text-slate-600 dark:text-slate-300">{{ i.detail }}</div></div> }
        </div>
        @if (r.thisWeek.length) { <div><div class="font-semibold">This week</div><ol class="list-decimal pl-5">@for (w of r.thisWeek; track w) { <li>{{ w }}</li> }</ol></div> }
        <p class="text-xs text-slate-400">Written by AI from the figures on this page. Check it before you act on it.</p>
      </div>
    }

    @if (data(); as d) {
      @if (d.scope === 'TEAM') {
        <div class="mb-4 rounded-lg bg-slate-100 px-4 py-2 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">You are seeing your own sales and those of the people in your teams.</div>
      } @else if (d.scope === 'OWN') {
        <div class="mb-4 rounded-lg bg-slate-100 px-4 py-2 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">You are seeing only your own sales.</div>
      }
      <div class="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div class="card"><div class="text-slate-500">In the pipeline</div><div class="text-2xl font-bold">{{ d.kpis.openValue | number: '1.0-0' }}</div><div class="text-xs text-slate-400">{{ d.kpis.openDeals }} open deals</div></div>
        <div class="card"><div class="text-slate-500">Likely to close</div><div class="text-2xl font-bold">{{ d.kpis.weightedValue | number: '1.0-0' }}</div><div class="text-xs text-slate-400">each deal times its chance</div></div>
        <div class="card"><div class="text-slate-500">Won, last 90 days</div><div class="text-2xl font-bold text-emerald-600">{{ d.kpis.wonValue90 | number: '1.0-0' }}</div><div class="text-xs text-slate-400">{{ d.kpis.won90 }} won, {{ d.kpis.lost90 }} lost</div></div>
        <div class="card"><div class="text-slate-500">Win rate</div><div class="text-2xl font-bold">{{ d.kpis.winRate === null ? '—' : d.kpis.winRate + '%' }}</div><div class="text-xs text-slate-400">of deals decided in 90 days</div></div>
        <div class="card"><div class="text-slate-500">Average deal</div><div class="text-2xl font-bold">{{ d.kpis.avgDeal === null ? '—' : (d.kpis.avgDeal | number: '1.0-0') }}</div><div class="text-xs text-slate-400">{{ d.kpis.cycleDays === null ? 'no wins yet this year' : 'takes about ' + d.kpis.cycleDays + ' days to win' }}</div></div>
        <a class="card block" routerLink="/crm/activities"><div class="text-slate-500">Follow-ups</div><div class="text-2xl font-bold" [class.text-red-600]="d.followUps.overdue > 0">{{ d.followUps.overdue }} overdue</div><div class="text-xs text-slate-400">{{ d.followUps.today }} today, {{ d.followUps.week }} this week</div></a>
      </div>

      @if (d.target.target > 0 || d.target.people.length) {
        <div class="card mb-4">
          <h2 class="mb-3 font-bold">This month's target <span class="font-normal text-slate-400">({{ d.target.month }})</span></h2>
          <div class="mb-3"><div class="flex justify-between text-sm"><span>{{ d.scope === 'ALL' ? 'Whole company' : 'Everyone in view' }}</span><span class="font-medium">{{ d.target.won | number: '1.0-0' }} of {{ d.target.target | number: '1.0-0' }}@if (d.target.target > 0) { · {{ percent(d.target.won, d.target.target) }}% }</span></div>
            <div class="h-2.5 rounded bg-slate-100 dark:bg-slate-800"><div class="h-2.5 rounded" [class]="percent(d.target.won, d.target.target) >= 100 ? 'bg-emerald-500' : 'bg-[var(--primary)]'" [style.width.%]="min100(percent(d.target.won, d.target.target))"></div></div></div>
          @for (p of d.target.people; track p.owner) {
            <div class="mb-1.5"><div class="flex justify-between text-sm"><span>{{ p.name }}</span><span>{{ p.won | number: '1.0-0' }} of {{ p.target | number: '1.0-0' }}@if (p.target > 0) { · {{ percent(p.won, p.target) }}% } @else { · no target }</span></div>
              <div class="h-2 rounded bg-slate-100 dark:bg-slate-800"><div class="h-2 rounded" [class]="percent(p.won, p.target) >= 100 ? 'bg-emerald-500' : 'bg-[var(--primary)]'" [style.width.%]="min100(percent(p.won, p.target))"></div></div></div>
          }
          <a class="text-sm text-[var(--primary)] underline" routerLink="/crm/team">Set targets</a>
        </div>
      }

      <div class="mb-4 grid gap-4 lg:grid-cols-2">
        <div class="card">
          <h2 class="mb-3 font-bold">Pipeline by stage</h2>
          @for (s of d.stages; track s.stage) {
            <div class="mb-2"><div class="flex justify-between text-sm"><span>{{ stageNames[s.stage] }} <span class="text-slate-400">({{ s.deals }})</span></span><span class="font-medium">{{ s.value | number: '1.0-0' }}</span></div>
              <div class="h-2 rounded bg-slate-100 dark:bg-slate-800"><div class="h-2 rounded" [class]="s.stage === 'WON' ? 'bg-emerald-500' : s.stage === 'LOST' ? 'bg-slate-400' : 'bg-[var(--primary)]'" [style.width.%]="share(s.value, maxStage())"></div></div></div>
          }
        </div>
        <div class="card">
          <h2 class="mb-1 font-bold">What should close, by month</h2>
          <p class="mb-3 text-xs text-slate-400">Full bar: the deals' value. Darker part: what they are likely to bring in.</p>
          @for (f of d.forecast; track f.period) {
            <div class="mb-2"><div class="flex justify-between text-sm"><span [class.text-red-600]="f.period === 'Overdue'">{{ monthName(f.period) }} <span class="text-slate-400">({{ f.deals }})</span></span><span class="font-medium">{{ f.weighted | number: '1.0-0' }} <span class="text-slate-400">of {{ f.value | number: '1.0-0' }}</span></span></div>
              <div class="relative h-2 rounded bg-slate-100 dark:bg-slate-800"><div class="absolute h-2 rounded bg-slate-300 dark:bg-slate-600" [style.width.%]="share(f.value, maxForecast())"></div><div class="absolute h-2 rounded bg-[var(--primary)]" [style.width.%]="share(f.weighted, maxForecast())"></div></div></div>
          } @empty { <p class="py-6 text-center text-slate-400">No open deals</p> }
        </div>
      </div>

      <div class="mb-4 card">
        <h2 class="mb-3 font-bold">Deals that need a push</h2>
        @for (r of d.atRisk; track r.id) {
          <div class="flex flex-wrap items-center gap-3 border-b border-slate-100 py-2 last:border-0 dark:border-slate-800">
            <button class="mr-auto text-left" (click)="opened.set(r)"><span class="font-medium hover:underline">{{ r.title }}</span> <span class="ml-2 text-slate-500">{{ r.who }}</span>
              <span class="block text-xs text-red-600">{{ r.reason }}</span>@if (r.nextStep) { <span class="block text-xs text-slate-400">Next: {{ r.nextStep }}</span> }</button>
            <span class="badge">{{ stageNames[r.stage] }}</span><span class="w-24 text-right font-bold">{{ r.amount | number: '1.0-0' }}</span>
          </div>
        } @empty { <p class="py-6 text-center text-slate-400">Nothing is going cold. Well done.</p> }
      </div>

      <div class="mb-4 grid gap-4 lg:grid-cols-2">
        <div class="card">
          <h2 class="mb-3 font-bold">Leads</h2>
          <div class="mb-3 flex flex-wrap gap-2"><span class="badge badge-red">Hot {{ d.leads.hot }}</span><span class="badge badge-amber">Warm {{ d.leads.warm }}</span><span class="badge">Cold {{ d.leads.cold }}</span>
            <span class="ml-auto text-sm text-slate-500">{{ d.leads.newThisMonth }} new this month @if (d.leads.conversionRate !== null) { · {{ d.leads.conversionRate }}% became customers }</span></div>
          @for (s of statuses(d.leads.byStatus); track s[0]) {
            <div class="mb-1.5"><div class="flex justify-between text-sm"><span>{{ statusNames[s[0]] }}</span><span class="font-medium">{{ s[1] }}</span></div>
              <div class="h-2 rounded bg-slate-100 dark:bg-slate-800"><div class="h-2 rounded bg-[var(--primary)]" [style.width.%]="share(s[1], d.leads.total)"></div></div></div>
          }
          @if (d.leads.callFirst.length) {
            <div class="mt-3 text-sm font-semibold">Call these first</div>
            @for (c of d.leads.callFirst; track c.id) { <button class="block w-full py-1 text-left text-sm hover:underline" (click)="opened.set({ id: c.id, title: c.name, kind: 'lead' })">{{ c.name }} <span class="text-slate-400">{{ c.phone }}</span> <span class="badge badge-red">{{ c.score }}</span></button> }
          }
        </div>
        <div class="card">
          <h2 class="mb-3 font-bold">Where leads come from</h2>
          <table class="w-full text-left text-sm"><thead class="text-xs text-slate-500 uppercase"><tr><th class="py-1">Source</th><th class="py-1 text-right">Leads</th><th class="py-1 text-right">Customers</th><th class="py-1 text-right">Rate</th></tr></thead>
            <tbody>@for (s of d.sources; track s.source) { <tr class="border-t border-slate-100 dark:border-slate-800"><td class="py-1.5">{{ s.source }}</td><td class="text-right">{{ s.leads }}</td><td class="text-right">{{ s.customers }}</td><td class="text-right font-medium">{{ s.rate }}%</td></tr> }
              @empty { <tr><td colspan="4" class="py-6 text-center text-slate-400">No leads yet</td></tr> }</tbody></table>
          @if (d.lostReasons.length) {
            <h2 class="mt-5 mb-2 font-bold">Why deals are lost</h2>
            @for (r of d.lostReasons; track r.reason) { <div class="flex justify-between border-t border-slate-100 py-1.5 text-sm dark:border-slate-800"><span>{{ r.reason }}</span><span class="text-slate-500">{{ r.deals }} deals · {{ r.value | number: '1.0-0' }}</span></div> }
          }
        </div>
      </div>

      <div class="card overflow-x-auto !p-0">
        <h2 class="px-4 pt-4 font-bold">People</h2>
        <table class="w-full text-left text-sm">
          <thead class="grid-head text-xs uppercase"><tr><th class="px-3 py-2">Who</th><th class="px-3 py-2 text-right">Open deals</th><th class="px-3 py-2 text-right">Open value</th><th class="px-3 py-2 text-right">Won this year</th><th class="px-3 py-2 text-right">Won value</th><th class="px-3 py-2 text-right">Follow-ups done (30 days)</th><th class="px-3 py-2 text-right">Overdue</th></tr></thead>
          <tbody>@for (p of d.people; track p.owner) {
            <tr class="border-t border-slate-100 dark:border-slate-800"><td class="px-3 py-2 font-medium">{{ p.name }}</td><td class="px-3 text-right">{{ p.openDeals }}</td><td class="px-3 text-right">{{ p.openValue | number: '1.0-0' }}</td>
              <td class="px-3 text-right">{{ p.wonDeals }}</td><td class="px-3 text-right">{{ p.wonValue | number: '1.0-0' }}</td><td class="px-3 text-right">{{ p.done30 }}</td><td class="px-3 text-right" [class.text-red-600]="p.overdue > 0">{{ p.overdue }}</td></tr>
          } @empty { <tr><td colspan="7" class="px-3 py-8 text-center text-slate-400">Nothing yet</td></tr> }</tbody>
        </table>
      </div>
    } @else { <p class="py-10 text-center text-slate-400">Loading…</p> }

    @if (opened(); as o) { <app-crm-detail [kind]="o.kind ?? 'deal'" [id]="o.id" [title]="o.title" (closed)="opened.set(null)" (changed)="load()" /> }
  `,
})
export class CrmOverview extends Screen implements OnInit {
  readonly stageNames = STAGE_NAMES;
  readonly statusNames = STATUS_NAMES;
  readonly data = signal<Overview | null>(null);
  readonly ai = signal(false);
  readonly reading = signal<Read | null>(null);
  readonly opened = signal<{ id: number; title: string; kind?: 'lead' | 'deal' | 'customer' } | null>(null);
  readonly maxStage = computed(() => Math.max(1, ...(this.data()?.stages.map(s => s.value) ?? [1])));
  readonly maxForecast = computed(() => Math.max(1, ...(this.data()?.forecast.map(f => f.value) ?? [1])));

  ngOnInit(): void {
    this.load();
    if (this.can('CRM.AI.VIEW')) this.get<{ available: boolean }>('/api/crm/ai').then(s => this.ai.set(s.available), () => undefined);
  }

  load(): Promise<void> {
    return this.run(async () => this.data.set(await this.get<Overview>('/api/crm/overview')));
  }

  percent(won: number, target: number): number {
    return target > 0 ? Math.round((won / target) * 100) : 0;
  }

  min100(value: number): number {
    return Math.min(100, value);
  }

  share(value: number, max: number): number {
    return max > 0 ? Math.max(value > 0 ? 2 : 0, Math.min(100, (value / max) * 100)) : 0;
  }

  statuses(by: Record<string, number>): [string, number][] {
    return ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'].map(s => [s, by[s] ?? 0]);
  }

  /** 2026-12 becomes "Dec 2026". */
  monthName(period: string): string {
    const m = /^(\d{4})-(\d\d)$/.exec(period);
    return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : period;
  }

  async read(): Promise<void> {
    this.busy.set(true);
    try {
      this.reading.set(await firstValueFrom(this.http.post<Read>('/api/crm/ai/pipeline', {})));
    } catch (e) {
      this.toast.error(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
